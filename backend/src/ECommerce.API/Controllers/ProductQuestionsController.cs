using System.Security.Claims;
using ECommerce.Application.DTOs.Questions;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace ECommerce.API.Controllers;

/// <summary>Product questions and back-in-stock requests.</summary>
[ApiController]
public class ProductQuestionsController(IProductQuestionService questions, IStockAlertService alerts) : ControllerBase
{
    private const string Staff = "perm:support";
    private string? UserId => User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;

    [HttpGet("api/products/{productId:guid}/questions")]
    public async Task<IActionResult> Answered(Guid productId, CancellationToken ct) => Ok(await questions.GetAnsweredAsync(productId, ct));

    [Authorize]
    [HttpGet("api/products/{productId:guid}/questions/mine")]
    public async Task<IActionResult> Mine(Guid productId, CancellationToken ct) => Ok(await questions.GetMineWaitingAsync(productId, UserId!, ct));

    [Authorize]
    [HttpPost("api/products/{productId:guid}/questions")]
    public async Task<IActionResult> Ask(Guid productId, AskQuestionRequest request, CancellationToken ct)
        => Ok(await questions.AskAsync(productId, UserId!, ReviewsController.PublicName(User), request, ct));

    [HttpPost("api/products/{productId:guid}/stock-alerts")]
    [EnableRateLimiting("shopper-request")]
    public async Task<IActionResult> TellMe(Guid productId, StockAlertRequest request, CancellationToken ct)
    {
        await alerts.SubscribeAsync(productId, request.VariantId, request.Email, UserId, ct);
        return Ok(new { message = "We’ll email you once, as soon as it’s back." });
    }

    [Authorize(Policy = "perm:products")]
    [HttpGet("api/stock-alerts")]
    public async Task<IActionResult> Demand(CancellationToken ct) => Ok(await alerts.GetDemandAsync(ct));

    [Authorize(Policy = Staff)]
    [HttpGet("api/questions")]
    public async Task<IActionResult> All([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] bool? answered = null, CancellationToken ct = default)
        => Ok(await questions.GetAllAsync(page, pageSize, answered, ct));

    [Authorize(Policy = Staff)]
    [HttpGet("api/questions/waiting-count")]
    public async Task<IActionResult> WaitingCount(CancellationToken ct) => Ok(new { count = await questions.CountWaitingAsync(ct) });

    [Authorize(Policy = Staff)]
    [HttpPut("api/questions/{id:guid}/answer")]
    public async Task<IActionResult> Answer(Guid id, AnswerQuestionRequest request, CancellationToken ct)
        => await questions.AnswerAsync(id, UserId!, request, ct) is { } q ? Ok(q) : NotFound();

    [Authorize(Policy = Staff)]
    [HttpDelete("api/questions/{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct) => await questions.DeleteAsync(id, ct) ? NoContent() : NotFound();
}
