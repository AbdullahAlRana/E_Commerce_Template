using System.ComponentModel.DataAnnotations;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class NewsletterController : ControllerBase
{
    private readonly INewsletterService _svc;
    public NewsletterController(INewsletterService svc) => _svc = svc;

    public class SubscribeRequest
    {
        [Required, EmailAddress, MaxLength(256)] public string Email { get; set; } = string.Empty;
        [MaxLength(40)] public string? Source { get; set; }
    }
    public class UnsubscribeRequest { [Required, MaxLength(100)] public string Token { get; set; } = string.Empty; }

    /// <summary>Same reply whether or not the email was already subscribed.</summary>
    [HttpPost]
    [EnableRateLimiting("newsletter")]
    public async Task<IActionResult> Subscribe(SubscribeRequest request, CancellationToken ct)
    {
        await _svc.SubscribeAsync(request.Email, request.Source, ct);
        return Ok(new { message = "You’re on the list. Check your inbox for a welcome email." });
    }

    [HttpPost("unsubscribe")]
    [EnableRateLimiting("newsletter")]
    public async Task<IActionResult> Unsubscribe(UnsubscribeRequest request, CancellationToken ct)
        => await _svc.UnsubscribeAsync(request.Token, ct)
            ? Ok(new { message = "You’ve been unsubscribed. You won’t get any more marketing emails from us." })
            : NotFound(new { message = "This unsubscribe link isn’t valid. It may already have been used." });
}
