using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Policy = "perm:reports")]
public class DashboardController : ControllerBase
{
    private readonly IDashboardService _svc;
    private readonly IProductInsightsService _insights;
    public DashboardController(IDashboardService svc, IProductInsightsService insights) { _svc = svc; _insights = insights; }

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct = default) => Ok(await _svc.GetStatsAsync(ct));

    /// <summary>Which products are being looked at, added to bags and ordered.</summary>
    [HttpGet("insights")]
    public async Task<IActionResult> Insights([FromQuery] int days = 7, CancellationToken ct = default) => Ok(await _insights.GetStoreAsync(days, ct));
}