using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using ECommerce.Application.DTOs.Account;
using ECommerce.Application.DTOs.Auth;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Application.Common;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Persistence;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

/// <summary>Self-service account management, plus the admin tools for managing one customer.</summary>
public class AccountService : IAccountService
{
    private static readonly Regex E164 = new("^\\+[1-9][0-9]{7,14}$", RegexOptions.Compiled);
    private readonly UserManager<ApplicationUser> _users;
    private readonly AppDbContext _db;
    private readonly AuthService _auth;
    private readonly IEmailSender _email;
    private readonly IOrderService _orders;
    private readonly IAddressService _addresses;
    private readonly IConfiguration _config;
    private readonly IStoreSettingsService _settings;
    private readonly ILogger<AccountService> _log;

    public AccountService(UserManager<ApplicationUser> users, AppDbContext db, AuthService auth, IEmailSender email, IOrderService orders, IAddressService addresses, IConfiguration config, IStoreSettingsService settings, ILogger<AccountService> log)
    { _log = log; _users = users; _db = db; _auth = auth; _email = email; _orders = orders; _addresses = addresses; _config = config; _settings = settings; }

    /// <summary>Store name from Studio → Settings, used in account emails.</summary>
    private async Task<string> StoreNameAsync(CancellationToken ct) => (await _settings.GetAsync(ct)).StoreName;

    // ------------------------------------------------------------------ self-service

    public async Task<AccountProfileDto> GetAsync(string userId, CancellationToken ct = default)
        => await BuildProfileAsync(await RequireUserAsync(userId), ct);

    public async Task<AccountProfileDto> UpdateProfileAsync(string userId, UpdateProfileRequest request, CancellationToken ct = default)
    {
        var user = await RequireUserAsync(userId);
        await ApplyProfileAsync(user, request.FirstName, request.LastName, request.Phone);
        return await BuildProfileAsync(user, ct);
    }

    public async Task<AuthResponse> ChangePasswordAsync(string userId, ChangePasswordRequest request, CancellationToken ct = default)
    {
        var user = await RequireUserAsync(userId);
        IdentityResult result;
        if (await _users.HasPasswordAsync(user))
        {
            if (string.IsNullOrEmpty(request.CurrentPassword)) throw new InvalidOperationException("Enter your current password.");
            result = await _users.ChangePasswordAsync(user, request.CurrentPassword, request.NewPassword);
        }
        else result = await _users.AddPasswordAsync(user, request.NewPassword);
        Ensure(result, mapCurrent: true);
        // ChangePassword rotates the security stamp, which ends every other session; keep this one signed in.
        await _users.UpdateSecurityStampAsync(user);
        await NotifyAsync(user, "Your password was changed", $"<p>The password for your {HtmlEncoder.Default.Encode(await StoreNameAsync(ct))} account was just changed.</p><p>If this wasn’t you, reset your password right away.</p>", ct);
        return await _auth.IssueTokensAsync(user);
    }

