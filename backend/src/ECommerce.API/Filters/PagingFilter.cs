using Microsoft.AspNetCore.Mvc.Filters;

namespace ECommerce.API.Filters;

/// <summary>
/// Keeps every list endpoint's <c>page</c> and <c>pageSize</c> arguments in a safe range.
/// Without it, page=0 or pageSize=-1 make Skip/Take throw (500), and a huge pageSize loads whole tables.
/// </summary>
public sealed class PagingFilter : IActionFilter
{
    public const int MaxPageSize = 100;

    public void OnActionExecuting(ActionExecutingContext context)
    {
        if (context.ActionArguments.TryGetValue("page", out var page) && page is int p && p < 1)
            context.ActionArguments["page"] = 1;
        if (context.ActionArguments.TryGetValue("pageSize", out var size) && size is int s)
            context.ActionArguments["pageSize"] = Math.Clamp(s, 1, MaxPageSize);
    }

    public void OnActionExecuted(ActionExecutedContext context) { }
}
