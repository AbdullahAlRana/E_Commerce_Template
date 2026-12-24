using System.Text;
using ECommerce.Application.DTOs.Settings;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public sealed record DeliveryRate(decimal Fee, string? Zone, int? MinDays, int? MaxDays);

/// <summary>What delivery costs at an address. Checkout shows this and the order charges it, so they can't differ.</summary>
public static class DeliveryRates
{
    public static async Task<DeliveryRate> ForAsync(AppDbContext db, StoreSettingsDto settings, string? city, string? state, decimal subTotal, CancellationToken ct)
    {
        var zones = await db.DeliveryZones.AsNoTracking().Where(z => z.IsActive && !z.IsDeleted).OrderBy(z => z.SortOrder).ThenBy(z => z.Name).ToListAsync(ct);
        // The city is more exact than the state, so any zone naming the city comes before one naming the state.
        var zone = zones.FirstOrDefault(z => Covers(z, city)) ?? zones.FirstOrDefault(z => Covers(z, state));
        if (zone == null) return new(settings.FreeShippingThreshold is { } free && subTotal > free ? 0 : settings.ShippingFlatRate, null, null, null);
        return new(zone.FreeAbove is { } above && subTotal > above ? 0 : zone.Fee, zone.Name, zone.MinDays, zone.MaxDays);
    }

    /// <summary>"Dhaka" covers "dhaka" and "Dhaka City", but not "North Dhakaram".</summary>
    private static bool Covers(DeliveryZone zone, string? place)
    {
        var text = Words(place);
        return text.Length > 2 && zone.Areas.Split([',', '\n', ';'], StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).Select(Words).Any(a => a.Length > 2 && text.Contains(a));
    }

    /// <summary>Lower case words, each with a space on both sides, so a search only finds whole words.</summary>
    private static string Words(string? v)
    {
        var sb = new StringBuilder(" ");
        foreach (var c in (v ?? "").ToLowerInvariant()) if (char.IsLetterOrDigit(c) || char.GetUnicodeCategory(c) is System.Globalization.UnicodeCategory.NonSpacingMark or System.Globalization.UnicodeCategory.SpacingCombiningMark) sb.Append(c); else if (sb[^1] != ' ') sb.Append(' ');
        if (sb[^1] != ' ') sb.Append(' ');
        return sb.ToString();
    }
}
