using System.Security.Claims;
using ECommerce.Application.DTOs.Pos;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace ECommerce.API.Controllers;

/// <summary>Turns a broken POS rule into its status code and a message the register can show.</summary>
public sealed class PosExceptionFilterAttribute : ExceptionFilterAttribute
{
    public override void OnException(ExceptionContext context)
    {
        if (context.Exception is not PosException e) return;
        context.Result = new ObjectResult(new { message = e.Message, details = e.Details }) { StatusCode = e.StatusCode };
        context.ExceptionHandled = true;
    }
}

[ApiController]
[Route("api/pos")]
[Authorize(Roles = "Admin,Employee")]
[PosExceptionFilter]
public sealed class PosController : ControllerBase
{
    private readonly IPosService _pos;
    private readonly IStoreSettingsService _settings;
    public PosController(IPosService pos, IStoreSettingsService settings) { _pos = pos; _settings = settings; }

    private PosActor Actor => new(
        User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue("sub") ?? throw new UnauthorizedAccessException("Sign in again."),
        User.IsInRole("Admin"));

    [HttpGet("config")]
    public async Task<IActionResult> GetConfig(CancellationToken ct) => Ok(await _settings.GetAsync(ct));

    [HttpGet("membership")]
    public async Task<IActionResult> LookupMembership([FromQuery] string? email, [FromQuery] string? phone, CancellationToken ct)
        => Ok(await _pos.LookupMembershipAsync(email, phone, ct));

    [HttpPost("sales")]
    public async Task<IActionResult> RecordSale(PosSaleRequest request, CancellationToken ct) => Ok(await _pos.RecordSaleAsync(Actor, request, ct));

    [HttpGet("sales")]
    public async Task<IActionResult> Sales([FromQuery] string? search, [FromQuery] Guid? shiftId, [FromQuery] bool review = false, [FromQuery] int page = 1, [FromQuery] int pageSize = 25, CancellationToken ct = default)
        => Ok(await _pos.GetSalesAsync(search, shiftId, review, page, pageSize, ct));

    [HttpGet("sales/{id:guid}")]
    public async Task<IActionResult> Sale(Guid id, CancellationToken ct) => await _pos.GetSaleAsync(id, ct) is { } sale ? Ok(sale) : NotFound(new { message = "Sale not found." });

    [HttpPost("sales/{id:guid}/refunds/preview")]
    public async Task<IActionResult> PreviewRefund(Guid id, PosRefundPreviewRequest request, CancellationToken ct)
        => Ok(new { amount = await _pos.PreviewRefundAsync(id, request, ct) });

    [HttpPost("sales/{id:guid}/refunds")]
    public async Task<IActionResult> Refund(Guid id, PosRefundRequest request, CancellationToken ct) => Ok(await _pos.RefundAsync(Actor, id, request, ct));

    [HttpPost("sales/{id:guid}/email")]
    public async Task<IActionResult> EmailReceipt(Guid id, EmailReceiptRequest request, CancellationToken ct)
    {
        await _pos.EmailReceiptAsync(id, request.Email, ct);
        return NoContent();
    }

    [Authorize(Roles = "Admin")]
    [HttpPost("sales/{id:guid}/reviewed")]
    public async Task<IActionResult> MarkReviewed(Guid id, CancellationToken ct)
    {
        await _pos.ClearReviewAsync(id, ct);
        return NoContent();
    }

    /// <summary>The open shift on a register, or 204 when its drawer is closed.</summary>
    [HttpGet("shifts/current")]
    public async Task<IActionResult> CurrentShift([FromQuery] string register, CancellationToken ct)
        => await _pos.GetCurrentShiftAsync(register, ct) is { } shift ? Ok(shift) : NoContent();

    [HttpGet("shifts")]
    public async Task<IActionResult> Shifts([FromQuery] int page = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default)
        => Ok(await _pos.GetShiftsAsync(Actor, page, pageSize, ct));

    [HttpPost("shifts")]
    public async Task<IActionResult> OpenShift(OpenShiftRequest request, CancellationToken ct) => Ok(await _pos.OpenShiftAsync(Actor, request, ct));

    [HttpGet("shifts/{id:guid}")]
    public async Task<IActionResult> ShiftReport(Guid id, CancellationToken ct) => Ok(await _pos.GetShiftReportAsync(Actor, id, ct));

    [HttpPost("shifts/{id:guid}/movements")]
    public async Task<IActionResult> AddMovement(Guid id, CashMovementRequest request, CancellationToken ct) => Ok(await _pos.AddMovementAsync(Actor, id, request, ct));

    [HttpPost("shifts/{id:guid}/close")]
    public async Task<IActionResult> CloseShift(Guid id, CloseShiftRequest request, CancellationToken ct) => Ok(await _pos.CloseShiftAsync(Actor, id, request, ct));
}
