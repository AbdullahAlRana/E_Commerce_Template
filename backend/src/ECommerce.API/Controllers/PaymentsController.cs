using System.Security.Claims;
using System.Text.Encodings.Web;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class PaymentsController(IPaymentService payments, IPaymentGateway gateway, IConfiguration config, IOrderService orders) : ControllerBase
{
    private string UserId => User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value ?? string.Empty;

    [AllowAnonymous]
    [HttpGet("options")]
    public IActionResult Options() => Ok(payments.Options);

    [HttpPost("orders/{orderId:guid}/start")]
    [EnableRateLimiting("payment")]
    public async Task<IActionResult> Start(Guid orderId, CancellationToken ct) => await payments.StartAsync(orderId, UserId, ct) is { } s ? Ok(s) : NotFound();

    /// <summary>The customer is back and the order still says unpaid: ask the gateway now.</summary>
    [HttpPost("orders/{orderId:guid}/check")]
    [EnableRateLimiting("payment")]
    public async Task<IActionResult> Check(Guid orderId, CancellationToken ct) => Ok(new { sure = await payments.CheckOrderAsync(orderId, UserId, ct) });

    /// <summary>The gateway sends the customer's browser here. Nothing in the form is trusted: the payment is looked up at the gateway.</summary>
    [AllowAnonymous]
    [HttpPost("return/{outcome:regex(^(success|failed|cancelled)$)}")]
    public async Task<IActionResult> Return(string outcome, CancellationToken ct)
    {
        var origin = (config["Authentication:FrontendOrigin"] ?? config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault() ?? "").TrimEnd('/');
        var result = await SettleFromFormAsync(ct);
        if (result is not { } r) return SeeOther($"{origin}/account/orders");
        var shown = r.State switch { GatewayState.Paid => "success", GatewayState.Unknown => "checking", _ => outcome == "cancelled" ? "cancelled" : "failed" };
        return SeeOther($"{origin}{(await orders.IsGuestAsync(r.OrderId, ct) ? "/guest-order" : "/account/orders")}/{r.OrderId}?payment={shown}");
    }

    /// <summary>The gateway's own notice, server to server.</summary>
    [AllowAnonymous]
    [HttpPost("ipn")]
    public async Task<IActionResult> Notice(CancellationToken ct)
        => await SettleFromFormAsync(ct) is { State: GatewayState.Unknown } ? StatusCode(StatusCodes.Status503ServiceUnavailable) : Ok();

    private async Task<(Guid OrderId, GatewayState State)?> SettleFromFormAsync(CancellationToken ct)
    {
        if (!Request.HasFormContentType) return null;
        var form = await Request.ReadFormAsync(ct);
        string id = form["tran_id"].ToString(), validation = form["val_id"].ToString();
        if (id.Length is 0 or > 30 || validation.Length > 200) return null;
        return await payments.SettleAsync(id, validation == "" ? null : validation, ct);
    }

    // 303: the browser must follow with a GET, not post the form again.
    private IActionResult SeeOther(string url) { Response.Headers.Location = url; return StatusCode(StatusCodes.Status303SeeOther); }

    // ---- Staff ----
    [Authorize(Policy = "perm:orders")]
    [HttpGet("orders/{orderId:guid}")]
    public async Task<IActionResult> ForOrder(Guid orderId, CancellationToken ct) => Ok(await payments.GetForOrderAsync(orderId, ct));

    [Authorize(Policy = "perm:orders")]
    [HttpPost("orders/{orderId:guid}/recheck")]
    public async Task<IActionResult> Recheck(Guid orderId, CancellationToken ct) { await payments.CheckOrderAsync(orderId, null, ct); return Ok(await payments.GetForOrderAsync(orderId, ct)); }

    [Authorize(Roles = "Admin")]
    [HttpPost("{id:guid}/refund")]
    public async Task<IActionResult> Refund(Guid id, RefundPaymentRequest request, CancellationToken ct) => Ok(await payments.RefundAsync(id, request, UserId, ct));

    [Authorize(Roles = "Admin")]
    [HttpPost("{id:guid}/accept")]
    public async Task<IActionResult> Accept(Guid id, CancellationToken ct) => Ok(await payments.AcceptAsync(id, ct));

    [Authorize(Roles = "Admin")]
    [HttpPut("refunds/{id:guid}")]
    public async Task<IActionResult> ResolveRefund(Guid id, ResolveRefundRequest request, CancellationToken ct) => Ok(await payments.ResolveRefundAsync(id, request.Returned, ct));

    // ---- The pretend gateway. It exists only in Development (see Program.cs). ----
    [AllowAnonymous]
    [HttpGet("test/{id}")]
    public IActionResult TestPage(string id)
    {
        if (gateway is not TestPaymentGateway test || test.Find(id) is not { } c) return NotFound();
        var e = HtmlEncoder.Default;
        string Button(string outcome, string label, string css) => $"<form method=\"post\" action=\"/api/payments/test/{e.Encode(id)}/{outcome}\"><input type=\"hidden\" name=\"tran_id\" value=\"{e.Encode(id)}\"><button class=\"{css}\">{label}</button></form>";
        return Content($$"""
            <!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test payment</title><style>
            body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f4f1;font:16px/1.5 system-ui,sans-serif;color:#1d241c}main{width:min(380px,calc(100vw - 32px));padding:28px;box-sizing:border-box;background:#fff;border-radius:16px;box-shadow:0 12px 40px #0001}
            h1{margin:0;font-size:34px;letter-spacing:-.03em}p{margin:4px 0 20px;color:#5c655a}.tag{display:inline-block;margin-bottom:18px;padding:4px 10px;border-radius:99px;background:#fdf0cf;color:#775000;font-size:13px;font-weight:600}
            button{width:100%;min-height:48px;margin-top:10px;border:1px solid #c9d1c5;border-radius:10px;background:#fff;font:600 15px system-ui,sans-serif;cursor:pointer}.pay{border-color:#2f5233;background:#2f5233;color:#fff}</style></head>
            <body><main><span class="tag">Test page, no real money</span><h1>{{c.Amount:N2}} {{e.Encode(c.Currency)}}</h1><p>Order {{e.Encode(c.OrderNumber)}}</p>
            {{Button("success", "Pay", "pay")}}{{Button("failed", "Decline the payment", "")}}{{Button("cancelled", "Go back without paying", "")}}</main></body></html>
            """, "text/html; charset=utf-8");
    }

    [AllowAnonymous]
    [HttpPost("test/{id}/{outcome:regex(^(success|failed|cancelled)$)}")]
    public IActionResult TestFinish(string id, string outcome)
    {
        if (gateway is not TestPaymentGateway test || test.Find(id) == null) return NotFound();
        test.Finish(id, outcome == "success");
        return RedirectPreserveMethod($"/api/payments/return/{outcome}");
    }
}
