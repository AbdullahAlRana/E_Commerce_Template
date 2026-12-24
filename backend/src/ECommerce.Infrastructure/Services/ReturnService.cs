using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Returns;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

/// <summary>Customer returns on delivered online orders: request → staff review → pickup → refund + restock.</summary>
public sealed class ReturnService : IReturnService
{
    /// <summary>Days after delivery a return can be requested (matches the storefront returns policy).</summary>
    public const int ReturnWindowDays = 30;

    private static readonly ReturnStatus[] CountedAsReturned = { ReturnStatus.Requested, ReturnStatus.Approved, ReturnStatus.PickedUp, ReturnStatus.Completed };

    private readonly AppDbContext _db;
    private readonly IEmailSender _email;
    private readonly IStoreSettingsService _settings;
    private readonly ILogger<ReturnService> _log;

    public ReturnService(AppDbContext db, IEmailSender email, IStoreSettingsService settings, ILogger<ReturnService> log)
    { _db = db; _email = email; _settings = settings; _log = log; }

    private static ReturnRequestDto Map(ReturnRequest r, string? customerName = null) => new()
    {
        Id = r.Id, OrderId = r.OrderId, OrderNumber = r.Order?.OrderNumber ?? string.Empty, UserId = r.UserId,
        CustomerName = customerName ?? r.Order?.ShippingAddress?.FullName,
        CustomerPhone = r.Order?.ShippingAddress?.Phone,
        Status = r.Status, Reason = r.Reason, AdminNote = r.AdminNote,
        PickupPartnerId = r.PickupPartnerId, PickupPartnerName = r.PickupPartner?.Name,
        PickupManName = r.PickupManName, PickupManPhone = r.PickupManPhone,
        RefundAmount = r.RefundAmount, CompletedAt = r.CompletedAt,
        Items = r.Items.Select(i => new ReturnItemDto { Id = i.Id, OrderItemId = i.OrderItemId, ProductId = i.ProductId, ProductName = i.ProductName, Quantity = i.Quantity, UnitPrice = i.UnitPrice }).ToList(),
        CreatedAt = r.CreatedAt, UpdatedAt = r.UpdatedAt
    };

    private IQueryable<ReturnRequest> Query() => _db.ReturnRequests
        .Include(r => r.Order).ThenInclude(o => o.ShippingAddress)
        .Include(r => r.Items).Include(r => r.PickupPartner)
        .Where(r => !r.IsDeleted);

    private async Task<Order?> LoadOrderAsync(Guid orderId, CancellationToken ct)
        => await _db.Orders.Include(o => o.Items).Include(o => o.ShippingAddress)
            .Include(o => o.Returns).ThenInclude(r => r.Items)
            .FirstOrDefaultAsync(o => o.Id == orderId && !o.IsDeleted, ct);

    /// <summary>Quantity of an order line already committed to a live or completed return.</summary>
    private static int CommittedQty(Order order, Guid orderItemId)
        => order.Returns.Where(r => CountedAsReturned.Contains(r.Status))
            .SelectMany(r => r.Items).Where(i => i.OrderItemId == orderItemId).Sum(i => i.Quantity);