    public async Task RequestEmailChangeAsync(string userId, ChangeEmailRequest request, CancellationToken ct = default)
    {
        var user = await RequireUserAsync(userId);
        var newEmail = request.NewEmail.Trim();
        if (string.Equals(newEmail, user.Email, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("That’s already your email address.");
        await RequirePasswordIfSetAsync(user, request.CurrentPassword);
        if (await _users.FindByEmailAsync(newEmail) != null) throw new InvalidOperationException("That email address is already connected to an account.");
        var token = await _users.GenerateChangeEmailTokenAsync(user, newEmail);
        var link = FrontendLink("/account/confirm-email", ("userId", user.Id), ("email", newEmail), ("token", token));
        await _email.SendAsync(newEmail, "Confirm your new email address",
            $"<p>Confirm that you want to use this address for your {HtmlEncoder.Default.Encode(await StoreNameAsync(ct))} account.</p><p><a href=\"{HtmlEncoder.Default.Encode(link)}\">Confirm new email</a></p><p>If you didn’t ask for this, ignore this email.</p>", ct);
        await NotifyAsync(user, "Email change requested", $"<p>Someone asked to change your account email to {HtmlEncoder.Default.Encode(newEmail)}. Nothing changes until the new address is confirmed.</p><p>If this wasn’t you, change your password.</p>", ct);
    }

    public async Task ConfirmEmailChangeAsync(ConfirmEmailChangeRequest request, CancellationToken ct = default)
    {
        var user = await _users.FindByIdAsync(request.UserId) ?? throw new InvalidOperationException("This link is invalid or has expired.");
        var newEmail = request.NewEmail.Trim();
        if (await _users.FindByEmailAsync(newEmail) is { } other && other.Id != user.Id) throw new InvalidOperationException("That email address is already connected to an account.");
        var result = await _users.ChangeEmailAsync(user, newEmail, request.Token);
        if (!result.Succeeded) throw new InvalidOperationException("This link is invalid or has expired.");
        // Sign-in uses the email as the user name, so keep them in step.
        Ensure(await _users.SetUserNameAsync(user, newEmail));
    }

    public async Task<AuthResponse> SignOutOtherSessionsAsync(string userId, CancellationToken ct = default)
    {
        var user = await RequireUserAsync(userId);
        await _users.UpdateSecurityStampAsync(user);
        return await _auth.IssueTokensAsync(user);
    }

    public async Task<object> ExportAsync(string userId, CancellationToken ct = default)
    {
        var user = await RequireUserAsync(userId);
        var profile = await BuildProfileAsync(user, ct);
        var addresses = await _addresses.GetByUserAsync(userId, ct);
        var orders = await _orders.GetMyOrdersAsync(userId, 1, 1000, ct);
        var reviews = await _db.Reviews.AsNoTracking().Where(r => r.UserId == userId && !r.IsDeleted)
            .Select(r => new { r.ProductId, r.Rating, r.Comment, r.CreatedAt }).ToListAsync(ct);
        var wishlist = await _db.WishlistItems.AsNoTracking().Where(i => i.Wishlist.UserId == userId)
            .Select(i => new { i.ProductId, ProductName = i.Product.Name, i.CreatedAt }).ToListAsync(ct);
        var questions = await _db.ProductQuestions.AsNoTracking().Where(q => q.UserId == userId && !q.IsDeleted)
            .Select(q => new { q.ProductId, q.Text, q.Answer, q.CreatedAt }).ToListAsync(ct);
        var stockAlerts = await _db.StockAlerts.AsNoTracking().Where(a => a.UserId == userId)
            .Select(a => new { a.ProductId, a.Email, a.CreatedAt, a.NotifiedAt }).ToListAsync(ct);
        var chatMessages = await _db.ChatMessages.AsNoTracking().Where(m => m.Conversation.UserId == userId).OrderBy(m => m.CreatedAt)
            .Select(m => new { from = m.FromStaff ? "store" : "you", m.Text, m.CreatedAt }).ToListAsync(ct);
        var notifications = await _db.UserNotifications.AsNoTracking().Where(n => n.UserId == userId).OrderBy(n => n.CreatedAt).Select(n => new { n.Title, n.Body, n.CreatedAt }).ToListAsync(ct);
        return new { exportedAt = DateTime.UtcNow, profile, addresses, orders = orders.Items, reviews, wishlist, questions, stockAlerts, chatMessages, notifications };
    }

    public async Task DeleteAsync(string userId, DeleteAccountRequest request, CancellationToken ct = default)
    {
        var user = await RequireUserAsync(userId);
        if (request.Confirmation.Trim() != "DELETE") throw new InvalidOperationException("Type DELETE to confirm.");
        await RequirePasswordIfSetAsync(user, request.CurrentPassword);
        if (await _users.IsInRoleAsync(user, "Admin") && (await _users.GetUsersInRoleAsync("Admin")).Count <= 1)
            throw new InvalidOperationException("You’re the only administrator. Make someone else an admin before deleting your account.");
        var hasOpenOrders = await _db.Orders.AnyAsync(o => o.UserId == userId && !o.IsDeleted
            && (o.Status == OrderStatus.Pending || o.Status == OrderStatus.Confirmed || o.Status == OrderStatus.Processing || o.Status == OrderStatus.Shipped || o.Status == OrderStatus.OutForDelivery), ct);
        if (hasOpenOrders) throw new InvalidOperationException("You have orders on the way. You can delete your account once they’ve been delivered or cancelled.");

        var originalEmail = user.Email;
        // Anonymise rather than hard-delete: orders must stay for the store's records.
        // Retry-on-failure is enabled, so the explicit transaction runs inside the execution strategy.
        await _db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var tx = await _db.Database.BeginTransactionAsync(ct);
            foreach (var login in await _users.GetLoginsAsync(user)) await _users.RemoveLoginAsync(user, login.LoginProvider, login.ProviderKey);
            if (await _users.HasPasswordAsync(user)) await _users.RemovePasswordAsync(user);
            foreach (var role in await _users.GetRolesAsync(user)) await _users.RemoveFromRoleAsync(user, role);
            var now = DateTime.UtcNow;
            await _db.Addresses.Where(a => a.UserId == userId).ExecuteUpdateAsync(s => s.SetProperty(a => a.IsDeleted, true).SetProperty(a => a.UpdatedAt, now), ct);
            await _db.UserSessions.Where(s => s.UserId == userId).ExecuteDeleteAsync(ct);
            await _db.WishlistItems.Where(i => i.Wishlist.UserId == userId).ExecuteDeleteAsync(ct);
            await _db.CartItems.Where(i => i.Cart.UserId == userId).ExecuteDeleteAsync(ct);
            await _db.Reviews.Where(r => r.UserId == userId).ExecuteUpdateAsync(s => s.SetProperty(r => r.UserName, "Former customer"), ct);
            await _db.ProductQuestions.Where(q => q.UserId == userId && q.Answer == null).ExecuteDeleteAsync(ct);
            await _db.ProductQuestions.Where(q => q.UserId == userId).ExecuteUpdateAsync(s => s.SetProperty(q => q.UserName, "Former customer"), ct);
            await _db.UserNotifications.Where(n => n.UserId == userId).ExecuteDeleteAsync(ct);
            await _db.ChatConversations.Where(c => c.UserId == userId).ExecuteDeleteAsync(ct);
            var normalizedEmail = (originalEmail ?? "").ToLowerInvariant();
            await _db.StockAlerts.Where(a => a.UserId == userId || a.NormalizedEmail == normalizedEmail).ExecuteDeleteAsync(ct);
            // The till looks people up by email and phone, so a deleted account must leave its points card behind without them.
            await _db.LoyaltyMembers.Where(m => m.NormalizedEmail == user.NormalizedEmail).ExecuteUpdateAsync(s => s.SetProperty(m => m.Name, "Former customer").SetProperty(m => m.Email, (string?)null).SetProperty(m => m.NormalizedEmail, (string?)null)
                .SetProperty(m => m.Phone, (string?)null).SetProperty(m => m.NormalizedPhone, (string?)null).SetProperty(m => m.Points, 0).SetProperty(m => m.IsDeleted, true), ct);
            await _db.Orders.Where(o => o.UserId == userId).ExecuteUpdateAsync(s => s.SetProperty(o => o.GuestKey, (string?)null), ct);
            await _users.SetTwoFactorEnabledAsync(user, false);
            await _users.RemoveAuthenticationTokenAsync(user, TwoStepService.Store, TwoStepService.KeyName);
            user.BagReminders = false; user.BagReminderToken = null; user.Permissions = null;
            var placeholder = $"deleted-{user.Id}@deleted.invalid";
            user.Email = placeholder; user.NormalizedEmail = placeholder.ToUpperInvariant();
            user.UserName = placeholder; user.NormalizedUserName = placeholder.ToUpperInvariant();
            user.FirstName = "Deleted"; user.LastName = "user"; user.PhoneNumber = null; user.PhoneNumberConfirmed = false;
            user.EmailConfirmed = false; user.IsActive = false;
            Ensure(await _users.UpdateAsync(user));
            await _users.UpdateSecurityStampAsync(user);
            await tx.CommitAsync(ct);
        });
        if (!string.IsNullOrEmpty(originalEmail))
            await _email.TrySendAsync(_log, originalEmail, "Your account was deleted", $"<p>Your {HtmlEncoder.Default.Encode(await StoreNameAsync(ct))} account and saved details have been deleted. Thank you for shopping with us.</p>", ct);
    }

