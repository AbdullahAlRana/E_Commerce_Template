using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Policy = "perm:products")]
public class UploadController(PhotoService photos) : ControllerBase
{
    /// <summary>The photo is decoded and written anew, so nothing hidden in the file is ever served, and location data is removed.</summary>
    [HttpPost]
    [RequestSizeLimit(PhotoService.MaxBytes + 64 * 1024)]
    public async Task<IActionResult> Upload(IFormFile file, CancellationToken ct = default)
    {
        if (file == null || file.Length == 0) return BadRequest(new { message = "No file." });
        if (file.Length > PhotoService.MaxBytes) return BadRequest(new { message = "Images must be 12 MB or smaller." });
        using var content = new MemoryStream((int)file.Length);
        await file.CopyToAsync(content, ct);
        return Ok(new { url = await photos.SaveAsync(content.ToArray(), ct) });
    }
}
