using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Text;
using ECommerce.Application.Services.Interfaces;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public sealed class ConsoleEmailSender(ILogger<ConsoleEmailSender> logger) : IEmailSender
{
    public Task SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct = default)
    {
        logger.LogInformation("Development email to {Recipient}: {Subject}\n{Body}", recipient, subject, htmlBody);
        return Task.CompletedTask;
    }
}

public sealed class SmtpEmailSender(IConfiguration configuration) : IEmailSender
{
    public Task SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct = default) => SendAsync(recipient, subject, htmlBody, null, ct);
    public Task SendWithUnsubscribeAsync(string recipient, string subject, string htmlBody, string unsubscribeLink, CancellationToken ct = default) => SendAsync(recipient, subject, htmlBody, unsubscribeLink, ct);

    private async Task SendAsync(string recipient, string subject, string htmlBody, string? unsubscribeLink, CancellationToken ct)
    {
        var host = configuration["Email:Smtp:Host"] ?? throw new InvalidOperationException("Email SMTP host is not configured.");
        var port = int.TryParse(configuration["Email:Smtp:Port"], out var configuredPort) ? configuredPort : 587;
        var fromAddress = configuration["Email:Smtp:FromAddress"] ?? throw new InvalidOperationException("Email sender address is not configured.");
        using var message = new MailMessage
        {
            From = new MailAddress(fromAddress, configuration["Email:Smtp:FromName"] ?? "Everyday Shop"),
            Subject = subject,
            Body = htmlBody,
            IsBodyHtml = true
        };
        message.To.Add(recipient);
        if (unsubscribeLink != null) message.Headers.Add("List-Unsubscribe", $"<{unsubscribeLink}>");
        using var client = new SmtpClient(host, port)
        {
            EnableSsl = !bool.TryParse(configuration["Email:Smtp:EnableSsl"], out var enableSsl) || enableSsl
        };
        var username = configuration["Email:Smtp:Username"];
        var password = configuration["Email:Smtp:Password"];
        if (!string.IsNullOrWhiteSpace(username))
            client.Credentials = new NetworkCredential(username, password);
        await client.SendMailAsync(message, ct);
    }
}

public sealed class ConsoleSmsSender(ILogger<ConsoleSmsSender> logger) : ISmsSender
{
    public Task SendAsync(string phoneNumber, string message, CancellationToken ct = default)
    {
        logger.LogInformation("Development SMS to {PhoneNumber}: {Message}", phoneNumber, message);
        return Task.CompletedTask;
    }
}

public sealed class DisabledSmsSender : ISmsSender
{
    public Task SendAsync(string phoneNumber, string message, CancellationToken ct = default)
        => throw new InvalidOperationException("Phone verification is unavailable until an SMS provider is configured.");
}

public sealed class TwilioSmsSender(IConfiguration configuration, IHttpClientFactory httpClientFactory) : ISmsSender
{
    public async Task SendAsync(string phoneNumber, string message, CancellationToken ct = default)
    {
        var accountSid = configuration["Sms:Twilio:AccountSid"] ?? throw new InvalidOperationException("Twilio account SID is not configured.");
        var authToken = configuration["Sms:Twilio:AuthToken"] ?? throw new InvalidOperationException("Twilio auth token is not configured.");
        var fromNumber = configuration["Sms:Twilio:FromNumber"] ?? throw new InvalidOperationException("Twilio sender number is not configured.");
        var client = httpClientFactory.CreateClient(nameof(TwilioSmsSender));
        var credentials = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{accountSid}:{authToken}"));
        using var request = new HttpRequestMessage(HttpMethod.Post, $"https://api.twilio.com/2010-04-01/Accounts/{Uri.EscapeDataString(accountSid)}/Messages.json")
        {
            Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["From"] = fromNumber,
                ["To"] = phoneNumber,
                ["Body"] = message
            })
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic", credentials);
        using var response = await client.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode)
        {
            throw new HttpRequestException($"SMS delivery failed with status code {(int)response.StatusCode}.");
        }
    }
}
