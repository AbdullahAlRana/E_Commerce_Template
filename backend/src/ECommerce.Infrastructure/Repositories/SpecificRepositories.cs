using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Repositories;

public class CategoryRepository : GenericRepository<Category>, ICategoryRepository
{
    public CategoryRepository(AppDbContext db) : base(db) { }
    public async Task<Category?> GetByNameAsync(string name, CancellationToken ct = default)
        => await _db.Categories.FirstOrDefaultAsync(c => c.Name == name && !c.IsDeleted, ct);
}

public class BrandRepository : GenericRepository<Brand>, IBrandRepository
{
    public BrandRepository(AppDbContext db) : base(db) { }
}

public partial class ProductRepository : GenericRepository<Product>, IProductRepository
{
    public ProductRepository(AppDbContext db) : base(db) { }

    public async Task<(IReadOnlyList<Product> Items, int Total)> SearchAsync(string? search, Guid? categoryId, Guid? brandId, decimal? minPrice, decimal? maxPrice, bool? featured, int page, int pageSize, string? sort, bool includeInactive = false, bool? active = null, string? stock = null, CancellationToken ct = default)
    {
        var q = _db.Products.Include(p => p.Category).Include(p => p.Brand).Include(p => p.Images).Include(p => p.Variants.Where(v => !v.IsDeleted)).AsSplitQuery().Where(p => !p.IsDeleted);
        if (!includeInactive) q = q.Where(p => p.IsActive);
        else if (active.HasValue) q = q.Where(p => p.IsActive == active.Value);
        if (stock == "out") q = q.Where(p => p.StockQuantity <= 0);
        else if (stock == "low") q = q.Where(p => p.StockQuantity > 0 && p.StockQuantity <= (p.LowStockThreshold ?? _db.StoreSettings.Select(s => s.LowStockThreshold).FirstOrDefault()));
        else if (stock == "available") q = q.Where(p => p.StockQuantity > 0);
        else if (stock == "in") q = q.Where(p => p.StockQuantity > 5);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.ToLower();
            // Match the product itself and also its category and brand, so "kitchen" finds kitchen products.
            q = q.Where(p => p.Name.ToLower().Contains(s) || (p.Description != null && p.Description.ToLower().Contains(s)) || p.SKU.ToLower().Contains(s) || p.Barcode == search || p.Variants.Any(v => !v.IsDeleted && (v.Barcode == search || v.SKU.ToLower().Contains(s)))
                || p.Category.Name.ToLower().Contains(s) || (p.Brand != null && p.Brand.Name.ToLower().Contains(s)));
        }
        if (categoryId.HasValue)
        {
            var ids = await CategoryWithDescendantsAsync(categoryId.Value, ct);
            q = q.Where(p => ids.Contains(p.CategoryId));
        }
        if (brandId.HasValue) q = q.Where(p => p.BrandId == brandId.Value);
        // Filter and sort on the price the shopper actually pays (sale price when set).
        if (minPrice.HasValue) q = q.Where(p => (p.DiscountPrice ?? p.Price) >= minPrice.Value);
        if (maxPrice.HasValue) q = q.Where(p => (p.DiscountPrice ?? p.Price) <= maxPrice.Value);
        if (featured.HasValue) q = q.Where(p => p.IsFeatured == featured.Value);
        var total = await q.CountAsync(ct);
        q = sort switch
        {
            "price_asc" => q.OrderBy(p => p.DiscountPrice ?? p.Price),
            "price_desc" => q.OrderByDescending(p => p.DiscountPrice ?? p.Price),
            "name" => q.OrderBy(p => p.Name),
            "name_desc" => q.OrderByDescending(p => p.Name),
            "stock_asc" => q.OrderBy(p => p.StockQuantity),
            "stock_desc" => q.OrderByDescending(p => p.StockQuantity),
            "oldest" => q.OrderBy(p => p.CreatedAt),
            "newest" => q.OrderByDescending(p => p.CreatedAt),
            _ => q.OrderByDescending(p => p.CreatedAt)
        };
        // A fixed order among equals, or the same product could show on two pages.
        var items = await ((IOrderedQueryable<Product>)q).ThenBy(p => p.Id).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return (items, total);
    }
}

