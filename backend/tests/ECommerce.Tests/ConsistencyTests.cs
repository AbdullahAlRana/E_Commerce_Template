using System.Net.Http.Json;
using System.Text.Json;
using ECommerce.API.Live;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace ECommerce.Tests;

/// <summary>What must stay true when things happen twice, at the same moment, or in an unusual order.</summary>
public sealed class ConsistencyTests(StoreApi store) : IClassFixture<StoreApi>
{
    private async Task<Guid> ProductAsync(int stock = 10, decimal price = 100)
    {
        var category = await store.CategoryAsync(); var sku = "C" + Guid.NewGuid().ToString("N")[..8];
        return await store.DbAsync(async db => { var p = new Product { Name = "Mug " + sku, SKU = sku, Slug = sku.ToLower(), Price = price, StockQuantity = stock, CategoryId = category, IsActive = true }; db.Products.Add(p); await db.SaveChangesAsync(); return p.Id; });
    }
    private Task<int> StockAsync(Guid id) => store.DbAsync(db => db.Products.Where(p => p.Id == id).Select(p => p.StockQuantity).FirstAsync());
    private static async Task<JsonElement> BuyAsync(HttpClient web, Guid product, int quantity = 1, int points = 0, object? to = null)
    {
        await web.PostAsJsonAsync("/api/cart/items", new { productId = product, quantity }).ReadAsync();
        return await web.PostAsJsonAsync("/api/orders", new { paymentMethod = 0, shippingAddress = to ?? StoreApi.Address(), redeemPoints = points }).ReadAsync();
    }
    private static async Task DeliverAsync(HttpClient admin, JsonElement order) { foreach (var status in new[] { 1, 3, 4 }) await admin.PutAsJsonAsync($"/api/orders/{order.Id()}/status", new { status }).ReadAsync(); }
    private static object Return(JsonElement order, int quantity) => new { reason = "Not what I expected", items = new[] { new { orderItemId = order.GetProperty("items")[0].Id(), quantity } } };

    [Fact]
    public async Task Devices_stay_signed_in_side_by_side_until_the_password_is_reset()
    {
        var (_, user) = await store.PersonAsync(); var web = store.CreateClient();
        async Task<string> SignIn() => await store.RunAsync<AuthService, string>(async a => (await a.LoginAsync(new() { Email = user.Email!, Password = "Test@12345x" })).RefreshToken);
        Task<string> Refresh(string token) => store.RunAsync<AuthService, string>(async a => (await a.RefreshAsync(token)).RefreshToken);
        var laptop = await SignIn(); var phone = await SignIn();
        var next = await Refresh(laptop); await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Refresh(laptop)); // each token works once
        phone = await Refresh(phone);
        var racing = await Refresh(next); var both = await Task.WhenAll(Enumerable.Range(0, 2).Select(async _ => { try { return await Refresh(racing); } catch (UnauthorizedAccessException) { return null; } }));
        laptop = Assert.Single(both, t => t != null)!;

