using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Security.Claims;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.API.Controllers;

public sealed class PosSaleLineRequest
{
    [Required] public Guid ProductId { get; set; }
    [Range(1, 999)] public int Quantity { get; set; }
    [Range(typeof(decimal), "0.01", "999999999.99")] public decimal ExpectedUnitPrice { get; set; }
}

public sealed class PosSaleRequest
{
    [Required] public Guid TransactionId { get; set; }
    [Required, MinLength(1), MaxLength(100)] public List<PosSaleLineRequest> Items { get; set; } = new();
    [Required] public PaymentMethod PaymentMethod { get; set; }
    [Range(typeof(decimal), "0", "999999999.99")] public decimal DiscountAmount { get; set; }
    [MaxLength(160)] public string? CustomerName { get; set; }
    [EmailAddress, MaxLength(256)] public string? CustomerEmail { get; set; }
    [MaxLength(40)] public string? CustomerPhone { get; set; }
    public DateTimeOffset? RecordedAt { get; set; }
}

public sealed class PosSaleResponse
{
    public Guid Id { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public string PosTransactionId { get; set; } = string.Empty;
    public OrderStatus Status { get; set; }
    public PaymentStatus PaymentStatus { get; set; }
    public PaymentMethod PaymentMethod { get; set; }
    public decimal SubTotal { get; set; }
    public decimal Discount { get; set; }
    public decimal Tax { get; set; }
    public decimal Total { get; set; }
    public DateTime CreatedAt { get; set; }
    public int LoyaltyPointsEarned { get; set; }
    public int MemberPoints { get; set; }
}

public sealed class PosMembershipResponse
{
    public bool Found { get; set; }
    public Guid? MemberId { get; set; }
    public string? Name { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public int Points { get; set; }
    public decimal EligibleSpend { get; set; }
    public decimal SpendToNextPoint { get; set; }
}

[ApiController]
[Route("api/pos")]
[Authorize(Roles = "Admin,Employee")]
public sealed class PosController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly IStoreSettingsService _settings;
    public PosController(AppDbContext db, IStoreSettingsService settings)
    {
        _db = db;
        _settings = settings;
    }

    [HttpGet("config")]
    public async Task<IActionResult> GetConfig(CancellationToken ct)
    {
        var s = await _settings.GetAsync(ct);
        return Ok(new { taxRate = s.TaxRate, currency = s.Currency, taxLabel = s.TaxLabel, loyaltySpendPerPoint = s.LoyaltySpendPerPoint, lowStockThreshold = s.LowStockThreshold, receiptFooter = s.ReceiptFooter, storeName = s.StoreName, language = s.Language });
    }

    [HttpGet("membership")]
    public async Task<IActionResult> LookupMembership([FromQuery] string? email, [FromQuery] string? phone, CancellationToken ct)
    {
        var normalizedEmail = NormalizeEmail(email);
        var normalizedPhone = NormalizePhone(phone);
        if (email is not null && normalizedEmail is null) return BadRequest(new { message = "Enter a valid email address." });
        if (phone is not null && normalizedPhone is null) return BadRequest(new { message = "Enter a valid phone number with at least 7 digits." });
        if (normalizedEmail is null && normalizedPhone is null) return BadRequest(new { message = "Enter a phone number or email address to look up membership." });

        LoyaltyMember? member;
        try { member = await FindMemberAsync(normalizedEmail, normalizedPhone, ct); }
        catch (InvalidOperationException ex) { return Conflict(new { message = ex.Message }); }
        return Ok(ToMembershipResponse(member, (await _settings.GetAsync(ct)).LoyaltySpendPerPoint));
    }

