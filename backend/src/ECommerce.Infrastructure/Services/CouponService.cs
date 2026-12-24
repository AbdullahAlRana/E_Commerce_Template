using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Coupons;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class CouponService : ICouponService
{
    private readonly ICouponRepository _repo;
    private readonly IUnitOfWork _uow;

    public CouponService(ICouponRepository repo, IUnitOfWork uow) { _repo = repo; _uow = uow; }

    public async Task<PagedResult<CouponDto>> GetAllAsync(int page, int pageSize, CancellationToken ct = default)
    {
        var q = _repo.Query();
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(c => c.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PagedResult<CouponDto> { Items = items.Select(Map).ToList(), Page = page, PageSize = pageSize, TotalCount = total };
    }

    private static CouponDto Map(Coupon c) => new() { Id = c.Id, Code = c.Code, Type = c.Type, Value = c.Value, MinOrderAmount = c.MinOrderAmount, MaxDiscount = c.MaxDiscount, StartDate = c.StartDate, EndDate = c.EndDate, UsageLimit = c.UsageLimit, UsedCount = c.UsedCount, IsActive = c.IsActive };

    public async Task<CouponDto> CreateAsync(CreateCouponRequest request, CancellationToken ct = default)
    {
        Validate(request);
        await RequireFreeCodeAsync(request.Code, null, ct);
        var c = new Coupon { Code = request.Code.Trim().ToUpperInvariant(), Type = request.Type, Value = request.Value, MinOrderAmount = request.MinOrderAmount, MaxDiscount = request.MaxDiscount, StartDate = request.StartDate, EndDate = request.EndDate, UsageLimit = request.UsageLimit, IsActive = request.IsActive };
        await _repo.AddAsync(c, ct);
        await _uow.SaveChangesAsync(ct);
        return Map(c);
    }

    public async Task<CouponDto?> UpdateAsync(Guid id, UpdateCouponRequest request, CancellationToken ct = default)
    {
        var c = await _repo.GetByIdAsync(id, ct);
        if (c == null) return null;
        Validate(request);
        await RequireFreeCodeAsync(request.Code, id, ct);
        c.Code = request.Code.Trim().ToUpperInvariant(); c.Type = request.Type; c.Value = request.Value; c.MinOrderAmount = request.MinOrderAmount; c.MaxDiscount = request.MaxDiscount; c.StartDate = request.StartDate; c.EndDate = request.EndDate; c.UsageLimit = request.UsageLimit; c.IsActive = request.IsActive; c.UpdatedAt = DateTime.UtcNow;
        _repo.Update(c);
        await _uow.SaveChangesAsync(ct);
        return Map(c);
    }

    private async Task RequireFreeCodeAsync(string code, Guid? self, CancellationToken ct)
    {
        code = code.Trim().ToUpperInvariant();
        if (await _repo.Query().AnyAsync(c => c.Code == code && c.Id != self, ct)) throw new InvalidOperationException("There is already a coupon with this code.");
    }

    private static void Validate(CreateCouponRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Code)) throw new InvalidOperationException("Coupon code is required.");
        if (request.Value <= 0) throw new InvalidOperationException("Coupon value must be greater than zero.");
        if (request.Type == CouponType.Percentage && request.Value > 100) throw new InvalidOperationException("A percentage coupon can't exceed 100%.");
        if (request.MaxDiscount is < 0 || request.MinOrderAmount is < 0) throw new InvalidOperationException("Coupon amounts can't be negative.");
        if (request.UsageLimit is < 1) throw new InvalidOperationException("Usage limit must be at least 1.");
        if (request.EndDate <= request.StartDate) throw new InvalidOperationException("End date must be after the start date.");
    }

    public async Task<bool> DeleteAsync(Guid id, CancellationToken ct = default)
    {
        var c = await _repo.GetByIdAsync(id, ct);
        if (c == null) return false;
        _repo.Remove(c);
        await _uow.SaveChangesAsync(ct);
        return true;
    }

    public async Task<(bool Valid, string? Message, decimal Discount)> ValidateAsync(ValidateCouponRequest request, CancellationToken ct = default)
    {
        var coupon = await _repo.GetByCodeAsync(request.Code, ct);
        // One message for unknown, inactive, not-started, expired and used-up codes, so the endpoint
        // can't be used to tell which codes exist.
        var now = DateTime.UtcNow;
        if (coupon == null || !coupon.IsActive || coupon.StartDate > now || coupon.EndDate < now
            || (coupon.UsageLimit.HasValue && coupon.UsedCount >= coupon.UsageLimit.Value))
            return (false, "This code is invalid or has expired.", 0);
        if (coupon.MinOrderAmount.HasValue && request.OrderAmount < coupon.MinOrderAmount.Value)
            return (false, $"This code needs an order of at least {coupon.MinOrderAmount.Value:0.00}.", 0);
        return (true, "Code applied.", OrderService.CouponDiscount(coupon, Math.Max(0, request.OrderAmount)));
    }
}
