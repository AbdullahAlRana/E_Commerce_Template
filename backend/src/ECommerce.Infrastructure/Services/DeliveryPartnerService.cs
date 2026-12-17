using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.DeliveryPartners;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class DeliveryPartnerService : IDeliveryPartnerService
{
    private readonly IDeliveryPartnerRepository _repo;
    private readonly IUnitOfWork _uow;

    public DeliveryPartnerService(IDeliveryPartnerRepository repo, IUnitOfWork uow) { _repo = repo; _uow = uow; }

    private static DeliveryPartnerDto Map(DeliveryPartner p) => new()
    {
        Id = p.Id, Name = p.Name, Phone = p.Phone, Email = p.Email,
        TrackingUrlTemplate = p.TrackingUrlTemplate, Notes = p.Notes, IsActive = p.IsActive
    };

    private static string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();

    public async Task<PagedResult<DeliveryPartnerDto>> GetAllAsync(int page, int pageSize, string? search, CancellationToken ct = default)
    {
        var q = _repo.Query();
        if (!string.IsNullOrWhiteSpace(search)) q = q.Where(p => p.Name.Contains(search));
        var total = await q.CountAsync(ct);
        var items = await q.OrderBy(p => p.Name).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PagedResult<DeliveryPartnerDto> { Items = items.Select(Map).ToList(), Page = page, PageSize = pageSize, TotalCount = total };
    }

    public async Task<DeliveryPartnerDto?> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var p = await _repo.GetByIdAsync(id, ct);
        return p == null ? null : Map(p);
    }

    public async Task<DeliveryPartnerDto> CreateAsync(CreateDeliveryPartnerRequest request, CancellationToken ct = default)
    {
        var p = new DeliveryPartner
        {
            Name = request.Name.Trim(), Phone = Clean(request.Phone), Email = Clean(request.Email),
            TrackingUrlTemplate = Clean(request.TrackingUrlTemplate), Notes = Clean(request.Notes), IsActive = request.IsActive
        };
        await _repo.AddAsync(p, ct);
        await _uow.SaveChangesAsync(ct);
        return (await GetByIdAsync(p.Id, ct))!;
    }

    public async Task<DeliveryPartnerDto?> UpdateAsync(Guid id, UpdateDeliveryPartnerRequest request, CancellationToken ct = default)
    {
        var p = await _repo.GetByIdAsync(id, ct);
        if (p == null) return null;
        p.Name = request.Name.Trim(); p.Phone = Clean(request.Phone); p.Email = Clean(request.Email);
        p.TrackingUrlTemplate = Clean(request.TrackingUrlTemplate); p.Notes = Clean(request.Notes);
        p.IsActive = request.IsActive; p.UpdatedAt = DateTime.UtcNow;
        _repo.Update(p);
        await _uow.SaveChangesAsync(ct);
        return await GetByIdAsync(id, ct);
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
