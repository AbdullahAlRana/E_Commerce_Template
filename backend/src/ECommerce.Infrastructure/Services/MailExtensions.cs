using ECommerce.Application.Services.Interfaces;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public static class MailExtensions
{
    /// <summary>For messages about something that already happened: a mail problem is logged, but doesn't undo or hide it, nor keep others from their mail.</summary>
    public static async Task<bool> TrySendAsync(this IEmailSender email, ILogger log, string to, string subject, string body, CancellationToken ct)
    {
        try { await email.SendAsync(to, subject, body, ct); return true; }
        catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested) { log.LogError(e, "The email “{Subject}” could not be sent.", subject); return false; }
    }
}