    [HttpPost("sales")]
    public async Task<IActionResult> RecordSale(PosSaleRequest request, CancellationToken ct)
    {
        var settings = await _settings.GetAsync(ct);
        if (request.TransactionId == Guid.Empty) return BadRequest(new { message = "A valid transaction ID is required." });
        if (request.PaymentMethod is not (PaymentMethod.Cash or PaymentMethod.CardTerminal))
            return BadRequest(new { message = "Choose cash or an externally processed card terminal payment." });
        if (request.DiscountAmount > 0 && !User.IsInRole("Admin"))
            return Forbid();
        var normalizedEmail = NormalizeEmail(request.CustomerEmail);
        var normalizedPhone = NormalizePhone(request.CustomerPhone);
        if (request.CustomerEmail is not null && normalizedEmail is null) return BadRequest(new { message = "Enter a valid customer email address." });
        if (request.CustomerPhone is not null && normalizedPhone is null) return BadRequest(new { message = "Enter a valid customer phone number with at least 7 digits." });

        var transactionKey = request.TransactionId.ToString("N");
        var prior = await LoadByTransactionAsync(transactionKey, ct);
        if (prior != null) return Ok(prior);

        var cashierId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue("sub");
        if (string.IsNullOrWhiteSpace(cashierId)) return Unauthorized();
        var lines = request.Items.GroupBy(i => i.ProductId)
            .Select(g => new { ProductId = g.Key, Quantity = g.Sum(i => i.Quantity), ExpectedUnitPrice = g.First().ExpectedUnitPrice })
            .ToList();
        if (lines.Any(i => i.ProductId == Guid.Empty || i.Quantity is < 1 or > 999))
            return BadRequest(new { message = "Each product must have a valid quantity." });
        if (request.Items.GroupBy(i => i.ProductId).Any(g => g.Select(i => i.ExpectedUnitPrice).Distinct().Count() > 1))
            return BadRequest(new { message = "Each product in a sale must use one captured unit price." });

        return await _db.Database.CreateExecutionStrategy().ExecuteAsync<IActionResult>(async () =>
        {
            _db.ChangeTracker.Clear();
            await using var tx = await _db.Database.BeginTransactionAsync(ct);
            prior = await LoadByTransactionAsync(transactionKey, ct);
            if (prior != null) return Ok(prior);

            var ids = lines.Select(i => i.ProductId).ToList();
            var products = await _db.Products.AsNoTracking().Include(p => p.Images)
                .Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);
            if (products.Count != ids.Distinct().Count())
                return Conflict(new { message = "A product in this paid sale was removed from the catalog. Contact an administrator to reconcile this receipt." });

            LoyaltyMember? member;
            try { member = await FindMemberAsync(normalizedEmail, normalizedPhone, ct); }
            catch (InvalidOperationException ex) { return Conflict(new { message = ex.Message }); }

            var inventoryVariances = new List<string>();
            foreach (var line in lines)
            {
                var product = products[line.ProductId];
                var currentPrice = product.DiscountPrice ?? product.Price;
                if (currentPrice != line.ExpectedUnitPrice)
                    inventoryVariances.Add($"Offline price used for {product.Name}: {line.ExpectedUnitPrice:0.00}; current catalog price: {currentPrice:0.00}.");

                var inventoryUpdated = false;
                for (var attempt = 0; attempt < 5 && !inventoryUpdated; attempt++)
                {
                    var reserved = await _db.Products.Where(p => p.Id == line.ProductId && p.StockQuantity >= line.Quantity)
                        .ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, p => p.StockQuantity - line.Quantity), ct);
                    if (reserved == 1) { inventoryUpdated = true; break; }

                    var available = await _db.Products.Where(p => p.Id == line.ProductId).Select(p => (int?)p.StockQuantity).FirstOrDefaultAsync(ct);
                    if (!available.HasValue) break;
                    if (available.Value >= line.Quantity) continue;
                    var adjusted = await _db.Products.Where(p => p.Id == line.ProductId && p.StockQuantity == available.Value)
                        .ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, 0), ct);
                    if (adjusted == 1)
                    {
                        var shortage = line.Quantity - available.Value;
                        if (shortage > 0) inventoryVariances.Add($"Inventory shortfall for {product.Name}: {shortage} unit(s) sold beyond recorded stock.");
                        inventoryUpdated = true;
                    }
                }
                if (!inventoryUpdated)
                    return Conflict(new { message = $"Inventory for {product.Name} changed repeatedly while this sale was syncing. Keep the receipt and retry." });
            }

            var subtotal = lines.Sum(line => line.ExpectedUnitPrice * line.Quantity);
            if (request.DiscountAmount > subtotal)
                return BadRequest(new { message = "Discount cannot exceed the sale subtotal." });
            var discount = decimal.Round(request.DiscountAmount, 2, MidpointRounding.AwayFromZero);
            var tax = decimal.Round((subtotal - discount) * settings.TaxRate, 2, MidpointRounding.AwayFromZero);
            var loyaltyPointsEarned = 0;
            if (normalizedEmail is not null || normalizedPhone is not null)
            {
                member ??= new LoyaltyMember();
                if (_db.Entry(member).State == EntityState.Detached) _db.LoyaltyMembers.Add(member);
                member.Name = string.IsNullOrWhiteSpace(request.CustomerName) ? member.Name : request.CustomerName.Trim();
                member.Email ??= string.IsNullOrWhiteSpace(request.CustomerEmail) ? null : request.CustomerEmail.Trim();
                member.NormalizedEmail ??= normalizedEmail;
                member.Phone ??= string.IsNullOrWhiteSpace(request.CustomerPhone) ? null : request.CustomerPhone.Trim();
                member.NormalizedPhone ??= normalizedPhone;
                var pointsBeforeSale = member.Points;
                member.EligibleSpend += Math.Max(0, subtotal - discount);
                member.Points = (int)Math.Min(int.MaxValue, decimal.Floor(member.EligibleSpend / settings.LoyaltySpendPerPoint));
                loyaltyPointsEarned = Math.Max(0, member.Points - pointsBeforeSale);
            }
            var order = new Order
            {
                UserId = cashierId,
                PosTransactionId = transactionKey,
                PosCustomerName = string.IsNullOrWhiteSpace(request.CustomerName) ? null : request.CustomerName.Trim(),
                PosCustomerEmail = string.IsNullOrWhiteSpace(request.CustomerEmail) ? null : request.CustomerEmail.Trim(),
                PosCustomerPhone = string.IsNullOrWhiteSpace(request.CustomerPhone) ? null : request.CustomerPhone.Trim(),
                LoyaltyMemberId = member?.Id,
                LoyaltyPointsEarned = loyaltyPointsEarned,
                OrderNumber = $"POS-{DateTime.UtcNow:yyyyMMdd}-{request.TransactionId.ToString("N")[..8].ToUpperInvariant()}",
                Status = OrderStatus.Confirmed,
                PaymentStatus = PaymentStatus.Paid,
                PaymentMethod = request.PaymentMethod,
                SubTotal = subtotal,
                Discount = discount,
                Tax = tax,
                ShippingCost = 0,
                Total = subtotal - discount + tax,
                Notes = $"In-store POS sale. Customer: {request.CustomerName?.Trim() ?? "Walk-in"}. Email: {request.CustomerEmail?.Trim() ?? "not provided"}. Recorded locally: {request.RecordedAt?.ToUniversalTime().ToString("O") ?? "online"}. {string.Join(" ", inventoryVariances)}"
            };
            foreach (var line in lines)
            {
                var product = products[line.ProductId];
                var unitPrice = line.ExpectedUnitPrice;
                order.Items.Add(new OrderItem
                {
                    ProductId = product.Id,
                    ProductName = product.Name,
                    ProductImage = product.Images.FirstOrDefault(i => i.IsPrimary)?.Url ?? product.Images.FirstOrDefault()?.Url,
                    UnitPrice = unitPrice,
                    Quantity = line.Quantity,
                    Total = unitPrice * line.Quantity
                });
            }
            _db.Orders.Add(order);
            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            var saved = await LoadByTransactionAsync(transactionKey, ct);
            return Ok(saved);
        });
    }

    private Task<PosSaleResponse?> LoadByTransactionAsync(string key, CancellationToken ct)
        => _db.Orders.AsNoTracking().Where(o => o.PosTransactionId == key)
            .Select(o => new PosSaleResponse { Id = o.Id, OrderNumber = o.OrderNumber, PosTransactionId = o.PosTransactionId!, Status = o.Status, PaymentStatus = o.PaymentStatus, PaymentMethod = o.PaymentMethod, SubTotal = o.SubTotal, Discount = o.Discount, Tax = o.Tax, Total = o.Total, CreatedAt = o.CreatedAt, LoyaltyPointsEarned = o.LoyaltyPointsEarned, MemberPoints = o.LoyaltyMemberId == null ? 0 : _db.LoyaltyMembers.Where(m => m.Id == o.LoyaltyMemberId).Select(m => m.Points).FirstOrDefault() })
            .FirstOrDefaultAsync(ct);

    private async Task<LoyaltyMember?> FindMemberAsync(string? normalizedEmail, string? normalizedPhone, CancellationToken ct)
    {
        LoyaltyMember? byEmail = normalizedEmail is null ? null : await _db.LoyaltyMembers.FirstOrDefaultAsync(m => m.NormalizedEmail == normalizedEmail, ct);
        LoyaltyMember? byPhone = normalizedPhone is null ? null : await _db.LoyaltyMembers.FirstOrDefaultAsync(m => m.NormalizedPhone == normalizedPhone, ct);
        if (byEmail is not null && byPhone is not null && byEmail.Id != byPhone.Id)
            throw new InvalidOperationException("That phone number and email belong to different memberships. Look up one contact at a time or have an administrator merge the member records.");
        var member = byPhone ?? byEmail;
        if (member is not null && normalizedEmail is not null && member.NormalizedEmail is not null && member.NormalizedEmail != normalizedEmail)
            throw new InvalidOperationException("That phone number is already linked to a different email. Have an administrator update the member profile before continuing.");
        if (member is not null && normalizedPhone is not null && member.NormalizedPhone is not null && member.NormalizedPhone != normalizedPhone)
            throw new InvalidOperationException("That email address is already linked to a different phone number. Have an administrator update the member profile before continuing.");
        return member;
    }

    private static PosMembershipResponse ToMembershipResponse(LoyaltyMember? member, decimal spendPerPoint)
        => member is null
            ? new PosMembershipResponse { Found = false, Points = 0, EligibleSpend = 0, SpendToNextPoint = spendPerPoint }
            : new PosMembershipResponse { Found = true, MemberId = member.Id, Name = member.Name, Email = member.Email, Phone = member.Phone, Points = member.Points, EligibleSpend = member.EligibleSpend, SpendToNextPoint = spendPerPoint - (member.EligibleSpend % spendPerPoint) };

    private static string? NormalizeEmail(string? email)
        => string.IsNullOrWhiteSpace(email) ? null : new EmailAddressAttribute().IsValid(email.Trim()) ? email.Trim().ToUpperInvariant() : null;

    private static string? NormalizePhone(string? phone)
    {
        if (string.IsNullOrWhiteSpace(phone)) return null;
        var trimmed = phone.Trim();
        var digits = new string(trimmed.Where(char.IsAsciiDigit).ToArray());
        if (digits.Length is < 7 or > 15) return null;
        return digits;
    }
}
