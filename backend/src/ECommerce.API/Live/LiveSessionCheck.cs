using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.API.Live;

/// <summary>
/// Closes the live connection of anybody who was blocked, signed out or given other permissions since it opened. Their browser
/// connects again, and gets what the account may see now. Reads the database, so it doesn't matter which server made the change.
/// </summary>
public sealed class LiveSessionCheck(LivePresence presence, IServiceScopeFactory scopes, ILogger<LiveSessionCheck> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(20));
        while (await timer.WaitForNextTickAsync(stop))
            try { await CheckAsync(stop); }
            catch (Exception e) when (e is not OperationCanceledException || !stop.IsCancellationRequested) { log.LogWarning(e, "Live connections could not be checked. Trying again shortly."); }
    }

    public async Task CheckAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        foreach (var some in presence.Sessions.GroupBy(s => s.UserId).Chunk(500))
        {
            var ids = some.Select(g => g.Key).ToList();
            var valid = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id) && u.IsActive).Select(u => new { u.Id, u.SecurityStamp, u.Permissions }).ToDictionaryAsync(u => u.Id, ct);
            foreach (var s in some.SelectMany(g => g)) if (!valid.TryGetValue(s.UserId, out var now) || now.SecurityStamp != s.Stamp || now.Permissions != s.Permissions) s.Close();
        }
    }
}
