using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Application.DTOs.Reviews;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Application.Common;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class ReviewService : IReviewService
{
    private readonly IReviewRepository _reviews;
    private readonly IProductRepository _products;
    private readonly IUnitOfWork _uow;
    private readonly AppDbContext _db;

    public ReviewService(IReviewRepository reviews, IProductRepository products, IUnitOfWork uow, AppDbContext db)
    { _reviews = reviews; _products = products; _uow = uow; _db = db; }

    /// <summary>Delivered online orders only: in-store sales are recorded under the cashier, not the customer.</summary>
    private IQueryable<OrderItem> Delivered => _db.OrderItems.AsNoTracking().Where(i => i.Order.Status == OrderStatus.Delivered && !i.Order.IsDeleted && i.Order.PosTransactionId == null);

    public async Task<IReadOnlyList<ToReviewDto>> GetToReviewAsync(string userId, CancellationToken ct = default)
    {
        var rows = await Delivered.Where(i => i.Order.UserId == userId && _db.Products.Any(p => p.Id == i.ProductId && p.IsActive && !p.IsDeleted) && !_db.Reviews.Any(r => r.ProductId == i.ProductId && r.UserId == userId && !r.IsDeleted))
            .OrderByDescending(i => i.Order.DeliveredAt).Take(60)
            .Select(i => new ToReviewDto { ProductId = i.ProductId, ProductName = i.ProductName, ProductImage = i.ProductImage, ProductSlug = _db.Products.Where(p => p.Id == i.ProductId).Select(p => p.Slug).First() }).ToListAsync(ct);
        return rows.DistinctBy(r => r.ProductId).Take(12).ToList();
    }

    public async Task<PagedResult<StaffReviewDto>> GetAllAsync(int page, int pageSize, int? rating, string? search, CancellationToken ct = default)
    {
        var q = _db.Reviews.AsNoTracking().Where(r => !r.IsDeleted && !r.Product.IsDeleted);
        if (rating.HasValue) q = q.Where(r => r.Rating == rating.Value);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            q = q.Where(r => r.Product.Name.ToLower().Contains(s) || r.UserName.ToLower().Contains(s) || (r.Comment != null && r.Comment.ToLower().Contains(s)));
        }
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(r => r.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).Select(r => new StaffReviewDto
        {
            Id = r.Id, ProductId = r.ProductId, UserId = r.UserId, UserName = r.UserName, Rating = r.Rating, Comment = r.Comment, CreatedAt = r.CreatedAt,
            ProductName = r.Product.Name, ProductSlug = r.Product.Slug, VerifiedPurchase = Delivered.Any(i => i.ProductId == r.ProductId && i.Order.UserId == r.UserId)
        }).ToListAsync(ct);
        foreach (var r in items) r.UserName = PublicName(r.UserName);
        return new PagedResult<StaffReviewDto> { Items = items, Page = page, PageSize = pageSize, TotalCount = total };
    }

    public async Task<IReadOnlyList<ReviewDto>> GetByProductAsync(Guid productId, CancellationToken ct = default)
    {
        var list = await _reviews.GetByProductAsync(productId, ct);
        var buyers = (await Delivered.Where(i => i.ProductId == productId).Select(i => i.Order.UserId).Distinct().ToListAsync(ct)).ToHashSet();
        return list.Select(r => new ReviewDto { VerifiedPurchase = buyers.Contains(r.UserId), Id = r.Id, ProductId = r.ProductId, UserId = r.UserId, UserName = PublicName(r.UserName), Rating = r.Rating, Comment = r.Comment, CreatedAt = r.CreatedAt }).ToList();
    }

    public async Task<ReviewDto> CreateAsync(string userId, string userName, CreateReviewRequest request, CancellationToken ct = default)
    {
        if (request.Rating is < 1 or > 5) throw new InvalidOperationException("Rating must be between 1 and 5.");
        if (request.Comment?.Length > 2000) throw new InvalidOperationException("Reviews are limited to 2000 characters.");
        if (await _products.GetByIdAsync(request.ProductId, ct) == null) throw new InvalidOperationException("Product not found.");
        if (await _reviews.Query().AnyAsync(r => r.ProductId == request.ProductId && r.UserId == userId, ct))
            throw new InvalidOperationException("You've already reviewed this product.");
        var review = new Review { ProductId = request.ProductId, UserId = userId, UserName = PublicName(userName), Rating = request.Rating, Comment = request.Comment };
        await _reviews.AddAsync(review, ct);
        try { await _uow.SaveChangesAsync(ct); }
        catch (DbUpdateException e) when (e.InnerException is Npgsql.PostgresException { SqlState: Npgsql.PostgresErrorCodes.UniqueViolation }) { throw new InvalidOperationException("You've already reviewed this product."); }
        // update product rating
        var product = await _products.GetByIdAsync(request.ProductId, ct);
        if (product != null)
        {
            var all = await _reviews.Query().Where(r => r.ProductId == request.ProductId).ToListAsync(ct);
            product.ReviewCount = all.Count;
            product.AverageRating = all.Count == 0 ? 0 : all.Average(r => r.Rating);
            // Only these two columns are saved: stock or price may have changed since the product was read.
            await _uow.SaveChangesAsync(ct);
        }
        var bought = await Delivered.AnyAsync(i => i.ProductId == request.ProductId && i.Order.UserId == userId, ct);
        return new ReviewDto { VerifiedPurchase = bought, Id = review.Id, ProductId = review.ProductId, UserId = review.UserId, UserName = review.UserName, Rating = review.Rating, Comment = review.Comment, CreatedAt = review.CreatedAt };
    }

    // Never publish an email address as a reviewer name (older reviews stored the login email).
    private static string PublicName(string name)
    {
        if (string.IsNullOrWhiteSpace(name)) return "Customer";
        var at = name.IndexOf('@');
        return at > 0 ? name[..at] : name.Trim();
    }

    public async Task<bool> DeleteAsync(Guid id, CancellationToken ct = default)
    {
        var r = await _reviews.GetByIdAsync(id, ct);
        if (r == null) return false;
        _reviews.Remove(r);
        await _uow.SaveChangesAsync(ct);
        // Keep the product's rating in step after a review is removed.
        var product = await _products.GetByIdAsync(r.ProductId, ct);
        if (product != null)
        {
            var ratings = await _reviews.Query().Where(x => x.ProductId == r.ProductId).Select(x => x.Rating).ToListAsync(ct);
            product.ReviewCount = ratings.Count;
            product.AverageRating = ratings.Count == 0 ? 0 : ratings.Average();
            await _uow.SaveChangesAsync(ct);
        }
        return true;
    }
}
