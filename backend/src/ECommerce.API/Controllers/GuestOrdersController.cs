using ECommerce.Application.DTOs.Orders;
using ECommerce.Application.DTOs.Returns;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace ECommerce.API.Controllers;

/// <summary>Orders without an account. Whoever holds the secret key of an order, from the confirmation email, may see and manage it.</summary>
[ApiController]
[Route("api/guest-orders")]
public sealed class GuestOrdersController(IOrderService orders, IPaymentService payments, IReturnService returns) : ControllerBase
{
    private const string Key = "X-Order-Key";
    private IActionResult Unknown() => NotFound(new { message = "This order link isn’t valid. Open it from your confirmation email." });

    [HttpPost]
    [EnableRateLimiting("guest-order")]
    public async Task<IActionResult> Create(GuestOrderRequest request, CancellationToken ct) => Ok(await orders.CreateGuestOrderAsync(request, ct));

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, [FromHeader(Name = Key)] string? key, CancellationToken ct)
        => await orders.GuestIdAsync(id, key, ct) is { } who && await orders.GetByIdAsync(id, who, false, ct) is { } o ? Ok(o) : Unknown();

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id, [FromHeader(Name = Key)] string? key, CancellationToken ct)
    {
        if (await orders.GuestIdAsync(id, key, ct) is not { } who) return Unknown();
        await payments.CheckOrderAsync(id, who, ct);
        return await orders.CancelOwnAsync(id, who, ct) is { } o ? Ok(o) : Unknown();
    }

    [HttpPost("{id:guid}/pay")]
    [EnableRateLimiting("payment")]
    public async Task<IActionResult> Pay(Guid id, [FromHeader(Name = Key)] string? key, CancellationToken ct)
        => await orders.GuestIdAsync(id, key, ct) is { } who && await payments.StartAsync(id, who, ct) is { } s ? Ok(s) : Unknown();

    [HttpPost("{id:guid}/check")]
    [EnableRateLimiting("payment")]
    public async Task<IActionResult> Check(Guid id, [FromHeader(Name = Key)] string? key, CancellationToken ct)
        => await orders.GuestIdAsync(id, key, ct) is { } who ? Ok(new { sure = await payments.CheckOrderAsync(id, who, ct) }) : Unknown();

    [HttpGet("{id:guid}/returns")]
    public async Task<IActionResult> Returns(Guid id, [FromHeader(Name = Key)] string? key, CancellationToken ct)
        => await orders.GuestIdAsync(id, key, ct) is { } who ? Ok(await returns.GetForOrderAsync(id, who, false, ct)) : Unknown();

    [HttpPost("{id:guid}/returns")]
    public async Task<IActionResult> Return(Guid id, [FromHeader(Name = Key)] string? key, CreateReturnRequest request, CancellationToken ct)
        => await orders.GuestIdAsync(id, key, ct) is { } who ? Ok(await returns.CreateAsync(who, id, request, ct)) : Unknown();

    [HttpPost("{id:guid}/returns/{returnId:guid}/cancel")]
    public async Task<IActionResult> CancelReturn(Guid id, Guid returnId, [FromHeader(Name = Key)] string? key, CancellationToken ct)
        => await orders.GuestIdAsync(id, key, ct) is { } who && (await returns.GetForOrderAsync(id, who, false, ct)).Any(r => r.Id == returnId) && await returns.CancelAsync(returnId, who, ct) is { } r ? Ok(r) : Unknown();
}
