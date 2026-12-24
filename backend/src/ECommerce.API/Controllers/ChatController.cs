using System.Security.Claims;
using ECommerce.Application.DTOs.Chat;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace ECommerce.API.Controllers;

/// <summary>Chat between customers and the store. Guests are recognised by a secret their browser keeps and sends in a header.</summary>
[ApiController]
[Route("api/chat")]
public class ChatController(IChatService chat, ILivePresence presence) : ControllerBase
{
    private const string Staff = "perm:support";
    private string? UserId => User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
    private ChatCustomer Customer => new(UserId, Request.Headers["X-Chat-Key"].FirstOrDefault());

    [HttpGet]
    public async Task<IActionResult> Mine(CancellationToken ct) => Ok(new { staffAvailable = presence.StaffAvailable, chat = await chat.GetMineAsync(Customer, ct) });

    [HttpGet("messages")]
    public async Task<IActionResult> MineOlder([FromQuery] DateTime before, CancellationToken ct) => Ok(await chat.GetMineOlderAsync(Customer, before, ct));

    [HttpPost("messages")]
    [EnableRateLimiting("chat")]
    public async Task<IActionResult> Send(SendChatRequest request, CancellationToken ct) => Ok(await chat.SendAsync(Customer, request, ct));

    [HttpPost("read")]
    public async Task<IActionResult> Read(CancellationToken ct) { await chat.ReadAsync(Customer, ct); return NoContent(); }

    [Authorize(Policy = Staff)]
    [HttpGet("conversations")]
    public async Task<IActionResult> Conversations([FromQuery] string filter = "open", [FromQuery] string? search = null, [FromQuery] int page = 1, [FromQuery] int pageSize = 30, CancellationToken ct = default)
        => Ok(await chat.GetConversationsAsync(filter, search, page, pageSize, ct));

    [Authorize(Policy = Staff)]
    [HttpGet("waiting-count")]
    public async Task<IActionResult> Waiting(CancellationToken ct) => Ok(new { count = await chat.CountWaitingAsync(ct) });

    [Authorize(Policy = Staff)]
    [HttpGet("conversations/{id:guid}")]
    public async Task<IActionResult> Conversation(Guid id, CancellationToken ct) => await chat.GetConversationAsync(id, ct) is { } c ? Ok(c) : NotFound(new { message = "This conversation no longer exists." });

    [Authorize(Policy = Staff)]
    [HttpGet("conversations/{id:guid}/messages")]
    public async Task<IActionResult> Older(Guid id, [FromQuery] DateTime before, CancellationToken ct) => Ok(await chat.GetOlderAsync(id, before, ct));

    [Authorize(Policy = Staff)]
    [HttpPost("conversations/{id:guid}/messages")]
    public async Task<IActionResult> Reply(Guid id, StaffChatRequest request, CancellationToken ct)
        => await chat.ReplyAsync(id, UserId!, StaffName, request, ct) is { } m ? Ok(m) : NotFound(new { message = "This conversation no longer exists." });

    [Authorize(Policy = Staff)]
    [HttpPost("conversations/{id:guid}/read")]
    public async Task<IActionResult> ReadByStaff(Guid id, CancellationToken ct) { await chat.ReadByStaffAsync(id, ct); return NoContent(); }

    [Authorize(Policy = Staff)]
    [HttpPut("conversations/{id:guid}/assigned")]
    public async Task<IActionResult> Assign(Guid id, ChatAssignRequest request, CancellationToken ct)
        => await chat.AssignAsync(id, request.ToMe ? UserId : null, request.ToMe ? StaffName : null, ct) ? NoContent() : NotFound();

    [Authorize(Policy = Staff)]
    [HttpPut("conversations/{id:guid}/closed")]
    public async Task<IActionResult> Close(Guid id, ChatCloseRequest request, CancellationToken ct) => await chat.SetClosedAsync(id, request.Closed, ct) ? NoContent() : NotFound();

    /// <summary>Customers see a first name only.</summary>
    private string StaffName => User.FindFirst(ClaimTypes.GivenName)?.Value?.Trim() is { Length: > 0 } first ? first : "Support";
}
