using ECommerce.Application.DTOs.Insights;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class ProductInsightsService : IProductInsightsService
{
    /// <summary>Pages check in every 25 seconds, but browsers slow hidden tabs down to once a minute.</summary>
    public static readonly TimeSpan LiveFor = TimeSpan.FromSeconds(90);
    /// <summary>Coming back within this time continues the same visit, so a reload is not counted twice.</summary>
    public static readonly TimeSpan VisitGap = TimeSpan.FromMinutes(30);
    public const int RetentionDays = 90;
    private const int Top = 5;

    private readonly AppDbContext _db;
    public ProductInsightsService(AppDbContext db) => _db = db;

    public async Task<int?> CheckInAsync(Guid productId, Guid visitorId, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var since = now - VisitGap;
        var updated = await _db.ProductViews
            .Where(v => v.ProductId == productId && v.VisitorId == visitorId && v.LastSeenAt >= since)
            .ExecuteUpdateAsync(s => s.SetProperty(v => v.LastSeenAt, now).SetProperty(v => v.LiveUntil, now + LiveFor), ct);
        if (updated == 0)
        {
            if (!await IsOnSaleAsync(productId, ct)) return null;
            _db.ProductViews.Add(new ProductView { ProductId = productId, VisitorId = visitorId, StartedAt = now, LastSeenAt = now, LiveUntil = now + LiveFor });
            await _db.SaveChangesAsync(ct);
        }
        return await ViewersAsync(productId, ct);
    }

    public Task LeaveAsync(Guid productId, Guid visitorId, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        return _db.ProductViews.Where(v => v.ProductId == productId && v.VisitorId == visitorId && v.LiveUntil > now)
            .ExecuteUpdateAsync(s => s.SetProperty(v => v.LiveUntil, now), ct);
    }

    /// <summary>People, not tabs: one visitor with the page open twice counts once.</summary>
    public Task<int> ViewersAsync(Guid productId, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        return _db.ProductViews.Where(v => v.ProductId == productId && v.LiveUntil > now).Select(v => v.VisitorId).Distinct().CountAsync(ct);
    }

    public async Task<bool> RecordCartAddAsync(Guid productId, int quantity, CancellationToken ct = default)
    {
        if (!await IsOnSaleAsync(productId, ct)) return false;
        _db.ProductCartAdds.Add(new ProductCartAdd { ProductId = productId, Quantity = Math.Clamp(quantity, 1, 99), CreatedAt = DateTime.UtcNow });
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<StoreInsightsDto> GetStoreAsync(int days, CancellationToken ct = default)
    {
        days = Math.Clamp(days, 1, RetentionDays);
        var now = DateTime.UtcNow;
        var from = now.AddDays(-days);
        var hourAgo = now.AddHours(-1);
        var views = _db.ProductViews.Where(v => v.StartedAt >= from && !v.Product.IsDeleted);
        var adds = _db.ProductCartAdds.Where(a => a.CreatedAt >= from && !a.Product.IsDeleted);
        var sold = SoldSince(from).Where(i => !i.Product.IsDeleted);

        var popular = await _db.ProductViews.Where(v => !v.Product.IsDeleted && (v.LiveUntil > now || v.StartedAt >= hourAgo)).GroupBy(v => v.ProductId)
            .Select(g => new Rank(g.Key, g.Where(v => v.LiveUntil > now).Select(v => v.VisitorId).Distinct().Count(), g.Count(v => v.StartedAt >= hourAgo)))
            .ToListAsync(ct);
        var noticed = await views.GroupBy(v => v.ProductId)
            .Select(g => new { g.Key, Value = g.Count(), Detail = g.Select(v => v.VisitorId).Distinct().Count() })
            .OrderByDescending(x => x.Value).ThenByDescending(x => x.Detail).ThenBy(x => x.Key).Take(Top).ToListAsync(ct);
        var added = await adds.GroupBy(a => a.ProductId)
            .Select(g => new { g.Key, Value = g.Count(), Detail = g.Sum(a => a.Quantity) })
            .OrderByDescending(x => x.Value).ThenByDescending(x => x.Detail).ThenBy(x => x.Key).Take(Top).ToListAsync(ct);
        var ordered = await sold.GroupBy(i => i.ProductId)
            .Select(g => new { g.Key, Value = g.Sum(i => i.Quantity), Detail = g.Select(i => i.OrderId).Distinct().Count() })
            .OrderByDescending(x => x.Value).ThenByDescending(x => x.Detail).ThenBy(x => x.Key).Take(Top).ToListAsync(ct);

        var lists = new[]
        {
            popular.OrderByDescending(x => x.Value).ThenByDescending(x => x.Detail).ThenBy(x => x.Id).Take(Top).ToList(),
            noticed.Select(x => new Rank(x.Key, x.Value, x.Detail)).ToList(),
            added.Select(x => new Rank(x.Key, x.Value, x.Detail)).ToList(),
            ordered.Select(x => new Rank(x.Key, x.Value, x.Detail)).ToList()
        };
        var ids = lists.SelectMany(l => l).Select(r => r.Id).Distinct().ToList();
        var products = await _db.Products.Where(p => ids.Contains(p.Id))
            .Select(p => new { p.Id, p.Name, p.Slug, p.StockQuantity, Image = p.Images.OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).Select(i => i.Url).FirstOrDefault() })
            .ToDictionaryAsync(p => p.Id, ct);
        List<RankedProductDto> Named(List<Rank> ranks) => ranks.Where(r => products.ContainsKey(r.Id))
            .Select(r => { var p = products[r.Id]; return new RankedProductDto(p.Id, p.Name, p.Slug, p.Image, p.StockQuantity, r.Value, r.Detail); }).ToList();

        return new StoreInsightsDto
        {
            Days = days,
            ViewersNow = await _db.ProductViews.Where(v => v.LiveUntil > now && !v.Product.IsDeleted).Select(v => v.VisitorId).Distinct().CountAsync(ct),
            Visits = await views.CountAsync(ct),
            CartAdds = await adds.CountAsync(ct),
            UnitsOrdered = await sold.SumAsync(i => (int?)i.Quantity, ct) ?? 0,
            PopularNow = Named(lists[0]), MostNoticed = Named(lists[1]), MostAdded = Named(lists[2]), MostOrdered = Named(lists[3])
        };
    }

    public async Task<ProductInsightsDto?> GetProductAsync(Guid productId, CancellationToken ct = default)
    {
        if (!await _db.Products.AnyAsync(p => p.Id == productId && !p.IsDeleted, ct)) return null;
        var now = DateTime.UtcNow;
        var day = now.AddDays(-1); var week = now.AddDays(-7); var month = now.AddDays(-30);
        var firstDay = now.Date.AddDays(-29);
        var views = _db.ProductViews.Where(v => v.ProductId == productId && v.StartedAt >= month);
        var sold = SoldSince(month).Where(i => i.ProductId == productId);
        var daily = await _db.ProductViews.Where(v => v.ProductId == productId && v.StartedAt >= firstDay)
            .GroupBy(v => v.StartedAt.Date).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        return new ProductInsightsDto
        {
            ViewersNow = await ViewersAsync(productId, ct),
            Visits24h = await views.CountAsync(v => v.StartedAt >= day, ct),
            Visits7d = await views.CountAsync(v => v.StartedAt >= week, ct),
            Visits30d = await views.CountAsync(ct),
            Visitors30d = await views.Select(v => v.VisitorId).Distinct().CountAsync(ct),
            CartAdds30d = await _db.ProductCartAdds.CountAsync(a => a.ProductId == productId && a.CreatedAt >= month, ct),
            Orders30d = await sold.Select(i => i.OrderId).Distinct().CountAsync(ct),
            UnitsOrdered30d = await sold.SumAsync(i => (int?)i.Quantity, ct) ?? 0,
            WishlistSaves = await _db.WishlistItems.CountAsync(w => w.ProductId == productId && !w.IsDeleted, ct),
            Daily = Enumerable.Range(0, 30).Select(i => firstDay.AddDays(i)).Select(d => new DailyVisitsDto(d, daily.GetValueOrDefault(d))).ToList()
        };
    }

    public async Task<int> DeleteOldAsync(CancellationToken ct = default)
    {
        var before = DateTime.UtcNow.AddDays(-RetentionDays);
        return await _db.ProductViews.Where(v => v.LastSeenAt < before).ExecuteDeleteAsync(ct)
            + await _db.ProductCartAdds.Where(a => a.CreatedAt < before).ExecuteDeleteAsync(ct);
    }

    private sealed record Rank(Guid Id, int Value, int Detail);

    private IQueryable<OrderItem> SoldSince(DateTime from) => _db.OrderItems.Where(i => !i.Order.IsDeleted && i.Order.CreatedAt >= from
        && i.Order.Status != OrderStatus.Cancelled && i.Order.Status != OrderStatus.Refunded);

    private Task<bool> IsOnSaleAsync(Guid productId, CancellationToken ct) => _db.Products.AnyAsync(p => p.Id == productId && p.IsActive && !p.IsDeleted, ct);
}
