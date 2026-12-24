using System.ComponentModel.DataAnnotations;
using System.Text.Encodings.Web;
using ECommerce.Application.Common;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public sealed record MovementDto(Guid Id, DateTime At, Guid ProductId, string Product, string? Option, int Change, int Balance, StockReason Reason, string? Reference, string? Note, string? By);
public sealed record LowStockDto(Guid ProductId, Guid? VariantId, string Name, string Sku, int Stock, int Threshold, int OnOrder, int Sold30, decimal? Cost = null);
public sealed record AdjustStockRequest(Guid ProductId, Guid? VariantId, [Range(-1_000_000, 1_000_000)] int Change, StockReason Reason, [MaxLength(300)] string? Note);
public sealed record SupplierDto(Guid Id, [Required, StringLength(120)] string Name, [StringLength(120)] string? ContactName, [StringLength(40)] string? Phone, [EmailAddress, StringLength(256)] string? Email, [StringLength(1000)] string? Notes);
public sealed record PurchaseLineDto(Guid Id, Guid ProductId, Guid? VariantId, string Name, int Quantity, int Received, decimal UnitCost);
public sealed record PurchaseOrderDto(Guid Id, string Number, Guid SupplierId, string Supplier, PurchaseOrderStatus Status, DateTime? ExpectedAt, string? Note, DateTime CreatedAt, decimal Total, IReadOnlyList<PurchaseLineDto> Items);
public sealed record PurchaseLineRequest(Guid ProductId, Guid? VariantId, [Range(1, 1_000_000)] int Quantity, [Range(typeof(decimal), "0", "999999999")] decimal UnitCost);
public sealed record PurchaseOrderRequest(Guid SupplierId, DateTime? ExpectedAt, [StringLength(1000)] string? Note, [Required, MinLength(1), MaxLength(200)] List<PurchaseLineRequest> Items);
public sealed record ReceiveLine(Guid ItemId, [Range(0, 1_000_000)] int Quantity);
/// <param name="UpdateCost">Use the price paid now as the cost of the product from here on.</param>
public sealed record ReceiveRequest([Required, MinLength(1)] List<ReceiveLine> Lines, bool UpdateCost = true);