        await web.PostAsJsonAsync("/api/auth/logout", new { refreshToken = laptop }).ReadAsync(204);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Refresh(laptop)); phone = await Refresh(phone);

        await store.RunAsync<AuthService, int>(async a => { await a.ForgotPasswordAsync(user.Email!); return 0; });
        var link = new Uri(System.Web.HttpUtility.HtmlDecode(System.Text.RegularExpressions.Regex.Match(store.Mail.To(user.Email!)[^1].Body, "href=\"([^\"]+)\"").Groups[1].Value));
        await store.RunAsync<AuthService, int>(async a => { await a.ResetPasswordAsync(user.Email!, System.Web.HttpUtility.ParseQueryString(link.Query)["token"]!, "Other@12345x"); return 0; });
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Refresh(phone));
    }

    [Fact]
    public async Task One_item_is_returned_once_and_points_spent_on_it_come_back()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var (web, user) = await store.PersonAsync(); var product = await ProductAsync(5);
        await store.DbAsync(async db => { await db.StoreSettings.ExecuteUpdateAsync(s => s.SetProperty(x => x.LoyaltyPointValue, 1m)); db.LoyaltyMembers.Add(new LoyaltyMember { Name = "Ana", Email = user.Email, NormalizedEmail = user.NormalizedEmail, Points = 40, EligibleSpend = 4000 }); return await db.SaveChangesAsync(); });
        store.Services.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>().Remove("store-settings");
        var order = await BuyAsync(web, product, 1, 40); await DeliverAsync(admin, order);
        var tries = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => web.PostAsJsonAsync($"/api/orders/{order.Id()}/returns", Return(order, 1))));
        var back = JsonDocument.Parse(await Assert.Single(tries, t => t.IsSuccessStatusCode).Content.ReadAsStringAsync()).RootElement;
        foreach (var status in new[] { 1, 3 }) await admin.PutAsJsonAsync($"/api/returns/{back.Id()}", new { status }).ReadAsync();
        await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => admin.PutAsJsonAsync($"/api/returns/{back.Id()}", new { status = 4 })));
        Assert.Equal(5, await StockAsync(product)); Assert.Equal(40, (await web.GetAsync("/api/loyalty/me").ReadAsync()).Num("points"));
        // Marking the order refunded afterwards gives nothing back a second time.
        await admin.PutAsJsonAsync($"/api/orders/{order.Id()}/status", new { status = 6, paymentStatus = 3 }).ReadAsync();
        Assert.Equal(5, await StockAsync(product)); Assert.Equal(40, (await web.GetAsync("/api/loyalty/me").ReadAsync()).Num("points"));
    }

    [Fact]
    public async Task A_return_after_a_full_refund_promises_no_second_refund()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var (web, user) = await store.PersonAsync(); var order = await BuyAsync(web, await ProductAsync(), 2); await DeliverAsync(admin, order);
        var back = await web.PostAsJsonAsync($"/api/orders/{order.Id()}/returns", Return(order, 1)).ReadAsync();
        foreach (var status in new[] { 1, 3 }) await admin.PutAsJsonAsync($"/api/returns/{back.Id()}", new { status }).ReadAsync();
        await admin.PutAsJsonAsync($"/api/orders/{order.Id()}/status", new { status = 6, paymentStatus = 3 }).ReadAsync();
        Assert.Equal(0, (await admin.PutAsJsonAsync($"/api/returns/{back.Id()}", new { status = 4 }).ReadAsync()).Num("refundAmount"));
        Assert.DoesNotContain(store.Mail.To(user.Email!), m => m.Body.Contains("on its way back to your"));
    }

    [Fact]
    public async Task The_dashboard_leaves_out_what_was_returned()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var (web, _) = await store.PersonAsync();
        async Task<(decimal All, decimal Month)> Revenue() { var d = await admin.GetAsync("/api/dashboard").ReadAsync(); return (d.Num("totalRevenue"), d.Num("revenue30")); }
        var before = await Revenue(); var order = await BuyAsync(web, await ProductAsync(), 2); await DeliverAsync(admin, order);
        var back = await web.PostAsJsonAsync($"/api/orders/{order.Id()}/returns", Return(order, 1)).ReadAsync(); JsonElement done = default;
        foreach (var status in new[] { 1, 3, 4 }) done = await admin.PutAsJsonAsync($"/api/returns/{back.Id()}", new { status }).ReadAsync();
        var left = order.Num("total") - done.Num("refundAmount"); Assert.True(done.Num("refundAmount") >= 100);
        Assert.Equal((before.All + left, before.Month + left), await Revenue());
    }

    [Fact]
    public async Task An_order_keeps_its_address_when_the_customer_moves()
    {
        var (web, _) = await store.PersonAsync(); var product = await ProductAsync(); var home = await web.PostAsJsonAsync("/api/addresses", StoreApi.Address()).ReadAsync();
        await web.PostAsJsonAsync("/api/cart/items", new { productId = product, quantity = 1 }).ReadAsync();
        var order = await web.PostAsJsonAsync("/api/orders", new { paymentMethod = 0, shippingAddressId = home.Id() }).ReadAsync();
        var moved = await web.PutAsJsonAsync($"/api/addresses/{home.Id()}", StoreApi.Address("Sylhet")).ReadAsync(); Assert.NotEqual(home.Id(), moved.Id());
        Assert.Equal("Dhaka", (await web.GetAsync($"/api/orders/{order.Id()}").ReadAsync()).GetProperty("shippingAddress").Text("city"));
        Assert.Equal("Sylhet", Assert.Single((await web.GetAsync("/api/addresses").ReadAsync()).EnumerateArray()).Text("city"));

        await web.PostAsJsonAsync("/api/addresses", new { fullName = "", phone = "", street = "", city = "", country = "" }).ReadAsync(400);
        await web.PostAsJsonAsync("/api/cart/items", new { productId = product, quantity = 1 }).ReadAsync();
        await web.PostAsJsonAsync("/api/orders", new { paymentMethod = 0 }).ReadAsync(400);
    }

    [Fact]
    public async Task First_visits_at_once_make_one_bag_and_double_clicks_one_review()
    {
        var (web, user) = await store.PersonAsync(); var product = await ProductAsync();
        await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => web.GetAsync("/api/cart").ReadAsync()));
        Assert.Equal(1, await store.DbAsync(db => db.Carts.CountAsync(c => c.UserId == user.Id)));
        var reviews = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => web.PostAsJsonAsync("/api/reviews", new { productId = product, rating = 4 })));
        Assert.Equal(1, reviews.Count(r => r.IsSuccessStatusCode)); Assert.All(reviews.Where(r => !r.IsSuccessStatusCode), r => Assert.Equal(400, (int)r.StatusCode));
    }

    [Fact]
    public async Task Odd_input_is_answered_politely()
    {
        var (admin, me) = await store.PersonAsync("Admin"); var web = store.CreateClient(); var category = await store.CategoryAsync(); var sku = "Z" + Guid.NewGuid().ToString("N")[..8];
        await web.GetAsync("/api/products?page=2147483647&pageSize=100").ReadAsync(); await admin.GetAsync("/api/reports/sales?from=2026-01-01&to=9999-12-31").ReadAsync(400);
        // A sale price of nothing means no sale, not free.
        Assert.Equal(JsonValueKind.Null, (await admin.PostAsJsonAsync("/api/products", new { name = "Bowl", sku, price = 50, discountPrice = 0, stockQuantity = 1, categoryId = category }).ReadAsync()).GetProperty("discountPrice").ValueKind);
        object Coupon() => new { code = "ONCE" + sku, type = 0, value = 10, startDate = DateTime.UtcNow.AddDays(-1), endDate = DateTime.UtcNow.AddDays(1), isActive = true };
        await admin.PostAsJsonAsync("/api/coupons", Coupon()).ReadAsync(); await admin.PostAsJsonAsync("/api/coupons", Coupon()).ReadAsync(400);
        await admin.DeleteAsync($"/api/users/{me.Id}/roles?role=admin").ReadAsync(400); await admin.GetAsync("/api/users").ReadAsync();
        var hidden = await admin.PostAsJsonAsync("/api/brands", new { name = "Hidden " + sku, isActive = false }).ReadAsync(); await web.GetAsync($"/api/brands/{hidden.Id()}").ReadAsync(404);
        Assert.DoesNotContain(sku, (await web.GetAsync("/api/brands?pageSize=100").ReadAsync()).ToString()); Assert.Contains(sku, (await admin.GetAsync("/api/brands?pageSize=100").ReadAsync()).ToString());
        Assert.All((await admin.GetAsync("/api/users?role=Admin&active=true").ReadAsync()).GetProperty("items").EnumerateArray(), u => Assert.Contains("Admin", u.GetProperty("roles").ToString()));
        Assert.DoesNotContain("Admin", (await admin.GetAsync("/api/users?role=Customer&pageSize=100").ReadAsync()).GetProperty("items").ToString());
        await web.PostAsJsonAsync("/api/auth/register", new { email = $"o'brien{sku}@mail.test", password = "Test@12345x", firstName = "Ana", lastName = "O'Brien" }).ReadAsync();
    }

    [Fact]
    public async Task Live_connections_of_blocked_staff_are_closed()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var (_, one) = await store.PersonAsync("Employee"); var (_, two) = await store.PersonAsync("Employee"); var (_, three) = await store.PersonAsync("Employee");
        var presence = store.Services.GetRequiredService<LivePresence>(); var closed = new HashSet<string>();
        foreach (var u in new[] { one, two, three }) { var stamp = await store.DbAsync(db => db.Users.Where(x => x.Id == u.Id).Select(x => x.SecurityStamp).FirstAsync()); presence.SignedIn(u.Id, new(u.Id, stamp!, null, () => closed.Add(u.Id))); }
        await admin.PutAsync($"/api/users/{one.Id}/active?active=false", null).ReadAsync(204); await admin.PutAsJsonAsync($"/api/users/{two.Id}/permissions", new { permissions = new[] { "pos" } }).ReadAsync(204);
        await store.Services.GetRequiredService<LiveSessionCheck>().CheckAsync(default);
        foreach (var u in new[] { one, two, three }) presence.Leave(u.Id);
        Assert.Equal([one.Id, two.Id], closed.OrderBy(x => x == one.Id ? 0 : 1));
    }
}
