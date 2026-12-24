using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Persistence;
using ECommerce.Infrastructure.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace ECommerce.Tests;

/// <summary>The whole API with its real startup, sign-in and database; only emails are caught instead of sent.</summary>
public sealed class StoreApi : WebApplicationFactory<Program>, IAsyncLifetime
{
    private readonly string _name = "ecommerce_test_" + Guid.NewGuid().ToString("N")[..12];
    private readonly string _photos = Path.Combine(Path.GetTempPath(), "ecommerce-test-" + Guid.NewGuid().ToString("N")[..8]);
    public Outbox Mail { get; } = new();
    public static readonly JsonSerializerOptions Json = JsonSerializerOptions.Web;

    public sealed class Outbox : IEmailSender
    {
        private readonly List<(string To, string Subject, string Body)> _all = [];
        public Task SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct = default) { lock (_all) _all.Add((recipient, subject, htmlBody)); return Task.CompletedTask; }
        public List<(string To, string Subject, string Body)> To(string address) { lock (_all) return _all.Where(m => m.To.Equals(address, StringComparison.OrdinalIgnoreCase)).ToList(); }
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        var server = Environment.GetEnvironmentVariable("ECOMMERCE_TEST_DB") ?? throw new InvalidOperationException("Set ECOMMERCE_TEST_DB to a PostgreSQL connection string.");
        Directory.CreateDirectory(_photos);
        builder.UseEnvironment("Development");
        builder.UseWebRoot(_photos);
        builder.UseSetting("ConnectionStrings:DefaultConnection", new NpgsqlConnectionStringBuilder(server) { Database = _name }.ConnectionString);
        builder.ConfigureTestServices(s => s.AddSingleton<IEmailSender>(Mail));
    }

    public string Photos => Path.Combine(_photos, "uploads");
    public Task InitializeAsync() { _ = Services; return Task.CompletedTask; }
    async Task IAsyncLifetime.DisposeAsync()
    {
        await DbAsync(async db => { await db.Database.EnsureDeletedAsync(); return 0; });
        await base.DisposeAsync();
        Directory.Delete(_photos, true);
    }

    public async Task<T> DbAsync<T>(Func<AppDbContext, Task<T>> work) { using var scope = Services.CreateScope(); return await work(scope.ServiceProvider.GetRequiredService<AppDbContext>()); }
    public async Task<R> RunAsync<T, R>(Func<T, Task<R>> work) where T : notnull { using var scope = Services.CreateScope(); return await work(scope.ServiceProvider.GetRequiredService<T>()); }

    /// <summary>A signed-in person with these roles. Goes around the sign-in page, which only lets a few through per minute.</summary>
    public async Task<(HttpClient Http, ApplicationUser User)> PersonAsync(string? role = null, string? permissions = null)
    {
        using var scope = Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var email = $"u{Guid.NewGuid().ToString("N")[..10]}@mail.test";
        var user = new ApplicationUser { UserName = email, Email = email, EmailConfirmed = true, FirstName = "Ana", LastName = "Test", Permissions = permissions };
        Assert.True((await users.CreateAsync(user, "Test@12345x")).Succeeded);
        await users.AddToRoleAsync(user, role ?? "Customer");
        return (await As(user), user);
    }
    public async Task<HttpClient> As(ApplicationUser user)
    {
        using var scope = Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var fresh = (await users.FindByIdAsync(user.Id))!;
        var http = CreateClient();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", scope.ServiceProvider.GetRequiredService<JwtTokenService>().CreateAccessToken(fresh, await users.GetRolesAsync(fresh)).Token);
        return http;
    }

    public async Task<Guid> CategoryAsync() => await DbAsync(async db => { var c = new Category { Name = "C" + Guid.NewGuid().ToString("N")[..6] }; db.Categories.Add(c); await db.SaveChangesAsync(); return c.Id; });
    public static object Address(string city = "Dhaka") => new { fullName = "Ana Test", phone = "+8801711111111", street = "1 Road", city, state = "Dhaka", zipCode = "1000", country = "Bangladesh" };
}

public static class ApiCalls
{
    public static async Task<JsonElement> ReadAsync(this Task<HttpResponseMessage> call, int expected = 200)
    {
        using var r = await call; var text = await r.Content.ReadAsStringAsync();
        Assert.True((int)r.StatusCode == expected, $"Expected {expected}, got {(int)r.StatusCode}: {text}");
        return text.Length == 0 || text[0] is not ('{' or '[') ? default : JsonDocument.Parse(text).RootElement.Clone();
    }
    public static Guid Id(this JsonElement e, string name = "id") => e.GetProperty(name).GetGuid();
    public static decimal Num(this JsonElement e, string name) => e.GetProperty(name).GetDecimal();
    public static string Text(this JsonElement e, string name) => e.GetProperty(name).ToString();
}
