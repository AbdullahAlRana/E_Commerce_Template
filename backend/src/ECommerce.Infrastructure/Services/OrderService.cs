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

    public OrderService(IOrderRepository orders, ICartRepository carts, IAddressRepository addresses, ICouponRepository coupons, IUnitOfWork uow, AppDbContext db,
        IEmailSender email, Microsoft.Extensions.Logging.ILogger<OrderService> log, IStoreSettingsService settings)
    { _orders = orders; _carts = carts; _addresses = addresses; _coupons = coupons; _uow = uow; _db = db; _email = email; _log = log; _settings = settings; }

    /// <summary>Best effort: an email failure must never undo or fail the order itself.</summary>
    private async Task NotifyAsync(Order o, string subject, string intro, CancellationToken ct)
    {
        try
        {
            var to = await _db.Users.AsNoTracking().Where(u => u.Id == o.UserId).Select(u => new { u.Email, u.FirstName }).FirstOrDefaultAsync(ct);
            if (string.IsNullOrEmpty(to?.Email) || to.Email.EndsWith("@deleted.invalid")) return;
            var enc = System.Text.Encodings.Web.HtmlEncoder.Default;
            var settings = await _settings.GetAsync(ct);
            var currency = settings.Currency;
            string Money(decimal v) => $"{v.ToString("N2", System.Globalization.CultureInfo.InvariantCulture)} {currency}";
            var lines = string.Join("", o.Items.Select(i => $"<tr><td>{enc.Encode(i.ProductName)} × {i.Quantity}</td><td style=\"text-align:right\">{Money(i.Total)}</td></tr>"));
            var body = $"<p>Hi {enc.Encode(to.FirstName)},</p><p>{intro}</p><p><strong>Order {enc.Encode(o.OrderNumber)}</strong></p>"
                + $"<table style=\"border-collapse:collapse;min-width:320px\">{lines}<tr><td><strong>Total</strong></td><td style=\"text-align:right\"><strong>{Money(o.Total)}</strong></td></tr></table>"
                + $"<p>You can follow your order any time from your account.</p><p>— {enc.Encode(settings.StoreName)}</p>";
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
        Items = o.Items.Select(i => new OrderItemDto { Id = i.Id, ProductId = i.ProductId, ProductName = i.ProductName, ProductSlug = i.Product != null ? i.Product.Slug : null, ProductImage = i.ProductImage, UnitPrice = i.UnitPrice, Quantity = i.Quantity, Total = i.Total }).ToList(),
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
        RefundedAmount = o.Returns.Where(r => r.Status == ReturnStatus.Completed).Sum(r => r.RefundAmount ?? 0),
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
        var dto = await _db.Database.CreateExecutionStrategy().ExecuteAsync(() => { _db.ChangeTracker.Clear(); return CreateOrderCoreAsync(userId, request, ct); });
        var order = await LoadAsync(dto.Id, ct);
        if (order != null) await NotifyAsync(order, $"Order {order.OrderNumber} confirmed", "Thanks for your order! We’ve received it and will let you know when it ships.", ct);
        return dto;
    }

    private async Task<OrderDto> CreateOrderCoreAsync(string userId, CreateOrderRequest request, CancellationToken ct)
    {
        var cart = await _carts.GetByUserIdAsync(userId, ct);
        if (cart == null || !cart.Items.Any()) throw new InvalidOperationException("Cart is empty.");

        // Check every line against the live product (active, not deleted, enough stock).
        foreach (var item in cart.Items)
        {
            var product = item.Product;
            if (product == null || product.IsDeleted || !product.IsActive)
                throw new InvalidOperationException($"{product?.Name ?? "An item"} is no longer available. Remove it from your bag to continue.");
            if (product.StockQuantity < item.Quantity) throw new InvalidOperationException($"Insufficient stock for {product.Name}.");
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
        var subTotal = cart.Items.Sum(i => CurrentPrice(i.Product) * i.Quantity);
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
        var shippingCost = settings.FreeShippingThreshold is decimal free && subTotal > free ? 0 : settings.ShippingFlatRate;
        var tax = Math.Round((subTotal - discount) * settings.TaxRate, 2, MidpointRounding.AwayFromZero);
        var total = subTotal - discount + shippingCost + tax;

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
            CouponCode = couponCode
        };

        foreach (var item in cart.Items)
        {
            // Conditional decrement: fails instead of going negative when another order took the stock first.
            var quantity = item.Quantity;
            var reserved = await _db.Products
                .Where(p => p.Id == item.ProductId && p.StockQuantity >= quantity)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, p => p.StockQuantity - quantity), ct);
            if (reserved != 1) throw new InvalidOperationException($"Insufficient stock for {item.Product.Name}.");

            var unitPrice = CurrentPrice(item.Product);
            order.Items.Add(new OrderItem
            {
                ProductId = item.ProductId,
                ProductName = item.Product.Name,
                ProductImage = item.Product.Images.FirstOrDefault(x => x.IsPrimary)?.Url ?? item.Product.Images.FirstOrDefault()?.Url,
                UnitPrice = unitPrice,
                Quantity = quantity,
                Total = unitPrice * quantity
            });
        }

        await _orders.AddAsync(order, ct);
        cart.Items.Clear();
        await _uow.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        var created = await LoadAsync(order.Id, ct);
        return Map(created ?? order);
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
        if (isAdmin)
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
        if (status.HasValue) q = q.Where(o => o.Status == status.Value);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            var userIds = _db.Users.Where(u => (u.Email != null && u.Email.ToLower().Contains(s)) || (u.FirstName + " " + u.LastName).ToLower().Contains(s)).Select(u => u.Id);
            q = q.Where(o => o.OrderNumber.ToLower().Contains(s) || userIds.Contains(o.UserId));
        }
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(o => o.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        var ids = items.Select(o => o.UserId).Distinct().ToList();
        var customers = await _db.Users.AsNoTracking().Where(u => ids.Contains(u.Id))
            .Select(u => new { u.Id, u.Email, Name = (u.FirstName + " " + u.LastName).Trim() }).ToDictionaryAsync(u => u.Id, ct);
        var dtos = items.Select(o =>
        {
            var dto = Map(o);
            if (!string.IsNullOrWhiteSpace(o.PosTransactionId)) { dto.CustomerEmail = o.PosCustomerEmail; dto.CustomerName = o.PosCustomerName ?? "Walk-in customer"; }
            else if (customers.TryGetValue(o.UserId, out var c)) { dto.CustomerEmail = c.Email; dto.CustomerName = string.IsNullOrEmpty(c.Name) ? c.Email : c.Name; }
            return dto;
        }).ToList();
        return new PagedResult<OrderDto> { Items = dtos, Page = page, PageSize = pageSize, TotalCount = total };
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

    private async Task<OrderDto?> UpdateStatusCoreAsync(Guid id, UpdateOrderStatusRequest request, CancellationToken ct)
    {
        var o = await _orders.Query().Include(x => x.Items).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (o == null) return null;
        var wasClosed = o.Status is OrderStatus.Cancelled or OrderStatus.Refunded;
        var isClosing = request.Status is OrderStatus.Cancelled or OrderStatus.Refunded;
        // The POS refund restocks what came back, moves the drawer and reverses loyalty; doing it here would skip all of that.
        if (!string.IsNullOrWhiteSpace(o.PosTransactionId) && ((isClosing && request.Status != o.Status) || (request.PaymentStatus.HasValue && request.PaymentStatus != o.PaymentStatus)))
            throw new InvalidOperationException("This is a completed in-store sale. Refund it from the point of sale instead.");
        if (wasClosed && !isClosing)
            throw new InvalidOperationException("A cancelled or refunded order can't be reopened.");

        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        if (!wasClosed && isClosing)
        {
            // Return the reserved stock when an order is cancelled or refunded.
            foreach (var item in o.Items)
            {
                var quantity = item.Quantity;
                await _db.Products.Where(p => p.Id == item.ProductId)
                    .ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, p => p.StockQuantity + quantity), ct);
            }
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
        if (request.DeliveryPartnerId.HasValue)
        {
            var partner = await _db.DeliveryPartners.FirstOrDefaultAsync(p => p.Id == request.DeliveryPartnerId.Value && !p.IsDeleted && p.IsActive, ct)
                ?? throw new InvalidOperationException("That delivery partner is not available.");
            o.DeliveryPartnerId = partner.Id;
        }
        else o.DeliveryPartnerId = null;
        o.DeliveryManName = Clean(request.DeliveryManName);
        o.DeliveryManPhone = Clean(request.DeliveryManPhone);
        o.TrackingNumber = Clean(request.TrackingNumber);
        o.ExpectedDeliveryAt = request.ExpectedDeliveryAt;
        if (!string.IsNullOrWhiteSpace(request.DeliveredTo)) o.DeliveredTo = request.DeliveredTo.Trim();
        o.UpdatedAt = DateTime.UtcNow;
        await _uow.SaveChangesAsync(ct);
        return await GetByIdAsync(id, null, true, ct);
    }

    private static string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
}
