using System.ComponentModel.DataAnnotations;
using System.Globalization;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Pos;
using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

/// <summary>
/// In-store sales, refunds and cash-drawer shifts. A sale reaching this service has usually already been paid,
/// sometimes hours earlier and offline, so it is recorded as it happened and differences are flagged for review
/// rather than rejected.
/// </summary>
public sealed class PosService : IPosService
{
    private readonly AppDbContext _db;
    private readonly IStoreSettingsService _settings;
    private readonly IEmailSender _email;

    public PosService(AppDbContext db, IStoreSettingsService settings, IEmailSender email) { _db = db; _settings = settings; _email = email; }

    // ---------------------------------------------------------------- Membership

    public async Task<PosMembershipResponse> LookupMembershipAsync(string? email, string? phone, CancellationToken ct = default)
    {
        var normalizedEmail = NormalizeEmail(email);
        var normalizedPhone = NormalizePhone(phone);
        if (!string.IsNullOrWhiteSpace(email) && normalizedEmail is null) throw new PosException(400, "Enter a valid email address.");
        if (!string.IsNullOrWhiteSpace(phone) && normalizedPhone is null) throw new PosException(400, "Enter a valid phone number with at least 7 digits.");
        if (normalizedEmail is null && normalizedPhone is null) throw new PosException(400, "Enter a phone number or email address to look up membership.");

        var (member, conflict) = await FindMemberAsync(normalizedEmail, normalizedPhone, ct);
        if (conflict != null) throw new PosException(409, conflict);
        var perPoint = (await _settings.GetAsync(ct)).LoyaltySpendPerPoint;
        return member is null
            ? new PosMembershipResponse { SpendToNextPoint = perPoint }
            : new PosMembershipResponse
            {
                Found = true, MemberId = member.Id, Name = member.Name, Email = member.Email, Phone = member.Phone,
                Points = member.Points, EligibleSpend = member.EligibleSpend, SpendToNextPoint = perPoint - member.EligibleSpend % perPoint
            };
    }

    private async Task<(LoyaltyMember? Member, string? Conflict)> FindMemberAsync(string? email, string? phone, CancellationToken ct)
    {
        var byEmail = email is null ? null : await _db.LoyaltyMembers.FirstOrDefaultAsync(m => m.NormalizedEmail == email, ct);
        var byPhone = phone is null ? null : await _db.LoyaltyMembers.FirstOrDefaultAsync(m => m.NormalizedPhone == phone, ct);
        if (byEmail is not null && byPhone is not null && byEmail.Id != byPhone.Id)
            return (null, "That phone number and email belong to different memberships. Look up one contact at a time.");
        var member = byPhone ?? byEmail;
        if (member is not null && email is not null && member.NormalizedEmail is not null && member.NormalizedEmail != email)
            return (null, "That phone number is already linked to a different email.");
        if (member is not null && phone is not null && member.NormalizedPhone is not null && member.NormalizedPhone != phone)
            return (null, "That email address is already linked to a different phone number.");
        return (member, null);
    }

    // ---------------------------------------------------------------- Sales

