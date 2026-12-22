using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Products;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class ProductService : IProductService
{
    private readonly IProductRepository _repo;
    private readonly ICategoryRepository _categories;
    private readonly IBrandRepository _brands;
    private readonly IUnitOfWork _uow;
    private readonly AppDbContext _db;
    private readonly ICategoryService _categoryTree;

    public ProductService(IProductRepository repo, ICategoryRepository categories, IBrandRepository brands, IUnitOfWork uow, AppDbContext db, ICategoryService categoryTree)
    { _repo = repo; _categories = categories; _brands = brands; _uow = uow; _db = db; _categoryTree = categoryTree; }

    private static ProductDto Map(Product p) => new()
    {
        Id = p.Id,
        Name = p.Name,
        Slug = p.Slug,
        Description = p.Description,
        SKU = p.SKU,
        Barcode = p.Barcode,
        Price = p.Price,
        DiscountPrice = p.DiscountPrice,
        StockQuantity = p.StockQuantity,
        CategoryId = p.CategoryId,
        CategoryName = p.Category?.Name,
        BrandId = p.BrandId,
        BrandName = p.Brand?.Name,
        IsActive = p.IsActive,
        IsFeatured = p.IsFeatured,
        AverageRating = p.AverageRating,
        ReviewCount = p.ReviewCount,
        Images = p.Images.Select(i => new ProductImageDto { Id = i.Id, Url = i.Url, IsPrimary = i.IsPrimary, SortOrder = i.SortOrder }).ToList(),
        PrimaryImageUrl = p.Images.FirstOrDefault(i => i.IsPrimary)?.Url ?? p.Images.FirstOrDefault()?.Url,
        CreatedAt = p.CreatedAt
    };

    public async Task<PagedResult<ProductDto>> GetAllAsync(int page, int pageSize, string? search, Guid? categoryId, Guid? brandId, decimal? minPrice, decimal? maxPrice, bool? featured, string? sort, bool includeInactive = false, bool? active = null, string? stock = null, CancellationToken ct = default)
    {
        var (items, total) = await _repo.SearchAsync(search, categoryId, brandId, minPrice, maxPrice, featured, page, pageSize, sort, includeInactive, active, stock, ct);
        return new PagedResult<ProductDto> { Items = items.Select(Map).ToList(), Page = page, PageSize = pageSize, TotalCount = total };
    }

    public Task<ProductDto?> GetByIdAsync(Guid id, bool includeInactive = false, CancellationToken ct = default)
        => GetOneAsync(p => p.Id == id, includeInactive, ct);

    /// <summary>Also finds a product by a name it had before; the result then carries the current slug, so the page can redirect.</summary>
    public async Task<ProductDto?> GetBySlugAsync(string slug, bool includeInactive = false, CancellationToken ct = default)
    {
        var normalized = (slug ?? string.Empty).Trim().ToLowerInvariant();
        var current = await GetOneAsync(p => p.Slug == normalized, includeInactive, ct);
        if (current != null) return current;
        var renamed = await _db.ProductOldSlugs.AsNoTracking().Where(s => s.Slug == normalized).Select(s => (Guid?)s.ProductId).FirstOrDefaultAsync(ct);
        return renamed is { } id ? await GetOneAsync(p => p.Id == id, includeInactive, ct) : null;
    }

    private async Task<ProductDto?> GetOneAsync(System.Linq.Expressions.Expression<Func<Product, bool>> match, bool includeInactive, CancellationToken ct)
    {
        var p = await _repo.Query().Include(p => p.Category).Include(p => p.Brand).Include(p => p.Images)
            .Where(match).FirstOrDefaultAsync(p => includeInactive || p.IsActive, ct);
        if (p == null) return null;
        var dto = Map(p);
        dto.CategoryPath = (await _categoryTree.GetByIdAsync(p.CategoryId, ct))?.Path ?? new();
        return dto;
    }

    public async Task<HomeProductsDto> GetHomeAsync(CancellationToken ct = default)
    {
        const int take = 10;
        var since = DateTime.UtcNow.AddDays(-30);
        var live = _db.Products.AsNoTracking().Where(p => p.IsActive && !p.IsDeleted && p.StockQuantity > 0);

        var featured = await live.Where(p => p.IsFeatured)
            .OrderByDescending(p => p.AverageRating).ThenByDescending(p => p.CreatedAt).ThenBy(p => p.Id)
            .Select(p => new { p.Id, p.CategoryId }).ToListAsync(ct);
        // The first of each category, then the second of each, and so on, so one category can't fill the list.
        static List<Guid> Mix(IEnumerable<(Guid Id, Guid Category)> ranked) => ranked.GroupBy(p => p.Category).SelectMany(g => g.Select((p, rank) => (p.Id, rank)))
            .OrderBy(x => x.rank).Select(x => x.Id).Take(take).ToList();
        var picks = Mix(featured.Select(p => (p.Id, p.CategoryId)));

        var sale = await live.Where(p => p.DiscountPrice != null && p.DiscountPrice < p.Price && p.Price > 0)
            .OrderByDescending(p => (p.Price - p.DiscountPrice!.Value) / p.Price).ThenBy(p => p.Id).Select(p => p.Id).Take(take).ToListAsync(ct);
        var recent = await live.OrderByDescending(p => p.CreatedAt).ThenBy(p => p.Id).Select(p => new { p.Id, p.CategoryId }).Take(60).ToListAsync(ct);
        var newest = Mix(recent.Select(p => (p.Id, p.CategoryId)));

        // An order says more about popularity than a bag add, and a bag add more than a visit.
        var score = new Dictionary<Guid, int>();
        void Count(IEnumerable<KeyValuePair<Guid, int>> rows, int weight) { foreach (var (id, n) in rows) score[id] = score.GetValueOrDefault(id) + n * weight; }
        Count(await _db.ProductViews.Where(v => v.StartedAt >= since).GroupBy(v => v.ProductId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct), 1);
        Count(await _db.ProductCartAdds.Where(a => a.CreatedAt >= since).GroupBy(a => a.ProductId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct), 3);
        Count(await _db.OrderItems.Where(i => !i.Order.IsDeleted && i.Order.CreatedAt >= since && i.Order.Status != OrderStatus.Cancelled && i.Order.Status != OrderStatus.Refunded)
            .GroupBy(i => i.ProductId).Select(g => new { g.Key, N = g.Select(i => i.OrderId).Distinct().Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct), 8);
        var scored = score.Keys.ToList();
        var popular = (await live.Where(p => scored.Contains(p.Id)).Select(p => p.Id).ToListAsync(ct))
            .OrderByDescending(id => score[id]).ThenBy(id => id).Take(take).ToList();

        var ids = picks.Concat(sale).Concat(newest).Concat(popular).Distinct().ToList();
        var products = (await _db.Products.AsNoTracking().Include(p => p.Category).Include(p => p.Brand).Include(p => p.Images).Where(p => ids.Contains(p.Id)).ToListAsync(ct))
            .ToDictionary(p => p.Id, Map);
        List<ProductDto> Named(List<Guid> list) => list.Where(products.ContainsKey).Select(id => products[id]).ToList();
        return new HomeProductsDto { Picks = Named(picks), Popular = Named(popular), OnSale = Named(sale), Newest = Named(newest) };
    }

    /// <summary>Other live products from the same category, then from its parent's branch; in-stock first.</summary>
    public async Task<IReadOnlyList<ProductDto>> GetRelatedAsync(Guid id, int take, CancellationToken ct = default)
    {
        var p = await _db.Products.AsNoTracking().Where(x => x.Id == id && !x.IsDeleted).Select(x => new { x.CategoryId }).FirstOrDefaultAsync(ct);
        if (p == null) return Array.Empty<ProductDto>();
        take = Math.Clamp(take, 1, 24);
        var category = await _categoryTree.GetByIdAsync(p.CategoryId, ct);
        var scope = await _categoryTree.GetWithDescendantsAsync(category?.ParentCategoryId ?? p.CategoryId, ct);
        var items = await _repo.Query().Include(x => x.Category).Include(x => x.Brand).Include(x => x.Images)
            .Where(x => x.Id != id && x.IsActive && scope.Contains(x.CategoryId))
            .OrderByDescending(x => x.CategoryId == p.CategoryId).ThenByDescending(x => x.StockQuantity > 0).ThenByDescending(x => x.IsFeatured).ThenByDescending(x => x.CreatedAt)
            .Take(take).ToListAsync(ct);
        return items.Select(Map).ToList();
    }

    public async Task<ProductDto> CreateAsync(CreateProductRequest request, CancellationToken ct = default)
    {
        var p = new Product
        {
            Name = request.Name,
            Slug = await UniqueSlugAsync(request.Name, null, ct),
            Description = RichTextSanitizer.Clean(request.Description),
            SKU = request.SKU,
            Barcode = await CheckedBarcodeAsync(request.Barcode, null, ct),
            Price = request.Price,
            DiscountPrice = request.DiscountPrice,
            StockQuantity = request.StockQuantity,
            CategoryId = request.CategoryId,
            BrandId = request.BrandId,
            IsActive = request.IsActive,
            IsFeatured = request.IsFeatured
        };
        int i = 0;
        foreach (var url in request.ImageUrls)
        {
            p.Images.Add(new ProductImage { Url = url, IsPrimary = i == 0, SortOrder = i++ });
        }
        await ReleaseOldSlugAsync(p.Slug, ct);
        await _repo.AddAsync(p, ct);
        await _uow.SaveChangesAsync(ct);
        return (await GetByIdAsync(p.Id, true, ct))!;
    }

    public async Task<ProductDto?> UpdateAsync(Guid id, UpdateProductRequest request, CancellationToken ct = default)
    {
        var tracked = await _repo.Query().Include(x => x.Images).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (tracked == null) return null;
        // The URL follows the name: renaming a product gives it a new address, and the old one keeps redirecting to it.
        if (!string.Equals(tracked.Name, request.Name, StringComparison.Ordinal) || string.IsNullOrEmpty(tracked.Slug))
        {
            var before = tracked.Slug;
            tracked.Slug = await UniqueSlugAsync(request.Name, tracked.Id, ct);
            if (tracked.Slug != before)
            {
                await ReleaseOldSlugAsync(tracked.Slug, ct);
                if (!string.IsNullOrEmpty(before)) _db.ProductOldSlugs.Add(new ProductOldSlug { Slug = before, ProductId = tracked.Id });
            }
        }
        tracked.Name = request.Name;
        tracked.Description = RichTextSanitizer.Clean(request.Description);
        tracked.SKU = request.SKU;
        tracked.Barcode = await CheckedBarcodeAsync(request.Barcode, tracked.Id, ct);
        tracked.Price = request.Price;
        tracked.DiscountPrice = request.DiscountPrice;
        tracked.StockQuantity = request.StockQuantity;
        tracked.CategoryId = request.CategoryId;
        tracked.BrandId = request.BrandId;
        tracked.IsActive = request.IsActive;
        tracked.IsFeatured = request.IsFeatured;
        tracked.UpdatedAt = DateTime.UtcNow;
        // Replace images. New images already carry a Guid key, so they must be marked Added explicitly:
        // Update()/DetectChanges would treat them as existing rows and fail with a concurrency error.
        _db.ProductImages.RemoveRange(tracked.Images.ToList());
        int i = 0;
        foreach (var url in request.ImageUrls)
        {
            var image = new ProductImage { Url = url, IsPrimary = i == 0, SortOrder = i++, ProductId = tracked.Id };
            _db.Entry(image).State = EntityState.Added;
        }
        await _uow.SaveChangesAsync(ct);
        return await GetByIdAsync(id, true, ct);
    }

    /// <summary>A barcode must identify exactly one product, or a scan would ring up the wrong item.</summary>
    private async Task<string?> CheckedBarcodeAsync(string? barcode, Guid? exceptId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(barcode)) return null;
        var value = barcode.Trim();
        if (value.Length > 64) throw new InvalidOperationException("A barcode can be at most 64 characters.");
        var owner = await _db.Products.AsNoTracking().Where(p => p.Barcode == value && (exceptId == null || p.Id != exceptId)).Select(p => p.Name).FirstOrDefaultAsync(ct);
        if (owner != null) throw new InvalidOperationException($"Barcode {value} is already used by {owner}.");
        return value;
    }

    /// <summary>A product that takes this address now owns it, so it must no longer redirect elsewhere.</summary>
    private async Task ReleaseOldSlugAsync(string slug, CancellationToken ct)
    {
        if (await _db.ProductOldSlugs.FindAsync([slug], ct) is { } old) _db.ProductOldSlugs.Remove(old);
    }

    /// <summary>"Linen Throw — Large!" → "linen-throw-large"; adds -2, -3… when another product already uses it.</summary>
    private async Task<string> UniqueSlugAsync(string name, Guid? exceptId, CancellationToken ct)
    {
        var baseSlug = Slugify(name);
        if (baseSlug.Length == 0) baseSlug = "product";
        var taken = await _db.Products.AsNoTracking()
            .Where(p => (p.Slug == baseSlug || p.Slug.StartsWith(baseSlug + "-")) && (exceptId == null || p.Id != exceptId))
            .Select(p => p.Slug).ToListAsync(ct);
        if (!taken.Contains(baseSlug)) return baseSlug;
        for (var n = 2; ; n++) { var candidate = $"{baseSlug}-{n}"; if (!taken.Contains(candidate)) return candidate; }
    }

    public static string Slugify(string value)
    {
        var normalized = (value ?? string.Empty).Normalize(System.Text.NormalizationForm.FormD);
        var sb = new System.Text.StringBuilder();
        foreach (var ch in normalized)
        {
            if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(ch) == System.Globalization.UnicodeCategory.NonSpacingMark) continue; // é → e
            var c = char.ToLowerInvariant(ch);
            if (c is >= 'a' and <= 'z' or >= '0' and <= '9') sb.Append(c);
            else if (sb.Length > 0 && sb[^1] != '-') sb.Append('-');
        }
        var slug = sb.ToString().Trim('-');
        return slug.Length > 100 ? slug[..100].TrimEnd('-') : slug;
    }

    public async Task<bool> DeleteAsync(Guid id, CancellationToken ct = default)
    {
        var p = await _repo.GetByIdAsync(id, ct);
        if (p == null) return false;
        _repo.Remove(p);
        await _uow.SaveChangesAsync(ct);
        return true;
    }
}
