using System.Security.Claims;

namespace ECommerce.Application.Common;

/// <summary>What a member of staff may do. Administrators may do everything; an employee gets the standard set unless an administrator chose another one.</summary>
public static class StaffPermissions
{
    public const string Orders = "orders", Products = "products", Support = "support", Pos = "pos", Marketing = "marketing", Reports = "reports";
    public const string ClaimType = "perm";
    /// <summary>Authorization policy of a permission, such as "perm:orders".</summary>
    public const string Prefix = "perm:";
    public static readonly string[] All = [Orders, Products, Support, Pos, Marketing, Reports];
    public static readonly string[] Standard = [Orders, Products, Support, Pos];

    public static string[] Of(IEnumerable<string> roles, string? stored)
        => roles.Contains("Admin") ? All : !roles.Contains("Employee") ? [] : stored == null ? Standard : stored.Split(',', StringSplitOptions.RemoveEmptyEntries).Intersect(All).ToArray();

    public static bool Can(this ClaimsPrincipal user, string permission) => user.IsInRole("Admin") || (user.IsInRole("Employee") && user.HasClaim(ClaimType, permission));
    public static bool IsStaff(this ClaimsPrincipal user) => user.IsInRole("Admin") || user.IsInRole("Employee");
    public static string? Id(this ClaimsPrincipal user) => user.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? user.FindFirst("sub")?.Value;
}
