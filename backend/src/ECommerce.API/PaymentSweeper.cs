using ECommerce.Application.Services.Interfaces;

namespace ECommerce.API;

/// <summary>Every two minutes: settles payments whose notice got lost, cancels online orders nobody paid and follows refunds. Safe to run on several servers, because each change locks its order.</summary>
public sealed class PaymentSweeper(IServiceScopeFactory scopes, ILogger<PaymentSweeper> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(2));
        while (await timer.WaitForNextTickAsync(stop))
        {
            try { using var scope = scopes.CreateScope(); await scope.ServiceProvider.GetRequiredService<IPaymentService>().SweepAsync(stop); }
            catch (Exception e) when (e is not OperationCanceledException || !stop.IsCancellationRequested) { log.LogWarning(e, "Payments could not be checked. Trying again in two minutes."); }
        }
    }
}
