using Microsoft.Extensions.Configuration;

namespace ECommerce.Infrastructure.Services;

/// <summary>Addresses of the store's own pages, for emails.</summary>
public sealed class SiteLinks(IConfiguration config)
{
    public string Origin { get; } = (config["Authentication:FrontendOrigin"] ?? config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault() ?? "").TrimEnd('/');
    public string To(string path) => Origin + path;
}