    public async Task<ReturnRequestDto> CreateAsync(string userId, Guid orderId, CreateReturnRequest request, CancellationToken ct = default)
    {
        var order = await LoadOrderAsync(orderId, ct)
            ?? throw new InvalidOperationException("Order not found.");
        if (order.UserId != userId || !string.IsNullOrWhiteSpace(order.PosTransactionId))
            throw new InvalidOperationException("Order not found.");
        if (order.Status != OrderStatus.Delivered)
            throw new InvalidOperationException("Only delivered orders can be returned.");
        var deliveredAt = order.DeliveredAt ?? order.UpdatedAt ?? order.CreatedAt;
        if (DateTime.UtcNow > deliveredAt.AddDays(ReturnWindowDays))
            throw new InvalidOperationException($"The {ReturnWindowDays}-day return window for this order has closed.");

        var ret = new ReturnRequest { OrderId = order.Id, UserId = userId, Reason = request.Reason.Trim() };
        var seen = new HashSet<Guid>();
        foreach (var line in request.Items)
        {
            if (!seen.Add(line.OrderItemId)) throw new InvalidOperationException("Each item can appear only once in a return.");
            var item = order.Items.FirstOrDefault(i => i.Id == line.OrderItemId)
                ?? throw new InvalidOperationException("An item in this return is not on the order.");
            var available = item.Quantity - CommittedQty(order, item.Id);
            if (line.Quantity < 1 || line.Quantity > available)
                throw new InvalidOperationException($"Only {Math.Max(available, 0)} of {item.ProductName} can still be returned.");
            ret.Items.Add(new ReturnItem { OrderItemId = item.Id, ProductId = item.ProductId, VariantId = item.VariantId, ProductName = item.ProductName, Quantity = line.Quantity, UnitPrice = item.UnitPrice });
        }

        _db.ReturnRequests.Add(ret);
        await _db.SaveChangesAsync(ct);
        var saved = await Query().FirstAsync(r => r.Id == ret.Id, ct);
        await NotifyAsync(saved, "requested", "We’ve received your return request and will review it shortly.", ct);
        return Map(saved);
    }

    public async Task<IReadOnlyList<ReturnRequestDto>> GetForOrderAsync(Guid orderId, string? userId, bool isStaff, CancellationToken ct = default)
    {
        var order = await _db.Orders.AsNoTracking().FirstOrDefaultAsync(o => o.Id == orderId && !o.IsDeleted, ct);
        if (order == null || (!isStaff && order.UserId != userId)) return Array.Empty<ReturnRequestDto>();
        var items = await Query().Where(r => r.OrderId == orderId).OrderByDescending(r => r.CreatedAt).ToListAsync(ct);
        return items.Select(r => Map(r)).ToList();
    }

    public async Task<PagedResult<ReturnRequestDto>> GetAllAsync(int page, int pageSize, ReturnStatus? status, string? search, CancellationToken ct = default)
    {
        var q = Query();
        if (status.HasValue) q = q.Where(r => r.Status == status.Value);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            var userIds = _db.Users.Where(u => (u.Email != null && u.Email.ToLower().Contains(s)) || (u.FirstName + " " + u.LastName).ToLower().Contains(s)).Select(u => u.Id);
            q = q.Where(r => (r.Order != null && r.Order.OrderNumber.ToLower().Contains(s)) || userIds.Contains(r.UserId));
        }
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(r => r.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PagedResult<ReturnRequestDto> { Items = items.Select(r => Map(r)).ToList(), Page = page, PageSize = pageSize, TotalCount = total };
    }

    public async Task<ReturnRequestDto?> GetByIdAsync(Guid id, string? userId, bool isStaff, CancellationToken ct = default)
    {
        var r = await Query().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (r == null || (!isStaff && r.UserId != userId)) return null;
        return Map(r);
    }