    // ------------------------------------------------------------------ admin

    public async Task<CustomerDetailsDto?> GetCustomerDetailsAsync(string userId, CancellationToken ct = default)
    {
        var user = await _users.FindByIdAsync(userId);
        if (user == null) return null;
        var orders = await _orders.GetMyOrdersAsync(userId, 1, 5, ct);
        return new CustomerDetailsDto
        {
            Profile = await BuildProfileAsync(user, ct),
            RecentOrders = orders.Items.ToList(),
            Addresses = (await _addresses.GetByUserAsync(userId, ct)).ToList()
        };
    }

    public async Task<AccountProfileDto?> AdminUpdateAsync(string userId, AdminUpdateUserRequest request, CancellationToken ct = default)
    {
        var user = await _users.FindByIdAsync(userId);
        if (user == null) return null;
        await ApplyProfileAsync(user, request.FirstName, request.LastName, request.Phone);
        return await BuildProfileAsync(user, ct);
    }

    public async Task<bool> SendPasswordResetAsync(string userId, CancellationToken ct = default)
    {
        var user = await _users.FindByIdAsync(userId);
        if (user == null) return false;
        if (!user.IsActive) throw new InvalidOperationException("Reactivate the account before sending a reset link.");
        if (string.IsNullOrEmpty(user.Email)) throw new InvalidOperationException("This account has no email address.");
        var token = await _users.GeneratePasswordResetTokenAsync(user);
        var link = FrontendLink("/reset-password", ("email", user.Email), ("token", token));
        await _email.SendAsync(user.Email, "Reset your password",
            $"<p>The store team sent you a link to choose a new password.</p><p><a href=\"{HtmlEncoder.Default.Encode(link)}\">Choose a new password</a></p><p>If you didn’t ask for this, you can ignore this email.</p>", ct);
        return true;
    }

