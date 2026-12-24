using ECommerce.Application.DTOs.Settings;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

/// <summary>Loyalty points of online orders. The balance is the one the register uses: a customer is matched by their verified email address.</summary>
public static class Loyalty
{
    public static int PointsFor(decimal spend, StoreSettingsDto s) => (int)Math.Min(int.MaxValue, decimal.Floor(spend / s.LoyaltySpendPerPoint));

    public static async Task<LoyaltyMember?> FindAsync(AppDbContext db, string userId, CancellationToken ct)
    {
        var email = await db.Users.Where(u => u.Id == userId && u.EmailConfirmed).Select(u => u.NormalizedEmail).FirstOrDefaultAsync(ct);
        return email == null ? null : await db.LoyaltyMembers.FirstOrDefaultAsync(m => m.NormalizedEmail == email, ct);
    }

    /// <summary>Spends points as part of an order. Returns what they are worth, never more than what is left to pay for the items.</summary>
    public static async Task<(Guid MemberId, int Points, decimal Value)> RedeemAsync(AppDbContext db, string userId, int points, decimal left, StoreSettingsDto s, CancellationToken ct)
    {
        if (s.LoyaltyPointValue <= 0) throw new InvalidOperationException("Points can’t be used right now.");
        var member = await FindAsync(db, userId, ct);
        if (member == null || member.Points < points) throw new InvalidOperationException("You don’t have that many points any more. Check your points and try again.");
        points = (int)Math.Min(points, decimal.Floor(left / s.LoyaltyPointValue));
        if (points <= 0) return (member.Id, 0, 0);
        if (await db.LoyaltyMembers.Where(m => m.Id == member.Id && m.Points >= points).ExecuteUpdateAsync(x => x.SetProperty(m => m.Points, m => m.Points - points).SetProperty(m => m.UpdatedAt, DateTime.UtcNow), ct) != 1)
            throw new InvalidOperationException("You don’t have that many points any more. Check your points and try again.");
        return (member.Id, points, decimal.Round(points * s.LoyaltyPointValue, 2));
    }

    /// <summary>Points for a delivered order.</summary>
    public static async Task EarnAsync(AppDbContext db, Order o, StoreSettingsDto s, CancellationToken ct)
    {
        var spend = o.SubTotal - o.Discount;
        var user = await db.Users.AsNoTracking().Where(u => u.Id == o.UserId && u.EmailConfirmed).Select(u => new { u.Email, u.NormalizedEmail, Name = (u.FirstName + " " + u.LastName).Trim() }).FirstOrDefaultAsync(ct);
        if (spend <= 0 || user?.NormalizedEmail == null) return;
        // Creates the membership on a customer's first order, whoever gets there first.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "LoyaltyMembers" ("Id", "Name", "Email", "NormalizedEmail", "EligibleSpend", "Points", "CreatedAt", "IsDeleted")
            VALUES ({Guid.NewGuid()}, {user.Name}, {user.Email}, {user.NormalizedEmail}, 0, 0, {DateTime.UtcNow}, false) ON CONFLICT DO NOTHING
            """, ct);
        var id = await db.LoyaltyMembers.Where(m => m.NormalizedEmail == user.NormalizedEmail).Select(m => m.Id).FirstAsync(ct);
        var member = await LockAsync(db, id, ct);
        if (member == null) return;
        o.LoyaltyPointsEarned = PointsFor(member.EligibleSpend + spend, s) - PointsFor(member.EligibleSpend, s);
        o.LoyaltyMemberId = member.Id;
        member.EligibleSpend += spend;
        member.Points += o.LoyaltyPointsEarned;
        member.UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>Takes back the points of returned or refunded goods, and gives back points that were spent.</summary>
    public static async Task ReverseAsync(AppDbContext db, Order o, decimal spend, int giveBack, StoreSettingsDto s, CancellationToken ct)
    {
        if (o.LoyaltyMemberId is not { } id || (spend <= 0 && giveBack <= 0)) return;
        var member = await LockAsync(db, id, ct);
        if (member == null) return;
        var left = Math.Max(0, member.EligibleSpend - spend);
        var lost = PointsFor(member.EligibleSpend, s) - PointsFor(left, s);
        member.EligibleSpend = left;
        member.Points = Math.Max(0, member.Points - lost + giveBack);
        member.UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>The member as it is now, held until the transaction ends. Changing points without this could undo a change made at the same moment.</summary>
    internal static async Task<LoyaltyMember?> LockAsync(AppDbContext db, Guid id, CancellationToken ct)
    {
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"LoyaltyMembers\" WHERE \"Id\" = {id} FOR UPDATE", ct);
        var member = await db.LoyaltyMembers.FirstOrDefaultAsync(m => m.Id == id, ct);
        if (member != null) await db.Entry(member).ReloadAsync(ct);
        return member;
    }
}
