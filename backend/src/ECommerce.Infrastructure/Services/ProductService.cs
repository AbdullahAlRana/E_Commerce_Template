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

    private static ProductDto Map(Product p) => Map(p, false);
    /// <param name="staff">Adds what shoppers must not see, such as the cost.</param>
    private static ProductDto Map(Product p, bool staff) => new()
    {
        Option1Name = p.Option1Name, Option2Name = p.Option2Name, CostPrice = staff ? p.CostPrice : null, LowStockThreshold = staff ? p.LowStockThreshold : null,
        Variants = p.Variants.Where(v => !v.IsDeleted).OrderBy(v => v.SortOrder).Select(v => new ProductVariantDto { Id = v.Id, Option1 = v.Option1, Option2 = v.Option2, Name = v.Name, SKU = v.SKU, Barcode = v.Barcode, PriceExtra = v.PriceExtra, CostPrice = staff ? v.CostPrice : null, StockQuantity = v.StockQuantity, ImageUrl = v.ImageUrl }).ToList(),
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
        var (items, total, shownFor) = await _repo.SearchAsync(search, categoryId, brandId, minPrice, maxPrice, featured, page, pageSize, sort, includeInactive, active, stock, ct);
        return new PagedResult<ProductDto> { Items = items.Select(p => Map(p, includeInactive)).ToList(), Page = page, PageSize = pageSize, TotalCount = total, ShownFor = shownFor };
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
        var p = await _repo.Query().Include(p => p.Category).Include(p => p.Brand).Include(p => p.Images).Include(p => p.Variants)
            .Where(match).FirstOrDefaultAsync(p => includeInactive || p.IsActive, ct);
        if (p == null) return null;
        var dto = Map(p, includeInactive);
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
        var products = (await _db.Products.AsNoTracking().Include(p => p.Category).Include(p => p.Brand).Include(p => p.Images).Include(p => p.Variants).AsSplitQuery().Where(p => ids.Contains(p.Id)).ToListAsync(ct))
            .ToDictionary(p => p.Id, p => Map(p));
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
        var items = await _repo.Query().Include(x => x.Category).Include(x => x.Brand).Include(x => x.Images).Include(x => x.Variants)
            .Where(x => x.Id != id && x.IsActive && scope.Contains(x.CategoryId))
            .OrderByDescending(x => x.CategoryId == p.CategoryId).ThenByDescending(x => x.StockQuantity > 0).ThenByDescending(x => x.IsFeatured).ThenByDescending(x => x.CreatedAt)
            .Take(take).ToListAsync(ct);
        return items.Select(Map).ToList();
    }

    public async Task<SuggestionsDto> GetBoughtTogetherAsync(IReadOnlyCollection<Guid> productIds, int take, CancellationToken ct = default)
    {
        var ids = productIds.Distinct().Take(30).ToList();
        take = Math.Clamp(take, 1, 12);
        if (ids.Count == 0) return new SuggestionsDto();
        var since = DateTime.UtcNow.AddYears(-1);
        var orders = _db.OrderItems.Where(i => ids.Contains(i.ProductId) && i.Order.CreatedAt >= since && !i.Order.IsDeleted && i.Order.Status != OrderStatus.Cancelled).Select(i => i.OrderId);
        var together = await _db.OrderItems.AsNoTracking()
            .Where(i => orders.Contains(i.OrderId) && !ids.Contains(i.ProductId) && _db.Products.Any(p => p.Id == i.ProductId && p.IsActive && !p.IsDeleted && p.StockQuantity > 0))
            .GroupBy(i => i.ProductId).Select(g => new { Id = g.Key, Orders = g.Select(i => i.OrderId).Distinct().Count() })
            .OrderByDescending(g => g.Orders).ThenBy(g => g.Id).Take(take).ToListAsync(ct);
        var query = _repo.Query().Include(x => x.Category).Include(x => x.Brand).Include(x => x.Images).Include(x => x.Variants);
        // One shared order says little on its own, so with a single match show similar products instead.
        if (together.Count >= 2)
        {
            var wanted = together.Select(t => t.Id).ToList();
            var found = await query.Where(p => wanted.Contains(p.Id)).ToListAsync(ct);
            return new SuggestionsDto { BoughtTogether = true, Products = found.OrderBy(p => wanted.IndexOf(p.Id)).Select(Map).ToList() };
        }
        var categories = await _db.Products.Where(p => ids.Contains(p.Id)).Select(p => p.CategoryId).Distinct().ToListAsync(ct);
        var similar = await query.Where(p => p.IsActive && p.StockQuantity > 0 && !ids.Contains(p.Id))
            .OrderByDescending(p => categories.Contains(p.CategoryId)).ThenByDescending(p => p.IsFeatured).ThenByDescending(p => p.CreatedAt).Take(take).ToListAsync(ct);
        return new SuggestionsDto { Products = similar.Select(Map).ToList() };
    }

    public async Task<byte[]> ExportCsvAsync(CancellationToken ct = default)
    {
        var rows = await _db.Products.AsNoTracking().Where(p => !p.IsDeleted).OrderBy(p => p.Name)
            .Select(p => new
            {
                p.SKU, p.Name, p.Barcode, p.CategoryId, Brand = p.Brand == null ? null : p.Brand.Name, p.Price, p.DiscountPrice, p.CostPrice, p.StockQuantity, p.IsActive, p.IsFeatured, p.Slug, p.CreatedAt, p.Description, p.Option1Name, p.Option2Name,
                Images = p.Images.OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).Select(i => i.Url).ToList(),
                Variants = p.Variants.Where(v => !v.IsDeleted).OrderBy(v => v.SortOrder).ToList()
            }).AsSplitQuery().ToListAsync(ct);
        var paths = ProductImport.CategoryPaths(await _db.Categories.AsNoTracking().Where(c => !c.IsDeleted).ToListAsync(ct)).ToDictionary(c => c.Id, c => c.Path);
        // One line per option, repeating the product. The same file can be imported again.
        return Csv.Write(ProductImport.Columns, rows.SelectMany(p => (p.Variants.Count == 0 ? [null] : p.Variants.Cast<ProductVariant?>()).Select(v => new object?[]
        {
            p.SKU, p.Name, v == null ? p.Barcode : v.Barcode, paths.GetValueOrDefault(p.CategoryId), p.Brand, p.Price, p.DiscountPrice, v?.CostPrice ?? p.CostPrice, v?.StockQuantity ?? p.StockQuantity, p.IsActive, p.IsFeatured,
            p.Option1Name, v?.Option1, p.Option2Name, v?.Option2, v?.SKU, v?.PriceExtra, string.Join(" | ", p.Images), p.Description, p.Slug, p.CreatedAt
        })));
    }

    public async Task<ProductDto> CreateAsync(CreateProductRequest request, CancellationToken ct = default)
    {
        var id = Guid.NewGuid();
        await InTransactionAsync(async () =>
        {
            var p = new Product { Id = id, Slug = await UniqueSlugAsync(request.Name, null, ct) };
            await ReleaseOldSlugAsync(p.Slug, ct);
            _db.Products.Add(p);
            await ApplyAsync(p, request, StockReason.Opening, ct);
        });
        return (await GetByIdAsync(id, true, ct))!;
    }

    public async Task<ProductDto?> UpdateAsync(Guid id, UpdateProductRequest request, CancellationToken ct = default)
        => await SaveAsync(id, request, StockReason.Correction, ct) ? await GetByIdAsync(id, true, ct) : null;

    internal async Task<bool> SaveAsync(Guid id, CreateProductRequest request, StockReason reason, CancellationToken ct)
    {
        var found = false;
        await InTransactionAsync(async () =>
        {
            // Nobody else edits or sells it while the options and stock are being worked out.
            await _db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Products\" WHERE \"Id\" = {id} FOR NO KEY UPDATE", ct);
            var tracked = await _db.Products.Include(x => x.Images).Include(x => x.Variants.Where(v => !v.IsDeleted)).AsSplitQuery().FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct);
            if (tracked == null) return;
            found = true;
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
            tracked.UpdatedAt = DateTime.UtcNow;
            await ApplyAsync(tracked, request, reason, ct);
        });
        return found;
    }

    private Task InTransactionAsync(Func<Task> work) => _db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
    {
        _db.ChangeTracker.Clear();
        await using var tx = await _db.Database.BeginTransactionAsync();
        await work();
        await _db.SaveChangesAsync();
        await tx.CommitAsync();
        // Stock changes go straight to the database, so what is in memory is out of date now.
        _db.ChangeTracker.Clear();
    });

    /// <summary>Copies the form onto the product. Options and stock come last, because every stock change is written to the history.</summary>
    private async Task ApplyAsync(Product p, CreateProductRequest r, StockReason reason, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Name)) throw new InvalidOperationException("Give the product a name.");
        if (r.Price < 0 || r.DiscountPrice < 0) throw new InvalidOperationException("A price can’t be negative.");
        if (r.DiscountPrice == 0) r.DiscountPrice = null; // no sale, rather than free
        if (r.DiscountPrice >= r.Price) throw new InvalidOperationException("The sale price must be lower than the price.");
        p.Name = r.Name; p.SKU = r.SKU; p.Price = r.Price; p.DiscountPrice = r.DiscountPrice; p.CategoryId = r.CategoryId; p.BrandId = r.BrandId; p.IsActive = r.IsActive; p.IsFeatured = r.IsFeatured;
        p.Description = RichTextSanitizer.Clean(r.Description);
        p.CostPrice = r.CostPrice; p.LowStockThreshold = r.LowStockThreshold;
        p.Barcode = await CheckedBarcodeAsync(r.Barcode, p.Id, ct);

        var current = p.Images.OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).ToList();
        if (!current.Select(i => i.Url).SequenceEqual(r.ImageUrls))
        {
            // New images already carry a key, so they must be marked Added explicitly.
            _db.ProductImages.RemoveRange(current);
            for (var i = 0; i < r.ImageUrls.Count; i++) _db.Entry(new ProductImage { Url = r.ImageUrls[i], IsPrimary = i == 0, SortOrder = i, ProductId = p.Id }).State = EntityState.Added;
        }

        var wanted = r.Variants;
        var existing = p.Variants.Where(v => !v.IsDeleted).ToList();
        if (wanted == null)
        {
            await _db.SaveChangesAsync(ct);
            if (existing.Count == 0) await Stock.ChangeAsync(_db, p.Id, null, r.StockQuantity - (r.StockWas ?? p.StockQuantity), new(reason), ct);
            return;
        }

        string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
        p.Option1Name = wanted.Count == 0 ? null : Clean(r.Option1Name) ?? throw new InvalidOperationException("Name the option, such as Size.");
        p.Option2Name = wanted.Count == 0 ? null : Clean(r.Option2Name);
        if (p.Option2Name == null && wanted.Any(v => Clean(v.Option2) != null)) throw new InvalidOperationException("Name the second option, such as Colour.");
        if (wanted.Any(v => Clean(v.Option1) == null || (p.Option2Name != null && Clean(v.Option2) == null))) throw new InvalidOperationException("Every option needs a value.");
        if (wanted.GroupBy(v => (v.Option1.Trim().ToLowerInvariant(), v.Option2?.Trim().ToLowerInvariant() ?? "")).Any(g => g.Count() > 1)) throw new InvalidOperationException("Two options are the same.");
        var codes = wanted.Select(v => Clean(v.Barcode)).Append(p.Barcode).Where(b => b != null).ToList();
        if (codes.Distinct().Count() != codes.Count) throw new InvalidOperationException("Each option needs its own barcode.");

        foreach (var gone in existing.Where(v => wanted.All(w => w.Id != v.Id)))
        {
            await Stock.TryTakeAsync(_db, p.Id, gone.Id, gone.StockQuantity, new(StockReason.Correction, Note: $"Option {gone.Name} removed"), ct);
            gone.IsDeleted = true; gone.UpdatedAt = DateTime.UtcNow;
        }
        if (existing.Count == 0 && wanted.Count > 0 && p.StockQuantity > 0) await Stock.TryTakeAsync(_db, p.Id, null, p.StockQuantity, new(StockReason.Correction, Note: "Now counted per option"), ct);
        // Removed names must be free again before they are reused.
        await _db.SaveChangesAsync(ct);

        var changes = new List<(ProductVariant Variant, int Change, bool IsNew)>();
        for (var i = 0; i < wanted.Count; i++)
        {
            var w = wanted[i];
            var v = w.Id is { } vid ? existing.FirstOrDefault(x => x.Id == vid) ?? throw new InvalidOperationException("An option was removed by someone else. Reload the product.") : null;
            var isNew = v == null;
            if (v == null) { v = new ProductVariant { ProductId = p.Id }; _db.ProductVariants.Add(v); }
            v.Option1 = w.Option1.Trim(); v.Option2 = p.Option2Name == null ? "" : w.Option2!.Trim();
            v.SKU = Clean(w.SKU) ?? $"{p.SKU}-{i + 1}"; v.PriceExtra = w.PriceExtra; v.CostPrice = w.CostPrice; v.ImageUrl = Clean(w.ImageUrl); v.SortOrder = i; v.UpdatedAt = DateTime.UtcNow;
            v.Barcode = await CheckedBarcodeAsync(w.Barcode, v.Id, ct);
            changes.Add((v, w.StockQuantity - (isNew ? 0 : w.StockWas ?? v.StockQuantity), isNew));
        }
        await _db.SaveChangesAsync(ct);
        foreach (var (v, change, isNew) in changes) await Stock.ChangeAsync(_db, p.Id, v.Id, change, new(isNew ? StockReason.Opening : reason), ct);
        if (wanted.Count == 0) await Stock.ChangeAsync(_db, p.Id, null, existing.Count > 0 ? r.StockQuantity : r.StockQuantity - (r.StockWas ?? p.StockQuantity), new(reason), ct);
    }

    /// <summary>A barcode must identify exactly one product, or a scan would ring up the wrong item.</summary>
    private async Task<string?> CheckedBarcodeAsync(string? barcode, Guid? exceptId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(barcode)) return null;
        var value = barcode.Trim();
        if (value.Length > 64) throw new InvalidOperationException("A barcode can be at most 64 characters.");
        var owner = await _db.Products.AsNoTracking().Where(p => p.Barcode == value && (exceptId == null || p.Id != exceptId)).Select(p => p.Name).FirstOrDefaultAsync(ct)
            ?? await _db.ProductVariants.AsNoTracking().Where(v => v.Barcode == value && !v.IsDeleted && v.Id != exceptId).Select(v => v.Product.Name).FirstOrDefaultAsync(ct);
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