    public async Task<bool> MarkEmailVerifiedAsync(string userId, CancellationToken ct = default)
    {
        var user = await _users.FindByIdAsync(userId);
        if (user == null) return false;
        if (!user.EmailConfirmed) { user.EmailConfirmed = true; Ensure(await _users.UpdateAsync(user)); }
        return true;
    }

    public async Task<bool> SignOutEverywhereAsync(string userId, CancellationToken ct = default)
    {
        var user = await _users.FindByIdAsync(userId);
        if (user == null) return false;
        await _users.UpdateSecurityStampAsync(user);
        return true;
    }

    public async Task<bool> UnlockAsync(string userId, CancellationToken ct = default)
    {
        var user = await _users.FindByIdAsync(userId);
        if (user == null) return false;
        await _users.SetLockoutEndDateAsync(user, null);
        await _users.ResetAccessFailedCountAsync(user);
        return true;
    }

    // ------------------------------------------------------------------ helpers

    private async Task ApplyProfileAsync(ApplicationUser user, string firstName, string lastName, string? phone)
    {
        user.FirstName = firstName.Trim();
        user.LastName = lastName.Trim();
        var normalized = string.IsNullOrWhiteSpace(phone) ? null : phone.Trim();
        if (normalized != user.PhoneNumber)
        {
            if (normalized != null)
            {
                if (!E164.IsMatch(normalized)) throw new InvalidOperationException("Use an international phone number with its country code, for example +14155552671.");
                if (await _users.Users.AnyAsync(u => u.Id != user.Id && u.PhoneNumberConfirmed && u.PhoneNumber == normalized)) throw new InvalidOperationException("That phone number is already connected to an account.");
            }
            user.PhoneNumber = normalized;
            user.PhoneNumberConfirmed = false;
        }
        Ensure(await _users.UpdateAsync(user));
    }

