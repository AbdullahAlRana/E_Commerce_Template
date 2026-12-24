using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public sealed record SeenError(string Source, string Kind, string Message, string? Detail, string? Url);

/// <summary>Collects unexpected errors, so the owner learns of them without reading server logs.</summary>
public static partial class ErrorReports
{
    /// <summary>Anyone can send storefront errors, so there is a limit to how many different ones are kept.</summary>
    private const int MaxOpenStoreErrors = 300;

    [GeneratedRegex(@"[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}|\d+|[?#][^\s:)]*")] private static partial Regex Varying();
    [GeneratedRegex(@"[?#][^\s:)]+")] private static partial Regex AfterPath();
    [GeneratedRegex(@"[\w.+-]+@[\w-]+\.[\w.]+")] private static partial Regex Emails();
    private static string? Cut(string? v, int max) { v = v?.Replace("\0", ""); return v == null || v.Length <= max ? v : v[..max]; }
    /// <summary>Addresses can hold keys and tokens after "?" or "#", and messages can hold email addresses.</summary>
    private static string? Clean(string? v) => v == null ? null : Emails().Replace(AfterPath().Replace(v, ""), "(email)");

    public static async Task SaveAsync(AppDbContext db, SeenError e, CancellationToken ct)
    {
        var place = e.Detail?.Split('\n').FirstOrDefault(l => l.TrimStart().StartsWith("at ")) ?? "";
        var print = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes($"{e.Source}|{e.Kind}|{Varying().Replace(e.Message, "#")}|{Varying().Replace(place, "#")}")));
        if (e.Source == "store" && !await db.ErrorReports.AnyAsync(r => r.Fingerprint == print, ct) && await db.ErrorReports.CountAsync(r => r.Source == "store" && r.ResolvedAt == null, ct) >= MaxOpenStoreErrors) return;
        var now = DateTime.UtcNow;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "ErrorReports" ("Fingerprint", "Source", "Message", "Detail", "Url", "Count", "FirstSeenAt", "LastSeenAt")
            VALUES ({print}, {e.Source}, {Cut(Clean(e.Message), 500)}, {Cut(Clean(e.Detail), 8000)}, {Cut(Clean(e.Url), 500)}, 1, {now}, {now})
            ON CONFLICT ("Fingerprint") DO UPDATE SET "Count" = "ErrorReports"."Count" + 1, "LastSeenAt" = {now}, "Url" = EXCLUDED."Url", "Detail" = EXCLUDED."Detail",
                "AlertedAt" = CASE WHEN "ErrorReports"."ResolvedAt" IS NULL THEN "ErrorReports"."AlertedAt" END, "ResolvedAt" = NULL
            """, ct);
    }
}

/// <summary>Picks up everything the API logs as an error, from requests and background work alike.</summary>
public sealed class ErrorLogProvider : ILoggerProvider
{
    // Bounded: a flood of errors must not eat the memory. What doesn't fit is still in the normal log.
    private readonly Channel<SeenError> _queue = Channel.CreateBounded<SeenError>(new BoundedChannelOptions(200) { FullMode = BoundedChannelFullMode.DropWrite });
    public ChannelReader<SeenError> Seen => _queue.Reader;
    public ILogger CreateLogger(string category) => new Log(category, _queue.Writer);
    public void Dispose() { }

    private sealed class Log(string category, ChannelWriter<SeenError> queue) : ILogger
    {
        // The database library reports failures its caller handles, and the exception page also reports refused requests.
        private readonly bool _skip = category.StartsWith("Microsoft.EntityFrameworkCore") || category.StartsWith("Microsoft.AspNetCore.Diagnostics") || category.StartsWith("Npgsql");
        public IDisposable? BeginScope<T>(T state) where T : notnull => null;
        public bool IsEnabled(LogLevel level) => !_skip && level >= LogLevel.Error && level != LogLevel.None;
        void ILogger.Log<T>(LogLevel level, EventId id, T state, Exception? e, Func<T, Exception?, string> format)
        {
            if (!IsEnabled(level) || e is OperationCanceledException) return;
            var said = format(state, e);
            queue.TryWrite(new("api", e?.GetType().Name ?? category, e == null ? said : $"{e.GetType().Name}: {e.Message}", $"{said}\n{category}\n{e}", null));
        }
    }
}