    public async Task<ReturnRequestDto?> CancelAsync(Guid id, string userId, CancellationToken ct = default)
    {
        var ret = await _db.ReturnRequests.Include(r => r.Order).Include(r => r.Items).Include(r => r.PickupPartner)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted, ct);
        if (ret == null || ret.UserId != userId) return null;
        if (ret.Status is not (ReturnStatus.Requested or ReturnStatus.Approved))
            throw new InvalidOperationException("This return can no longer be cancelled.");
        ret.Status = ReturnStatus.Cancelled;
        ret.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        await NotifyAsync(ret, "cancelled", "Your return request was cancelled. The items stay with you and no refund is due.", ct);
        return Map(ret);
    }

    public async Task<ReturnRequestDto?> UpdateAsync(Guid id, UpdateReturnRequest request, CancellationToken ct = default)
    {
        // Retry-on-failure is enabled, so the completion transaction must run inside the execution strategy.
        var found = await _db.Database.CreateExecutionStrategy().ExecuteAsync(() => { _db.ChangeTracker.Clear(); return UpdateCoreAsync(id, request, ct); });
        if (!found) return null;

        var saved = await Query().FirstAsync(r => r.Id == id, ct);
        var to = saved.Status;
        (string, string)? notice = to switch
        {
            ReturnStatus.Approved => ("approved", "Your return was approved. Our delivery partner will collect the items from you."),
            ReturnStatus.Rejected => ("was not approved", "We couldn’t approve this return. Reply to this email if you think this is a mistake."),
            ReturnStatus.PickedUp => ("was picked up", "We’ve received your returned items and will process your refund shortly."),
            ReturnStatus.Completed => ("was completed", $"Your refund of {(saved.RefundAmount ?? 0).ToString("N2", System.Globalization.CultureInfo.InvariantCulture)} is on its way back to your original payment method."),
            _ => ((string, string)?)null
        };
        if (notice.HasValue) await NotifyAsync(saved, notice.Value.Item1, notice.Value.Item2, ct);
        return Map(saved);
    }

    private async Task<bool> UpdateCoreAsync(Guid id, UpdateReturnRequest request, CancellationToken ct)
    {
        var ret = await _db.ReturnRequests.Include(r => r.Order).ThenInclude(o => o.Items)
            .Include(r => r.Order).ThenInclude(o => o.Returns).ThenInclude(x => x.Items)
            .Include(r => r.Items).Include(r => r.PickupPartner)
            .FirstOrDefaultAsync(r => r.Id == id && !r.IsDeleted, ct);
        if (ret == null) return false;

        var from = ret.Status;
        var to = request.Status;
        var allowed = from == to
            || (from == ReturnStatus.Requested && to is ReturnStatus.Approved or ReturnStatus.Rejected)
            || (from == ReturnStatus.Approved && to == ReturnStatus.PickedUp)
            || (from == ReturnStatus.PickedUp && to == ReturnStatus.Completed);
        if (!allowed && from != to)
            throw new InvalidOperationException($"A return in '{from}' can't move to '{to}'.");

        if (!string.IsNullOrWhiteSpace(request.AdminNote) || to == from) ret.AdminNote = Clean(request.AdminNote) ?? ret.AdminNote;
        if (to is ReturnStatus.Approved or ReturnStatus.PickedUp)
        {
            if (request.PickupPartnerId.HasValue)
            {
                var partner = await _db.DeliveryPartners.FirstOrDefaultAsync(p => p.Id == request.PickupPartnerId.Value && !p.IsDeleted && p.IsActive, ct)
                    ?? throw new InvalidOperationException("That delivery partner is not available.");
                ret.PickupPartnerId = partner.Id;
            }
            if (request.PickupManName != null) ret.PickupManName = Clean(request.PickupManName);
            if (request.PickupManPhone != null) ret.PickupManPhone = Clean(request.PickupManPhone);
        }

        if (to == ReturnStatus.Completed && from != ReturnStatus.Completed)
        {
            var order = ret.Order;
            await using var tx = await _db.Database.BeginTransactionAsync(ct);
            // Two people completing the same return must not put the items back twice.
            await _db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Orders\" WHERE \"Id\" = {order.Id} FOR UPDATE", ct);
            if (await _db.ReturnRequests.AnyAsync(r => r.Id == id && r.Status == ReturnStatus.Completed, ct)) return true;
            // An order that was refunded as a whole has already given everything back.
            var closed = await _db.Orders.AnyAsync(o => o.Id == order.Id && (o.Status == OrderStatus.Refunded || o.Status == OrderStatus.Cancelled), ct);
            if (!closed)
            {
                foreach (var item in ret.Items.OrderBy(i => i.ProductId).ThenBy(i => i.VariantId))
                    await Stock.AddAsync(_db, item.ProductId, item.VariantId, item.Quantity, new(StockReason.Return, order.OrderNumber), ct);
                var value = ret.Items.Sum(l => order.Items.First(i => i.Id == l.OrderItemId) is { Quantity: > 0 } i ? i.Total * l.Quantity / i.Quantity : 0);
                await Loyalty.ReverseAsync(_db, order, order.SubTotal == 0 ? 0 : decimal.Round(value - order.Discount * value / order.SubTotal, 2), 0, await _settings.GetAsync(ct), ct);
            }
            ret.RefundAmount = ComputeRefund(order, ret);
            ret.CompletedAt = DateTime.UtcNow;
            ret.Status = ReturnStatus.Completed;
            ret.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        else
        {
            ret.Status = to;
            ret.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);
        }
        return true;
    }

    /// <summary>Refund for this return: returned lines at order prices, less their discount share, plus their tax share. Shipping is refunded only when the whole order ends up returned.</summary>
    private static decimal ComputeRefund(Order order, ReturnRequest ret)
    {
        decimal returnedValue = 0;
        foreach (var line in ret.Items)
        {
            var item = order.Items.First(i => i.Id == line.OrderItemId);
            returnedValue += item.Quantity == 0 ? 0 : item.Total * line.Quantity / item.Quantity;
        }
        var share = order.SubTotal == 0 ? 0 : returnedValue / order.SubTotal;
        var refund = returnedValue - order.Discount * share + order.Tax * share;

        var fullyReturned = true;
        foreach (var item in order.Items)
        {
            var back = order.Returns.Where(r => r.Id != ret.Id && r.Status == ReturnStatus.Completed)
                .SelectMany(r => r.Items).Where(i => i.OrderItemId == item.Id).Sum(i => i.Quantity)
                + ret.Items.Where(i => i.OrderItemId == item.Id).Sum(i => i.Quantity);
            if (back < item.Quantity) { fullyReturned = false; break; }
        }
        if (fullyReturned) refund += order.ShippingCost;

        var alreadyRefunded = order.Returns.Where(r => r.Id != ret.Id && r.Status == ReturnStatus.Completed)
            .Sum(r => r.RefundAmount ?? 0);
        return Math.Round(Math.Clamp(refund, 0, Math.Max(order.Total - alreadyRefunded, 0)), 2);
    }

    private static string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();

    /// <summary>Best effort: an email failure must never undo the return itself.</summary>
    private async Task NotifyAsync(ReturnRequest ret, string verb, string message, CancellationToken ct)
    {
        try
        {
            if (string.IsNullOrEmpty(ret.UserId)) return;
            var to = await _db.Users.AsNoTracking().Where(u => u.Id == ret.UserId).Select(u => new { u.Email, u.FirstName }).FirstOrDefaultAsync(ct);
            if (to == null && ret.Order?.GuestEmail is { } guest) to = new { Email = (string?)guest, FirstName = ret.Order.ShippingAddress?.FullName ?? "there" };
            if (string.IsNullOrEmpty(to?.Email) || to.Email.EndsWith("@deleted.invalid")) return;
            var enc = System.Text.Encodings.Web.HtmlEncoder.Default;
            var store = (await _settings.GetAsync(ct)).StoreName;
            var items = string.Join("", ret.Items.Select(i => $"<li>{enc.Encode(i.ProductName)} × {i.Quantity}</li>"));
            var body = $"<p>Hi {enc.Encode(to.FirstName)},</p><p>Your return for order <strong>{enc.Encode(ret.Order?.OrderNumber ?? "")}</strong> {enc.Encode(verb)}.</p>"
                + $"<p>{enc.Encode(message)}</p><ul>{items}</ul>"
                + $"<p>— {enc.Encode(store)}</p>";
            await _email.SendAsync(to.Email, $"Your return for order {ret.Order?.OrderNumber} {verb}", body, ct);
        }
        catch (Exception ex) { _log.LogWarning(ex, "Could not send return email for {ReturnId}.", ret.Id); }
    }
}