public partial class ProductRepository
{
    private async Task<List<Guid>> CategoryWithDescendantsAsync(Guid root, CancellationToken ct)
    {
        var links = await _db.Categories.AsNoTracking().Where(c => !c.IsDeleted).Select(c => new { c.Id, c.ParentCategoryId }).ToListAsync(ct);
        var children = links.ToLookup(c => c.ParentCategoryId);
        var result = new List<Guid> { root };
        for (var i = 0; i < result.Count && result.Count < 10_000; i++)
            result.AddRange(children[result[i]].Select(c => c.Id).Where(id => !result.Contains(id)));
        return result;
    }
}

public class CartRepository : GenericRepository<Cart>, ICartRepository
{
    public CartRepository(AppDbContext db) : base(db) { }
    public async Task<Cart?> GetByUserIdAsync(string userId, CancellationToken ct = default)
        => await _db.Carts.Include(c => c.Items).ThenInclude(i => i.Product).ThenInclude(p => p.Images).Include(c => c.Items).ThenInclude(i => i.Product).ThenInclude(p => p.Variants).Include(c => c.Items).ThenInclude(i => i.Variant).AsSplitQuery().FirstOrDefaultAsync(c => c.UserId == userId && !c.IsDeleted, ct);
}

public class OrderRepository : GenericRepository<Order>, IOrderRepository
{
    public OrderRepository(AppDbContext db) : base(db) { }

    public async Task<(IReadOnlyList<Order> Items, int Total)> GetByUserAsync(string userId, int page, int pageSize, CancellationToken ct = default)
    {
        var q = _db.Orders.Include(o => o.Items).ThenInclude(i => i.Product).Include(o => o.ShippingAddress).Include(o => o.DeliveryPartner).Include(o => o.Returns).ThenInclude(r => r.Items).Include(o => o.Returns).ThenInclude(r => r.PickupPartner).Where(o => o.UserId == userId && !o.IsDeleted && o.PosTransactionId == null);
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(o => o.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return (items, total);
    }

    public async Task<(IReadOnlyList<Order> Items, int Total)> GetAllAsync(int page, int pageSize, Order? filter = null, CancellationToken ct = default)
    {
        var q = _db.Orders.Include(o => o.Items).Include(o => o.ShippingAddress).Where(o => !o.IsDeleted);
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(o => o.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return (items, total);
    }
}

public class AddressRepository : GenericRepository<Address>, IAddressRepository
{
    public AddressRepository(AppDbContext db) : base(db) { }
    public async Task<IReadOnlyList<Address>> GetByUserAsync(string userId, CancellationToken ct = default)
        => await _db.Addresses.Where(a => a.UserId == userId && !a.IsDeleted).ToListAsync(ct);
}

public class ReviewRepository : GenericRepository<Review>, IReviewRepository
{
    public ReviewRepository(AppDbContext db) : base(db) { }
    public async Task<IReadOnlyList<Review>> GetByProductAsync(Guid productId, CancellationToken ct = default)
        => await _db.Reviews.Where(r => r.ProductId == productId && !r.IsDeleted).OrderByDescending(r => r.CreatedAt).ToListAsync(ct);
}

public class WishlistRepository : GenericRepository<Wishlist>, IWishlistRepository
{
    public WishlistRepository(AppDbContext db) : base(db) { }
    public async Task<Wishlist?> GetByUserIdAsync(string userId, CancellationToken ct = default)
        => await _db.Wishlists.Include(w => w.Items).ThenInclude(i => i.Product).FirstOrDefaultAsync(w => w.UserId == userId && !w.IsDeleted, ct);
}

public class DeliveryPartnerRepository : GenericRepository<DeliveryPartner>, IDeliveryPartnerRepository
{
    public DeliveryPartnerRepository(AppDbContext db) : base(db) { }
}

public class CouponRepository : GenericRepository<Coupon>, ICouponRepository
{
    public CouponRepository(AppDbContext db) : base(db) { }
    // Codes are stored upper-case, so normalise the lookup to make "save10" match "SAVE10".
    public async Task<Coupon?> GetByCodeAsync(string code, CancellationToken ct = default)
    {
        var normalized = code.Trim().ToUpperInvariant();
        return await _db.Coupons.FirstOrDefaultAsync(c => c.Code == normalized && !c.IsDeleted, ct);
    }
}

public class UnitOfWork : IUnitOfWork
{
    private readonly AppDbContext _db;
    public UnitOfWork(AppDbContext db) => _db = db;
    public Task<int> SaveChangesAsync(CancellationToken ct = default) => _db.SaveChangesAsync(ct);
}