    private async Task<AccountProfileDto> BuildProfileAsync(ApplicationUser user, CancellationToken ct)
    {
        var id = user.Id;
        var orders = _db.Orders.AsNoTracking().Where(o => o.UserId == id && !o.IsDeleted && o.PosTransactionId == null); // not what a cashier rang up
        var counted = orders.Where(o => o.Status != OrderStatus.Cancelled && o.Status != OrderStatus.Refunded);
        var stats = new AccountStatsDto
        {
            Orders = await orders.CountAsync(ct),
            OpenOrders = await orders.CountAsync(o => o.Status == OrderStatus.Pending || o.Status == OrderStatus.Confirmed || o.Status == OrderStatus.Processing || o.Status == OrderStatus.Shipped || o.Status == OrderStatus.OutForDelivery, ct),
            TotalSpent = await counted.SumAsync(o => (decimal?)o.Total, ct) ?? 0,
            LastOrderAt = await orders.MaxAsync(o => (DateTime?)o.CreatedAt, ct),
            WishlistItems = await _db.WishlistItems.CountAsync(i => i.Wishlist.UserId == id && !i.Product.IsDeleted, ct),
            Addresses = await _db.Addresses.CountAsync(a => a.UserId == id && !a.IsDeleted, ct),
            Reviews = await _db.Reviews.CountAsync(r => r.UserId == id && !r.IsDeleted, ct)
        };
        return new AccountProfileDto
        {
            Id = user.Id,
            Email = user.Email ?? string.Empty,
            EmailConfirmed = user.EmailConfirmed,
            FirstName = user.FirstName,
            LastName = user.LastName,
            Phone = user.PhoneNumber,
            PhoneNumberConfirmed = user.PhoneNumberConfirmed,
            Roles = await _users.GetRolesAsync(user),
            IsActive = user.IsActive,
            CreatedAt = user.CreatedAt,
            HasPassword = await _users.HasPasswordAsync(user),
            ExternalLogins = (await _users.GetLoginsAsync(user)).Select(l => l.ProviderDisplayName ?? l.LoginProvider).ToList(),
            LockedOut = await _users.IsLockedOutAsync(user),
            TwoFactorEnabled = user.TwoFactorEnabled, BagReminders = user.BagReminders, Permissions = StaffPermissions.Of(await _users.GetRolesAsync(user), user.Permissions),
            Stats = stats
        };
    }

    private async Task<ApplicationUser> RequireUserAsync(string userId)
    {
        var user = await _users.FindByIdAsync(userId);
        if (user == null || !user.IsActive) throw new UnauthorizedAccessException("Your session has ended. Please sign in again.");
        return user;
    }

    private async Task RequirePasswordIfSetAsync(ApplicationUser user, string? password)
    {
        if (!await _users.HasPasswordAsync(user)) return;
        if (string.IsNullOrEmpty(password) || !await _users.CheckPasswordAsync(user, password))
            throw new InvalidOperationException("Your current password is incorrect.");
    }

    private async Task NotifyAsync(ApplicationUser user, string subject, string body, CancellationToken ct)
    {
        if (!string.IsNullOrEmpty(user.Email)) await _email.TrySendAsync(_log, user.Email, subject, body, ct);
    }

    private static void Ensure(IdentityResult result, bool mapCurrent = false)
    {
        if (result.Succeeded) return;
        if (mapCurrent && result.Errors.Any(e => e.Code == "PasswordMismatch")) throw new InvalidOperationException("Your current password is incorrect.");
        throw new InvalidOperationException(string.Join(" ", result.Errors.Select(e => e.Description)));
    }

    private string FrontendLink(string path, params (string Name, string Value)[] query)
    {
        var origin = _config["Authentication:FrontendOrigin"] ?? _config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault()
            ?? throw new InvalidOperationException("Authentication:FrontendOrigin is not configured.");
        return $"{origin.TrimEnd('/')}{path}?{string.Join("&", query.Select(q => $"{Uri.EscapeDataString(q.Name)}={Uri.EscapeDataString(q.Value)}"))}";
    }
}
