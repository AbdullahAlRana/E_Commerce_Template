using ECommerce.Application.Common;
using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/campaigns")]
[Authorize(Policy = "perm:marketing")]
public sealed class CampaignsController(Campaigns campaigns) : ControllerBase
{
    public sealed record ScheduleRequest(DateTime? At);

    [HttpGet]
    public async Task<IActionResult> All(CancellationToken ct) => Ok(new { readers = await campaigns.CountReadersAsync(ct), items = await campaigns.GetAllAsync(ct) });
    [HttpPost]
    public async Task<IActionResult> Create(CampaignRequest r, CancellationToken ct) => Ok(new { id = await campaigns.SaveAsync(null, r, ct) });
    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, CampaignRequest r, CancellationToken ct) => await campaigns.SaveAsync(id, r, ct) is { } x ? Ok(new { id = x }) : NotFound();
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct) => await campaigns.DeleteAsync(id, ct) ? NoContent() : NotFound();
    /// <summary>Sends a copy to the person who is signed in.</summary>
    [HttpPost("{id:guid}/test")]
    public async Task<IActionResult> Test(Guid id, CancellationToken ct)
    {
        var to = User.FindFirst(System.Security.Claims.ClaimTypes.Email)?.Value ?? User.FindFirst("email")?.Value ?? throw new InvalidOperationException("Your account has no email address.");
        await campaigns.TestAsync(id, to, ct);
        return Ok(new { message = $"Sent to {to}." });
    }
    [HttpPost("{id:guid}/schedule")]
    public async Task<IActionResult> Schedule(Guid id, ScheduleRequest r, CancellationToken ct) { await campaigns.ScheduleAsync(id, r.At, ct); return NoContent(); }
    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id, CancellationToken ct) { await campaigns.CancelAsync(id, ct); return NoContent(); }
}

[ApiController]
[Route("api/bag-reminders")]
public sealed class BagRemindersController(BagReminders reminders) : ControllerBase
{
    public sealed record StopRequest([System.ComponentModel.DataAnnotations.Required, System.ComponentModel.DataAnnotations.MaxLength(64)] string Token);
    [HttpPost("stop")]
    [EnableRateLimiting("shopper-request")]
    public async Task<IActionResult> Stop(StopRequest r, CancellationToken ct) => await reminders.StopAsync(r.Token, ct) ? Ok(new { message = "You won’t get bag reminders any more." }) : NotFound(new { message = "This link isn’t valid." });
}

[ApiController]
[Route("api/reports")]
[Authorize(Policy = "perm:reports")]
public sealed class ReportsController(ReportService reports) : ControllerBase
{
    /// <param name="to">Last day, included.</param>
    [HttpGet("sales")]
    public async Task<IActionResult> Sales([FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct)
        => from.Year < 2000 || to.Year > 2200 ? BadRequest(new { message = "Choose dates between 2000 and 2200." }) : Ok(await reports.GetAsync(from.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), to.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), ct));
}

[ApiController]
[Route("api/loyalty")]
[Authorize]
public sealed class LoyaltyController(ECommerce.Infrastructure.Persistence.AppDbContext db, ECommerce.Application.Services.Interfaces.IStoreSettingsService settings) : ControllerBase
{
    [HttpGet("me")]
    public async Task<IActionResult> Me(CancellationToken ct)
    {
        var s = await settings.GetAsync(ct); var points = (await Loyalty.FindAsync(db, User.Id()!, ct))?.Points ?? 0;
        return Ok(new { points, pointValue = s.LoyaltyPointValue, spendPerPoint = s.LoyaltySpendPerPoint, worth = decimal.Round(points * s.LoyaltyPointValue, 2) });
    }
}