/// <summary>Stock history, corrections, suppliers and orders to them, and low-stock warnings.</summary>
public sealed class InventoryService(AppDbContext db, IStoreSettingsService settings, IEmailSender email, SiteLinks links, ILogger<InventoryService> log)
{
    public async Task<PagedResult<MovementDto>> GetMovementsAsync(int page, int pageSize, Guid? productId, StockReason? reason, CancellationToken ct)
    {
        var q = db.StockMovements.AsNoTracking().Where(m => (productId == null || m.ProductId == productId) && (reason == null || m.Reason == reason));
        var total = await q.CountAsync(ct);
        var rows = await q.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id).Skip((page - 1) * pageSize).Take(pageSize)
            .Select(m => new { m, m.Product.Name, O1 = m.Variant!.Option1, O2 = m.Variant.Option2, By = db.Users.Where(u => u.Id == m.UserId).Select(u => (u.FirstName + " " + u.LastName).Trim()).FirstOrDefault() }).ToListAsync(ct);
        return new() { Items = rows.Select(r => new MovementDto(r.m.Id, r.m.CreatedAt, r.m.ProductId, r.Name, r.O1 == null ? null : string.IsNullOrEmpty(r.O2) ? r.O1 : $"{r.O1} / {r.O2}", r.m.Change, r.m.Balance, r.m.Reason, r.m.Reference, r.m.Note, r.By)).ToList(), Page = page, PageSize = pageSize, TotalCount = total };
    }

    public async Task AdjustAsync(AdjustStockRequest r, string userId, CancellationToken ct)
    {
        if (r.Reason is not (StockReason.Correction or StockReason.Damaged or StockReason.Lost)) throw new InvalidOperationException("Choose a reason: correction, damaged or lost.");
        if (r.Change == 0) throw new InvalidOperationException("Enter how many to add or remove.");
        if (r.Change > 0 && r.Reason != StockReason.Correction) throw new InvalidOperationException("Damaged or lost items are removed from stock, so use a negative number.");
        if (r.VariantId == null ? !await db.Products.AnyAsync(p => p.Id == r.ProductId && !p.IsDeleted && !p.Variants.Any(v => !v.IsDeleted), ct) : !await db.ProductVariants.AnyAsync(v => v.Id == r.VariantId && v.ProductId == r.ProductId && !v.IsDeleted, ct))
            throw new InvalidOperationException("Choose the product, and its option if it has any.");
        await InTransactionAsync(() => Stock.ChangeAsync(db, r.ProductId, r.VariantId, r.Change, new(r.Reason, UserId: userId, Note: string.IsNullOrWhiteSpace(r.Note) ? null : r.Note.Trim()), ct), ct);
    }

    /// <summary>Everything at or below its own warning level, sold out first.</summary>
    public async Task<IReadOnlyList<LowStockDto>> GetLowAsync(CancellationToken ct)
    {
        var usual = (await settings.GetAsync(ct)).LowStockThreshold; var month = DateTime.UtcNow.AddDays(-30);
        var plain = await db.Products.AsNoTracking().Where(p => !p.IsDeleted && p.IsActive && !p.Variants.Any(v => !v.IsDeleted) && p.StockQuantity <= (p.LowStockThreshold ?? usual))
            .Select(p => new LowStockDto(p.Id, null, p.Name, p.SKU, p.StockQuantity, p.LowStockThreshold ?? usual, 0, 0, p.CostPrice)).ToListAsync(ct);
        var options = await db.ProductVariants.AsNoTracking().Where(v => !v.IsDeleted && !v.Product.IsDeleted && v.Product.IsActive && v.StockQuantity <= (v.Product.LowStockThreshold ?? usual))
            .Select(v => new LowStockDto(v.ProductId, v.Id, v.Product.Name + " (" + v.Option1 + (v.Option2 == "" ? "" : " / " + v.Option2) + ")", v.SKU, v.StockQuantity, v.Product.LowStockThreshold ?? usual, 0, 0, v.CostPrice ?? v.Product.CostPrice)).ToListAsync(ct);
        var all = plain.Concat(options).OrderBy(x => x.Stock).ThenBy(x => x.Name).Take(300).ToList();
        var ids = all.Select(x => x.ProductId).Distinct().ToList();
        var coming = (await db.PurchaseOrderItems.AsNoTracking().Where(i => ids.Contains(i.ProductId) && (i.PurchaseOrder.Status == PurchaseOrderStatus.Ordered || i.PurchaseOrder.Status == PurchaseOrderStatus.PartlyReceived))
            .GroupBy(i => new { i.ProductId, i.VariantId }).Select(g => new { g.Key.ProductId, g.Key.VariantId, N = g.Sum(i => i.Quantity - i.Received) }).ToListAsync(ct)).ToDictionary(x => (x.ProductId, x.VariantId), x => x.N);
        var sold = (await db.OrderItems.AsNoTracking().Where(i => ids.Contains(i.ProductId) && i.Order.CreatedAt >= month && !i.Order.IsDeleted && i.Order.Status != OrderStatus.Cancelled && i.Order.Status != OrderStatus.Refunded)
            .GroupBy(i => new { i.ProductId, i.VariantId }).Select(g => new { g.Key.ProductId, g.Key.VariantId, N = g.Sum(i => i.Quantity) }).ToListAsync(ct)).ToDictionary(x => (x.ProductId, x.VariantId), x => x.N);
        return all.Select(x => x with { OnOrder = Math.Max(0, coming.GetValueOrDefault((x.ProductId, x.VariantId))), Sold30 = sold.GetValueOrDefault((x.ProductId, x.VariantId)) }).ToList();
    }

    // Suppliers
    public async Task<IReadOnlyList<SupplierDto>> GetSuppliersAsync(CancellationToken ct) => await db.Suppliers.AsNoTracking().Where(s => !s.IsDeleted).OrderBy(s => s.Name).Select(s => new SupplierDto(s.Id, s.Name, s.ContactName, s.Phone, s.Email, s.Notes)).ToListAsync(ct);
    public async Task<SupplierDto?> SaveSupplierAsync(Guid? id, SupplierDto r, CancellationToken ct)
    {
        var s = id == null ? new Supplier() : await db.Suppliers.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct);
        if (s == null) return null;
        if (id == null) db.Suppliers.Add(s);
        s.Name = r.Name.Trim(); s.ContactName = Clean(r.ContactName); s.Phone = Clean(r.Phone); s.Email = Clean(r.Email); s.Notes = Clean(r.Notes); s.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return new(s.Id, s.Name, s.ContactName, s.Phone, s.Email, s.Notes);
    }
    public async Task<bool> DeleteSupplierAsync(Guid id, CancellationToken ct)
    {
        if (await db.PurchaseOrders.AnyAsync(p => p.SupplierId == id && (p.Status == PurchaseOrderStatus.Ordered || p.Status == PurchaseOrderStatus.PartlyReceived), ct)) throw new InvalidOperationException("Something is still on order from this supplier.");
        return await db.Suppliers.Where(s => s.Id == id && !s.IsDeleted).ExecuteUpdateAsync(x => x.SetProperty(s => s.IsDeleted, true), ct) == 1;
    }

    // Purchase orders
    private static PurchaseOrderDto Map(PurchaseOrder p) => new(p.Id, p.Number, p.SupplierId, p.Supplier.Name, p.Status, p.ExpectedAt, p.Note, p.CreatedAt, p.Items.Sum(i => i.Quantity * i.UnitCost),
        p.Items.OrderBy(i => i.Name).Select(i => new PurchaseLineDto(i.Id, i.ProductId, i.VariantId, i.Name, i.Quantity, i.Received, i.UnitCost)).ToList());
    public async Task<PagedResult<PurchaseOrderDto>> GetPurchasesAsync(int page, int pageSize, PurchaseOrderStatus? status, CancellationToken ct)
    {
        var q = db.PurchaseOrders.AsNoTracking().Where(p => !p.IsDeleted && (status == null || p.Status == status));
        var total = await q.CountAsync(ct);
        var rows = await q.Include(p => p.Supplier).Include(p => p.Items).OrderByDescending(p => p.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).AsSplitQuery().ToListAsync(ct);
        return new() { Items = rows.Select(Map).ToList(), Page = page, PageSize = pageSize, TotalCount = total };
    }
    public async Task<PurchaseOrderDto?> GetPurchaseAsync(Guid id, CancellationToken ct) => await db.PurchaseOrders.AsNoTracking().Include(p => p.Supplier).Include(p => p.Items).FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct) is { } p ? Map(p) : null;

    public async Task<PurchaseOrderDto?> SavePurchaseAsync(Guid? id, PurchaseOrderRequest r, string userId, CancellationToken ct)
    {
        if (!await db.Suppliers.AnyAsync(s => s.Id == r.SupplierId && !s.IsDeleted, ct)) throw new InvalidOperationException("Choose a supplier.");
        if (r.Items.GroupBy(i => (i.ProductId, i.VariantId)).Any(g => g.Count() > 1)) throw new InvalidOperationException("A product is on the list twice.");
        var ids = r.Items.Select(i => i.ProductId).ToList();
        var products = await db.Products.AsNoTracking().Include(p => p.Variants.Where(v => !v.IsDeleted)).Where(p => ids.Contains(p.Id) && !p.IsDeleted).ToDictionaryAsync(p => p.Id, ct);
        PurchaseOrder? po;
        if (id == null)
        {
            po = new PurchaseOrder { Number = $"PO-{DateTime.UtcNow:yyMMdd}-{Guid.NewGuid().ToString("N")[..5].ToUpperInvariant()}", CreatedByUserId = userId };
            db.PurchaseOrders.Add(po);
        }
        else
        {
            po = await db.PurchaseOrders.Include(p => p.Items).FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct);
            if (po == null) return null;
            if (po.Status != PurchaseOrderStatus.Draft) throw new InvalidOperationException("Only a draft can be changed.");
            db.PurchaseOrderItems.RemoveRange(po.Items);
        }
        po.SupplierId = r.SupplierId; po.ExpectedAt = r.ExpectedAt is { } d ? DateTime.SpecifyKind(d, DateTimeKind.Utc) : null; po.Note = Clean(r.Note); po.UpdatedAt = DateTime.UtcNow;
        foreach (var i in r.Items)
        {
            var p = products.GetValueOrDefault(i.ProductId) ?? throw new InvalidOperationException("A product on the list no longer exists.");
            var v = i.VariantId is { } vid ? p.Variants.FirstOrDefault(x => x.Id == vid) ?? throw new InvalidOperationException($"An option of {p.Name} no longer exists.") : null;
            if (v == null && p.Variants.Count > 0) throw new InvalidOperationException($"Choose an option of {p.Name}.");
            db.PurchaseOrderItems.Add(new PurchaseOrderItem { PurchaseOrderId = po.Id, ProductId = p.Id, VariantId = v?.Id, Name = v == null ? p.Name : $"{p.Name} ({v.Name})", Quantity = i.Quantity, UnitCost = decimal.Round(i.UnitCost, 2) });
        }
        await db.SaveChangesAsync(ct);
        return await GetPurchaseAsync(po.Id, ct);
    }

    public async Task<PurchaseOrderDto?> SetPurchaseStatusAsync(Guid id, PurchaseOrderStatus status, CancellationToken ct)
    {
        // A partly received order can be closed too; what arrived stays in stock.
        PurchaseOrderStatus[] from = status switch { PurchaseOrderStatus.Ordered => [PurchaseOrderStatus.Draft], PurchaseOrderStatus.Cancelled => [PurchaseOrderStatus.Draft, PurchaseOrderStatus.Ordered, PurchaseOrderStatus.PartlyReceived], _ => throw new InvalidOperationException("That isn’t possible.") };
        if (await db.PurchaseOrders.Where(p => p.Id == id && !p.IsDeleted && from.Contains(p.Status)).ExecuteUpdateAsync(x => x.SetProperty(p => p.Status, status).SetProperty(p => p.UpdatedAt, DateTime.UtcNow), ct) == 0 && await db.PurchaseOrders.AnyAsync(p => p.Id == id, ct))
            throw new InvalidOperationException("This order has already moved on. Refresh to see it.");
        return await GetPurchaseAsync(id, ct);
    }

    public async Task<PurchaseOrderDto?> ReceiveAsync(Guid id, ReceiveRequest r, string userId, CancellationToken ct)
    {
        await InTransactionAsync(async () =>
        {
            // One delivery booked by two people must count once.
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"PurchaseOrders\" WHERE \"Id\" = {id} FOR UPDATE", ct);
            var po = await db.PurchaseOrders.Include(p => p.Items).FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct) ?? throw new InvalidOperationException("Order not found.");
            if (po.Status is not (PurchaseOrderStatus.Ordered or PurchaseOrderStatus.PartlyReceived)) throw new InvalidOperationException("This order isn’t waiting for a delivery.");
            var came = r.Lines.Where(l => l.Quantity > 0).GroupBy(l => l.ItemId).Select(g => (Item: po.Items.FirstOrDefault(i => i.Id == g.Key) ?? throw new InvalidOperationException("That line isn’t on this order."), N: g.Sum(l => l.Quantity))).ToList();
            if (came.Count == 0) throw new InvalidOperationException("Enter how many arrived.");
            foreach (var (item, n) in came.OrderBy(x => x.Item.ProductId).ThenBy(x => x.Item.VariantId))
            {
                if (n > item.Quantity - item.Received) throw new InvalidOperationException($"Only {item.Quantity - item.Received} of {item.Name} are still expected.");
                var before = db.StockMovements.Local.Count;
                await Stock.AddAsync(db, item.ProductId, item.VariantId, n, new(StockReason.Delivery, po.Number, userId), ct);
                if (db.StockMovements.Local.Count == before) throw new InvalidOperationException($"{item.Name} can’t be received, because its options changed. Correct the product or the order first.");
                item.Received += n;
                if (!r.UpdateCost || item.UnitCost == 0) continue; // no price was entered, which doesn't mean it was free
                if (item.VariantId is { } v) await db.ProductVariants.Where(x => x.Id == v).ExecuteUpdateAsync(x => x.SetProperty(y => y.CostPrice, item.UnitCost), ct);
                else await db.Products.Where(x => x.Id == item.ProductId).ExecuteUpdateAsync(x => x.SetProperty(y => y.CostPrice, item.UnitCost), ct);
            }
            po.Status = po.Items.All(i => i.Received >= i.Quantity) ? PurchaseOrderStatus.Received : PurchaseOrderStatus.PartlyReceived; po.UpdatedAt = DateTime.UtcNow;
        }, ct);
        return await GetPurchaseAsync(id, ct);
    }

    /// <summary>Emails staff once about each product that has run low. It can warn again after the stock has been filled up.</summary>
    public async Task<int> WarnAsync(CancellationToken ct)
    {
        var usual = (await settings.GetAsync(ct)).LowStockThreshold; var now = DateTime.UtcNow;
        await db.Products.Where(p => p.LowStockNotifiedAt != null && p.StockQuantity > (p.LowStockThreshold ?? usual) && !p.Variants.Any(v => !v.IsDeleted)).ExecuteUpdateAsync(x => x.SetProperty(p => p.LowStockNotifiedAt, (DateTime?)null), ct);
        await db.ProductVariants.Where(v => v.LowStockNotifiedAt != null && v.StockQuantity > (v.Product.LowStockThreshold ?? usual)).ExecuteUpdateAsync(x => x.SetProperty(v => v.LowStockNotifiedAt, (DateTime?)null), ct);
        var fresh = new List<LowStockDto>();
        foreach (var x in await GetLowAsync(ct))
            // Marked before sending, so two servers never both send it.
            if ((x.VariantId is { } v ? await db.ProductVariants.Where(y => y.Id == v && y.LowStockNotifiedAt == null).ExecuteUpdateAsync(s => s.SetProperty(y => y.LowStockNotifiedAt, now), ct)
                    : await db.Products.Where(y => y.Id == x.ProductId && y.LowStockNotifiedAt == null).ExecuteUpdateAsync(s => s.SetProperty(y => y.LowStockNotifiedAt, now), ct)) == 1) fresh.Add(x);
        if (fresh.Count == 0) return 0;
        var enc = HtmlEncoder.Default;
        var rows = string.Concat(fresh.Take(50).Select(x => $"<li>{enc.Encode(x.Name)}: {(x.Stock == 0 ? "<strong>sold out</strong>" : $"{x.Stock} left")}{(x.OnOrder > 0 ? $", {x.OnOrder} on order" : "")}</li>"));
        var body = $"<p>These products are running low:</p><ul>{rows}</ul>{(fresh.Count > 50 ? $"<p>And {fresh.Count - 50} more.</p>" : "")}<p><a href=\"{enc.Encode(links.To("/admin/stock"))}\">Open stock</a></p>";
        foreach (var to in await StaffEmails.WithAsync(db, StaffPermissions.Products, ct)) await email.TrySendAsync(log, to, $"{fresh.Count} {(fresh.Count == 1 ? "product is" : "products are")} running low", body, ct);
        return fresh.Count;
    }

    private Task InTransactionAsync(Func<Task> work, CancellationToken ct) => db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
    {
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await work();
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    });
    private static string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
}

public static class StaffEmails
{
    /// <summary>Addresses of active staff with a permission. An empty permission means administrators only.</summary>
    public static async Task<List<string>> WithAsync(AppDbContext db, string? permission, CancellationToken ct)
    {
        var staff = await (from ur in db.UserRoles join r in db.Roles on ur.RoleId equals r.Id join u in db.Users on ur.UserId equals u.Id
                           where u.IsActive && u.EmailConfirmed && u.Email != null && (r.Name == "Admin" || r.Name == "Employee") select new { u.Email, Role = r.Name!, u.Permissions }).ToListAsync(ct);
        return staff.Where(s => s.Role == "Admin" || (permission != null && StaffPermissions.Of([s.Role], s.Permissions).Contains(permission))).Select(s => s.Email!).Distinct().ToList();
    }
}
