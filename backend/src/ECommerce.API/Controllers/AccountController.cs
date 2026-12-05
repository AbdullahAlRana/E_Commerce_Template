using System.Text.Json;
using ECommerce.Application.DTOs.Account;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace ECommerce.API.Controllers;

/// <summary>The signed-in user's own account.</summary>
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class AccountController : ControllerBase
{
    private readonly IAccountService _svc;
    public AccountController(IAccountService svc) => _svc = svc;

    private string UserId => User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
        ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value ?? string.Empty;

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct) => Ok(await _svc.GetAsync(UserId, ct));

    [HttpPut]
    public async Task<IActionResult> Update(UpdateProfileRequest request, CancellationToken ct) => Ok(await _svc.UpdateProfileAsync(UserId, request, ct));

    [HttpPost("password")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest request, CancellationToken ct) => Ok(await _svc.ChangePasswordAsync(UserId, request, ct));

    [HttpPost("email")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<IActionResult> ChangeEmail(ChangeEmailRequest request, CancellationToken ct)
    {
        await _svc.RequestEmailChangeAsync(UserId, request, ct);
        return Ok(new { message = $"We sent a confirmation link to {request.NewEmail.Trim()}. Your email changes once you open it." });
    }

    /// <summary>Opened from the link in the email, possibly in a browser that isn't signed in.</summary>
    [AllowAnonymous]
    [HttpPost("email/confirm")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<IActionResult> ConfirmEmail(ConfirmEmailChangeRequest request, CancellationToken ct)
    {
        await _svc.ConfirmEmailChangeAsync(request, ct);
        return Ok(new { message = "Your email address has been updated. Sign in with your new address." });
    }

    [HttpPost("sign-out-others")]
    public async Task<IActionResult> SignOutOthers(CancellationToken ct) => Ok(await _svc.SignOutOtherSessionsAsync(UserId, ct));

    [HttpGet("export")]
    public async Task<IActionResult> Export(CancellationToken ct)
    {
        var data = await _svc.ExportAsync(UserId, ct);
        var json = JsonSerializer.SerializeToUtf8Bytes(data, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true });
        return File(json, "application/json", $"everyday-account-{DateTime.UtcNow:yyyyMMdd}.json");
    }

    [HttpPost("delete")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<IActionResult> Delete(DeleteAccountRequest request, CancellationToken ct)
    {
        await _svc.DeleteAsync(UserId, request, ct);
        return NoContent();
    }
}
