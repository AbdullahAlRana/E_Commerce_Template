using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Users;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Persistence;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class UserService : IUserService
{
    private readonly UserManager<ApplicationUser> _users;

    private readonly AppDbContext _db;
    public UserService(UserManager<ApplicationUser> users, AppDbContext db) { _users = users; _db = db; }

    public async Task<PagedResult<UserDto>> GetAllAsync(int page, int pageSize, string? search = null, string? role = null, bool? active = null, CancellationToken ct = default)
    {
        var q = _users.Users;
        if (active != null) q = q.Where(u => u.IsActive == active);
        // Staff keep their customer role; "Customer" means everybody who isn't staff.
        if (role == "Customer") q = q.Where(u => !_db.UserRoles.Any(r => r.UserId == u.Id && _db.Roles.Any(x => x.Id == r.RoleId && (x.Name == "Admin" || x.Name == "Employee"))));
        else if (!string.IsNullOrEmpty(role)) q = q.Where(u => _db.UserRoles.Any(r => r.UserId == u.Id && _db.Roles.Any(x => x.Id == r.RoleId && x.Name == role)));
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            q = q.Where(u => (u.Email != null && u.Email.ToLower().Contains(s)) || (u.FirstName + " " + u.LastName).ToLower().Contains(s) || (u.PhoneNumber != null && u.PhoneNumber.Contains(s)));
        }
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(u => u.CreatedAt).ThenBy(u => u.Id).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        var dtos = new List<UserDto>();
        foreach (var u in items)
        {
            var roles = await _users.GetRolesAsync(u);
            dtos.Add(new UserDto { Id = u.Id, Email = u.Email ?? string.Empty, FirstName = u.FirstName, LastName = u.LastName, Phone = u.PhoneNumber, Roles = roles, TwoFactorEnabled = u.TwoFactorEnabled, Permissions = StaffPermissions.Of(roles, u.Permissions), IsActive = u.IsActive, CreatedAt = u.CreatedAt });
        }
        return new PagedResult<UserDto> { Items = dtos, Page = page, PageSize = pageSize, TotalCount = total };
    }

    public async Task<UserDto?> GetByIdAsync(string id, CancellationToken ct = default)
    {
        var u = await _users.FindByIdAsync(id);
        if (u == null) return null;
        var roles = await _users.GetRolesAsync(u);
        return new UserDto { Id = u.Id, Email = u.Email ?? string.Empty, FirstName = u.FirstName, LastName = u.LastName, Phone = u.PhoneNumber, Roles = roles, TwoFactorEnabled = u.TwoFactorEnabled, Permissions = StaffPermissions.Of(roles, u.Permissions), IsActive = u.IsActive, CreatedAt = u.CreatedAt };
    }

    public async Task<bool> SetActiveAsync(string id, bool active, CancellationToken ct = default)
    {
        var u = await _users.FindByIdAsync(id);
        if (u == null) return false;
        if (u.IsActive == active) return true;
        u.IsActive = active;
        await RevokeSessionsAsync(u);
        return true;
    }

    public async Task<bool> RemoveRoleAsync(string id, string role, CancellationToken ct = default)
    {
        var u = await _users.FindByIdAsync(id);
        if (u == null) return false;
        if (role is not ("Admin" or "Employee" or "Customer")) throw new InvalidOperationException("Unknown role.");
        if (role == "Admin" && await _users.IsInRoleAsync(u, role) && (await _users.GetUsersInRoleAsync("Admin")).Count <= 1)
            throw new InvalidOperationException("The store needs at least one administrator.");
        if (await _users.IsInRoleAsync(u, role))
        {
            var result = await _users.RemoveFromRoleAsync(u, role);
            if (!result.Succeeded) throw new InvalidOperationException(string.Join(" ", result.Errors.Select(e => e.Description)));
            if (role == "Employee") u.Permissions = null; // hired again, they start with the standard set
            await RevokeSessionsAsync(u);
        }
        return true;
    }

    public async Task<bool> AssignRoleAsync(string id, string role, CancellationToken ct = default)
    {
        var u = await _users.FindByIdAsync(id);
        if (u == null) return false;
        if (role is not ("Admin" or "Employee" or "Customer")) throw new InvalidOperationException("Unknown role.");
        if (!await _users.IsInRoleAsync(u, role))
        {
            var result = await _users.AddToRoleAsync(u, role);
            if (!result.Succeeded) throw new InvalidOperationException(string.Join(" ", result.Errors.Select(e => e.Description)));
            await RevokeSessionsAsync(u);
        }
        return true;
    }

    public async Task<bool> SetPermissionsAsync(string id, IReadOnlyCollection<string> permissions, CancellationToken ct = default)
    {
        var u = await _users.FindByIdAsync(id);
        if (u == null) return false;
        if (!await _users.IsInRoleAsync(u, "Employee")) throw new InvalidOperationException("Only employees have separate permissions.");
        if (permissions.Except(StaffPermissions.All).Any()) throw new InvalidOperationException("Unknown permission.");
        u.Permissions = string.Join(',', StaffPermissions.All.Intersect(permissions));
        // Read again on every request, so this works at once and nobody has to be signed out for it.
        var result = await _users.UpdateAsync(u);
        if (!result.Succeeded) throw new InvalidOperationException(string.Join(" ", result.Errors.Select(e => e.Description)));
        return true;
    }

    /// <summary>For someone who lost their phone and their recovery codes.</summary>
    public async Task<bool> ResetTwoStepAsync(string id, CancellationToken ct = default)
    {
        var u = await _users.FindByIdAsync(id);
        if (u == null) return false;
        await _users.SetTwoFactorEnabledAsync(u, false);
        await _users.RemoveAuthenticationTokenAsync(u, TwoStepService.Store, TwoStepService.KeyName);
        await RevokeSessionsAsync(u);
        return true;
    }

    /// <summary>A new security stamp ends every session: access tokens and stored sessions both carry the old one.</summary>
    private async Task RevokeSessionsAsync(ApplicationUser user)
    {
        var result = await _users.UpdateSecurityStampAsync(user);
        if (!result.Succeeded) throw new InvalidOperationException("The change could not be saved. Please try again.");
    }
}