    public async Task<PosSaleResponse> RecordSaleAsync(PosActor actor, PosSaleRequest request, CancellationToken ct = default)
    {
        var settings = await _settings.GetAsync(ct);
        if (request.TransactionId == Guid.Empty) throw new PosException(400, "A valid transaction ID is required.");
        var key = request.TransactionId.ToString("N");
        var prior = await FindByTransactionAsync(key, ct);
        if (prior != null) return prior;

        var lines = MergeLines(request.Items);
        var lineDiscounts = lines.Sum(l => l.Discount);
        var gross = lines.Sum(l => l.UnitPrice * l.Quantity);
        var subtotal = gross - lineDiscounts;
        var orderDiscount = Round(request.DiscountAmount);
        var redeemed = Round(request.RedeemAmount);
        if (orderDiscount + redeemed > subtotal) throw new PosException(400, "Discount cannot exceed the sale subtotal.");
        if ((request.RedeemPoints > 0) != (redeemed > 0)) throw new PosException(400, "Loyalty points and their value must be sent together.");
        CheckDiscountAllowed(actor, settings, gross, lineDiscounts + orderDiscount);

        var review = new List<string>();
        var taxable = subtotal - orderDiscount - redeemed;
        var tax = Round(taxable * settings.TaxRate);
        if (request.CapturedTax is decimal captured)
        {
            captured = Round(captured);
            if (captured > taxable) throw new PosException(400, "The tax on this sale is not valid.");
            // Up to one unit of difference is only rounding (currencies without cents round to whole units).
            if (Math.Abs(captured - tax) > (captured == decimal.Truncate(captured) ? 1m : 0.02m))
                review.Add($"Tax charged was {Money(captured)}; the current rate gives {Money(tax)}.");
            tax = captured;
        }
        var total = taxable + tax;
        var payments = BuildPayments(request, total);

        var customerName = Clean(request.CustomerName);
        var customerEmail = Clean(request.CustomerEmail);
        var customerPhone = Clean(request.CustomerPhone);
        var normalizedEmail = NormalizeEmail(customerEmail);
        var normalizedPhone = NormalizePhone(customerPhone);
        if (customerPhone != null && normalizedPhone == null) review.Add("The customer phone number is not valid, so it was not used for loyalty.");
        if (request.RedeemPoints > 0 && normalizedEmail == null && normalizedPhone == null) throw new PosException(400, "Redeeming points needs a loyalty member.");

        var cashierId = await ResolveCashierAsync(actor, request.CashierId, review, ct);
        var baseReview = review.ToList();

        return await InTransactionAsync(async () =>
        {
            var again = await FindByTransactionAsync(key, ct);
            if (again != null) return again;
            var notes = baseReview.ToList();

            var shiftId = await AttachShiftAsync(request.ShiftId, notes, ct);
            var ids = lines.Select(l => l.ProductId).Distinct().ToList();
            var products = await _db.Products.AsNoTracking().Include(p => p.Images).Include(p => p.Variants).AsSplitQuery().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);
            if (products.Count != ids.Count)
                throw new PosException(409, "A product in this sale no longer exists in the catalog. Ask an administrator to reconcile this receipt.");

            var number = $"POS-{SaleTime(request.RecordedAt):yyyyMMdd}-{key[..8].ToUpperInvariant()}";
            ProductVariant? VariantOf(SaleLine l) => products[l.ProductId].Variants.FirstOrDefault(v => v.Id == l.VariantId);
            // Locking products in one order keeps two registers from deadlocking on each other.
            foreach (var line in lines.OrderBy(l => l.ProductId).ThenBy(l => l.VariantId))
            {
                var product = products[line.ProductId];
                var variant = VariantOf(line);
                if (line.VariantId != null && variant == null) throw new PosException(409, $"The chosen option of {product.Name} no longer exists. Ask an administrator to reconcile this receipt.");
                var name = variant == null ? product.Name : $"{product.Name} ({variant.Name})";
                var price = (product.DiscountPrice ?? product.Price) + (variant?.PriceExtra ?? 0);
                if (price != line.UnitPrice) notes.Add($"{name} was sold at {Money(line.UnitPrice)}; the catalog price is {Money(price)}.");
                // An offline sale from before the product got options, or of an option removed since.
                if (variant is { IsDeleted: true } || (variant == null && product.Variants.Any(v => !v.IsDeleted))) { notes.Add($"{name} was sold without a current option, so its stock was not changed. Correct the stock by hand."); continue; }
                var shortage = await TakeStockAsync(line.ProductId, line.VariantId, line.Quantity, new(StockReason.InStoreSale, number, cashierId), ct);
                if (shortage > 0) notes.Add($"{name}: {shortage} sold beyond recorded stock.");
            }

            var (member, conflict) = await FindMemberAsync(normalizedEmail, normalizedPhone, ct);
            if (conflict != null) notes.Add($"No loyalty points were applied. {conflict}");
            var earned = 0;
            var taken = request.RedeemPoints; // a refund gives back no more than was really taken
            if (conflict == null && (normalizedEmail != null || normalizedPhone != null))
            {
                if (member == null) { member = new LoyaltyMember(); _db.LoyaltyMembers.Add(member); }
                else await Loyalty.LockAsync(_db, member.Id, ct);
                member.Name = customerName ?? member.Name;
                if (normalizedEmail != null) { member.Email ??= customerEmail; member.NormalizedEmail ??= normalizedEmail; }
                if (normalizedPhone != null) { member.Phone ??= customerPhone; member.NormalizedPhone ??= normalizedPhone; }

                if (request.RedeemPoints > member.Points)
                    notes.Add($"{request.RedeemPoints} points were redeemed but the member had {member.Points}.");
                if (request.RedeemPoints > 0 && Round(request.RedeemPoints * settings.LoyaltyPointValue) < redeemed)
                    notes.Add($"{request.RedeemPoints} points were redeemed for {Money(redeemed)}, more than they are worth now.");
                taken = Math.Min(request.RedeemPoints, member.Points);
                member.Points -= taken;

                earned = PointsFor(member.EligibleSpend + taxable, settings) - PointsFor(member.EligibleSpend, settings);
                member.EligibleSpend += taxable;
                member.Points += earned;
                member.UpdatedAt = DateTime.UtcNow;
            }
            else if (request.RedeemPoints > 0) notes.Add($"{request.RedeemPoints} points were redeemed without a matching member.");

            var soldAt = SaleTime(request.RecordedAt);
            var order = new Order
            {
                UserId = cashierId,
                PosTransactionId = key,
                ShiftId = shiftId,
                PosCustomerName = customerName,
                PosCustomerEmail = customerEmail,
                PosCustomerPhone = customerPhone,
                LoyaltyMemberId = conflict == null ? member?.Id : null,
                LoyaltyPointsEarned = earned,
                LoyaltyPointsRedeemed = taken,
                OrderNumber = number,
                CreatedAt = soldAt,
                // The customer walks out with the goods, so there is nothing left to fulfil.
                Status = OrderStatus.Delivered,
                DeliveredAt = soldAt,
                PaymentStatus = PaymentStatus.Paid,
                PaymentMethod = payments.OrderByDescending(p => p.Amount).First().Method,
                SubTotal = subtotal,
                Discount = orderDiscount + redeemed,
                Tax = tax,
                Total = total,
                Notes = Clean(request.Note),
                PosReviewNote = notes.Count == 0 ? null : Truncate(string.Join(" ", notes), 4000),
                PosPayments = payments
            };
            foreach (var line in lines)
            {
                var product = products[line.ProductId];
                var variant = VariantOf(line);
                order.Items.Add(new OrderItem
                {
                    ProductId = product.Id,
                    VariantId = variant?.Id,
                    VariantName = variant?.Name,
                    UnitCost = variant?.CostPrice ?? product.CostPrice,
                    ProductName = variant == null ? product.Name : $"{product.Name} ({variant.Name})",
                    ProductImage = variant?.ImageUrl ?? product.Images.FirstOrDefault(i => i.IsPrimary)?.Url ?? product.Images.FirstOrDefault()?.Url,
                    UnitPrice = line.UnitPrice,
                    Quantity = line.Quantity,
                    DiscountAmount = line.Discount,
                    Total = line.UnitPrice * line.Quantity - line.Discount
                });
            }
            _db.Orders.Add(order);
            await _db.SaveChangesAsync(ct);
            return (await GetSaleAsync(order.Id, ct))!;
        }, () => FindByTransactionAsync(key, ct), ct);
    }

    private sealed record SaleLine(Guid ProductId, Guid? VariantId, int Quantity, decimal UnitPrice, decimal Discount);

    private static List<SaleLine> MergeLines(List<PosSaleLineRequest> items)
    {
        var merged = new List<SaleLine>();
        foreach (var group in items.GroupBy(i => (i.ProductId, i.VariantId)))
        {
            if (group.Key.ProductId == Guid.Empty) throw new PosException(400, "Each line needs a product.");
            if (group.Select(i => i.ExpectedUnitPrice).Distinct().Count() > 1) throw new PosException(400, "Each product in a sale must use one unit price.");
            var line = new SaleLine(group.Key.ProductId, group.Key.VariantId, group.Sum(i => i.Quantity), group.First().ExpectedUnitPrice, Round(group.Sum(i => i.DiscountAmount)));
            if (line.Quantity is < 1 or > 9999) throw new PosException(400, "Each product must have a valid quantity.");
            if (line.Discount > line.UnitPrice * line.Quantity) throw new PosException(400, "A line discount cannot exceed the line total.");
            merged.Add(line);
        }
        return merged;
    }

    private static void CheckDiscountAllowed(PosActor actor, StoreSettingsDto settings, decimal gross, decimal discount)
    {
        if (discount <= 0 || actor.IsAdmin) return;
        // One cent of slack: a percentage discount is rounded at the register.
        if (discount > Round(gross * settings.PosMaxCashierDiscountPercent / 100m) + (settings.PosMaxCashierDiscountPercent > 0 ? 0.01m : 0m))
            throw new PosException(403, settings.PosMaxCashierDiscountPercent > 0
                ? $"Discounts above {settings.PosMaxCashierDiscountPercent:0.##}% need an administrator. Ask one to sign in and retry this sale."
                : "Only an administrator can give a discount. Ask one to sign in and retry this sale.");
    }

    private static List<PosPayment> BuildPayments(PosSaleRequest request, decimal total)
    {
        var source = request.Payments is { Count: > 0 } sent
            ? sent
            : new List<PosPaymentRequest> { new() { Method = request.PaymentMethod, Amount = total } };
        var payments = source.Select(p => new PosPayment { Method = p.Method, Amount = Round(p.Amount), Tendered = p.Method == PaymentMethod.Cash ? p.Tendered : null, Reference = Clean(p.Reference) }).ToList();
        if (payments.Any(p => p.Method is not (PaymentMethod.Cash or PaymentMethod.CardTerminal)))
            throw new PosException(400, "Choose cash or an externally processed card terminal payment.");
        if (payments.Any(p => p.Tendered < p.Amount)) throw new PosException(400, "The cash received is less than the cash amount.");
        // An approval code is short. Anything this long is a card number, which must never be stored.
        if (payments.Any(p => p.Reference != null && p.Reference.Count(char.IsAsciiDigit) >= 13))
            throw new PosException(400, "Enter the terminal approval code, never a card number.");
        if (payments.Sum(p => p.Amount) != total)
            throw new PosException(400, $"Payments add up to {Money(payments.Sum(p => p.Amount))} but the sale total is {Money(total)}.");
        return payments;
    }

    private async Task<string> ResolveCashierAsync(PosActor actor, string? cashierId, List<string> review, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(cashierId) || cashierId == actor.UserId) return actor.UserId;
        var isStaff = await (from ur in _db.UserRoles
                             join r in _db.Roles on ur.RoleId equals r.Id
                             where ur.UserId == cashierId && (r.Name == "Admin" || r.Name == "Employee")
                             select ur.UserId).AnyAsync(ct);
        if (isStaff) return cashierId;
        review.Add("The original cashier is no longer staff, so this sale is recorded under the person who synced it.");
        return actor.UserId;
    }

    /// <summary>Locks the shift row, so a sale and the close of the same drawer cannot interleave.</summary>
    private async Task<Guid?> AttachShiftAsync(Guid? shiftId, List<string> notes, CancellationToken ct)
    {
        if (shiftId is not Guid id) return null;
        if (await LockShiftAsync(id, ct) == 0)
        {
            notes.Add("The register shift for this sale was not found.");
            return null;
        }
        if (await _db.RegisterShifts.AnyAsync(s => s.Id == id && s.ClosedAt != null, ct))
            notes.Add("This sale synced after its shift was closed, so it is missing from that shift's cash count.");
        return id;
    }

    private Task<int> LockShiftAsync(Guid id, CancellationToken ct)
        => _db.RegisterShifts.Where(s => s.Id == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.UpdatedAt, DateTime.UtcNow), ct);

    /// <summary>Takes stock without going negative. Returns how many units were sold beyond recorded stock.</summary>
    private async Task<int> TakeStockAsync(Guid productId, Guid? variantId, int quantity, Stock.Why why, CancellationToken ct)
    {
        if (await Stock.TryTakeAsync(_db, productId, variantId, quantity, why, ct)) return 0;
        // Trying has locked the product, so this number can't change before the sale is saved.
        var available = variantId is { } v
            ? await _db.ProductVariants.Where(x => x.Id == v).Select(x => x.StockQuantity).FirstAsync(ct)
            : await _db.Products.Where(p => p.Id == productId).Select(p => p.StockQuantity).FirstAsync(ct);
        available = Math.Clamp(available, 0, quantity);
        await Stock.TryTakeAsync(_db, productId, variantId, available, why, ct);
        return quantity - available;
    }

    public async Task<PagedResult<PosSaleSummaryDto>> GetSalesAsync(string? search, Guid? shiftId, bool reviewOnly, int page, int pageSize, CancellationToken ct = default)
    {
        var q = _db.Orders.AsNoTracking().Where(o => !o.IsDeleted && o.PosTransactionId != null);
        if (shiftId.HasValue) q = q.Where(o => o.ShiftId == shiftId);
        if (reviewOnly) q = q.Where(o => o.PosReviewNote != null);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            q = q.Where(o => o.OrderNumber.ToLower().Contains(s)
                || (o.PosCustomerName != null && o.PosCustomerName.ToLower().Contains(s))
                || (o.PosCustomerPhone != null && o.PosCustomerPhone.Contains(s))
                || (o.PosCustomerEmail != null && o.PosCustomerEmail.ToLower().Contains(s))
                || o.Items.Any(i => i.ProductName.ToLower().Contains(s)));
        }
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(o => o.CreatedAt).ThenBy(o => o.Id).Skip((page - 1) * pageSize).Take(pageSize)
            .Select(o => new PosSaleSummaryDto
            {
                Id = o.Id, OrderNumber = o.OrderNumber, PosTransactionId = o.PosTransactionId!, CreatedAt = o.CreatedAt, Status = o.Status, PaymentMethod = o.PaymentMethod,
                Total = o.Total, RefundedAmount = o.RefundedAmount, ItemCount = o.Items.Sum(i => i.Quantity), CustomerName = o.PosCustomerName,
                Cashier = _db.Users.Where(u => u.Id == o.UserId).Select(u => u.FirstName + " " + u.LastName).FirstOrDefault(),
                NeedsReview = o.PosReviewNote != null
            }).ToListAsync(ct);
        return new PagedResult<PosSaleSummaryDto> { Items = items, Page = page, PageSize = pageSize, TotalCount = total };
    }

    private async Task<PosSaleResponse?> FindByTransactionAsync(string key, CancellationToken ct)
    {
        var id = await _db.Orders.AsNoTracking().Where(o => o.PosTransactionId == key).Select(o => (Guid?)o.Id).FirstOrDefaultAsync(ct);
        return id is Guid found ? await GetSaleAsync(found, ct) : null;
    }

    public async Task<PosSaleResponse?> GetSaleAsync(Guid id, CancellationToken ct = default)
    {
        var o = await _db.Orders.AsNoTracking().AsSplitQuery().Include(x => x.Items).Include(x => x.PosPayments)
            .Include(x => x.PosRefunds).ThenInclude(r => r.Items)
            .FirstOrDefaultAsync(x => x.Id == id && x.PosTransactionId != null && !x.IsDeleted, ct);
        if (o == null) return null;
        var userIds = o.PosRefunds.Select(r => r.UserId).Append(o.UserId).Distinct().ToList();
        var names = await _db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => (u.FirstName + " " + u.LastName).Trim(), ct);
        var refunded = RefundedQuantities(o);
        return new PosSaleResponse
        {
            Id = o.Id, OrderNumber = o.OrderNumber, PosTransactionId = o.PosTransactionId!, Status = o.Status, PaymentStatus = o.PaymentStatus, PaymentMethod = o.PaymentMethod,
            SubTotal = o.SubTotal, Discount = o.Discount, Tax = o.Tax, Total = o.Total, RefundedAmount = o.RefundedAmount, CreatedAt = o.CreatedAt,
            LoyaltyPointsEarned = o.LoyaltyPointsEarned, LoyaltyPointsRedeemed = o.LoyaltyPointsRedeemed,
            MemberPoints = o.LoyaltyMemberId == null ? 0 : await _db.LoyaltyMembers.Where(m => m.Id == o.LoyaltyMemberId).Select(m => m.Points).FirstOrDefaultAsync(ct),
            CustomerName = o.PosCustomerName, CustomerEmail = o.PosCustomerEmail, CustomerPhone = o.PosCustomerPhone,
            Cashier = names.GetValueOrDefault(o.UserId),
            RegisterName = o.ShiftId == null ? null : await _db.RegisterShifts.Where(s => s.Id == o.ShiftId).Select(s => s.RegisterName).FirstOrDefaultAsync(ct),
            Note = o.Notes, ReviewNote = o.PosReviewNote,
            Items = o.Items.OrderBy(i => i.ProductName).Select(i => new PosSaleItemDto
            {
                Id = i.Id, ProductId = i.ProductId, VariantId = i.VariantId, Name = i.ProductName, Image = i.ProductImage, UnitPrice = i.UnitPrice, Quantity = i.Quantity,
                DiscountAmount = i.DiscountAmount, Total = i.Total, RefundedQuantity = refunded.GetValueOrDefault(i.Id)
            }).ToList(),
            // Sales recorded before split payments existed have no payment rows.
            Payments = o.PosPayments.Count > 0
                ? o.PosPayments.OrderBy(p => p.CreatedAt).Select(p => new PosPaymentDto { Method = p.Method, Amount = p.Amount, Tendered = p.Tendered, Reference = p.Reference }).ToList()
                : new List<PosPaymentDto> { new() { Method = o.PaymentMethod, Amount = o.Total } },
            Refunds = o.PosRefunds.OrderBy(r => r.CreatedAt).Select(r => new PosRefundDto { Id = r.Id, Method = r.Method, Amount = r.Amount, Reason = r.Reason, CreatedAt = r.CreatedAt, RefundedBy = names.GetValueOrDefault(r.UserId) }).ToList()
        };
    }

    public async Task ClearReviewAsync(Guid orderId, CancellationToken ct = default)
    {
        if (await _db.Orders.Where(o => o.Id == orderId && o.PosTransactionId != null)
                .ExecuteUpdateAsync(s => s.SetProperty(o => o.PosReviewNote, (string?)null), ct) == 0)
            throw new PosException(404, "Sale not found.");
    }

    // ---------------------------------------------------------------- Refunds

    public async Task<decimal> PreviewRefundAsync(Guid orderId, PosRefundPreviewRequest request, CancellationToken ct = default)
    {
        var order = await LoadForRefundAsync(orderId, tracked: false, ct);
        return ComputeRefund(order, request.Items, Decimals((await _settings.GetAsync(ct)).Currency)).Amount;
    }

    public async Task<PosSaleResponse> RefundAsync(PosActor actor, Guid orderId, PosRefundRequest request, CancellationToken ct = default)
    {
        var settings = await _settings.GetAsync(ct);
        if (!actor.IsAdmin && !settings.PosCashierCanRefund) throw new PosException(403, "Only an administrator can refund a sale.");
        if (request.TransactionId == Guid.Empty) throw new PosException(400, "A valid transaction ID is required.");
        if (request.Method is not (PaymentMethod.Cash or PaymentMethod.CardTerminal)) throw new PosException(400, "Refund in cash or on the card terminal.");
        var key = request.TransactionId.ToString("N");

        async Task<PosSaleResponse?> Existing()
        {
            var id = await _db.PosRefunds.AsNoTracking().Where(r => r.TransactionId == key).Select(r => (Guid?)r.OrderId).FirstOrDefaultAsync(ct);
            return id is Guid found ? await GetSaleAsync(found, ct) : null;
        }

        return await InTransactionAsync(async () =>
        {
            // Lock the shift, then the order: two refunds of one sale must not both see the same items as refundable.
            if (await LockShiftAsync(request.ShiftId, ct) == 0 || await _db.RegisterShifts.AnyAsync(s => s.Id == request.ShiftId && s.ClosedAt != null, ct))
                throw new PosException(409, "Open a shift on this register before refunding.");
            await _db.Orders.Where(o => o.Id == orderId).ExecuteUpdateAsync(s => s.SetProperty(o => o.UpdatedAt, DateTime.UtcNow), ct);
            if (await Existing() is { } done) return done;

            var order = await LoadForRefundAsync(orderId, tracked: true, ct);
            var (amount, tax, taxable, full) = ComputeRefund(order, request.Items, Decimals(settings.Currency));
            var refund = new PosRefund
            {
                TransactionId = key, OrderId = order.Id, ShiftId = request.ShiftId, UserId = actor.UserId,
                Method = request.Method, Amount = amount, TaxAmount = tax, Reason = request.Reason.Trim(),
                Items = request.Items.Select(i => new PosRefundItem { OrderItemId = i.OrderItemId, Quantity = i.Quantity, Restocked = i.Restock }).ToList()
            };
            _db.PosRefunds.Add(refund);
            foreach (var back in request.Items.Where(i => i.Restock)
                         .Select(i => new { Item = order.Items.First(x => x.Id == i.OrderItemId), i.Quantity }).OrderBy(x => x.Item.ProductId).ThenBy(x => x.Item.VariantId))
                await Stock.AddAsync(_db, back.Item.ProductId, back.Item.VariantId, back.Quantity, new(StockReason.InStoreRefund, order.OrderNumber, actor.UserId), ct);

            order.RefundedAmount += amount;
            order.UpdatedAt = DateTime.UtcNow;
            if (full) { order.Status = OrderStatus.Refunded; order.PaymentStatus = PaymentStatus.Refunded; }

            if (order.LoyaltyMemberId is Guid memberId && await Loyalty.LockAsync(_db, memberId, ct) is { } member)
            {
                var spend = Math.Max(0, member.EligibleSpend - taxable);
                var lost = PointsFor(member.EligibleSpend, settings) - PointsFor(spend, settings);
                member.EligibleSpend = spend;
                member.Points = Math.Max(0, member.Points - lost + (full ? order.LoyaltyPointsRedeemed : 0));
                member.UpdatedAt = DateTime.UtcNow;
            }
            await _db.SaveChangesAsync(ct);
            return (await GetSaleAsync(order.Id, ct))!;
        }, Existing, ct);
    }

    private async Task<Order> LoadForRefundAsync(Guid id, bool tracked, CancellationToken ct)
    {
        var q = _db.Orders.Include(o => o.Items).Include(o => o.PosRefunds).ThenInclude(r => r.Items).AsSplitQuery();
        if (!tracked) q = q.AsNoTracking();
        var order = await q.FirstOrDefaultAsync(o => o.Id == id && o.PosTransactionId != null && !o.IsDeleted, ct)
            ?? throw new PosException(404, "Sale not found.");
        if (order.Status is OrderStatus.Refunded or OrderStatus.Cancelled) throw new PosException(409, "This sale has already been refunded.");
        return order;
    }

    private static Dictionary<Guid, int> RefundedQuantities(Order o)
        => o.PosRefunds.SelectMany(r => r.Items).GroupBy(i => i.OrderItemId).ToDictionary(g => g.Key, g => g.Sum(i => i.Quantity));

    /// <summary>
    /// Works from everything returned so far rather than from this refund alone, so several partial refunds
    /// always add up to exactly what the customer paid, with no rounding drift.
    /// </summary>
    private static (decimal Amount, decimal Tax, decimal Taxable, bool Full) ComputeRefund(Order order, List<PosRefundLineRequest> lines, int decimals)
    {
        if (lines.Select(l => l.OrderItemId).Distinct().Count() != lines.Count) throw new PosException(400, "Each item can appear only once in a refund.");
        var before = RefundedQuantities(order);
        var after = new Dictionary<Guid, int>(before);
        foreach (var line in lines)
        {
            var item = order.Items.FirstOrDefault(i => i.Id == line.OrderItemId) ?? throw new PosException(400, "An item in this refund is not on the sale.");
            var left = item.Quantity - before.GetValueOrDefault(item.Id);
            if (line.Quantity < 1 || line.Quantity > left) throw new PosException(409, $"Only {left} of {item.ProductName} can still be refunded.");
            after[item.Id] = before.GetValueOrDefault(item.Id) + line.Quantity;
        }
        var full = order.Items.All(i => after.GetValueOrDefault(i.Id) == i.Quantity);
        decimal Share(Dictionary<Guid, int> returned) => order.SubTotal <= 0 ? 0 : order.Items.Sum(i => i.Total * returned.GetValueOrDefault(i.Id) / i.Quantity) / order.SubTotal;
        var (shareBefore, shareAfter) = (Share(before), full ? 1m : Share(after));
        var amount = full ? order.Total - order.RefundedAmount : Round(order.Total * shareAfter, decimals) - order.RefundedAmount;
        var tax = Round(order.Tax * shareAfter, decimals) - Round(order.Tax * shareBefore, decimals);
        return (Math.Clamp(amount, 0, order.Total - order.RefundedAmount), tax, Math.Max(0, amount - tax), full);
    }

    // ---------------------------------------------------------------- Shifts

    public async Task<ShiftReportDto?> GetCurrentShiftAsync(string registerName, CancellationToken ct = default)
    {
        var name = registerName.Trim();
        var id = await _db.RegisterShifts.AsNoTracking().Where(s => s.RegisterName == name && s.ClosedAt == null).Select(s => (Guid?)s.Id).FirstOrDefaultAsync(ct);
        return id is Guid open ? await BuildReportAsync(open, ct) : null;
    }

    public async Task<ShiftReportDto> OpenShiftAsync(PosActor actor, OpenShiftRequest request, CancellationToken ct = default)
    {
        if (request.Id == Guid.Empty) throw new PosException(400, "A valid shift ID is required.");
        var name = Clean(request.RegisterName) ?? throw new PosException(400, "Name this register first.");
        if (await _db.RegisterShifts.AnyAsync(s => s.Id == request.Id, ct)) return await BuildReportAsync(request.Id, ct);

        _db.RegisterShifts.Add(new RegisterShift { Id = request.Id, RegisterName = name, OpenedByUserId = actor.UserId, OpenedAt = SaleTime(request.OpenedAt), OpeningFloat = Round(request.OpeningFloat) });
        try { await _db.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            _db.ChangeTracker.Clear();
            if (await _db.RegisterShifts.AnyAsync(s => s.Id == request.Id, ct)) return await BuildReportAsync(request.Id, ct);
            var current = await GetCurrentShiftAsync(name, ct);
            if (current == null) throw;
            throw new PosException(409, $"{name} already has an open shift.", current);
        }
        return await BuildReportAsync(request.Id, ct);
    }

    public Task<ShiftReportDto> AddMovementAsync(PosActor actor, Guid shiftId, CashMovementRequest request, CancellationToken ct = default)
    {
        async Task<ShiftReportDto?> Existing() => await _db.CashMovements.AnyAsync(m => m.Id == request.Id, ct) ? await BuildReportAsync(shiftId, ct) : null;
        return InTransactionAsync(async () =>
        {
            var shift = await LoadOpenShiftAsync(actor, shiftId, ct);
            if (await Existing() is { } done) return done;
            var amount = Round(request.Amount);
            if (request.Type == CashMovementType.PayOut && amount > (await BuildReportAsync(shiftId, ct)).ExpectedCash)
                throw new PosException(409, "There is not that much cash in the drawer.");
            _db.CashMovements.Add(new CashMovement { Id = request.Id, ShiftId = shift.Id, Type = request.Type, Amount = amount, Reason = request.Reason.Trim(), UserId = actor.UserId });
            await _db.SaveChangesAsync(ct);
            return await BuildReportAsync(shiftId, ct);
        }, Existing, ct);
    }

    public Task<ShiftReportDto> CloseShiftAsync(PosActor actor, Guid shiftId, CloseShiftRequest request, CancellationToken ct = default)
        => InTransactionAsync(async () =>
        {
            var shift = await LoadOpenShiftAsync(actor, shiftId, ct);
            shift.ExpectedCash = (await BuildReportAsync(shiftId, ct)).ExpectedCash;
            shift.CountedCash = Round(request.CountedCash);
            shift.ClosingNote = Clean(request.Note);
            shift.ClosedAt = DateTime.UtcNow;
            shift.ClosedByUserId = actor.UserId;
            await _db.SaveChangesAsync(ct);
            return await BuildReportAsync(shiftId, ct);
        }, () => Task.FromResult<ShiftReportDto?>(null), ct);

    private async Task<RegisterShift> LoadOpenShiftAsync(PosActor actor, Guid id, CancellationToken ct)
    {
        await LockShiftAsync(id, ct);
        var shift = await _db.RegisterShifts.FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw new PosException(404, "Shift not found.");
        if (shift.ClosedAt != null) throw new PosException(409, "This shift is already closed.");
        if (!actor.IsAdmin && shift.OpenedByUserId != actor.UserId) throw new PosException(403, "Only the person who opened this shift or an administrator can do that.");
        return shift;
    }

    public async Task<ShiftReportDto> GetShiftReportAsync(PosActor actor, Guid shiftId, CancellationToken ct = default)
    {
        var report = await BuildReportAsync(shiftId, ct);
        if (!actor.IsAdmin && report.OpenedByUserId != actor.UserId && report.ClosedAt != null) throw new PosException(403, "You can only see reports for your own shifts.");
        return report;
    }

    public async Task<PagedResult<ShiftSummaryDto>> GetShiftsAsync(PosActor actor, int page, int pageSize, CancellationToken ct = default)
    {
        var q = _db.RegisterShifts.AsNoTracking();
        if (!actor.IsAdmin) q = q.Where(s => s.OpenedByUserId == actor.UserId);
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(s => s.OpenedAt).ThenBy(s => s.Id).Skip((page - 1) * pageSize).Take(pageSize).Select(s => new ShiftSummaryDto
        {
            Id = s.Id, RegisterName = s.RegisterName, OpenedAt = s.OpenedAt, ClosedAt = s.ClosedAt, ExpectedCash = s.ExpectedCash, CountedCash = s.CountedCash, Variance = s.CountedCash - s.ExpectedCash,
            OpenedBy = _db.Users.Where(u => u.Id == s.OpenedByUserId).Select(u => u.FirstName + " " + u.LastName).FirstOrDefault()
        }).ToListAsync(ct);
        return new PagedResult<ShiftSummaryDto> { Items = items, Page = page, PageSize = pageSize, TotalCount = total };
    }

    private async Task<ShiftReportDto> BuildReportAsync(Guid id, CancellationToken ct)
    {
        var shift = await _db.RegisterShifts.AsNoTracking().Include(s => s.Movements).FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw new PosException(404, "Shift not found.");
        var orders = _db.Orders.AsNoTracking().Where(o => o.ShiftId == id && !o.IsDeleted);
        var sales = await orders.GroupBy(_ => 1).Select(g => new { Count = g.Count(), SubTotal = g.Sum(o => o.SubTotal), Discount = g.Sum(o => o.Discount), Tax = g.Sum(o => o.Tax), Total = g.Sum(o => o.Total) }).FirstOrDefaultAsync(ct);
        var items = await _db.OrderItems.AsNoTracking().Where(i => orders.Any(o => o.Id == i.OrderId)).GroupBy(_ => 1)
            .Select(g => new { Quantity = g.Sum(i => i.Quantity), Discount = g.Sum(i => i.DiscountAmount) }).FirstOrDefaultAsync(ct);
        var paid = await _db.PosPayments.AsNoTracking().Where(p => p.Order.ShiftId == id && !p.Order.IsDeleted)
            .GroupBy(p => p.Method).Select(g => new { g.Key, Amount = g.Sum(p => p.Amount) }).ToDictionaryAsync(x => x.Key, x => x.Amount, ct);
        var refunds = await _db.PosRefunds.AsNoTracking().Where(r => r.ShiftId == id)
            .GroupBy(r => r.Method).Select(g => new { g.Key, Count = g.Count(), Amount = g.Sum(r => r.Amount) }).ToListAsync(ct);
        var userIds = new[] { shift.OpenedByUserId, shift.ClosedByUserId }.Where(x => x != null).ToList();
        var names = await _db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => (u.FirstName + " " + u.LastName).Trim(), ct);

        var cash = paid.GetValueOrDefault(PaymentMethod.Cash);
        var cashRefunds = refunds.Where(r => r.Key == PaymentMethod.Cash).Sum(r => r.Amount);
        var paidIn = shift.Movements.Where(m => m.Type == CashMovementType.PayIn).Sum(m => m.Amount);
        var paidOut = shift.Movements.Where(m => m.Type == CashMovementType.PayOut).Sum(m => m.Amount);
        var refundTotal = refunds.Sum(r => r.Amount);
        var lineDiscounts = items?.Discount ?? 0;
        // Once closed, the frozen figure is the one the drawer was counted against.
        var expected = shift.ExpectedCash ?? shift.OpeningFloat + cash - cashRefunds + paidIn - paidOut;
        return new ShiftReportDto
        {
            Id = shift.Id, RegisterName = shift.RegisterName, OpenedByUserId = shift.OpenedByUserId, OpenedBy = names.GetValueOrDefault(shift.OpenedByUserId),
            ClosedBy = shift.ClosedByUserId == null ? null : names.GetValueOrDefault(shift.ClosedByUserId),
            OpenedAt = shift.OpenedAt, ClosedAt = shift.ClosedAt, OpeningFloat = shift.OpeningFloat,
            SalesCount = sales?.Count ?? 0, ItemsSold = items?.Quantity ?? 0,
            GrossSales = (sales?.SubTotal ?? 0) + lineDiscounts, Discounts = (sales?.Discount ?? 0) + lineDiscounts, Tax = sales?.Tax ?? 0, SalesTotal = sales?.Total ?? 0,
            CashSales = cash, CardSales = paid.GetValueOrDefault(PaymentMethod.CardTerminal),
            RefundCount = refunds.Sum(r => r.Count), Refunds = refundTotal, CashRefunds = cashRefunds, CardRefunds = refundTotal - cashRefunds,
            PaidIn = paidIn, PaidOut = paidOut, NetSales = (sales?.Total ?? 0) - refundTotal,
            ExpectedCash = expected, CountedCash = shift.CountedCash, Variance = shift.CountedCash - expected, ClosingNote = shift.ClosingNote,
            Movements = shift.Movements.OrderBy(m => m.CreatedAt).Select(m => new CashMovementDto { Id = m.Id, Type = m.Type, Amount = m.Amount, Reason = m.Reason, CreatedAt = m.CreatedAt }).ToList()
        };
    }

    // ---------------------------------------------------------------- Receipt email

    public async Task EmailReceiptAsync(Guid orderId, string email, CancellationToken ct = default)
    {
        var sale = await GetSaleAsync(orderId, ct) ?? throw new PosException(404, "Sale not found.");
        var s = await _settings.GetAsync(ct);
        var enc = System.Text.Encodings.Web.HtmlEncoder.Default;
        string Amount(decimal v) => $"{v.ToString("N2", CultureInfo.InvariantCulture)} {s.Currency}";
        string Row(string label, string value) => $"<tr><td>{enc.Encode(label)}</td><td style=\"text-align:right\">{enc.Encode(value)}</td></tr>";
        var body = $"<h2>{enc.Encode(s.StoreName)}</h2><p>Receipt {enc.Encode(sale.OrderNumber)}<br>{sale.CreatedAt:yyyy-MM-dd HH:mm} UTC</p><table style=\"border-collapse:collapse;min-width:320px\">"
            + string.Concat(sale.Items.Select(i => Row($"{i.Name} × {i.Quantity}", Amount(i.Total))))
            + Row("Subtotal", Amount(sale.SubTotal)) + (sale.Discount > 0 ? Row("Discount", "-" + Amount(sale.Discount)) : "")
            + Row(s.TaxLabel, Amount(sale.Tax)) + Row("Total", Amount(sale.Total)) + (sale.RefundedAmount > 0 ? Row("Refunded", "-" + Amount(sale.RefundedAmount)) : "")
            + "</table>" + (s.ReceiptFooter == null ? "" : $"<p>{enc.Encode(s.ReceiptFooter)}</p>");
        await _email.SendAsync(email.Trim(), $"Your receipt from {s.StoreName}", body, ct);
    }

    // ---------------------------------------------------------------- Helpers

    /// <summary>
    /// Runs <paramref name="work"/> in one transaction. If a concurrent copy of the same request won the race,
    /// <paramref name="existing"/> returns its result; any other clash is reported as retryable.
    /// </summary>
    private async Task<T> InTransactionAsync<T>(Func<Task<T>> work, Func<Task<T?>> existing, CancellationToken ct) where T : class
    {
        try
        {
            return await _db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
            {
                _db.ChangeTracker.Clear();
                await using var tx = await _db.Database.BeginTransactionAsync(ct);
                var result = await work();
                await tx.CommitAsync(ct);
                return result;
            });
        }
        catch (DbUpdateException)
        {
            _db.ChangeTracker.Clear();
            return await existing() ?? throw new PosException(503, "Another register changed the same record. Try again.");
        }
    }

    /// <summary>Uses the register's clock for offline work, unless it is clearly wrong.</summary>
    private static DateTime SaleTime(DateTimeOffset? recorded)
    {
        var now = DateTime.UtcNow;
        return recorded?.UtcDateTime is DateTime at && at <= now && at >= now.AddDays(-60) ? at : now;
    }

    private static int PointsFor(decimal spend, StoreSettingsDto s) => Loyalty.PointsFor(spend, s);
    private static decimal Round(decimal v, int decimals = 2) => decimal.Round(v, decimals, MidpointRounding.AwayFromZero);
    /// <summary>Currencies without a minor unit cannot be refunded in fractions.</summary>
    private static int Decimals(string currency) => currency is "JPY" or "KRW" or "VND" or "CLP" or "ISK" or "UGX" or "XAF" or "XOF" or "PYG" or "RWF" ? 0 : 2;
    private static string Money(decimal v) => v.ToString("0.00", CultureInfo.InvariantCulture);
    private static string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
    private static string Truncate(string v, int max) => v.Length <= max ? v : v[..max];

    private static string? NormalizeEmail(string? email)
        => string.IsNullOrWhiteSpace(email) || !new EmailAddressAttribute().IsValid(email.Trim()) ? null : email.Trim().ToUpperInvariant();

    private static string? NormalizePhone(string? phone)
    {
        var digits = new string((phone ?? string.Empty).Where(char.IsAsciiDigit).ToArray());
        return digits.Length is < 7 or > 15 ? null : digits;
    }
}
