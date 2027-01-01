using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace ECommerce.Infrastructure.Services;

/// <summary>Reads the single store settings row, cached in memory and refreshed on every update.</summary>
public sealed class StoreSettingsService : IStoreSettingsService
{
    public const string CacheKey = "store-settings";
    private readonly AppDbContext _db;
    private readonly IMemoryCache _cache;

    public StoreSettingsService(AppDbContext db, IMemoryCache cache) { _db = db; _cache = cache; }

    public async Task<StoreSettingsDto> GetAsync(CancellationToken ct = default)
    {
        if (_cache.TryGetValue(CacheKey, out StoreSettingsDto? cached) && cached != null) return cached;
        var row = await _db.StoreSettings.AsNoTracking().FirstOrDefaultAsync(s => s.Id == StoreSettings.SingletonId, ct) ?? new StoreSettings();
        var dto = await MapAsync(row, ct);
        _cache.Set(CacheKey, dto, TimeSpan.FromMinutes(5));
        return dto;
    }

    public async Task<StoreSettingsDto> UpdateAsync(UpdateStoreSettingsRequest r, CancellationToken ct = default)
    {
        var row = await _db.StoreSettings.FirstOrDefaultAsync(s => s.Id == StoreSettings.SingletonId, ct);
        if (row == null) { row = new StoreSettings(); _db.StoreSettings.Add(row); }
        row.StoreName = r.StoreName.Trim();
        row.Currency = r.Currency.Trim().ToUpperInvariant();
        row.Language = r.Language.Trim();
        row.TaxRate = decimal.Round(r.TaxRate, 4);
        row.TaxLabel = r.TaxLabel.Trim();
        row.ShippingFlatRate = decimal.Round(r.ShippingFlatRate, 2);
        row.FreeShippingThreshold = r.FreeShippingThreshold is null ? null : decimal.Round(r.FreeShippingThreshold.Value, 2);
        row.LoyaltySpendPerPoint = decimal.Round(r.LoyaltySpendPerPoint, 2);
        row.LoyaltyPointValue = decimal.Round(r.LoyaltyPointValue, 2);
        row.PosMaxCashierDiscountPercent = decimal.Round(r.PosMaxCashierDiscountPercent, 2);
        row.PosCashierCanRefund = r.PosCashierCanRefund;
        row.LowStockThreshold = r.LowStockThreshold;
        row.BagReminderHours = r.BagReminderHours; row.BagReminderSms = r.BagReminderSms; row.RequireStaffTwoStep = r.RequireStaffTwoStep;
        row.ReceiptFooter = string.IsNullOrWhiteSpace(r.ReceiptFooter) ? null : r.ReceiptFooter.Trim();
        static string? Text(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
        row.LegalName = Text(r.LegalName); row.SupportEmail = Text(r.SupportEmail); row.SupportPhone = Text(r.SupportPhone); row.SupportHours = Text(r.SupportHours); row.Address = Text(r.Address);
        row.Instagram = Text(r.Instagram); row.Facebook = Text(r.Facebook); row.Pinterest = Text(r.Pinterest); row.TikTok = Text(r.TikTok);
        row.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        var dto = await MapAsync(row, ct);
        _cache.Set(CacheKey, dto, TimeSpan.FromMinutes(5));
        return dto;
    }

    private async Task<StoreSettingsDto> MapAsync(StoreSettings s, CancellationToken ct) => new()
    {
        DeliveryByArea = await _db.DeliveryZones.AnyAsync(z => z.IsActive && !z.IsDeleted, ct),
        StoreName = s.StoreName, Currency = s.Currency, Language = s.Language, TaxRate = s.TaxRate, TaxLabel = s.TaxLabel,
        ShippingFlatRate = s.ShippingFlatRate, FreeShippingThreshold = s.FreeShippingThreshold, LoyaltySpendPerPoint = s.LoyaltySpendPerPoint,
        LoyaltyPointValue = s.LoyaltyPointValue, PosMaxCashierDiscountPercent = s.PosMaxCashierDiscountPercent, PosCashierCanRefund = s.PosCashierCanRefund,
        LowStockThreshold = s.LowStockThreshold, BagReminderHours = s.BagReminderHours, BagReminderSms = s.BagReminderSms, RequireStaffTwoStep = s.RequireStaffTwoStep, ReceiptFooter = s.ReceiptFooter,
        LegalName = s.LegalName, SupportEmail = s.SupportEmail, SupportPhone = s.SupportPhone, SupportHours = s.SupportHours, Address = s.Address, Instagram = s.Instagram, Facebook = s.Facebook, Pinterest = s.Pinterest, TikTok = s.TikTok,
        UpdatedAt = s.UpdatedAt
    };
}
