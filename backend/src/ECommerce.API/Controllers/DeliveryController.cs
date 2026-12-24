using System.ComponentModel.DataAnnotations;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/delivery")]
public sealed class DeliveryController(AppDbContext db, IStoreSettingsService settings) : ControllerBase
{
    public sealed record QuoteRequest([MaxLength(200)] string? City, [MaxLength(200)] string? State, [Range(typeof(decimal), "0", "999999999")] decimal SubTotal);

    /// <summary>What delivery to an address costs and how long it takes.</summary>
    [HttpPost("quote")]
    public async Task<IActionResult> Quote(QuoteRequest r, CancellationToken ct) => Ok(await DeliveryRates.ForAsync(db, await settings.GetAsync(ct), r.City, r.State, r.SubTotal, ct));
}

[ApiController]
[Route("api/delivery-zones")]
[Authorize(Roles = "Admin")]
public sealed class DeliveryZonesController(AppDbContext db, IMemoryCache cache) : ControllerBase
{
    public sealed class ZoneRequest : IValidatableObject
    {
        [Required, StringLength(80)] public string Name { get; set; } = "";
        [Required, StringLength(4000)] public string Areas { get; set; } = "";
        [Range(typeof(decimal), "0", "1000000")] public decimal Fee { get; set; }
        [Range(typeof(decimal), "0", "100000000")] public decimal? FreeAbove { get; set; }
        [Range(0, 60)] public int MinDays { get; set; }
        [Range(0, 60)] public int MaxDays { get; set; }
        public int SortOrder { get; set; }
        public bool IsActive { get; set; } = true;
        public IEnumerable<ValidationResult> Validate(ValidationContext _) { if (MaxDays < MinDays) yield return new("The longest time must not be shorter than the shortest.", [nameof(MaxDays)]); }
    }

    [HttpGet]
    public async Task<IActionResult> All(CancellationToken ct) => Ok(await db.DeliveryZones.AsNoTracking().Where(z => !z.IsDeleted).OrderBy(z => z.SortOrder).ThenBy(z => z.Name).ToListAsync(ct));
    [HttpPost]
    public async Task<IActionResult> Create(ZoneRequest r, CancellationToken ct) { var z = new DeliveryZone(); db.DeliveryZones.Add(z); return await SaveAsync(z, r, ct); }
    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, ZoneRequest r, CancellationToken ct) => await db.DeliveryZones.FirstOrDefaultAsync(z => z.Id == id && !z.IsDeleted, ct) is { } z ? await SaveAsync(z, r, ct) : NotFound();
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var gone = await db.DeliveryZones.Where(z => z.Id == id).ExecuteUpdateAsync(x => x.SetProperty(z => z.IsDeleted, true), ct) == 1;
        cache.Remove(StoreSettingsService.CacheKey);
        return gone ? NoContent() : NotFound();
    }

    private async Task<IActionResult> SaveAsync(DeliveryZone z, ZoneRequest r, CancellationToken ct)
    {
        z.Name = r.Name.Trim(); z.Areas = r.Areas.Trim(); z.Fee = decimal.Round(r.Fee, 2); z.FreeAbove = r.FreeAbove; z.MinDays = r.MinDays; z.MaxDays = r.MaxDays; z.SortOrder = r.SortOrder; z.IsActive = r.IsActive; z.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        cache.Remove(StoreSettingsService.CacheKey);
        return Ok(z);
    }
}
