using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Users;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Admin")]
public class UsersController : ControllerBase
{
    private readonly IUserService _svc;
    private readonly IAccountService _accounts;
    public UsersController(IUserService svc, IAccountService accounts) { _svc = svc; _accounts = accounts; }

    private string CurrentUserId => User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
        ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value ?? string.Empty;

    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null, [FromQuery] string? role = null, [FromQuery] bool? active = null, CancellationToken ct = default)
        => Ok(await _svc.GetAllAsync(page, pageSize, search, role, active, ct));

    [HttpGet("{id}")]
    public async Task<IActionResult> Get(string id, CancellationToken ct = default)
    {
        var r = await _svc.GetByIdAsync(id, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [HttpGet("{id}/details")]
    public async Task<IActionResult> Details(string id, CancellationToken ct = default)
    {
        var r = await _accounts.GetCustomerDetailsAsync(id, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [HttpPut("{id}")]
    public async Task<IActionResult> Update(string id, ECommerce.Application.DTOs.Account.AdminUpdateUserRequest request, CancellationToken ct = default)
    {
        var r = await _accounts.AdminUpdateAsync(id, request, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [HttpPost("{id}/password-reset")]
    public async Task<IActionResult> SendPasswordReset(string id, CancellationToken ct = default)
        => await _accounts.SendPasswordResetAsync(id, ct) ? Ok(new { message = "Password reset link sent." }) : NotFound();

    [HttpPost("{id}/verify-email")]
    public async Task<IActionResult> VerifyEmail(string id, CancellationToken ct = default)
        => await _accounts.MarkEmailVerifiedAsync(id, ct) ? NoContent() : NotFound();

    [HttpPost("{id}/sign-out")]
    public async Task<IActionResult> SignOut(string id, CancellationToken ct = default)
    {
        if (id == CurrentUserId) return BadRequest(new { message = "Use “Sign out of other devices” in your own account settings." });
        return await _accounts.SignOutEverywhereAsync(id, ct) ? NoContent() : NotFound();
    }

    [HttpPost("{id}/unlock")]
    public async Task<IActionResult> Unlock(string id, CancellationToken ct = default)
        => await _accounts.UnlockAsync(id, ct) ? NoContent() : NotFound();

    [HttpPut("{id}/active")]
    public async Task<IActionResult> SetActive(string id, [FromQuery] bool active, CancellationToken ct = default)
    {
        if (!active && id == CurrentUserId) return BadRequest(new { message = "You can't deactivate your own account." });
        return (await _svc.SetActiveAsync(id, active, ct)) ? NoContent() : NotFound();
    }

    [HttpPost("{id}/roles")]
    public async Task<IActionResult> AssignRole(string id, [FromQuery] string role, CancellationToken ct = default)
        => (await _svc.AssignRoleAsync(id, role, ct)) ? NoContent() : NotFound();

    [HttpDelete("{id}/roles")]
    public async Task<IActionResult> RemoveRole(string id, [FromQuery] string role, CancellationToken ct = default)
    {
        if (role == "Admin" && id == CurrentUserId) return BadRequest(new { message = "You can't remove your own admin access." });
        return (await _svc.RemoveRoleAsync(id, role, ct)) ? NoContent() : NotFound();
    }

    public sealed record PermissionsRequest(List<string> Permissions);

    [HttpPut("{id}/permissions")]
    public async Task<IActionResult> SetPermissions(string id, PermissionsRequest request, CancellationToken ct = default)
        => await _svc.SetPermissionsAsync(id, request.Permissions, ct) ? NoContent() : NotFound();

    [HttpPost("{id}/two-step/reset")]
    public async Task<IActionResult> ResetTwoStep(string id, CancellationToken ct = default)
    {
        if (id == CurrentUserId) return BadRequest(new { message = "Turn off two-step sign-in in your own account settings." });
        return await _svc.ResetTwoStepAsync(id, ct) ? NoContent() : NotFound();
    }
}
