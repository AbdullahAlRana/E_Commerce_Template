using System.Text.Encodings.Web;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Persistence;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.API;

/// <summary>Regular background work. Every job marks what it is about to do in the database, so several servers can run it side by side.</summary>
public sealed class StoreJobs(IServiceScopeFactory scopes, ILogger<StoreJobs> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        for (var minute = 0; await timer.WaitForNextTickAsync(stop); minute++)
        {
            await RunAsync<Campaigns>("Newsletters", j => j.SendDueAsync(stop), stop);
            if (minute % 10 == 0) await RunAsync<BagReminders>("Bag reminders", j => j.SendDueAsync(stop), stop);
            if (minute % 60 == 1) await RunAsync<InventoryService>("Low-stock warnings", j => j.WarnAsync(stop), stop);
            if (minute % 5 == 2) await RunAsync<ErrorAlerts>("Error alerts", j => j.SendAsync(stop), stop);
            if (minute % 1440 == 3) await RunAsync<ErrorAlerts>("Clean-up", j => j.CleanUpAsync(stop), stop);
        }
    }

    private async Task RunAsync<T>(string name, Func<T, Task> work, CancellationToken stop) where T : notnull
    {
        try { using var scope = scopes.CreateScope(); await work(scope.ServiceProvider.GetRequiredService<T>()); }
        catch (Exception e) when (e is not OperationCanceledException || !stop.IsCancellationRequested) { log.LogError(e, "{Job} did not run. Trying again later.", name); }
    }
}

/// <summary>Writes collected errors to the database.</summary>
public sealed class ErrorSaver(ErrorLogProvider errors, IServiceScopeFactory scopes) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        await foreach (var e in errors.Seen.ReadAllAsync(stop))
            // Not logged as an error when it fails, or it would go round in circles. The original is in the normal log.
            try { using var scope = scopes.CreateScope(); await ErrorReports.SaveAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>(), e, stop); }
            catch (Exception x) when (x is not OperationCanceledException || !stop.IsCancellationRequested) { await Task.Delay(1000, stop); }
    }
}

public sealed class ErrorAlerts(AppDbContext db, IEmailSender email, IStoreSettingsService settings, SiteLinks links, ILogger<ErrorAlerts> log)
{
    /// <summary>Tells administrators about new errors, in one email and at most once an hour.</summary>
    public async Task SendAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        if (await db.ErrorReports.AnyAsync(r => r.AlertedAt > now.AddHours(-1), ct)) return;
        var fresh = await db.ErrorReports.AsNoTracking().Where(r => r.AlertedAt == null && r.ResolvedAt == null).OrderByDescending(r => r.Count).Take(20).ToListAsync(ct);
        var ids = fresh.Select(r => r.Id).ToList();
        if (ids.Count == 0 || await db.ErrorReports.Where(r => ids.Contains(r.Id) && r.AlertedAt == null).ExecuteUpdateAsync(x => x.SetProperty(r => r.AlertedAt, now), ct) == 0) return;
        var enc = HtmlEncoder.Default;
        var list = string.Concat(fresh.Select(r => $"<li>{enc.Encode(r.Message)} ({r.Count}×, {(r.Source == "api" ? "server" : "storefront")})</li>"));
        foreach (var to in await StaffEmails.WithAsync(db, null, ct)) await email.TrySendAsync(log, to, $"New errors at {(await settings.GetAsync(ct)).StoreName}", $"<p>Something went wrong in your store:</p><ul>{list}</ul><p><a href=\"{enc.Encode(links.To("/admin/system"))}\">See the details</a></p>", ct);
    }

    public async Task CleanUpAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        await db.ErrorReports.Where(r => r.LastSeenAt < now.AddDays(-90)).ExecuteDeleteAsync(ct);
        await db.UserSessions.Where(s => s.ExpiresAt < now).ExecuteDeleteAsync(ct);
        await db.AuditEntries.Where(a => a.CreatedAt < now.AddYears(-1)).ExecuteDeleteAsync(ct);
    }
}
