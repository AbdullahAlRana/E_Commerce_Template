using ECommerce.Application.DTOs.Auth;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Logging;
using QRCoder;

namespace ECommerce.Infrastructure.Services;

public sealed record TwoStepStatusDto(bool Enabled, int RecoveryCodesLeft, bool Required);
/// <param name="Qr">SVG of the code to scan.</param>
public sealed record TwoStepSetupDto(string Key, string Qr);
public sealed record TwoStepResultDto(IReadOnlyList<string> RecoveryCodes, AuthResponse? Auth);

/// <summary>Two-step sign-in with an authenticator app.</summary>
public sealed class TwoStepService(UserManager<ApplicationUser> users, AuthService auth, IStoreSettingsService settings, IEmailSender email, ILogger<TwoStepService> log)
{
    /// <summary>Where Identity keeps the app's key. Written directly, because its own method would end the current session.</summary>
    public const string Store = "[AspNetUserStore]", KeyName = "AuthenticatorKey";
    private const int Codes = 8;

    private async Task<ApplicationUser> FindAsync(string id) => await users.FindByIdAsync(id) ?? throw new UnauthorizedAccessException("Sign in again.");
    private async Task<bool> RequiredAsync(ApplicationUser u, CancellationToken ct) => (await settings.GetAsync(ct)).RequireStaffTwoStep && (await users.GetRolesAsync(u)).Any(r => r is "Admin" or "Employee");

    public async Task<TwoStepStatusDto> GetAsync(string userId)
    {
        var u = await FindAsync(userId);
        return new(u.TwoFactorEnabled, u.TwoFactorEnabled ? await users.CountRecoveryCodesAsync(u) : 0, await RequiredAsync(u, default));
    }

    public async Task<TwoStepSetupDto> SetUpAsync(string userId, string? password, CancellationToken ct)
    {
        var u = await FindAsync(userId);
        if (u.TwoFactorEnabled) throw new InvalidOperationException("Two-step sign-in is already on.");
        if (!await users.HasPasswordAsync(u)) throw new InvalidOperationException("Set a password first. Two-step sign-in is used together with it.");
        await CheckPasswordAsync(u, password);
        var key = users.GenerateNewAuthenticatorKey();
        var saved = await users.SetAuthenticationTokenAsync(u, Store, KeyName, key);
        if (!saved.Succeeded) throw new InvalidOperationException("Two-step sign-in could not be set up. Please try again.");
        var store = Uri.EscapeDataString((await settings.GetAsync(ct)).StoreName);
        using var data = QRCodeGenerator.GenerateQrCode($"otpauth://totp/{store}:{Uri.EscapeDataString(u.Email!)}?secret={key}&issuer={store}&digits=6", QRCodeGenerator.ECCLevel.M);
        return new(string.Join(' ', key.Chunk(4).Select(c => new string(c))), new SvgQRCode(data).GetGraphic(4, "#000000", "#ffffff", true, SvgQRCode.SizingMode.ViewBoxAttribute));
    }

    public async Task<TwoStepResultDto> EnableAsync(string userId, string code, CancellationToken ct)
    {
        var u = await FindAsync(userId);
        if (u.TwoFactorEnabled) throw new InvalidOperationException("Two-step sign-in is already on.");
        if (!await users.VerifyTwoFactorTokenAsync(u, users.Options.Tokens.AuthenticatorTokenProvider, code.Replace(" ", ""))) throw new InvalidOperationException("That code isn’t right. Check that your phone’s clock is set automatically and try the next code.");
        // This also signs out every other device.
        await users.SetTwoFactorEnabledAsync(u, true);
        var codes = (await users.GenerateNewTwoFactorRecoveryCodesAsync(u, Codes))!.ToList();
        await email.TrySendAsync(log, u.Email!, "Two-step sign-in is on", "<p>Two-step sign-in was turned on for your account. From now on you need your password and a code from your app.</p><p>If this wasn’t you, reset your password right away.</p>", ct);
        return new(codes, await auth.IssueTokensAsync(u));
    }

    public async Task<TwoStepResultDto> NewRecoveryCodesAsync(string userId, string code)
    {
        var u = await FindAsync(userId);
        await CheckCodeAsync(u, code);
        return new((await users.GenerateNewTwoFactorRecoveryCodesAsync(u, Codes))!.ToList(), null);
    }

    public async Task<TwoStepResultDto> DisableAsync(string userId, string? password, string code, CancellationToken ct)
    {
        var u = await FindAsync(userId);
        if (await RequiredAsync(u, ct)) throw new InvalidOperationException("The store requires two-step sign-in for staff, so it can’t be turned off.");
        await CheckPasswordAsync(u, password);
        await CheckCodeAsync(u, code);
        await users.SetTwoFactorEnabledAsync(u, false);
        await users.RemoveAuthenticationTokenAsync(u, Store, KeyName);
        await email.TrySendAsync(log, u.Email!, "Two-step sign-in is off", "<p>Two-step sign-in was turned off for your account.</p><p>If this wasn’t you, reset your password right away.</p>", ct);
        return new([], await auth.IssueTokensAsync(u));
    }

    private async Task CheckPasswordAsync(ApplicationUser u, string? password)
    {
        if (await users.IsLockedOutAsync(u)) throw new InvalidOperationException("Too many tries. Wait 15 minutes and try again.");
        if (await users.CheckPasswordAsync(u, password ?? "")) return;
        await users.AccessFailedAsync(u);
        throw new InvalidOperationException("Your current password is incorrect.");
    }

    private async Task CheckCodeAsync(ApplicationUser u, string code)
    {
        if (!u.TwoFactorEnabled) throw new InvalidOperationException("Two-step sign-in is off.");
        if (await users.IsLockedOutAsync(u)) throw new InvalidOperationException("Too many tries. Wait 15 minutes and try again.");
        if (await auth.CheckCodeAsync(u, code)) return;
        await users.AccessFailedAsync(u);
        throw new InvalidOperationException("That code isn’t right.");
    }
}
