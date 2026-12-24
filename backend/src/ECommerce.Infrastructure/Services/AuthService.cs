using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using ECommerce.Application.DTOs.Auth;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Application.Common;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Persistence;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public class AuthService : IAuthService
{
    private static readonly Regex E164 = new("^\\+[1-9][0-9]{7,14}$", RegexOptions.Compiled);
    private readonly UserManager<ApplicationUser> _users;
    private readonly SignInManager<ApplicationUser> _signIn;
    private readonly JwtTokenService _jwt;
    private readonly IConfiguration _config;
    private readonly IEmailSender _emailSender;
    private readonly ISmsSender _smsSender;
    private readonly IStoreSettingsService _settings;
    private readonly AppDbContext _db;
    private readonly ILogger<AuthService> _log;

    public AuthService(UserManager<ApplicationUser> users, SignInManager<ApplicationUser> signIn, JwtTokenService jwt,
        IConfiguration config, IEmailSender emailSender, ISmsSender smsSender, IStoreSettingsService settings, AppDbContext db, ILogger<AuthService> log)
    {
        _log = log;
        _db = db;
        _users = users; _signIn = signIn; _jwt = jwt; _config = config;
        _emailSender = emailSender; _smsSender = smsSender; _settings = settings;
    }

    /// <summary>Store name from Studio → Settings, used in sign-in emails and texts.</summary>
    private async Task<string> StoreNameAsync(CancellationToken ct) => (await _settings.GetAsync(ct)).StoreName;

    public async Task<RegistrationResponse> RegisterAsync(RegisterRequest request, CancellationToken ct = default)
    {
        var email = request.Email.Trim();
        if (await _users.FindByEmailAsync(email) != null) throw new InvalidOperationException("Email already registered.");
        var phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim();
        if (phone != null && !E164.IsMatch(phone))
            throw new InvalidOperationException("Enter a phone number with its country calling code, such as +14155552671.");
        if (phone != null && _users.Users.Any(user => user.PhoneNumber == phone && user.PhoneNumberConfirmed))
            throw new InvalidOperationException("That phone number is already connected to an account.");

        var user = new ApplicationUser
        {
            UserName = email,
            Email = email,
            EmailConfirmed = false,
            FirstName = request.FirstName.Trim(),
            LastName = request.LastName.Trim(),
            PhoneNumber = phone
        };
        var result = await _users.CreateAsync(user, request.Password);
        if (!result.Succeeded) throw new InvalidOperationException(string.Join("; ", result.Errors.Select(e => e.Description)));
        var roleResult = await _users.AddToRoleAsync(user, "Customer");
        if (!roleResult.Succeeded)
        {
            await _users.DeleteAsync(user);
            throw new InvalidOperationException("A customer role could not be assigned to this account.");
        }
        var returnUrl = IsSafeReturnUrl(request.ReturnUrl) ? request.ReturnUrl! : "/";
        // The account exists now, so a mail problem must not look like a failed registration.
        var sent = await SendConfirmationEmailAsync(user, returnUrl, ct);
        return new RegistrationResponse { Email = email, Message = sent ? "Check your inbox for a verification link to finish creating your account." : "Your account was created, but the verification email could not be sent. Use “Resend” in a moment." };
    }

    public async Task<AuthResponse> LoginAsync(LoginRequest request, CancellationToken ct = default)
    {
        var user = await _users.FindByEmailAsync(request.Email.Trim());
        if (user == null || !user.IsActive) throw new UnauthorizedAccessException("Invalid email or password.");
        var result = await _signIn.CheckPasswordSignInAsync(user, request.Password, lockoutOnFailure: true);
        if (!result.Succeeded) throw new UnauthorizedAccessException("Invalid email or password.");
        if (!user.EmailConfirmed) throw new UnauthorizedAccessException("Verify your email address before signing in.");
        if (user.TwoFactorEnabled)
        {
            if (string.IsNullOrWhiteSpace(request.Code)) return new AuthResponse { TwoFactorRequired = true };
            if (!await CheckCodeAsync(user, request.Code))
            {
                // Counts like a wrong password, so codes can't be guessed.
                await _users.AccessFailedAsync(user);
                throw new UnauthorizedAccessException("That code isn’t right. Wait for the next one in your app and try again.");
            }
            await _users.ResetAccessFailedCountAsync(user);
        }
        return await IssueTokensAsync(user);
    }

    /// <summary>A six-digit code from the app, or one of the recovery codes, each of which works once.</summary>
    internal async Task<bool> CheckCodeAsync(ApplicationUser user, string code)
    {
        var digits = code.Replace(" ", "").Replace("-", "");
        return digits.Length == 6 && digits.All(char.IsAsciiDigit)
            ? await _users.VerifyTwoFactorTokenAsync(user, _users.Options.Tokens.AuthenticatorTokenProvider, digits)
            : (await _users.RedeemTwoFactorRecoveryCodeAsync(user, code.Trim().ToUpperInvariant())).Succeeded;
    }

    public async Task<AuthResponse> ExternalLoginAsync(string provider, string providerKey, string email, bool emailVerified, string firstName, string lastName, CancellationToken ct = default)
    {
        var user = await _users.FindByLoginAsync(provider, providerKey);
        if (user == null)
        {
            if (string.IsNullOrWhiteSpace(email))
                throw new UnauthorizedAccessException("This provider did not share an email address. Update your provider settings and try again.");
            user = await _users.FindByEmailAsync(email);
            if (user != null)
                throw new UnauthorizedAccessException("An account with this email already exists. Sign in using your existing method.");

            user = new ApplicationUser
            {
                UserName = email,
                Email = email,
                EmailConfirmed = emailVerified,
                FirstName = string.IsNullOrWhiteSpace(firstName) ? "Shopper" : firstName.Trim(),
                LastName = lastName.Trim()
            };
            var createResult = await _users.CreateAsync(user);
            if (!createResult.Succeeded)
                throw new InvalidOperationException(string.Join("; ", createResult.Errors.Select(error => error.Description)));
            var roleResult = await _users.AddToRoleAsync(user, "Customer");
            if (!roleResult.Succeeded)
            {
                await _users.DeleteAsync(user);
                throw new InvalidOperationException("A customer role could not be assigned to this account.");
            }
            var loginResult = await _users.AddLoginAsync(user, new UserLoginInfo(provider, providerKey, provider));
            if (!loginResult.Succeeded)
            {
                await _users.DeleteAsync(user);
                throw new InvalidOperationException("This provider account could not be connected.");
            }
        }
        if (!user.IsActive) throw new UnauthorizedAccessException("This account is not active.");
        if (user.TwoFactorEnabled) throw new UnauthorizedAccessException("This account uses two-step sign-in. Sign in with your email, password and code.");
        if (user.EmailConfirmed) await GuestOrders.AttachAsync(_db, user.Id, user.Email, ct);
        return await IssueTokensAsync(user);
    }

    public async Task<AuthResponse> ConfirmEmailAsync(string email, string token, CancellationToken ct = default)
    {
        var user = await _users.FindByEmailAsync(email.Trim());
        if (user == null) throw new InvalidOperationException("This verification link is invalid or expired.");
        if (user.EmailConfirmed) throw new InvalidOperationException("This verification link is invalid or expired.");
        var result = await _users.ConfirmEmailAsync(user, token);
        if (!result.Succeeded) throw new InvalidOperationException("This verification link is invalid or expired.");
        // Orders placed with this address before the account existed now belong to it.
        await GuestOrders.AttachAsync(_db, user.Id, user.Email, ct);
        return await IssueTokensAsync(user);
    }

    public async Task ResendEmailConfirmationAsync(string email, string? returnUrl, CancellationToken ct = default)
    {
        var user = await _users.FindByEmailAsync(email.Trim());
        if (user != null && !user.EmailConfirmed)
            await SendConfirmationEmailAsync(user, IsSafeReturnUrl(returnUrl) ? returnUrl! : "/", ct);
    }

    public async Task ForgotPasswordAsync(string email, CancellationToken ct = default)
    {
        var user = await _users.FindByEmailAsync(email.Trim());
        if (user == null || !user.EmailConfirmed || !user.IsActive) return;
        var token = await _users.GeneratePasswordResetTokenAsync(user);
        var link = BuildFrontendLink("/reset-password", ("email", user.Email!), ("token", token));
        var body = $"<p>We received a request to reset your password.</p><p><a href=\"{HtmlEncoder.Default.Encode(link)}\">Choose a new password</a></p><p>If you didn’t request this, you can ignore this email.</p>";
        await _emailSender.TrySendAsync(_log, user.Email!, "Reset your password", body, ct);
    }

    public async Task ResetPasswordAsync(string email, string token, string newPassword, CancellationToken ct = default)
    {
        var user = await _users.FindByEmailAsync(email.Trim());
        if (user == null || !user.EmailConfirmed) throw new InvalidOperationException("This reset link is invalid or expired.");
        var result = await _users.ResetPasswordAsync(user, token, newPassword);
        if (!result.Succeeded) throw new InvalidOperationException(string.Join("; ", result.Errors.Select(e => e.Description)));
    }

    public async Task SendPhoneLoginCodeAsync(string phoneNumber, CancellationToken ct = default)
    {
        ValidateE164(phoneNumber);
        var user = _users.Users.FirstOrDefault(candidate => candidate.PhoneNumber == phoneNumber && candidate.PhoneNumberConfirmed && candidate.IsActive);
        if (user == null) return;
        var code = await _users.GenerateTwoFactorTokenAsync(user, TokenOptions.DefaultPhoneProvider);
        await _smsSender.SendAsync(phoneNumber, $"Your {await StoreNameAsync(ct)} sign-in code is {code}. It expires shortly. Do not share this code.", ct);
    }

    public async Task<AuthResponse> LoginWithPhoneAsync(string phoneNumber, string code, CancellationToken ct = default)
    {
        ValidateE164(phoneNumber);
        var user = _users.Users.FirstOrDefault(candidate => candidate.PhoneNumber == phoneNumber && candidate.PhoneNumberConfirmed && candidate.IsActive);
        if (user == null || !await _users.VerifyTwoFactorTokenAsync(user, TokenOptions.DefaultPhoneProvider, code))
            throw new UnauthorizedAccessException("The phone number or code is invalid or expired.");
        if (user.TwoFactorEnabled) throw new UnauthorizedAccessException("This account uses two-step sign-in. Sign in with your email, password and code.");
        return await IssueTokensAsync(user);
    }

    public async Task SendPhoneVerificationCodeAsync(string userId, string phoneNumber, CancellationToken ct = default)
    {
        ValidateE164(phoneNumber);
        var user = await _users.FindByIdAsync(userId);
        if (user == null || user.PhoneNumber != phoneNumber) throw new InvalidOperationException("That phone number is not on your account.");
        if (user.PhoneNumberConfirmed) throw new InvalidOperationException("This phone number is already verified.");
        if (_users.Users.Any(candidate => candidate.Id != userId && candidate.PhoneNumberConfirmed && candidate.PhoneNumber == phoneNumber))
            throw new InvalidOperationException("That phone number is already connected to an account.");
        var confirmed = user.PhoneNumberConfirmed;
        user.PhoneNumberConfirmed = true;
        string code;
        try { code = await _users.GenerateTwoFactorTokenAsync(user, TokenOptions.DefaultPhoneProvider); }
        finally { user.PhoneNumberConfirmed = confirmed; }
        await _smsSender.SendAsync(phoneNumber, $"Your {await StoreNameAsync(ct)} phone verification code is {code}. It expires shortly. Do not share this code.", ct);
    }

    public async Task ConfirmPhoneAsync(string userId, string phoneNumber, string code, CancellationToken ct = default)
    {
        ValidateE164(phoneNumber);
        var user = await _users.FindByIdAsync(userId);
        if (user == null || user.PhoneNumber != phoneNumber)
            throw new InvalidOperationException("The phone number or code is invalid or expired.");
        var confirmed = user.PhoneNumberConfirmed;
        user.PhoneNumberConfirmed = true;
        bool valid;
        try { valid = await _users.VerifyTwoFactorTokenAsync(user, TokenOptions.DefaultPhoneProvider, code); }
        finally { user.PhoneNumberConfirmed = confirmed; }
        if (!valid) throw new InvalidOperationException("The phone number or code is invalid or expired.");
        if (_users.Users.Any(candidate => candidate.Id != userId && candidate.PhoneNumberConfirmed && candidate.PhoneNumber == phoneNumber)) throw new InvalidOperationException("That phone number is already connected to an account.");
        user.PhoneNumberConfirmed = true;
        var update = await _users.UpdateAsync(user);
        if (!update.Succeeded) throw new InvalidOperationException("The phone number could not be verified.");
    }

    public async Task<AuthResponse> RefreshAsync(string refreshToken, CancellationToken ct = default)
    {
        var hash = Hash(refreshToken);
        var session = await _db.UserSessions.AsNoTracking().FirstOrDefaultAsync(s => s.TokenHash == hash && s.ExpiresAt > DateTime.UtcNow, ct);
        var user = session == null ? null : await _users.FindByIdAsync(session.UserId);
        // A changed stamp means the password was reset or somebody ended all sessions since.
        if (user == null || !user.IsActive || user.SecurityStamp != session!.SecurityStamp) throw new UnauthorizedAccessException("Invalid refresh token.");
        var next = _jwt.CreateRefreshToken();
        var nextHash = Hash(next); var expires = SessionEnd();
        // Every token works once, also when it is sent twice at the same moment.
        if (await _db.UserSessions.Where(s => s.Id == session.Id && s.TokenHash == hash).ExecuteUpdateAsync(x => x.SetProperty(s => s.TokenHash, nextHash).SetProperty(s => s.ExpiresAt, expires), ct) != 1)
            throw new UnauthorizedAccessException("Invalid refresh token.");
        return await RespondAsync(user, next);
    }

    public Task EndSessionAsync(string refreshToken, CancellationToken ct = default)
    {
        var hash = Hash(refreshToken);
        return _db.UserSessions.Where(s => s.TokenHash == hash).ExecuteDeleteAsync(ct);
    }

    private static string Hash(string token) => Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(token)));
    private DateTime SessionEnd() => DateTime.UtcNow.AddDays(double.Parse(_config["Jwt:RefreshTokenDays"] ?? "7", System.Globalization.CultureInfo.InvariantCulture));

    private async Task<bool> SendConfirmationEmailAsync(ApplicationUser user, string returnUrl, CancellationToken ct)
    {
        var token = await _users.GenerateEmailConfirmationTokenAsync(user);
        var link = BuildFrontendLink("/verify-email", ("email", user.Email!), ("token", token), ("returnUrl", returnUrl));
        var body = $"<p>Thanks for joining {HtmlEncoder.Default.Encode(await StoreNameAsync(ct))}.</p><p><a href=\"{HtmlEncoder.Default.Encode(link)}\">Verify your email address</a></p><p>If you didn’t create this account, you can ignore this email.</p>";
        return await _emailSender.TrySendAsync(_log, user.Email!, "Verify your email address", body, ct);
    }

    private string BuildFrontendLink(string path, params (string Name, string Value)[] query)
    {
        var origin = _config["Authentication:FrontendOrigin"]
            ?? _config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault()
            ?? throw new InvalidOperationException("Authentication:FrontendOrigin is not configured.");
        return $"{origin.TrimEnd('/')}{path}?{string.Join("&", query.Select(item => $"{Uri.EscapeDataString(item.Name)}={Uri.EscapeDataString(item.Value)}"))}";
    }

    private static void ValidateE164(string phoneNumber)
    {
        if (!E164.IsMatch(phoneNumber)) throw new InvalidOperationException("Use an international phone number with its country code, for example +14155552671.");
    }

    private static bool IsSafeReturnUrl(string? value)
        => !string.IsNullOrWhiteSpace(value) && value.StartsWith('/') && !value.StartsWith("//") && !value.StartsWith("/\\", StringComparison.Ordinal);

    /// <summary>Signs in on one more device. Sessions elsewhere keep working.</summary>
    public async Task<AuthResponse> IssueTokensAsync(ApplicationUser user)
    {
        var refresh = _jwt.CreateRefreshToken();
        var stamp = user.SecurityStamp ?? "";
        // Those from before the last password change or sign-out are of no use any more.
        await _db.UserSessions.Where(s => s.UserId == user.Id && (s.SecurityStamp != stamp || s.ExpiresAt < DateTime.UtcNow)).ExecuteDeleteAsync();
        _db.UserSessions.Add(new UserSession { UserId = user.Id, TokenHash = Hash(refresh), SecurityStamp = stamp, ExpiresAt = SessionEnd() });
        await _db.SaveChangesAsync();
        return await RespondAsync(user, refresh);
    }

    private async Task<AuthResponse> RespondAsync(ApplicationUser user, string refresh)
    {
        var roles = await _users.GetRolesAsync(user);
        var (access, expires) = _jwt.CreateAccessToken(user, roles);
        return new AuthResponse
        {
            AccessToken = access,
            RefreshToken = refresh,
            ExpiresAt = expires,
            User = new UserInfo
            {
                Id = user.Id,
                Email = user.Email ?? string.Empty,
                FirstName = user.FirstName,
                LastName = user.LastName,
                Phone = user.PhoneNumber,
                PhoneNumberConfirmed = user.PhoneNumberConfirmed,
                Roles = roles,
                Permissions = StaffPermissions.Of(roles, user.Permissions),
                MustSetUpTwoStep = !user.TwoFactorEnabled && roles.Any(r => r is "Admin" or "Employee") && (await _settings.GetAsync()).RequireStaffTwoStep
            }
        };
    }
}
