using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public sealed record Parcel(string OrderNumber, string Name, string Phone, string Address, decimal Collect, string? Note);
public sealed record ParcelReceipt(string Reference, string TrackingCode);

/// <summary>A delivery company that takes orders over the internet.</summary>
public interface ICourier
{
    /// <summary>Empty when none is set up.</summary>
    string Name { get; }
    string TrackingUrl { get; }
    Task<ParcelReceipt> SendAsync(Parcel parcel, CancellationToken ct);
}

public sealed class NoCourier : ICourier
{
    public string Name => ""; public string TrackingUrl => "";
    public Task<ParcelReceipt> SendAsync(Parcel parcel, CancellationToken ct) => throw new InvalidOperationException("No courier is connected.");
}

/// <summary>
/// Steadfast (Bangladesh). NOT TRIED against the real service: its API documentation isn't public, so the address, the headers and
/// the field names below must be compared with the documentation in your Steadfast account before this is switched on.
/// </summary>
public sealed partial class SteadfastCourier(HttpClient http) : ICourier
{
    public string Name => "Steadfast";
    public string TrackingUrl => "https://steadfast.com.bd/t/{tracking}";
    [GeneratedRegex(@"^01\d{9}$")] private static partial Regex LocalPhone();

    public async Task<ParcelReceipt> SendAsync(Parcel p, CancellationToken ct)
    {
        var phone = new string(p.Phone.Where(char.IsAsciiDigit).ToArray());
        if (phone.StartsWith("880")) phone = phone[2..];
        if (!LocalPhone().IsMatch(phone)) throw new InvalidOperationException("Steadfast needs a Bangladeshi phone number with 11 digits. Correct the number, or book this parcel by hand.");
        HttpResponseMessage answer;
        try { answer = await http.PostAsJsonAsync("create_order", new { invoice = p.OrderNumber, recipient_name = Cut(p.Name, 100), recipient_phone = phone, recipient_address = Cut(p.Address, 250), cod_amount = p.Collect, note = Cut(p.Note ?? "", 250) }, ct); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested) { throw new InvalidOperationException("Steadfast didn’t answer, so it isn’t known whether the parcel was booked. Look in your Steadfast account before trying again."); }
        using (answer)
        {
            var text = await answer.Content.ReadAsStringAsync(ct);
            try
            {
                using var json = JsonDocument.Parse(text);
                if (answer.IsSuccessStatusCode && json.RootElement.TryGetProperty("consignment", out var c) && c.TryGetProperty("consignment_id", out var id) && c.TryGetProperty("tracking_code", out var code)) return new(id.ToString(), code.ToString());
                if (json.RootElement.TryGetProperty("message", out var m)) throw new InvalidOperationException($"Steadfast refused the parcel: {Cut(m.ToString(), 200)}");
            }
            catch (JsonException) { /* reported below */ }
            throw new InvalidOperationException($"Steadfast refused the parcel (code {(int)answer.StatusCode}). Check your Steadfast account.");
        }
    }
    private static string Cut(string v, int max) => v.Length <= max ? v : v[..max];
}

public sealed class CourierService(AppDbContext db, ICourier courier)
{
    public string Name => courier.Name;

    public async Task<bool> SendAsync(Guid orderId, CancellationToken ct)
    {
        var o = await db.Orders.Include(x => x.ShippingAddress).Include(x => x.DeliveryPartner).FirstOrDefaultAsync(x => x.Id == orderId && !x.IsDeleted && x.PosTransactionId == null, ct);
        if (o == null) return false;
        if (o.Status is not (OrderStatus.Confirmed or OrderStatus.Processing)) throw new InvalidOperationException("Confirm the order before you book the courier.");
        if (o.PaymentMethod == PaymentMethod.Online && o.PaymentStatus != PaymentStatus.Paid) throw new InvalidOperationException("This order hasn’t been paid yet.");
        var a = o.ShippingAddress ?? throw new InvalidOperationException("This order has no address.");
        // Claimed first, so a double click can't book two parcels.
        const string busy = "booking";
        if (await db.Orders.Where(x => x.Id == orderId && x.CourierReference == null).ExecuteUpdateAsync(s => s.SetProperty(x => x.CourierReference, busy), ct) != 1) throw new InvalidOperationException("A parcel was already booked for this order.");
        try
        {
            var r = await courier.SendAsync(new(o.OrderNumber, a.FullName, a.Phone, string.Join(", ", new[] { a.Street, a.City, a.State, a.ZipCode }.Where(v => !string.IsNullOrWhiteSpace(v))), o.PaymentStatus == PaymentStatus.Paid ? 0 : o.Total, o.Notes), CancellationToken.None); // closing the page must not leave the booking half done
            var partner = await db.DeliveryPartners.FirstOrDefaultAsync(p => p.Name == courier.Name && !p.IsDeleted, CancellationToken.None);
            if (partner == null) db.DeliveryPartners.Add(partner = new() { Name = courier.Name, TrackingUrlTemplate = courier.TrackingUrl, IsActive = true });
            o.CourierReference = r.Reference; o.TrackingNumber = r.TrackingCode; o.DeliveryPartnerId = partner.Id; o.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(CancellationToken.None);
        }
        catch (InvalidOperationException) { await db.Orders.Where(x => x.Id == orderId && x.CourierReference == busy).ExecuteUpdateAsync(s => s.SetProperty(x => x.CourierReference, (string?)null), CancellationToken.None); throw; }
        return true;
    }
}
