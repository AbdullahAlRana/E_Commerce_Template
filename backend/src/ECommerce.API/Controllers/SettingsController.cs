using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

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
    public async Task<IActionResult> Update(UpdateStoreSettingsRequest request, CancellationToken ct) => Ok(await _settings.UpdateAsync(request, ct));
}
