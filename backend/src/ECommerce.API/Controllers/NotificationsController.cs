using System.Security.Claims;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Authorize]
[Route("api/notifications")]
public class NotificationsController(INotificationService notifications) : ControllerBase
{
    private string UserId => User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)!.Value;

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct) => Ok(await notifications.GetAsync(UserId, ct));

    [HttpPost("read")]
    public async Task<IActionResult> Read([FromQuery] Guid? id, CancellationToken ct) { await notifications.ReadAsync(UserId, id, ct); return NoContent(); }
}
