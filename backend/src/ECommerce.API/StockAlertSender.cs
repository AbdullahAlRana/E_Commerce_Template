using ECommerce.Application.Services.Interfaces;

namespace ECommerce.API;

/// <summary>Every two minutes, emails shoppers whose product is back. Watching the stock itself covers restocks from any source: Studio, returns, refunds and cancelled orders. Once an hour it also asks for reviews of delivered orders.</summary>
public sealed class StockAlertSender(IServiceScopeFactory scopes, ILogger<StockAlertSender> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        var ticks = 0;
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(2));
        while (await timer.WaitForNextTickAsync(stop))
        {
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<IStockAlertService>().SendDueAsync(stop);
                if (ticks++ % 30 == 0) await scope.ServiceProvider.GetRequiredService<INotificationService>().SendReviewRemindersAsync(stop);
            }
            catch (Exception e) when (e is not OperationCanceledException || !stop.IsCancellationRequested) { log.LogWarning(e, "Back-in-stock emails or review reminders could not be sent. Trying again in two minutes."); }
        }
    }
}
