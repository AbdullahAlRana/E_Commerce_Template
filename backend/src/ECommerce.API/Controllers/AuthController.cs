using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using ECommerce.Application.DTOs.Auth;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Identity;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    private static readonly JsonSerializerOptions WebJsonOptions = new(JsonSerializerDefaults.Web);
    private readonly IAuthService _auth;
    private readonly SignInManager<ApplicationUser> _signIn;
    private readonly IConfiguration _configuration;
    private readonly IWebHostEnvironment _environment;

    public AuthController(IAuthService auth, SignInManager<ApplicationUser> signIn, IConfiguration configuration, IWebHostEnvironment environment)
    {
        _auth = auth;
        _signIn = signIn;
        _configuration = configuration;
        _environment = environment;
    }

    [HttpPost("register")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<ActionResult<RegistrationResponse>> Register(RegisterRequest request, CancellationToken ct)
        => Ok(await _auth.RegisterAsync(request, ct));

    [HttpPost("login")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<ActionResult<AuthResponse>> Login(LoginRequest request, CancellationToken ct)
        => Ok(await _auth.LoginAsync(request, ct));

    [HttpPost("refresh")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<ActionResult<AuthResponse>> Refresh(RefreshRequest request, CancellationToken ct)
        => Ok(await _auth.RefreshAsync(request.RefreshToken, ct));

    /// <summary>Ends this device's session. Others stay signed in.</summary>
    [HttpPost("logout")]
    public async Task<IActionResult> Logout(RefreshRequest request, CancellationToken ct)
    {
        await _auth.EndSessionAsync(request.RefreshToken, ct);
        return NoContent();
    }

    [HttpGet("methods")]
    public IActionResult Methods()
        => Ok(new AuthMethodsResponse
        {
            Google = IsProviderConfigured("Google"),
            Facebook = IsProviderConfigured("Facebook"),
            PhoneLogin = bool.TryParse(_configuration["Authentication:PhoneLoginEnabled"], out var enabled) && enabled
        });

    [HttpPost("confirm-email")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<ActionResult<AuthResponse>> ConfirmEmail(EmailTokenRequest request, CancellationToken ct)
        => Ok(await _auth.ConfirmEmailAsync(request.Email, request.Token, ct));

    [HttpPost("resend-confirmation")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<IActionResult> ResendConfirmation(ForgotPasswordRequest request, CancellationToken ct)
    {
        await _auth.ResendEmailConfirmationAsync(request.Email, request.ReturnUrl, ct);
        return Ok(new { message = "If that address needs verification, a new link has been sent." });
    }

    [HttpPost("forgot-password")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<IActionResult> ForgotPassword(ForgotPasswordRequest request, CancellationToken ct)
    {
        await _auth.ForgotPasswordAsync(request.Email, ct);
        return Ok(new { message = "If an account exists for that address, password reset instructions have been sent." });
    }

    [HttpPost("reset-password")]
    [EnableRateLimiting("auth-sensitive")]
    public async Task<IActionResult> ResetPassword(ResetPasswordRequest request, CancellationToken ct)
    {
        await _auth.ResetPasswordAsync(request.Email, request.Token, request.NewPassword, ct);
        return Ok(new { message = "Your password has been changed. You can sign in now." });
    }

    [HttpPost("phone/code")]
    [EnableRateLimiting("phone-code-request")]
    public async Task<IActionResult> RequestPhoneCode(PhoneRequest request, CancellationToken ct)
    {
        if (!bool.TryParse(_configuration["Authentication:PhoneLoginEnabled"], out var enabled) || !enabled)
            return NotFound();
        await _auth.SendPhoneLoginCodeAsync(request.PhoneNumber, ct);
        return Ok(new { message = "If this number is verified, a sign-in code has been sent." });
    }

    [HttpPost("phone/login")]
    [EnableRateLimiting("phone-code-verify")]
    public async Task<ActionResult<AuthResponse>> LoginWithPhone(PhoneLoginRequest request, CancellationToken ct)
    {
        if (!bool.TryParse(_configuration["Authentication:PhoneLoginEnabled"], out var enabled) || !enabled)
            return NotFound();
        return Ok(await _auth.LoginWithPhoneAsync(request.PhoneNumber, request.Code, ct));
    }

    [Authorize]
    [HttpPost("phone/verification/code")]
    [EnableRateLimiting("phone-code-request")]
    public async Task<IActionResult> RequestPhoneVerification(PhoneRequest request, CancellationToken ct)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue("sub");
        if (string.IsNullOrWhiteSpace(userId)) return Unauthorized();
        await _auth.SendPhoneVerificationCodeAsync(userId, request.PhoneNumber, ct);
        return Ok(new { message = "A verification code has been sent." });
    }

    [Authorize]
    [HttpPost("phone/verification/confirm")]
    [EnableRateLimiting("phone-code-verify")]
    public async Task<IActionResult> ConfirmPhone(PhoneVerificationRequest request, CancellationToken ct)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue("sub");
        if (string.IsNullOrWhiteSpace(userId)) return Unauthorized();
        await _auth.ConfirmPhoneAsync(userId, request.PhoneNumber, request.Code, ct);
        return Ok(new { message = "Your phone number is verified." });
    }

    [HttpGet("external/providers")]
    public IActionResult ExternalProviders()
        => Ok(new
        {
            google = IsProviderConfigured("Google"),
            facebook = IsProviderConfigured("Facebook")
        });

    [HttpGet("external/start/{provider}")]
    public IActionResult StartExternal(string provider, [FromQuery] string? returnUrl = null)
    {
        var scheme = CanonicalProvider(provider);
        if (scheme == null || !IsProviderConfigured(scheme))
            return NotFound(new { message = "That sign-in provider is not available." });

        var safeReturnUrl = IsSafeReturnUrl(returnUrl) ? returnUrl! : "/";
        var callbackUrl = Url.Action(nameof(ExternalComplete), "Auth", new { returnUrl = safeReturnUrl }, Request.Scheme);
        var properties = new AuthenticationProperties { RedirectUri = callbackUrl ?? "/api/auth/external/complete" };
        return Challenge(properties, scheme);
    }

    [HttpGet("external/complete")]
    public async Task<IActionResult> ExternalComplete([FromQuery] string? returnUrl = null)
    {
        var safeReturnUrl = IsSafeReturnUrl(returnUrl) ? returnUrl! : "/";
        var external = await _signIn.GetExternalLoginInfoAsync();
        if (external == null)
            return PopupResult(new { type = "ecommerce:sso", success = false, error = "Sign-in could not be completed. Please try again." });

        await HttpContext.SignOutAsync(IdentityConstants.ExternalScheme);
        try
        {
            var email = external.Principal.FindFirstValue(ClaimTypes.Email)
                ?? external.Principal.FindFirstValue("email");
            var emailVerified = external.LoginProvider == "Google"
                && bool.TryParse(external.Principal.FindFirstValue("email_verified"), out var verified) && verified;
            var firstName = external.Principal.FindFirstValue(ClaimTypes.GivenName)
                ?? external.Principal.FindFirstValue("given_name")
                ?? external.Principal.FindFirstValue("first_name") ?? string.Empty;
            var lastName = external.Principal.FindFirstValue(ClaimTypes.Surname)
                ?? external.Principal.FindFirstValue("family_name")
                ?? external.Principal.FindFirstValue("last_name") ?? string.Empty;

            var response = await _auth.ExternalLoginAsync(external.LoginProvider, external.ProviderKey,
                email ?? string.Empty, emailVerified, firstName, lastName);
            return PopupResult(new { type = "ecommerce:sso", success = true, auth = response, returnUrl = safeReturnUrl });
        }
        catch (UnauthorizedAccessException ex)
        {
            return PopupResult(new { type = "ecommerce:sso", success = false, error = ex.Message });
        }
        catch
        {
            return PopupResult(new { type = "ecommerce:sso", success = false, error = "Sign-in could not be completed. Please try again." });
        }
    }

    private bool IsProviderConfigured(string provider)
        // Facebook calls them differently.
        => (provider == "Facebook" ? new[] { "AppId", "AppSecret" } : ["ClientId", "ClientSecret"]).All(k => !string.IsNullOrWhiteSpace(_configuration[$"Authentication:{provider}:{k}"]));

    private static string? CanonicalProvider(string provider)
        => provider.Equals("google", StringComparison.OrdinalIgnoreCase) ? "Google"
            : provider.Equals("facebook", StringComparison.OrdinalIgnoreCase) ? "Facebook" : null;

    private static bool IsSafeReturnUrl(string? value)
        => !string.IsNullOrWhiteSpace(value) && value.StartsWith('/') && !value.StartsWith("//")
            && !value.StartsWith("/\\", StringComparison.Ordinal);

    private ContentResult PopupResult(object payload)
    {
        var configuredOrigin = _configuration["Authentication:FrontendOrigin"]
            ?? _configuration.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault();
        if (!Uri.TryCreate(configuredOrigin, UriKind.Absolute, out var frontendUri)
            || (frontendUri.Scheme != Uri.UriSchemeHttps && !_environment.IsDevelopment()))
            return Content("Sign-in finished. You can close this window.", "text/plain");

        var targetOrigin = frontendUri.GetLeftPart(UriPartial.Authority);
        var serializedPayload = JsonSerializer.Serialize(payload, WebJsonOptions);
        var serializedOrigin = JsonSerializer.Serialize(targetOrigin, WebJsonOptions);
        Response.Headers.CacheControl = "no-store";
        Response.Headers.Pragma = "no-cache";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        Response.Headers["Content-Security-Policy"] = "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";
        var html = $"<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Sign-in complete</title><body>Finishing sign-in…<script>const payload={serializedPayload};const target={serializedOrigin};if(window.opener){{window.opener.postMessage(payload,target);window.close();}}else{{document.body.textContent='Sign-in complete. You can close this window.';}}</script></body></html>";
        return Content(html, "text/html; charset=utf-8");
    }
}
