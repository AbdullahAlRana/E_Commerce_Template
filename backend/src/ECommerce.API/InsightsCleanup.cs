using ECommerce.Application.Services.Interfaces;

namespace ECommerce.API;

/// <summary>Removes product visits and bag adds once a day when they are past their retention time.</summary>
public sealed class InsightsCleanup(IServiceScopeFactory scopes, ILogger<InsightsCleanup> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromDays(1));
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<IProductInsightsService>().DeleteOldAsync(stop);
            }
            catch (Exception e) when (e is not OperationCanceledException) { log.LogWarning(e, "Old product visits could not be removed. Trying again tomorrow."); }
        } while (await timer.WaitForNextTickAsync(stop));
    }
}
