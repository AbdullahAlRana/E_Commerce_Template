using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Addresses;
using ECommerce.Application.DTOs.Orders;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public class OrderService : IOrderService
{
    private readonly IOrderRepository _orders;
    private readonly ICartRepository _carts;
    private readonly IAddressRepository _addresses;
    private readonly ICouponRepository _coupons;
    private readonly IUnitOfWork _uow;
    private readonly AppDbContext _db;
    private readonly IEmailSender _email;
    private readonly Microsoft.Extensions.Logging.ILogger<OrderService> _log;
    private readonly IStoreSettingsService _settings;
    private readonly IPaymentGateway _gateway;
    private readonly SiteLinks? _links;
    /// <summary>How long an online order holds its stock while the customer pays.</summary>
    public static readonly TimeSpan PaymentWindow = TimeSpan.FromMinutes(30);

    public OrderService(IOrderRepository orders, ICartRepository carts, IAddressRepository addresses, ICouponRepository coupons, IUnitOfWork uow, AppDbContext db,
        IEmailSender email, Microsoft.Extensions.Logging.ILogger<OrderService> log, IStoreSettingsService settings, IPaymentGateway gateway, SiteLinks? links = null)
    { _links = links; _gateway = gateway; _orders = orders; _carts = carts; _addresses = addresses; _coupons = coupons; _uow = uow; _db = db; _email = email; _log = log; _settings = settings; }

    /// <summary>Best effort: an email failure must never undo or fail the order itself.</summary>
    private async Task NotifyAsync(Order o, string subject, string intro, CancellationToken ct)
    {
        try
        {
            var to = await _db.Users.AsNoTracking().Where(u => u.Id == o.UserId).Select(u => new { u.Email, u.FirstName }).FirstOrDefaultAsync(ct);
            if (o.GuestEmail != null && to == null) to = new { Email = (string?)o.GuestEmail, FirstName = o.ShippingAddress?.FullName ?? "there" };
            if (string.IsNullOrEmpty(to?.Email) || to.Email.EndsWith("@deleted.invalid")) return;
            var enc = System.Text.Encodings.Web.HtmlEncoder.Default;
            var settings = await _settings.GetAsync(ct);
            var currency = settings.Currency;
            string Money(decimal v) => $"{v.ToString("N2", System.Globalization.CultureInfo.InvariantCulture)} {currency}";
            var lines = string.Join("", o.Items.Select(i => $"<tr><td>{enc.Encode(i.ProductName)} × {i.Quantity}</td><td style=\"text-align:right\">{Money(i.Total)}</td></tr>"));
            var body = $"<p>Hi {enc.Encode(to.FirstName)},</p><p>{intro}</p><p><strong>Order {enc.Encode(o.OrderNumber)}</strong></p>"
                + $"<table style=\"border-collapse:collapse;min-width:320px\">{lines}<tr><td><strong>Total</strong></td><td style=\"text-align:right\"><strong>{Money(o.Total)}</strong></td></tr></table>"
                + (o.GuestKey == null || _links == null ? "<p>You can follow your order any time from your account.</p>" : $"<p><a href=\"{enc.Encode(_links.To($"/guest-order/{o.Id}#{o.GuestKey}"))}\">See your order</a>. Keep this email: the link is private and opens your order without a password.</p>")
                + $"<p>— {enc.Encode(settings.StoreName)}</p>";
            await _email.SendAsync(to.Email, subject, body, ct);
        }
        catch (Exception ex) { _log.LogWarning(ex, "Could not send the order email for {OrderNumber}.", o.OrderNumber); }
    }

    private AddressDto MapAddress(Address a) => new() { Id = a.Id, FullName = a.FullName, Phone = a.Phone, Street = a.Street, City = a.City, State = a.State, ZipCode = a.ZipCode, Country = a.Country, IsDefault = a.IsDefault };

    private OrderDto Map(Order o) => new()
    {
        Id = o.Id,
        OrderNumber = o.OrderNumber,
        UserId = o.UserId,
        Status = o.Status,
        PaymentStatus = o.PaymentStatus,
        PaymentMethod = o.PaymentMethod,
        SubTotal = o.SubTotal,
        ShippingCost = o.ShippingCost,
        Tax = o.Tax,
        Discount = o.Discount,
        Total = o.Total,
        ShippingAddressId = o.ShippingAddressId,
        ShippingAddress = o.ShippingAddress == null ? null : MapAddress(o.ShippingAddress),
        Notes = o.Notes,
        CouponCode = o.CouponCode,
        Items = o.Items.Select(i => new OrderItemDto { Id = i.Id, ProductId = i.ProductId, VariantId = i.VariantId, VariantName = i.VariantName, ProductName = i.ProductName, ProductSlug = i.Product != null ? i.Product.Slug : null, ProductImage = i.ProductImage, UnitPrice = i.UnitPrice, Quantity = i.Quantity, Total = i.Total }).ToList(),
        CreatedAt = o.CreatedAt,
        DeliveryPartnerId = o.DeliveryPartnerId,
        DeliveryPartnerName = o.DeliveryPartner?.Name,
        DeliveryManName = o.DeliveryManName,
        DeliveryManPhone = o.DeliveryManPhone,
        TrackingNumber = o.TrackingNumber,
        TrackingUrl = o.TrackingNumber != null && !string.IsNullOrWhiteSpace(o.DeliveryPartner?.TrackingUrlTemplate)
            ? o.DeliveryPartner.TrackingUrlTemplate.Replace("{tracking}", Uri.EscapeDataString(o.TrackingNumber))
            : null,
        ExpectedDeliveryAt = o.ExpectedDeliveryAt,
        ShippedAt = o.ShippedAt,
        OutForDeliveryAt = o.OutForDeliveryAt,
        DeliveredAt = o.DeliveredAt,
        DeliveredTo = o.DeliveredTo,
        PayBy = o is { PaymentMethod: PaymentMethod.Online, PaymentStatus: PaymentStatus.Pending, Status: OrderStatus.Pending } ? o.CreatedAt + PaymentWindow : null,
        IsGuest = o.GuestEmail != null, DeliveryZoneName = o.DeliveryZoneName, CourierReference = o.CourierReference,
        LoyaltyPointsEarned = o.LoyaltyPointsEarned, LoyaltyPointsRedeemed = o.LoyaltyPointsRedeemed,
        RefundedAmount = o.RefundedAmount + o.Returns.Where(r => r.Status == ReturnStatus.Completed).Sum(r => r.RefundAmount ?? 0),
        Returns = o.Returns.OrderByDescending(r => r.CreatedAt).Select(r => new ECommerce.Application.DTOs.Returns.ReturnRequestDto
        {
            Id = r.Id, OrderId = r.OrderId, OrderNumber = r.Order?.OrderNumber ?? o.OrderNumber, UserId = r.UserId,
            CustomerName = o.ShippingAddress?.FullName, CustomerPhone = o.ShippingAddress?.Phone,
            Status = r.Status, Reason = r.Reason, AdminNote = r.AdminNote,
            PickupPartnerId = r.PickupPartnerId, PickupPartnerName = r.PickupPartner?.Name,
            PickupManName = r.PickupManName, PickupManPhone = r.PickupManPhone,
            RefundAmount = r.RefundAmount, CompletedAt = r.CompletedAt,
            Items = r.Items.Select(i => new ECommerce.Application.DTOs.Returns.ReturnItemDto { Id = i.Id, OrderItemId = i.OrderItemId, ProductId = i.ProductId, ProductName = i.ProductName, Quantity = i.Quantity, UnitPrice = i.UnitPrice }).ToList(),
            CreatedAt = r.CreatedAt, UpdatedAt = r.UpdatedAt
        }).ToList()
    };

    // Retry-on-failure is enabled, so explicit transactions must run inside the execution strategy.
    public async Task<OrderDto> CreateOrderAsync(string userId, CreateOrderRequest request, CancellationToken ct = default)
    {
        return await PlaceAsync(userId, null, request, ct);
    }

    public async Task<OrderDto> CreateGuestOrderAsync(GuestOrderRequest request, CancellationToken ct = default)
    {
        var a = request.ShippingAddress ?? throw new InvalidOperationException("Enter a delivery address.");
        if (new[] { a.FullName, a.Phone, a.Street, a.City, a.Country }.Any(string.IsNullOrWhiteSpace)) throw new InvalidOperationException("Fill in your name, phone, street, city and country.");
        if (new[] { a.FullName, a.Phone, a.Street, a.City, a.Country, a.State, a.ZipCode }.Any(v => v?.Length > 300)) throw new InvalidOperationException("That address is too long.");
        request.ShippingAddressId = null; request.RedeemPoints = 0;
        // A one-off id, so everything that works for a customer's own order works here and no two guests share anything.
        return await PlaceAsync("guest:" + Guid.NewGuid().ToString("N"), request, request, ct);
    }

    public Task<bool> IsGuestAsync(Guid orderId, CancellationToken ct = default) => _db.Orders.AnyAsync(o => o.Id == orderId && o.GuestEmail != null, ct);

    public async Task<string?> GuestIdAsync(Guid orderId, string? key, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(key) || key.Length > 64) return null;
        var o = await _db.Orders.AsNoTracking().Where(x => x.Id == orderId && x.GuestKey != null && !x.IsDeleted).Select(x => new { x.UserId, x.GuestKey }).FirstOrDefaultAsync(ct);
        return o != null && System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(System.Text.Encoding.UTF8.GetBytes(o.GuestKey!), System.Text.Encoding.UTF8.GetBytes(key)) ? o.UserId : null;
    }

    private async Task<OrderDto> PlaceAsync(string userId, GuestOrderRequest? guest, CreateOrderRequest request, CancellationToken ct)
    {
        if (request.ShippingAddressId == null && request.ShippingAddress == null) throw new InvalidOperationException("Enter a delivery address.");
        if (request.PaymentMethod is not (PaymentMethod.CashOnDelivery or PaymentMethod.Online)) throw new InvalidOperationException("Choose how you want to pay.");
        if (request.PaymentMethod == PaymentMethod.Online && !_gateway.Enabled) throw new InvalidOperationException("Online payment isn’t available right now. You can pay cash on delivery.");
        var dto = await _db.Database.CreateExecutionStrategy().ExecuteAsync(() => { _db.ChangeTracker.Clear(); return CreateOrderCoreAsync(userId, guest, request, ct); });
        if (request.PaymentMethod == PaymentMethod.Online) return dto; // confirmed once it is paid
        var order = await LoadAsync(dto.Id, ct);
        if (order != null) await NotifyAsync(order, $"Order {order.OrderNumber} confirmed", "Thanks for your order! We’ve received it and will let you know when it ships.", ct);
        return dto;
    }

    private sealed record Line(Product Product, ProductVariant? Variant, int Quantity)
    {
        public string Name => Variant == null ? Product.Name : $"{Product.Name} ({Variant.Name})";
        public decimal Price => CurrentPrice(Product) + (Variant?.PriceExtra ?? 0);
    }

    private async Task<List<Line>> GuestLinesAsync(GuestOrderRequest guest, CancellationToken ct)
    {
        var ids = guest.Items.Select(i => i.ProductId).Distinct().ToList();
        var products = await _db.Products.Include(p => p.Images).Include(p => p.Variants).Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);
        return guest.Items.GroupBy(i => (i.ProductId, i.VariantId)).Select(g =>
        {
            var product = products.GetValueOrDefault(g.Key.ProductId) ?? throw new InvalidOperationException("An item in your bag is no longer available. Remove it to continue.");
            var variant = g.Key.VariantId is { } v ? product.Variants.FirstOrDefault(x => x.Id == v) ?? throw new InvalidOperationException($"{product.Name} is no longer available in the option you chose. Remove it to continue.") : null;
            return new Line(product, variant, g.Sum(i => i.Quantity));
        }).ToList();
    }

    private async Task<OrderDto> CreateOrderCoreAsync(string userId, GuestOrderRequest? guest, CreateOrderRequest request, CancellationToken ct)
    {
        var cart = guest == null ? await _carts.GetByUserIdAsync(userId, ct) : null;
        var lines = guest != null ? await GuestLinesAsync(guest, ct) : cart?.Items.Select(i => new Line(i.Product, i.Variant, i.Quantity)).ToList() ?? [];
        if (lines.Count == 0) throw new InvalidOperationException("Cart is empty.");

        // Check every line against the live product (active, not deleted, enough stock).
        foreach (var line in lines)
        {
            var product = line.Product;
            if (product.IsDeleted || !product.IsActive || line.Variant is { IsDeleted: true })
                throw new InvalidOperationException($"{line.Name} is no longer available. Remove it from your bag to continue.");
            if (line.Variant == null && product.Variants.Any(v => !v.IsDeleted)) throw new InvalidOperationException($"{product.Name} now comes in different options. Remove it from your bag and choose one.");
            if ((line.Variant?.StockQuantity ?? product.StockQuantity) < line.Quantity) throw new InvalidOperationException($"Insufficient stock for {line.Name}.");
        }

        // Everything below either commits together or not at all (address, coupon use, stock, order, cart).
        await using var tx = await _db.Database.BeginTransactionAsync(ct);

        Address? shippingAddress = null;
        if (request.ShippingAddressId.HasValue)
        {
            shippingAddress = await _addresses.GetByIdAsync(request.ShippingAddressId.Value, ct);
            if (shippingAddress == null || shippingAddress.UserId != userId)
                throw new InvalidOperationException("Shipping address not found.");
        }
        else if (request.ShippingAddress != null)
        {
            shippingAddress = new Address
            {
                UserId = userId,
                FullName = request.ShippingAddress.FullName,
                Phone = request.ShippingAddress.Phone,
                Street = request.ShippingAddress.Street,
                City = request.ShippingAddress.City,
                State = request.ShippingAddress.State,
                ZipCode = request.ShippingAddress.ZipCode,
                Country = request.ShippingAddress.Country,
                IsDefault = request.ShippingAddress.IsDefault
            };
            await _addresses.AddAsync(shippingAddress, ct);
        }

        // Price at the current product price, not the price captured when the item went into the cart.
        var subTotal = lines.Sum(l => l.Price * l.Quantity);
        decimal discount = 0;
        string? couponCode = null;
        if (!string.IsNullOrWhiteSpace(request.CouponCode))
        {
            var coupon = await _coupons.GetByCodeAsync(request.CouponCode, ct);
            var now = DateTime.UtcNow;
            if (coupon != null && coupon.IsActive && coupon.StartDate <= now && coupon.EndDate >= now
                && (!coupon.MinOrderAmount.HasValue || subTotal >= coupon.MinOrderAmount.Value))
            {
                // Claim one use atomically so concurrent orders can't exceed the usage limit.
                var claimed = await _db.Coupons
                    .Where(c => c.Id == coupon.Id && (c.UsageLimit == null || c.UsedCount < c.UsageLimit))
                    .ExecuteUpdateAsync(s => s.SetProperty(c => c.UsedCount, c => c.UsedCount + 1), ct);
                if (claimed == 1)
                {
                    discount = CouponDiscount(coupon, subTotal);
                    couponCode = coupon.Code;
                }
            }
        }
        var settings = await _settings.GetAsync(ct);
        (Guid MemberId, int Points, decimal Value)? redeemed = request.RedeemPoints > 0 ? await Loyalty.RedeemAsync(_db, userId, request.RedeemPoints, subTotal - discount, settings, ct) : null;
        discount += redeemed?.Value ?? 0;
        var delivery = await DeliveryRates.ForAsync(_db, settings, shippingAddress?.City, shippingAddress?.State, subTotal, ct);
        var shippingCost = delivery.Fee;
        var tax = Math.Round((subTotal - discount) * settings.TaxRate, 2, MidpointRounding.AwayFromZero);
        var total = subTotal - discount + shippingCost + tax;
        if (request.ExpectedTotal is { } seen && Math.Abs(seen - total) > 0.01m)
            throw new InvalidOperationException($"The total is now {total:0.00} {settings.Currency}, because a price, a code or the delivery cost changed. Refresh the page to see the new total, then order again.");

        var order = new Order
        {
            UserId = userId,
            OrderNumber = $"ORD-{DateTime.UtcNow:yyyyMMdd}-{Guid.NewGuid().ToString("N")[..6].ToUpper()}",
            Status = OrderStatus.Pending,
            PaymentStatus = PaymentStatus.Pending,
            PaymentMethod = request.PaymentMethod,
            SubTotal = subTotal,
            ShippingCost = shippingCost,
            Tax = tax,
            Discount = discount,
            Total = total,
            ShippingAddressId = shippingAddress?.Id,
            ShippingAddress = shippingAddress,
            Notes = request.Notes,
            CouponCode = couponCode,
            GuestEmail = guest?.Email.Trim(),
            GuestKey = guest == null ? null : Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24)).ToLowerInvariant(),
            LoyaltyMemberId = redeemed?.MemberId,
            LoyaltyPointsRedeemed = redeemed?.Points ?? 0,
            DeliveryZoneName = delivery.Zone,
            ExpectedDeliveryAt = delivery.MaxDays is { } days ? DateTime.UtcNow.Date.AddDays(days) : null
        };

        foreach (var line in lines.OrderBy(l => l.Product.Id).ThenBy(l => l.Variant?.Id))
        {
            // Fails instead of going negative when another order took the stock first.
            if (!await Stock.TryTakeAsync(_db, line.Product.Id, line.Variant?.Id, line.Quantity, new(StockReason.OnlineOrder, order.OrderNumber), ct)) throw new InvalidOperationException($"Insufficient stock for {line.Name}.");
            order.Items.Add(new OrderItem
            {
                ProductId = line.Product.Id,
                VariantId = line.Variant?.Id,
                VariantName = line.Variant?.Name,
                ProductName = line.Name,
                ProductImage = line.Variant?.ImageUrl ?? line.Product.Images.FirstOrDefault(x => x.IsPrimary)?.Url ?? line.Product.Images.FirstOrDefault()?.Url,
                UnitPrice = line.Price,
                UnitCost = line.Variant?.CostPrice ?? line.Product.CostPrice,
                Quantity = line.Quantity,
                Total = line.Price * line.Quantity
            });
        }

        await _orders.AddAsync(order, ct);
        cart?.Items.Clear();
        await _uow.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        var created = await LoadAsync(order.Id, ct);
        var dto = Map(created ?? order);
        dto.GuestKey = order.GuestKey;
        return dto;
    }

    private static decimal CurrentPrice(Product p) => p.DiscountPrice ?? p.Price;

    /// <summary>Coupon discount, capped by MaxDiscount and never more than the subtotal.</summary>
    public static decimal CouponDiscount(Coupon coupon, decimal subTotal)
    {
        var discount = coupon.Type == CouponType.Percentage ? subTotal * (coupon.Value / 100m) : coupon.Value;
        if (coupon.MaxDiscount.HasValue) discount = Math.Min(discount, coupon.MaxDiscount.Value);
        return Math.Round(Math.Clamp(discount, 0, subTotal), 2);
    }

    private Task<Order?> LoadAsync(Guid id, CancellationToken ct)
        => _orders.Query().Include(x => x.Items).ThenInclude(i => i.Product).Include(x => x.ShippingAddress)
            .Include(x => x.DeliveryPartner)
            .Include(x => x.Returns).ThenInclude(r => r.Items)
            .Include(x => x.Returns).ThenInclude(r => r.PickupPartner)
            .FirstOrDefaultAsync(x => x.Id == id, ct);

    public async Task<PagedResult<OrderDto>> GetMyOrdersAsync(string userId, int page, int pageSize, CancellationToken ct = default)
    {
        var (items, total) = await _orders.GetByUserAsync(userId, page, pageSize, ct);
        return new PagedResult<OrderDto> { Items = items.Select(Map).ToList(), Page = page, PageSize = pageSize, TotalCount = total };
    }

    public async Task<OrderDto?> GetByIdAsync(Guid id, string? userId, bool isAdmin, CancellationToken ct = default)
    {
        var o = await LoadAsync(id, ct);
        if (o == null) return null;
        if (!isAdmin && o.UserId != userId) return null;
        var dto = Map(o);
        if (!string.IsNullOrWhiteSpace(o.PosTransactionId))
        {
            dto.CustomerName = o.PosCustomerName ?? "Walk-in customer";
            dto.CustomerEmail = o.PosCustomerEmail;
            return dto;
        }
        if (isAdmin && o.GuestEmail != null) { dto.CustomerEmail = o.GuestEmail; dto.CustomerName = o.ShippingAddress?.FullName ?? "Guest"; }
        else if (isAdmin)
        {
            var c = await _db.Users.AsNoTracking().Where(u => u.Id == o.UserId).Select(u => new { u.Email, Name = (u.FirstName + " " + u.LastName).Trim() }).FirstOrDefaultAsync(ct);
            if (c != null) { dto.CustomerEmail = c.Email; dto.CustomerName = string.IsNullOrEmpty(c.Name) ? c.Email : c.Name; }
        }
        return dto;
    }

    public async Task<PagedResult<OrderDto>> GetAllAsync(int page, int pageSize, OrderStatus? status = null, string? search = null, CancellationToken ct = default)
    {
        var q = _db.Orders.AsNoTracking().Include(o => o.Items).ThenInclude(i => i.Product).Include(o => o.ShippingAddress)
            .Include(o => o.DeliveryPartner).Include(o => o.Returns).ThenInclude(r => r.Items)
            .Where(o => !o.IsDeleted);
        q = Filter(q, status, search);
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(o => o.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        var ids = items.Select(o => o.UserId).Distinct().ToList();
        var customers = await _db.Users.AsNoTracking().Where(u => ids.Contains(u.Id))
            .Select(u => new { u.Id, u.Email, Name = (u.FirstName + " " + u.LastName).Trim() }).ToDictionaryAsync(u => u.Id, ct);
        var dtos = items.Select(o =>
        {
            var dto = Map(o);
            if (!string.IsNullOrWhiteSpace(o.PosTransactionId)) { dto.CustomerEmail = o.PosCustomerEmail; dto.CustomerName = o.PosCustomerName ?? "Walk-in customer"; }
            else if (o.GuestEmail != null && !customers.ContainsKey(o.UserId)) { dto.CustomerEmail = o.GuestEmail; dto.CustomerName = o.ShippingAddress?.FullName ?? "Guest"; }
            else if (customers.TryGetValue(o.UserId, out var c)) { dto.CustomerEmail = c.Email; dto.CustomerName = string.IsNullOrEmpty(c.Name) ? c.Email : c.Name; }
            return dto;
        }).ToList();
        return new PagedResult<OrderDto> { Items = dtos, Page = page, PageSize = pageSize, TotalCount = total };
    }

    private IQueryable<Order> Filter(IQueryable<Order> q, OrderStatus? status, string? search)
    {
        if (status.HasValue) q = q.Where(o => o.Status == status.Value);
        if (string.IsNullOrWhiteSpace(search)) return q;
        var s = search.Trim().ToLower();
        var userIds = _db.Users.Where(u => (u.Email != null && u.Email.ToLower().Contains(s)) || (u.FirstName + " " + u.LastName).ToLower().Contains(s)).Select(u => u.Id);
        return q.Where(o => o.OrderNumber.ToLower().Contains(s) || (o.PosCustomerName != null && o.PosCustomerName.ToLower().Contains(s)) || (o.PosCustomerEmail != null && o.PosCustomerEmail.ToLower().Contains(s)) || (o.PosTransactionId == null && userIds.Contains(o.UserId)) || (o.GuestEmail != null && (o.GuestEmail.ToLower().Contains(s) || o.ShippingAddress!.FullName.ToLower().Contains(s))));
    }

    public async Task<byte[]> ExportCsvAsync(OrderStatus? status, string? search, CancellationToken ct = default)
    {
        var currency = (await _settings.GetAsync(ct)).Currency;
        var orders = await Filter(_db.Orders.AsNoTracking().Where(o => !o.IsDeleted), status, search).OrderByDescending(o => o.CreatedAt)
            .Select(o => new
            {
                o.OrderNumber, o.CreatedAt, o.UserId, o.GuestEmail, Recipient = o.ShippingAddress!.FullName, InStore = o.PosTransactionId != null, o.PosCustomerName, o.PosCustomerEmail, o.Status, o.PaymentStatus, o.PaymentMethod,
                o.SubTotal, o.Discount, o.ShippingCost, o.Tax, o.Total, o.CouponCode, o.TrackingNumber, City = o.ShippingAddress!.City, Country = o.ShippingAddress.Country,
                Refunded = o.RefundedAmount + (o.Returns.Where(r => r.Status == ReturnStatus.Completed).Sum(r => r.RefundAmount) ?? 0),
                Items = o.Items.Select(i => new { i.ProductName, i.Quantity }).ToList()
            }).AsSplitQuery().ToListAsync(ct);
        var ids = orders.Where(o => !o.InStore).Select(o => o.UserId).Distinct().ToList();
        var people = await _db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).Select(u => new { u.Id, u.Email, Name = (u.FirstName + " " + u.LastName).Trim() }).ToDictionaryAsync(u => u.Id, ct);
        return Csv.Write(["Order", "Placed (UTC)", "Sold", "Customer", "Email", "Status", "Payment", "Payment method", "Units", "Items", "Subtotal", "Discount", "Delivery", "Tax", "Total", "Refunded", "Currency", "Coupon", "City", "Country", "Tracking number"],
            orders.Select(o =>
            {
                var person = o.InStore ? null : people.GetValueOrDefault(o.UserId);
                return new object?[] { o.OrderNumber, o.CreatedAt, o.InStore ? "In store" : "Online", o.InStore ? o.PosCustomerName : person?.Name ?? (o.GuestEmail != null ? o.Recipient : null), o.InStore ? o.PosCustomerEmail : person?.Email ?? o.GuestEmail,
                    o.Status.ToString(), o.PaymentStatus.ToString(), o.PaymentMethod.ToString(), o.Items.Sum(i => i.Quantity), string.Join("; ", o.Items.Select(i => $"{i.Quantity} x {i.ProductName}")),
                    o.SubTotal, o.Discount, o.ShippingCost, o.Tax, o.Total, o.Refunded, currency, o.CouponCode, o.City, o.Country, o.TrackingNumber };
            }));
    }

    public async Task<OrderTrackingDto?> TrackAsync(string orderNumber, string email, CancellationToken ct = default)
    {
        var number = orderNumber.Trim().TrimStart('#').ToUpperInvariant();
        var address = email.Trim().ToUpperInvariant();
        var o = await _db.Orders.AsNoTracking().Include(x => x.Items).Include(x => x.DeliveryPartner)
            .FirstOrDefaultAsync(x => x.OrderNumber == number && !x.IsDeleted && x.PosTransactionId == null && ((x.GuestEmail != null && x.GuestEmail.ToUpper() == address) || _db.Users.Any(u => u.Id == x.UserId && u.NormalizedEmail == address)), ct);
        if (o == null) return null;
        var full = Map(o);
        return new OrderTrackingDto
        {
            OrderNumber = o.OrderNumber, Status = o.Status, CreatedAt = o.CreatedAt, ShippedAt = o.ShippedAt, OutForDeliveryAt = o.OutForDeliveryAt, DeliveredAt = o.DeliveredAt,
            ExpectedDeliveryAt = o.ExpectedDeliveryAt, DeliveryPartnerName = full.DeliveryPartnerName, TrackingNumber = o.TrackingNumber, TrackingUrl = full.TrackingUrl,
            Items = o.Items.Select(i => new OrderTrackingItemDto { ProductName = i.ProductName, ProductImage = i.ProductImage, Quantity = i.Quantity }).ToList()
        };
    }

    public async Task<OrderDto?> CancelOwnAsync(Guid id, string userId, CancellationToken ct = default)
    {
        var done = await _db.Database.CreateExecutionStrategy().ExecuteAsync(() => { _db.ChangeTracker.Clear(); return UpdateStatusCoreAsync(id, new UpdateOrderStatusRequest { Status = OrderStatus.Cancelled }, ct, userId); });
        if (done == null) return null;
        var order = await LoadAsync(id, ct);
        if (order != null) await NotifyAsync(order, $"Your order {order.OrderNumber} was cancelled", "You cancelled this order, so we won’t send it. Nothing was charged.", ct);
        return await GetByIdAsync(id, userId, false, ct);
    }

    public async Task<bool> CancelUnpaidAsync(Guid id, CancellationToken ct = default)
    {
        var done = await _db.Database.CreateExecutionStrategy().ExecuteAsync(() => { _db.ChangeTracker.Clear(); return UpdateStatusCoreAsync(id, new UpdateOrderStatusRequest { Status = OrderStatus.Cancelled }, ct, unpaid: true); });
        if (done == null) return false;
        var order = await LoadAsync(id, ct);
        if (order != null) await NotifyAsync(order, $"Your order {order.OrderNumber} was cancelled", "We didn’t receive a payment for this order, so we’ve released the items. You can order them again any time.", ct);
        return true;
    }

    public async Task SendPaidEmailAsync(Guid id, CancellationToken ct = default)
    {
        if (await LoadAsync(id, ct) is { } order) await NotifyAsync(order, $"Order {order.OrderNumber} confirmed", "Thanks for your order! Your payment has arrived and we’ll let you know when it ships.", ct);
    }

    public async Task<Dictionary<string, int>> GetStatusCountsAsync(CancellationToken ct = default)
    {
        var counts = await _db.Orders.Where(o => !o.IsDeleted).GroupBy(o => o.Status).Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);
        var result = Enum.GetValues<OrderStatus>().ToDictionary(s => s.ToString(), s => counts.FirstOrDefault(c => c.Key == s)?.Count ?? 0);
        result["All"] = counts.Sum(c => c.Count);
        return result;
    }

    public async Task<OrderDto?> UpdateStatusAsync(Guid id, UpdateOrderStatusRequest request, CancellationToken ct = default)
    {
        if (!Enum.IsDefined(request.Status) || (request.PaymentStatus is { } paid && !Enum.IsDefined(paid))) throw new InvalidOperationException("Unknown status.");
        var before = await _db.Orders.AsNoTracking().Where(o => o.Id == id).Select(o => (OrderStatus?)o.Status).FirstOrDefaultAsync(ct);
        var dto = await _db.Database.CreateExecutionStrategy().ExecuteAsync(() => { _db.ChangeTracker.Clear(); return UpdateStatusCoreAsync(id, request, ct); });
        if (dto != null && before != dto.Status)
        {
            var message = dto.Status switch
            {
                OrderStatus.Shipped => ("is on its way", "Good news — your order has shipped and is on its way to you."),
                OrderStatus.OutForDelivery => ("is out for delivery", "Your order is out for delivery and should reach you today."),
                OrderStatus.Delivered => ("was delivered", "Your order has been delivered. We hope you love it!"),
                OrderStatus.Cancelled => ("was cancelled", "Your order has been cancelled. If you paid, the refund follows your payment method’s usual timing."),
                OrderStatus.Refunded => ("was refunded", "Your order has been refunded. It may take a few days to appear on your statement."),
                _ => ((string, string)?)null
            };
            var order = message.HasValue ? await LoadAsync(id, ct) : null;
            if (order != null) await NotifyAsync(order, $"Your order {order.OrderNumber} {message!.Value.Item1}", message.Value.Item2, ct);
        }
        return dto;
    }

    /// <param name="customerId">Set when the customer cancels their own order, which has stricter rules than a change by staff.</param>
    private async Task<OrderDto?> UpdateStatusCoreAsync(Guid id, UpdateOrderStatusRequest request, CancellationToken ct, string? customerId = null, bool unpaid = false)
    {
        // One change at a time per order. Otherwise two cancellations at once would both return the stock.
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        await _db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Orders\" WHERE \"Id\" = {id} FOR UPDATE", ct);
        var o = await _orders.Query().Include(x => x.Items).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (o == null) return null;
        if (customerId != null)
        {
            if (o.UserId != customerId || o.IsDeleted) return null;
            if (o.Status is not (OrderStatus.Pending or OrderStatus.Confirmed)) throw new InvalidOperationException("This order can no longer be cancelled online. Contact us and we’ll help.");
            if (o.PaymentStatus == PaymentStatus.Paid) throw new InvalidOperationException("This order is already paid. Contact us to cancel it, so we can refund you.");
        }
        if (unpaid && o is not { PaymentMethod: PaymentMethod.Online, PaymentStatus: PaymentStatus.Pending, Status: OrderStatus.Pending }) return null;
        if (o.PaymentMethod == PaymentMethod.Online)
        {
            // The gateway decides what was paid and refunded, so the order can't claim otherwise.
            if (request.PaymentStatus.HasValue && request.PaymentStatus != o.PaymentStatus) throw new InvalidOperationException("The payment status of an online order follows the payment gateway. Use Refund to return money.");
            if (request.Status == OrderStatus.Refunded && request.Status != o.Status && o.PaymentStatus != PaymentStatus.Refunded) throw new InvalidOperationException("Refund the payment first, under Online payment.");
            if (o.PaymentStatus == PaymentStatus.Pending && request.Status != o.Status && request.Status != OrderStatus.Cancelled) throw new InvalidOperationException("This order isn’t paid yet. Wait for the payment before you prepare it.");
        }
        var wasClosed = o.Status is OrderStatus.Cancelled or OrderStatus.Refunded;
        var isClosing = request.Status is OrderStatus.Cancelled or OrderStatus.Refunded;
        // The POS refund restocks what came back, moves the drawer and reverses loyalty; doing it here would skip all of that.
        if (!string.IsNullOrWhiteSpace(o.PosTransactionId) && ((isClosing && request.Status != o.Status) || (request.PaymentStatus.HasValue && request.PaymentStatus != o.PaymentStatus)))
            throw new InvalidOperationException("This is a completed in-store sale. Refund it from the point of sale instead.");
        if (wasClosed && !isClosing)
            throw new InvalidOperationException("A cancelled or refunded order can't be reopened.");

        var settings = await _settings.GetAsync(ct);
        if (request.Status == OrderStatus.Delivered && o.DeliveredAt == null && string.IsNullOrWhiteSpace(o.PosTransactionId)) await Loyalty.EarnAsync(_db, o, settings, ct);
        if (!wasClosed && isClosing)
        {
            // Completed returns already gave their items and points back.
            var back = await _db.ReturnItems.Where(i => i.ReturnRequest.OrderId == id && i.ReturnRequest.Status == ReturnStatus.Completed).GroupBy(i => i.OrderItemId).Select(g => new { g.Key, N = g.Sum(i => i.Quantity) }).ToDictionaryAsync(x => x.Key, x => x.N, ct);
            var returnedValue = o.Items.Sum(i => i.Quantity == 0 ? 0 : i.Total * back.GetValueOrDefault(i.Id) / i.Quantity);
            var share = o.SubTotal == 0 ? 0 : returnedValue / o.SubTotal;
            await Loyalty.ReverseAsync(_db, o, o.DeliveredAt == null ? 0 : decimal.Round((o.SubTotal - o.Discount) * (1 - share), 2), o.Items.All(i => back.GetValueOrDefault(i.Id) >= i.Quantity) ? 0 : o.LoyaltyPointsRedeemed, settings, ct);
            // Return the reserved stock when an order is cancelled or refunded.
            foreach (var item in o.Items.OrderBy(i => i.ProductId).ThenBy(i => i.VariantId))
                await Stock.AddAsync(_db, item.ProductId, item.VariantId, item.Quantity - back.GetValueOrDefault(item.Id), new(StockReason.OrderCancelled, o.OrderNumber), ct);
            // The customer can use the coupon on their next try.
            if ((customerId != null || unpaid) && o.CouponCode != null)
                await _db.Coupons.Where(c => c.Code == o.CouponCode && c.UsedCount > 0).ExecuteUpdateAsync(s => s.SetProperty(c => c.UsedCount, c => c.UsedCount - 1), ct);
        }
        if (request.Status != o.Status)
        {
            if (request.Status == OrderStatus.Shipped) o.ShippedAt = DateTime.UtcNow;
            if (request.Status == OrderStatus.OutForDelivery) o.OutForDeliveryAt = DateTime.UtcNow;
            if (request.Status == OrderStatus.Delivered) o.DeliveredAt = DateTime.UtcNow;
        }
        o.Status = request.Status;
        if (request.PaymentStatus.HasValue) o.PaymentStatus = request.PaymentStatus.Value;
        o.UpdatedAt = DateTime.UtcNow;
        await _uow.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await GetByIdAsync(id, null, true, ct);
    }

    public async Task<OrderDto?> UpdateDeliveryAsync(Guid id, UpdateDeliveryRequest request, CancellationToken ct = default)
    {
        var o = await _db.Orders.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct);
        if (o == null) return null;
        // One that was switched off since stays on the orders it already has.
        if (request.DeliveryPartnerId.HasValue && request.DeliveryPartnerId != o.DeliveryPartnerId)
        {
            var partner = await _db.DeliveryPartners.FirstOrDefaultAsync(p => p.Id == request.DeliveryPartnerId.Value && !p.IsDeleted && p.IsActive, ct)
                ?? throw new InvalidOperationException("That delivery partner is not available.");
            o.DeliveryPartnerId = partner.Id;
        }
        else o.DeliveryPartnerId = request.DeliveryPartnerId;
        o.DeliveryManName = Clean(request.DeliveryManName);
        o.DeliveryManPhone = Clean(request.DeliveryManPhone);
        o.TrackingNumber = Clean(request.TrackingNumber);
        o.ExpectedDeliveryAt = request.ExpectedDeliveryAt;
        if (request.DeliveredTo != null) o.DeliveredTo = Clean(request.DeliveredTo);
        o.UpdatedAt = DateTime.UtcNow;
        await _uow.SaveChangesAsync(ct);
        return await GetByIdAsync(id, null, true, ct);
    }

    private static string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
}
