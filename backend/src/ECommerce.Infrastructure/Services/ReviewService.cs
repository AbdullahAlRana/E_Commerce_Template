using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Application.DTOs.Reviews;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class ReviewService : IReviewService
{
    private readonly IReviewRepository _reviews;
    private readonly IProductRepository _products;
    private readonly IUnitOfWork _uow;

    public ReviewService(IReviewRepository reviews, IProductRepository products, IUnitOfWork uow)
    { _reviews = reviews; _products = products; _uow = uow; }

    public async Task<IReadOnlyList<ReviewDto>> GetByProductAsync(Guid productId, CancellationToken ct = default)
    {
        var list = await _reviews.GetByProductAsync(productId, ct);
        return list.Select(r => new ReviewDto { Id = r.Id, ProductId = r.ProductId, UserId = r.UserId, UserName = PublicName(r.UserName), Rating = r.Rating, Comment = r.Comment, CreatedAt = r.CreatedAt }).ToList();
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
        await _uow.SaveChangesAsync(ct);
        // update product rating
        var product = await _products.GetByIdAsync(request.ProductId, ct);
        if (product != null)
        {
            var all = await _reviews.Query().Where(r => r.ProductId == request.ProductId).ToListAsync(ct);
            product.ReviewCount = all.Count;
            product.AverageRating = all.Count == 0 ? 0 : all.Average(r => r.Rating);
            _products.Update(product);
            await _uow.SaveChangesAsync(ct);
        }
        return new ReviewDto { Id = review.Id, ProductId = review.ProductId, UserId = review.UserId, UserName = review.UserName, Rating = review.Rating, Comment = review.Comment, CreatedAt = review.CreatedAt };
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
