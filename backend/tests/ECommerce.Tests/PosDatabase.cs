using ECommerce.Application.DTOs.Pos;
using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Persistence;
using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;

namespace ECommerce.Tests;

/// <summary>
/// Creates a uniquely named PostgreSQL database, runs the real migrations on it and drops it afterwards.
/// Set ECOMMERCE_TEST_DB to a connection string for a server where databases may be created.
/// </summary>
public sealed class PosDatabase : IAsyncLifetime
{
    private readonly string _name = "ecommerce_test_" + Guid.NewGuid().ToString("N")[..12];
    private string _connection = "";
    public const string AdminId = "admin-1", CashierId = "cashier-1", OtherCashierId = "cashier-2";
    public static readonly PosActor Admin = new(AdminId, true), Cashier = new(CashierId, false), OtherCashier = new(OtherCashierId, false);

    public async Task InitializeAsync()
    {
        var server = Environment.GetEnvironmentVariable("ECOMMERCE_TEST_DB")
            ?? throw new InvalidOperationException("Set ECOMMERCE_TEST_DB to a PostgreSQL connection string. A temporary database is created there and dropped afterwards.");
        _connection = new NpgsqlConnectionStringBuilder(server) { Database = _name }.ConnectionString;
        await using var db = NewContext();
        await db.Database.MigrateAsync();
        db.Roles.AddRange(new IdentityRole { Id = "r-admin", Name = "Admin", NormalizedName = "ADMIN" }, new IdentityRole { Id = "r-emp", Name = "Employee", NormalizedName = "EMPLOYEE" });
        foreach (var (id, role) in new[] { (AdminId, "r-admin"), (CashierId, "r-emp"), (OtherCashierId, "r-emp") })
        {
            db.Users.Add(new ApplicationUser { Id = id, UserName = id, NormalizedUserName = id.ToUpperInvariant(), FirstName = id, LastName = "Test" });
            db.UserRoles.Add(new IdentityUserRole<string> { UserId = id, RoleId = role });
        }
        db.Categories.Add(new Category { Id = CategoryId, Name = "Test" });
        await db.SaveChangesAsync();
    }

    public async Task DisposeAsync() { await using var db = NewContext(); await db.Database.EnsureDeletedAsync(); }

    private static readonly Guid CategoryId = Guid.NewGuid();
    public AppDbContext NewContext() => new(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(_connection, o => o.EnableRetryOnFailure(3)).Options);

    /// <summary>A service on its own context, as each HTTP request gets.</summary>
    public PosService Service(StoreSettingsDto? settings = null) => new(NewContext(), new FixedSettings(settings ?? Settings()), new NoEmail());
    public static StoreSettingsDto Settings() => new() { TaxRate = 0.1m, LoyaltySpendPerPoint = 100m, LoyaltyPointValue = 1m, PosMaxCashierDiscountPercent = 10m, StoreName = "Test" };

    public async Task<Product> ProductAsync(decimal price = 10m, int stock = 100)
    {
        await using var db = NewContext();
        var id = Guid.NewGuid();
        var p = new Product { Id = id, Name = "P " + id.ToString("N")[..6], Slug = id.ToString("N"), SKU = id.ToString("N")[..10], Price = price, StockQuantity = stock, CategoryId = CategoryId, IsActive = true };
        db.Products.Add(p);
        await db.SaveChangesAsync();
        return p;
    }

    public async Task<int> StockAsync(Guid id) { await using var db = NewContext(); return await db.Products.Where(p => p.Id == id).Select(p => p.StockQuantity).FirstAsync(); }
    public Task<ShiftReportDto> OpenShiftAsync(PosActor? by = null, decimal opening = 100m)
        => Service().OpenShiftAsync(by ?? Admin, new OpenShiftRequest { Id = Guid.NewGuid(), RegisterName = "R-" + Guid.NewGuid().ToString("N")[..8], OpeningFloat = opening });

    private sealed class FixedSettings(StoreSettingsDto dto) : IStoreSettingsService
    {
        public Task<StoreSettingsDto> GetAsync(CancellationToken ct = default) => Task.FromResult(dto);
        public Task<StoreSettingsDto> UpdateAsync(UpdateStoreSettingsRequest request, CancellationToken ct = default) => throw new NotSupportedException();
    }
    private sealed class NoEmail : IEmailSender { public Task SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct = default) => Task.CompletedTask; }
}
