using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class DashboardService : IDashboardService
{
    private readonly AppDbContext _db;

    public DashboardService(AppDbContext db) => _db = db;

    public async Task<object> GetStatsAsync(CancellationToken ct = default)
    {
        var usual = await _db.StoreSettings.Select(s => (int?)s.LowStockThreshold).FirstOrDefaultAsync(ct) ?? 5;
        var totalUsers = await _db.Users.CountAsync(ct);
        var totalProducts = await _db.Products.CountAsync(p => !p.IsDeleted, ct);
        var totalOrders = await _db.Orders.CountAsync(o => !o.IsDeleted, ct);
        var totalRevenue = await _db.Orders.Where(o => !o.IsDeleted && o.Status != Domain.Enums.OrderStatus.Cancelled && o.Status != Domain.Enums.OrderStatus.Refunded && !(o.PaymentMethod == Domain.Enums.PaymentMethod.Online && o.PaymentStatus == Domain.Enums.PaymentStatus.Pending)).SumAsync(o => (decimal?)(o.Total - o.RefundedAmount - (o.Returns.Where(r => r.Status == Domain.Enums.ReturnStatus.Completed).Sum(r => r.RefundAmount) ?? 0)), ct) ?? 0;
        var pendingOrders = await _db.Orders.CountAsync(o => !o.IsDeleted && o.Status == Domain.Enums.OrderStatus.Pending, ct);
        var lowStock = await _db.Products.CountAsync(p => !p.IsDeleted && p.StockQuantity <= (p.LowStockThreshold ?? usual), ct);
        var recentOrders = await _db.Orders.Where(o => !o.IsDeleted).OrderByDescending(o => o.CreatedAt).Take(6)
            .Select(o => new { o.Id, o.OrderNumber, o.Total, o.Status, o.CreatedAt, ItemCount = o.Items.Sum(i => i.Quantity),
                // An in-store sale is saved under the cashier, who isn't the customer.
                Customer = o.PosTransactionId != null ? o.PosCustomerName ?? "In-store sale" : _db.Users.Where(u => u.Id == o.UserId).Select(u => (u.FirstName + " " + u.LastName).Trim()).FirstOrDefault() ?? (o.GuestEmail != null ? o.ShippingAddress!.FullName : null) })
            .ToListAsync(ct);
        var topProducts = await _db.OrderItems
            .Where(i => !i.Order.IsDeleted && i.Order.Status != Domain.Enums.OrderStatus.Cancelled && i.Order.Status != Domain.Enums.OrderStatus.Refunded)
            .GroupBy(i => new { i.ProductId, i.ProductName })
            .Select(g => new { g.Key.ProductId, g.Key.ProductName, Quantity = g.Sum(x => x.Quantity), Revenue = g.Sum(x => x.Total) })
            .OrderByDescending(x => x.Quantity).Take(5).ToListAsync(ct);
        // Daily revenue/orders for the last 30 days, plus the 30 days before for a trend comparison.
        var today = DateTime.UtcNow.Date;
        var from = today.AddDays(-59);
        var counted = _db.Orders.Where(o => !o.IsDeleted && o.Status != Domain.Enums.OrderStatus.Cancelled && o.Status != Domain.Enums.OrderStatus.Refunded && !(o.PaymentMethod == Domain.Enums.PaymentMethod.Online && o.PaymentStatus == Domain.Enums.PaymentStatus.Pending));
        var daily = await counted.Where(o => o.CreatedAt >= from)
            .Select(o => new { Day = o.CreatedAt.Date, Net = o.Total - o.RefundedAmount - (o.Returns.Where(r => r.Status == Domain.Enums.ReturnStatus.Completed).Sum(r => r.RefundAmount) ?? 0) })
            .GroupBy(o => o.Day).Select(g => new { Day = g.Key, Revenue = g.Sum(o => o.Net), Orders = g.Count() }).ToListAsync(ct);
        var salesSeries = Enumerable.Range(0, 30).Select(i => today.AddDays(i - 29)).Select(d => new
        {
            date = d,
            revenue = daily.Where(x => x.Day == d).Sum(x => x.Revenue),
            orders = daily.Where(x => x.Day == d).Sum(x => x.Orders)
        }).ToList();
        var previousStart = today.AddDays(-59); var previousEnd = today.AddDays(-29);
        var previousRevenue = daily.Where(x => x.Day >= previousStart && x.Day < previousEnd).Sum(x => x.Revenue);
        var previousOrders = daily.Where(x => x.Day >= previousStart && x.Day < previousEnd).Sum(x => x.Orders);
        var newCustomers = await _db.Users.CountAsync(u => u.CreatedAt >= today.AddDays(-29), ct);
        var statusBreakdown = await _db.Orders.Where(o => !o.IsDeleted).GroupBy(o => o.Status)
            .Select(g => new { status = g.Key, count = g.Count() }).ToListAsync(ct);
        var lowStockProducts = await _db.Products.Where(p => !p.IsDeleted && p.StockQuantity <= (p.LowStockThreshold ?? usual)).OrderBy(p => p.StockQuantity).Take(6)
            .Select(p => new { p.Id, p.Name, p.SKU, p.StockQuantity, ImageUrl = p.Images.OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).Select(i => i.Url).FirstOrDefault() })
            .ToListAsync(ct);
        return new
        {
            salesSeries,
            revenue30 = salesSeries.Sum(x => x.revenue),
            orders30 = salesSeries.Sum(x => x.orders),
            previousRevenue30 = previousRevenue,
            previousOrders30 = previousOrders,
            newCustomers30 = newCustomers,
            statusBreakdown,
            lowStockProducts,
            totalUsers,
            totalProducts,
            totalOrders,
            totalRevenue,
            pendingOrders,
            lowStock,
            recentOrders,
            topProducts
        };
    }
}
