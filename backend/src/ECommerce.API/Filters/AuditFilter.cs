using System.Text.Json;
using System.Text.Json.Nodes;
using ECommerce.Application.Common;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Infrastructure;

namespace ECommerce.API.Filters;

/// <summary>Keeps a record of everything staff change, and tells the stock history who is acting.</summary>
public sealed class AuditFilter(AppDbContext db, IServiceScopeFactory scopes, ILogger<AuditFilter> log) : IAsyncActionFilter
{
    // What staff do as shoppers, and clicks that change nothing worth looking up.
    private static readonly HashSet<string> NotStaffWork = ["Cart", "Wishlist", "Notifications", "ProductInsights", "Auth", "Account", "Addresses", "Newsletter", "Errors", "Delivery", "GuestOrders"];
    private static readonly HashSet<string> Trivial = ["Chat.Read", "Chat.ReadByStaff", "Pos.PreviewRefund", "Coupons.Validate", "Orders.Track"];
    private static readonly string[] Secret = ["password", "token", "secret", "apikey"];

    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var http = context.HttpContext; var user = http.User;
        db.ActorId = user.Id();
        if (HttpMethods.IsGet(http.Request.Method) || HttpMethods.IsHead(http.Request.Method) || !user.IsStaff() || context.ActionDescriptor is not ControllerActionDescriptor action
            || NotStaffWork.Contains(action.ControllerName) || Trivial.Contains($"{action.ControllerName}.{action.ActionName}")) { await next(); return; }

        // Only what the browser sent, not the services the action asked for.
        var sent = action.Parameters.Where(p => p.BindingInfo?.BindingSource != Microsoft.AspNetCore.Mvc.ModelBinding.BindingSource.Services).Select(p => p.Name).ToHashSet();
        var details = Describe(context.ActionArguments.Where(a => sent.Contains(a.Key)));
        var done = await next();
        var status = done.Exception != null && !done.ExceptionHandled ? done.Exception is InvalidOperationException ? 400 : done.Exception is UnauthorizedAccessException ? 401 : 500 : (done.Result as IStatusCodeActionResult)?.StatusCode ?? 200;
        try
        {
            using var scope = scopes.CreateScope();
            var own = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            own.AuditEntries.Add(new AuditEntry
            {
                UserId = user.Id()!, UserName = Cut($"{user.FindFirst(System.Security.Claims.ClaimTypes.GivenName)?.Value} {user.FindFirst(System.Security.Claims.ClaimTypes.Surname)?.Value}".Trim(), 200) ?? "",
                Area = Cut(action.ControllerName, 60)!, Action = Cut(action.ActionName, 80)!, TargetId = Cut(context.RouteData.Values.Where(v => v.Key is not ("controller" or "action")).Select(v => v.Value?.ToString()).FirstOrDefault(v => !string.IsNullOrEmpty(v)), 200),
                Details = Cut(details, 2000), StatusCode = status, IpAddress = Cut(http.Connection.RemoteIpAddress?.ToString(), 60)
            });
            await own.SaveChangesAsync(CancellationToken.None);
        }
        catch (Exception e) { log.LogError(e, "A staff action could not be written to the activity log."); }
    }

    private static string? Describe(IEnumerable<KeyValuePair<string, object?>> arguments)
    {
        var o = new JsonObject();
        foreach (var (name, value) in arguments)
        {
            if (value is null or CancellationToken) continue;
            if (value is IFormFile f) { o[name] = f.FileName; continue; }
            try { o[name] = JsonSerializer.SerializeToNode(value, JsonSerializerOptions.Web); } catch (Exception e) when (e is NotSupportedException or JsonException) { continue; }
        }
        Hide(o);
        return o.Count == 0 ? null : o.ToJsonString();
    }

    private static void Hide(JsonNode? node)
    {
        if (node is JsonArray list) foreach (var n in list) Hide(n);
        if (node is not JsonObject o) return;
        foreach (var name in o.Select(p => p.Key).ToList())
            if (Secret.Any(s => name.Contains(s, StringComparison.OrdinalIgnoreCase))) o[name] = "(hidden)"; else Hide(o[name]);
    }

    private static string? Cut(string? v, int max) => v == null || v.Length <= max ? v : v[..max];
}
