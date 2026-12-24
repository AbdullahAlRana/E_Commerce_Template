using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ECommerce.Application.Common;
using ECommerce.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/settings")]
public sealed class SettingsController : ControllerBase
{
    private readonly IStoreSettingsService _settings;
    public SettingsController(IStoreSettingsService settings) => _settings = settings;

    /// <summary>Public: the storefront needs currency, language, tax and shipping rules.</summary>
    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct) => Ok(await _settings.GetAsync(ct));

    [Authorize(Roles = "Admin")]
    [HttpPut]
    public async Task<IActionResult> Update(UpdateStoreSettingsRequest request, [FromServices] UserManager<ApplicationUser> users, CancellationToken ct)
    {
        // Otherwise the administrator who turns it on would lock themself out.
        if (request.RequireStaffTwoStep && !(await _settings.GetAsync(ct)).RequireStaffTwoStep && (await users.GetUserAsync(User) ?? await users.FindByIdAsync(User.Id()!)) is not { TwoFactorEnabled: true })
            return BadRequest(new { message = "Set up two-step sign-in on your own account first. Then you can require it from everyone." });
        return Ok(await _settings.UpdateAsync(request, ct));
    }
}
