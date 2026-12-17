using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Roles = "Admin,Employee")]
public class UploadController : ControllerBase
{
    private readonly IWebHostEnvironment _env;
    public UploadController(IWebHostEnvironment env) => _env = env;
    private const long MaxBytes = 5 * 1024 * 1024;
    private static readonly HashSet<string> AllowedExtensions = new() { ".jpg", ".jpeg", ".png", ".webp", ".gif" };

    [HttpPost]
    public async Task<IActionResult> Upload(IFormFile file, CancellationToken ct = default)
    {
        if (file == null || file.Length == 0) return BadRequest("No file.");
        if (file.Length > MaxBytes) return BadRequest("Images must be 5 MB or smaller.");
        // Only raster images: anything else (.html, .svg, .js) would be served from the API origin.
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (!AllowedExtensions.Contains(ext) || !file.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            return BadRequest("Upload a JPG, PNG, WEBP or GIF image.");
        var name = $"{Guid.NewGuid()}{ext}";
        var webRoot = _env.WebRootPath ?? Path.Combine(_env.ContentRootPath, "wwwroot");
        var dir = Path.Combine(webRoot, "uploads");
        Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, name);
        using var stream = System.IO.File.Create(path);
        await file.CopyToAsync(stream, ct);
        return Ok(new { url = $"/uploads/{name}" });
    }
}
