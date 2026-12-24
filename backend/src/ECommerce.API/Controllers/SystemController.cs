using System.ComponentModel.DataAnnotations;
using ECommerce.Application.Common;
using ECommerce.Infrastructure.Persistence;
using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.API.Controllers;

[ApiController]
public sealed class ErrorsController(AppDbContext db) : ControllerBase
{
    public sealed record StoreError([Required, MaxLength(2000)] string Message, [MaxLength(20_000)] string? Stack, [MaxLength(2000)] string? Url);

    /// <summary>Storefront pages report their unexpected errors here.</summary>
    [HttpPost("api/errors")]
    [EnableRateLimiting("error-report")]
    [RequestSizeLimit(64 * 1024)]
    public async Task<IActionResult> Report(StoreError e, CancellationToken ct) { await ErrorReports.SaveAsync(db, new("store", "js", e.Message, e.Stack, e.Url), ct); return NoContent(); }

    [Authorize(Roles = "Admin")]
    [HttpGet("api/system/errors")]
    public async Task<IActionResult> All([FromQuery] bool resolved = false, CancellationToken ct = default) => Ok(await db.ErrorReports.AsNoTracking().Where(r => (r.ResolvedAt != null) == resolved).OrderByDescending(r => r.LastSeenAt).Take(200).ToListAsync(ct));

    [Authorize(Roles = "Admin")]
    [HttpPost("api/system/errors/{id:long}/resolve")]
    public async Task<IActionResult> Resolve(long id, CancellationToken ct) => await db.ErrorReports.Where(r => r.Id == id).ExecuteUpdateAsync(x => x.SetProperty(r => r.ResolvedAt, DateTime.UtcNow), ct) == 1 ? NoContent() : NotFound();
}

[ApiController]
[Route("api/system/activity")]
[Authorize(Roles = "Admin")]
public sealed class ActivityController(AppDbContext db) : ControllerBase
{
    /// <summary>What staff did, newest first.</summary>
    [HttpGet]
    public async Task<IActionResult> All([FromQuery] int page = 1, [FromQuery] int pageSize = 40, [FromQuery] string? userId = null, [FromQuery] string? area = null, [FromQuery] string? search = null, CancellationToken ct = default)
    {
        var q = db.AuditEntries.AsNoTracking().Where(a => (userId == null || a.UserId == userId) && (area == null || a.Area == area));
        if (!string.IsNullOrWhiteSpace(search)) { var s = search.Trim().ToLower(); q = q.Where(a => a.UserName.ToLower().Contains(s) || a.TargetId == search.Trim() || (a.Details != null && a.Details.ToLower().Contains(s))); }
        var total = await q.CountAsync(ct);
        return Ok(new PagedResult<ECommerce.Domain.Entities.AuditEntry> { Items = await q.OrderByDescending(a => a.Id).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct), Page = page, PageSize = pageSize, TotalCount = total });
    }
}
