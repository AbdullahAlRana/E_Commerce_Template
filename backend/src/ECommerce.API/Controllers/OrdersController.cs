using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Orders;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class OrdersController : ControllerBase
{
    private readonly IOrderService _svc;
    private readonly IPaymentService _payments;
    public OrdersController(IOrderService svc, IPaymentService payments) { _svc = svc; _payments = payments; }

    private string UserId => User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
        ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value ?? string.Empty;
    private bool IsAdmin => User.Can("orders");

    [HttpGet("my")]
    public async Task<IActionResult> MyOrders([FromQuery] int page = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default)
        => Ok(await _svc.GetMyOrdersAsync(UserId, page, pageSize, ct));

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, CancellationToken ct = default)
    {
        var r = await _svc.GetByIdAsync(id, UserId, IsAdmin, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateOrderRequest request, CancellationToken ct = default)
        => Ok(await _svc.CreateOrderAsync(UserId, request, ct));

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id, CancellationToken ct = default)
    {
        // If a payment has just gone through, the order is paid and can't be cancelled here.
        await _payments.CheckOrderAsync(id, UserId, ct);
        return await _svc.CancelOwnAsync(id, UserId, ct) is { } order ? Ok(order) : NotFound();
    }

    /// <summary>A POST so that the email address never ends up in a URL or a log.</summary>
    [AllowAnonymous]
    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting("shopper-request")]
    [HttpPost("track")]
    public async Task<IActionResult> Track(TrackOrderRequest request, CancellationToken ct = default)
        => await _svc.TrackAsync(request.OrderNumber, request.Email, ct) is { } order ? Ok(order)
            : NotFound(new { message = "We couldn’t find an order with that number and email. Check both against your confirmation email." });

    // Admin
    [Authorize(Roles = "Admin")]
    [HttpGet("export")]
    public async Task<IActionResult> Export([FromQuery] ECommerce.Domain.Enums.OrderStatus? status = null, [FromQuery] string? search = null, CancellationToken ct = default)
        => File(await _svc.ExportCsvAsync(status, search, ct), "text/csv", $"orders-{DateTime.UtcNow:yyyy-MM-dd}.csv");

    [Authorize(Policy = "perm:orders")]
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] ECommerce.Domain.Enums.OrderStatus? status = null, [FromQuery] string? search = null, CancellationToken ct = default)
        => Ok(await _svc.GetAllAsync(page, pageSize, status, search, ct));

    [Authorize(Policy = "perm:orders")]
    [HttpGet("status-counts")]
    public async Task<IActionResult> StatusCounts(CancellationToken ct = default) => Ok(await _svc.GetStatusCountsAsync(ct));

    [Authorize(Policy = "perm:orders")]
    [HttpPut("{id:guid}/delivery")]
    public async Task<IActionResult> UpdateDelivery(Guid id, UpdateDeliveryRequest request, CancellationToken ct = default)
    {
        var r = await _svc.UpdateDeliveryAsync(id, request, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [Authorize(Policy = "perm:orders")]
    [HttpGet("courier")]
    public IActionResult Courier([FromServices] ECommerce.Infrastructure.Services.CourierService courier) => Ok(new { name = courier.Name });

    /// <summary>Books a parcel at the connected courier.</summary>
    [Authorize(Policy = "perm:orders")]
    [HttpPost("{id:guid}/courier")]
    public async Task<IActionResult> BookCourier(Guid id, [FromServices] ECommerce.Infrastructure.Services.CourierService courier, CancellationToken ct = default)
        => await courier.SendAsync(id, ct) ? Ok(await _svc.GetByIdAsync(id, UserId, true, ct)) : NotFound();

    [Authorize(Policy = "perm:orders")]
    [HttpPut("{id:guid}/status")]
    public async Task<IActionResult> UpdateStatus(Guid id, UpdateOrderStatusRequest request, CancellationToken ct = default)
    {
        if (!User.IsInRole("Admin") && (request.Status == ECommerce.Domain.Enums.OrderStatus.Refunded || request.PaymentStatus == ECommerce.Domain.Enums.PaymentStatus.Refunded))
            return Forbid();
        var r = await _svc.UpdateStatusAsync(id, request, ct);
        return r == null ? NotFound() : Ok(r);
    }
}
