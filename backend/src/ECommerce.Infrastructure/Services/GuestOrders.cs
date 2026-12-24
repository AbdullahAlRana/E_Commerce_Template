using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public static class GuestOrders
{
    /// <summary>Moves orders placed without an account to the account that has now proved it owns the address. The private link keeps working.</summary>
    public static async Task AttachAsync(AppDbContext db, string userId, string? email, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(email)) return;
        var address = email.Trim().ToUpperInvariant();
        var orders = await db.Orders.Where(o => o.GuestEmail != null && o.GuestEmail.ToUpper() == address).Include(o => o.ShippingAddress).Include(o => o.Returns).ToListAsync(ct);
        if (orders.Count == 0) return;
        foreach (var o in orders)
        {
            o.UserId = userId; o.GuestEmail = null; o.UpdatedAt = DateTime.UtcNow;
            if (o.ShippingAddress != null) o.ShippingAddress.UserId = userId;
            foreach (var r in o.Returns) r.UserId = userId;
        }
        await db.SaveChangesAsync(ct);
    }
}
