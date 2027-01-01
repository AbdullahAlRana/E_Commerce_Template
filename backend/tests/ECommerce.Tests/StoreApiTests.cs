using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Web;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SkiaSharp;

namespace ECommerce.Tests;

/// <summary>Buying: from the bag to the delivered order, with and without an account.</summary>
public sealed class ShoppingApiTests(StoreApi store) : IClassFixture<StoreApi>
{
    private async Task<JsonElement> ShirtAsync(HttpClient admin, int small = 3, int large = 5, decimal price = 100)
    {
        var category = await store.CategoryAsync(); var sku = "S" + Guid.NewGuid().ToString("N")[..7];
        return await admin.PostAsJsonAsync("/api/products", new { name = "Shirt " + sku, sku, price, costPrice = 40, categoryId = category, option1Name = "Size", variants = new object[] { new { option1 = "S", stockQuantity = small }, new { option1 = "L", stockQuantity = large, priceExtra = 20, costPrice = 50 } } }).ReadAsync();
    }
    private static Guid Option(JsonElement product, string name) => product.GetProperty("variants").EnumerateArray().First(v => v.Text("option1") == name).Id();
    private Task<int> StockAsync(Guid variant) => store.DbAsync(db => db.ProductVariants.Where(v => v.Id == variant).Select(v => v.StockQuantity).FirstAsync());
    private static object Order(int points = 0) => new { paymentMethod = 0, shippingAddress = StoreApi.Address(), redeemPoints = points };

    [Fact]
    public async Task From_sign_up_to_a_delivered_order()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var shirt = await ShirtAsync(admin); var large = Option(shirt, "L");
        var email = $"new{Guid.NewGuid().ToString("N")[..8]}@mail.test"; var web = store.CreateClient();
        await web.PostAsJsonAsync("/api/auth/register", new { email, password = "Test@12345x", firstName = "Ana", lastName = "Test" }).ReadAsync();
        await web.PostAsJsonAsync("/api/auth/login", new { email, password = "Test@12345x" }).ReadAsync(401);
        var link = new Uri(HttpUtility.HtmlDecode(Regex.Match(store.Mail.To(email)[0].Body, "href=\"([^\"]+)\"").Groups[1].Value));
        var auth = await web.PostAsJsonAsync("/api/auth/confirm-email", new { email, token = HttpUtility.ParseQueryString(link.Query)["token"] }).ReadAsync();
        web.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.Text("accessToken"));

        await web.PostAsJsonAsync("/api/cart/items", new { productId = shirt.Id(), quantity = 1 }).ReadAsync(400); // no size chosen
        var bag = await web.PostAsJsonAsync("/api/cart/items", new { productId = shirt.Id(), variantId = large, quantity = 2 }).ReadAsync();
        Assert.Equal("L", bag.GetProperty("items")[0].Text("variantName")); Assert.Equal(120, bag.GetProperty("items")[0].Num("unitPrice"));

        var order = await web.PostAsJsonAsync("/api/orders", Order()).ReadAsync();
        Assert.Equal(240, order.Num("subTotal")); Assert.Equal(3, await StockAsync(large));
        Assert.Equal(0, (await web.GetAsync("/api/cart").ReadAsync()).GetProperty("items").GetArrayLength());
        foreach (var status in new[] { 1, 2, 3, 4 }) await admin.PutAsJsonAsync($"/api/orders/{order.Id()}/status", new { status, paymentStatus = status == 4 ? 1 : 0 }).ReadAsync();

        Assert.Equal(4, (await web.GetAsync($"/api/orders/{order.Id()}").ReadAsync()).Num("status"));
        Assert.Equal(2, (await web.GetAsync("/api/loyalty/me").ReadAsync()).Num("points")); // 240 spent, one point per 100
        var history = await admin.GetAsync($"/api/inventory/movements?productId={shirt.Id()}").ReadAsync();
        Assert.Contains(history.GetProperty("items").EnumerateArray(), m => m.Num("change") == -2 && m.Num("balance") == 3 && m.Text("reference") == order.Text("orderNumber") && m.Text("by") == "Ana Test");

        // Returned goods go back on the shelf and take their points with them.
        var back = await web.PostAsJsonAsync($"/api/orders/{order.Id()}/returns", new { reason = "Too large for me", items = new[] { new { orderItemId = order.GetProperty("items")[0].Id(), quantity = 2 } } }).ReadAsync();
        foreach (var status in new[] { 1, 3, 4 }) await admin.PutAsJsonAsync($"/api/returns/{back.Id()}", new { status, refundAmount = 240 }).ReadAsync();
        Assert.Equal(5, await StockAsync(large)); Assert.Equal(0, (await web.GetAsync("/api/loyalty/me").ReadAsync()).Num("points"));
        // Refunding the whole order afterwards must not add them a second time.
        await admin.PutAsJsonAsync($"/api/orders/{order.Id()}/status", new { status = 6, paymentStatus = 3 }).ReadAsync();
        Assert.Equal(5, await StockAsync(large));
    }

    [Fact]
    public async Task The_last_one_is_sold_once()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var shirt = await ShirtAsync(admin, small: 1); var small = Option(shirt, "S");
        var people = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => store.PersonAsync()));
        foreach (var p in people) await p.Http.PostAsJsonAsync("/api/cart/items", new { productId = shirt.Id(), variantId = small, quantity = 1 }).ReadAsync();
        var answers = await Task.WhenAll(people.Select(p => p.Http.PostAsJsonAsync("/api/orders", Order())));
        Assert.Equal(1, answers.Count(a => a.IsSuccessStatusCode)); Assert.Equal(0, await StockAsync(small));
        Assert.Equal(5, await store.DbAsync(db => db.Products.Where(p => p.Id == shirt.Id()).Select(p => p.StockQuantity).FirstAsync()));
    }

    [Fact]
    public async Task A_guest_orders_and_manages_it_with_the_private_link()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var shirt = await ShirtAsync(admin); var small = Option(shirt, "S"); var email = $"g{Guid.NewGuid().ToString("N")[..8]}@mail.test"; var web = store.CreateClient();
        object Body(Guid? variant) => new { email, paymentMethod = 0, shippingAddress = StoreApi.Address(), items = new[] { new { productId = shirt.Id(), variantId = variant, quantity = 2 } } };
        await web.PostAsJsonAsync("/api/guest-orders", Body(null)).ReadAsync(400);
        var order = await web.PostAsJsonAsync("/api/guest-orders", Body(small)).ReadAsync(); var key = order.Text("guestKey"); var url = $"/api/guest-orders/{order.Id()}";
        Assert.Equal(1, await StockAsync(small)); Assert.Contains(key, store.Mail.To(email)[0].Body);

        await web.GetAsync(url).ReadAsync(404); await web.GetAsync($"/api/orders/{order.Id()}").ReadAsync(401);
        web.DefaultRequestHeaders.Add("X-Order-Key", key[..^1] + "x"); await web.GetAsync(url).ReadAsync(404); await web.PostAsync(url + "/cancel", null).ReadAsync(404);
        web.DefaultRequestHeaders.Remove("X-Order-Key"); web.DefaultRequestHeaders.Add("X-Order-Key", key);
        Assert.Equal("", (await web.GetAsync(url).ReadAsync()).Text("guestKey")); // told once, never repeated
        var seen = (await admin.GetAsync($"/api/orders?search={email}").ReadAsync()).GetProperty("items")[0];
        Assert.Equal(email, seen.Text("customerEmail")); Assert.Equal("", seen.Text("guestKey"));

        // Signing up with the same address later brings the order along, once the address is confirmed.
        var http = store.CreateClient(); await http.PostAsJsonAsync("/api/auth/register", new { email, password = "Test@12345x", firstName = "Ana", lastName = "Test" }).ReadAsync();
        Assert.True((await web.GetAsync(url).ReadAsync()).GetProperty("isGuest").GetBoolean());
        var link = new Uri(HttpUtility.HtmlDecode(Regex.Match(store.Mail.To(email).Last().Body, "href=\"([^\"]+)\"").Groups[1].Value));
        var auth = await http.PostAsJsonAsync("/api/auth/confirm-email", new { email, token = HttpUtility.ParseQueryString(link.Query)["token"] }).ReadAsync();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.Text("accessToken"));
        Assert.Equal(1, (await http.GetAsync("/api/orders/my").ReadAsync()).Num("totalCount"));
        await web.PostAsync(url + "/cancel", null).ReadAsync(); Assert.Equal(3, await StockAsync(small));
    }

    [Fact]
    public async Task Delivery_costs_what_the_area_says()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var shirt = await ShirtAsync(admin);
        await admin.PostAsJsonAsync("/api/delivery-zones", new { name = "Khulna area", areas = "Khulna, Jessore", fee = 65, freeAbove = 1000, minDays = 2, maxDays = 4 }).ReadAsync();
        await admin.PostAsJsonAsync("/api/delivery-zones", new { name = "Bad", areas = "X", fee = 1, minDays = 5, maxDays = 1 }).ReadAsync(400);
        async Task<decimal> Fee(string city, decimal total = 100) => (await store.CreateClient().PostAsJsonAsync("/api/delivery/quote", new { city, state = "", subTotal = total }).ReadAsync()).Num("fee");
        Assert.Equal(65, await Fee("khulna city")); Assert.Equal(0, await Fee("Khulna", 1001)); Assert.Equal(10, await Fee("Khulnapur")); Assert.Equal(10, await Fee("Sylhet"));
        var (web, _) = await store.PersonAsync(); await web.PostAsJsonAsync("/api/cart/items", new { productId = shirt.Id(), variantId = Option(shirt, "S"), quantity = 1 }).ReadAsync();
        object Buy(decimal seen) => new { paymentMethod = 0, shippingAddress = StoreApi.Address("Khulna"), expectedTotal = seen };
        await web.PostAsJsonAsync("/api/orders", Buy(120)).ReadAsync(400); // the page showed another total
        var o = await web.PostAsJsonAsync("/api/orders", Buy(175)).ReadAsync();
        Assert.Equal(65, o.Num("shippingCost")); Assert.Equal("Khulna area", o.Text("deliveryZoneName")); Assert.NotEqual("", o.Text("expectedDeliveryAt"));
    }

    [Fact]
    public async Task Points_pay_for_part_of_an_order_and_come_back_when_it_is_cancelled()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var shirt = await ShirtAsync(admin); var (web, user) = await store.PersonAsync();
        await store.DbAsync(async db => { await db.StoreSettings.ExecuteUpdateAsync(s => s.SetProperty(x => x.LoyaltyPointValue, 2m)); db.LoyaltyMembers.Add(new LoyaltyMember { Name = "Ana", Email = user.Email, NormalizedEmail = user.NormalizedEmail, Points = 30, EligibleSpend = 3000 }); return await db.SaveChangesAsync(); });
        store.Services.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>().Remove("store-settings");
        await web.PostAsJsonAsync("/api/cart/items", new { productId = shirt.Id(), variantId = Option(shirt, "S"), quantity = 1 }).ReadAsync();
        await web.PostAsJsonAsync("/api/orders", Order(31)).ReadAsync(400);
        var o = await web.PostAsJsonAsync("/api/orders", Order(30)).ReadAsync();
        Assert.Equal(60, o.Num("discount")); Assert.Equal(0, (await web.GetAsync("/api/loyalty/me").ReadAsync()).Num("points"));
        await web.PostAsync($"/api/orders/{o.Id()}/cancel", null).ReadAsync();
        Assert.Equal(30, (await web.GetAsync("/api/loyalty/me").ReadAsync()).Num("points"));
    }

    [Fact]
    public async Task Visitors_get_fresh_stock_and_never_the_cost()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var shirt = await ShirtAsync(admin); var web = store.CreateClient(); var url = $"/api/products/{shirt.Id()}";
        var seen = await web.GetAsync(url).ReadAsync();
        Assert.Equal("", seen.Text("costPrice")); Assert.Equal("", seen.GetProperty("variants")[0].Text("costPrice")); Assert.Equal(40, (await admin.GetAsync(url).ReadAsync()).Num("costPrice"));
        await admin.PostAsJsonAsync("/api/inventory/adjust", new { productId = shirt.Id(), variantId = Option(shirt, "S"), change = -3, reason = 8, note = "Torn" }).ReadAsync(204);
        await admin.PostAsJsonAsync("/api/inventory/adjust", new { productId = shirt.Id(), variantId = Option(shirt, "S"), change = -1, reason = 8 }).ReadAsync(400);
        for (var i = 0; i < 40 && seen.Num("stockQuantity") != 5; i++) { await Task.Delay(100); seen = await web.GetAsync(url).ReadAsync(); }
        Assert.Equal(5, seen.Num("stockQuantity"));
    }

    [Fact]
    public async Task Editing_a_product_keeps_sales_made_meanwhile()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var shirt = await ShirtAsync(admin); var small = Option(shirt, "S"); var large = Option(shirt, "L");
        var (web, _) = await store.PersonAsync(); await web.PostAsJsonAsync("/api/cart/items", new { productId = shirt.Id(), variantId = small, quantity = 1 }).ReadAsync(); await web.PostAsJsonAsync("/api/orders", Order()).ReadAsync();
        // The form still shows 3 of S. Staff add 10, remove L and add M.
        var saved = await admin.PutAsJsonAsync($"/api/products/{shirt.Id()}", new { name = shirt.Text("name"), sku = shirt.Text("sku"), price = 100, categoryId = shirt.Id("categoryId"), option1Name = "Size", variants = new object[] { new { id = small, option1 = "S", stockQuantity = 13, stockWas = 3 }, new { option1 = "M", stockQuantity = 4 } } }).ReadAsync();
        Assert.Equal(12, await StockAsync(small)); Assert.Equal(16, saved.Num("stockQuantity")); Assert.Equal(2, saved.GetProperty("variants").GetArrayLength());
        await web.PostAsJsonAsync("/api/cart/items", new { productId = shirt.Id(), variantId = large, quantity = 1 }).ReadAsync(400);
        Assert.Equal(16, await store.DbAsync(db => db.StockMovements.Where(m => m.ProductId == shirt.Id()).SumAsync(m => m.Change)));
    }
}

/// <summary>The Studio: stock, import, staff access, reports and what runs in the background.</summary>
public sealed class StudioApiTests(StoreApi store) : IClassFixture<StoreApi>
{
    private async Task<Guid> ProductAsync(int stock = 10, decimal? cost = null, decimal price = 100) { var c = await store.CategoryAsync(); return await store.DbAsync(async db => { var n = Guid.NewGuid().ToString("N"); var p = new Product { Name = "P" + n[..6], Slug = n, SKU = n[..10], Price = price, CostPrice = cost, StockQuantity = stock, CategoryId = c, IsActive = true }; db.Products.Add(p); await db.SaveChangesAsync(); return p.Id; }); }
    private static async Task<JsonElement> ImportAsync(HttpClient http, string csv, bool apply, bool create = false, int expected = 200)
        => await http.PostAsync($"/api/products/import?apply={apply}&createMissing={create}", new MultipartFormDataContent { { new ByteArrayContent(System.Text.Encoding.UTF8.GetBytes(csv)), "file", "p.csv" } }).ReadAsync(expected);

    [Fact]
    public async Task An_export_can_be_edited_and_imported_again()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var id = await ProductAsync(cost: 30); var sku = await store.DbAsync(db => db.Products.Where(p => p.Id == id).Select(p => p.SKU).FirstAsync());
        var made = await ImportAsync(admin, "SKU;Name;Category;Price;Option 1 name;Option 1;Stock;Extra price;Brand\nTEE-1;\"Tee; \"\"soft\"\"\";Clothes > Tops;1,250.50;Size;S;4;;Åland\nTEE-1;;;;Size;L;6;25;\n", true, true);
        Assert.True(made.GetProperty("applied").GetBoolean(), made.ToString()); Assert.Equal(1, made.Num("created")); Assert.Equal("Clothes > Tops", made.GetProperty("newCategories")[0].GetString());
        var tee = await store.DbAsync(db => db.Products.Include(p => p.Variants).Include(p => p.Category).Include(p => p.Brand).FirstAsync(p => p.SKU == "TEE-1"));
        Assert.Equal(("Tee; \"soft\"", 1250.50m, 10, 2, "Tops", "Åland"), (tee.Name, tee.Price, tee.StockQuantity, tee.Variants.Count, tee.Category.Name, tee.Brand!.Name));

        var file = await (await admin.GetAsync("/api/products/export")).Content.ReadAsStringAsync();
        var same = await ImportAsync(admin, file, false); Assert.Equal(0, same.GetProperty("problems").GetArrayLength()); Assert.Equal((0m, 0m), (same.Num("created"), same.Num("updated"))); Assert.True(same.Num("unchanged") >= 2);

        // Only the stock is in this file, so nothing else may change.
        await ImportAsync(admin, $"SKU,Stock\n{sku},25\n", true);
        var p = await store.DbAsync(db => db.Products.FirstAsync(x => x.Id == id)); Assert.Equal((25, 100m, 30m), (p.StockQuantity, p.Price, p.CostPrice));
        var bad = await ImportAsync(admin, $"SKU,Name,Category,Price\n{sku},,,\"12,5\"\nNEW-1,Lamp,Nowhere,5\nNEW-2,,Clothes,5\n", true);
        Assert.False(bad.GetProperty("applied").GetBoolean()); Assert.Equal(3, bad.GetProperty("problems").GetArrayLength()); Assert.False(await store.DbAsync(db => db.Products.AnyAsync(x => x.SKU == "NEW-1")));
        await ImportAsync(admin, "Name,Price\nx,1\n", false, false, 400);
    }

    [Fact]
    public async Task A_delivery_from_a_supplier_is_counted_once_and_low_stock_is_reported_once()
    {
        var (staff, user) = await store.PersonAsync("Employee"); var id = await ProductAsync(stock: 2);
        var supplier = await staff.PostAsJsonAsync("/api/inventory/suppliers", new { id = Guid.Empty, name = "Mill" }).ReadAsync();
        await store.RunAsync<InventoryService, int>(s => s.WarnAsync(default)); await store.RunAsync<InventoryService, int>(s => s.WarnAsync(default));
        Assert.Single(store.Mail.To(user.Email!), m => m.Subject.Contains("running low"));
        var po = await staff.PostAsJsonAsync("/api/inventory/purchase-orders", new { supplierId = supplier.Id(), items = new[] { new { productId = id, quantity = 20, unitCost = 33.5 } } }).ReadAsync(); var line = po.GetProperty("items")[0].Id(); var url = $"/api/inventory/purchase-orders/{po.Id()}";
        object Came(int n) => new { lines = new[] { new { itemId = line, quantity = n } } };
        await staff.PostAsJsonAsync(url + "/receive", Came(5)).ReadAsync(400); // still a draft
        await staff.PutAsync(url + "/status?status=1", null).ReadAsync(); Assert.Equal(20, (await staff.GetAsync("/api/inventory/low").ReadAsync()).EnumerateArray().First(x => x.Id("productId") == id).Num("onOrder"));
        var both = await Task.WhenAll(staff.PostAsJsonAsync(url + "/receive", Came(15)), staff.PostAsJsonAsync(url + "/receive", Came(15)));
        Assert.Equal(1, both.Count(b => b.IsSuccessStatusCode)); Assert.Equal(3, (await staff.PostAsJsonAsync(url + "/receive", Came(5)).ReadAsync()).Num("status"));
        var p = await store.DbAsync(db => db.Products.FirstAsync(x => x.Id == id)); Assert.Equal((22, 33.5m), (p.StockQuantity, p.CostPrice));
    }

    [Fact]
    public async Task Staff_can_do_only_what_they_are_allowed_to()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var (staff, user) = await store.PersonAsync("Employee"); var (customer, _) = await store.PersonAsync();
        await staff.GetAsync("/api/orders").ReadAsync(); await staff.GetAsync("/api/reports/sales?from=2026-01-01&to=2026-01-31").ReadAsync(403); await customer.GetAsync("/api/orders").ReadAsync(403); await customer.GetAsync("/api/inventory/low").ReadAsync(403);
        await admin.PutAsJsonAsync($"/api/users/{user.Id}/permissions", new { permissions = new[] { "support", "reports" } }).ReadAsync(204);
        await staff.GetAsync("/api/orders").ReadAsync(403); // at once, without signing in again
        await staff.GetAsync("/api/questions").ReadAsync(); await staff.GetAsync("/api/reports/sales?from=2026-01-01&to=2026-01-31").ReadAsync();
        await staff.GetAsync("/api/system/activity").ReadAsync(403); await staff.PutAsJsonAsync($"/api/users/{user.Id}/permissions", new { permissions = new[] { "orders" } }).ReadAsync(403);
        var log = (await admin.GetAsync($"/api/system/activity?search={user.Id}").ReadAsync()).GetProperty("items").EnumerateArray().ToList();
        Assert.Contains(log, a => a.Text("area") == "Users" && a.Text("action") == "SetPermissions" && a.Text("details").Contains("reports") && a.Num("statusCode") == 204);
    }

    private static string Totp(string key)
    {
        var bits = string.Concat(key.Replace(" ", "").Select(c => Convert.ToString("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".IndexOf(c), 2).PadLeft(5, '0'))); var secret = Enumerable.Range(0, bits.Length / 8).Select(i => Convert.ToByte(bits.Substring(i * 8, 8), 2)).ToArray();
        var step = BitConverter.GetBytes(DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30); if (BitConverter.IsLittleEndian) Array.Reverse(step);
        var h = HMACSHA1.HashData(secret, step); var o = h[^1] & 15; return (((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1_000_000).ToString("D6");
    }

    [Fact]
    public async Task Two_step_sign_in_needs_the_code_and_can_be_required()
    {
        var (admin, user) = await store.PersonAsync("Admin"); var (staff, _) = await store.PersonAsync("Employee"); const string password = "Test@12345x"; var web = store.CreateClient();
        var settings = JsonSerializer.Deserialize<Dictionary<string, object>>((await admin.GetAsync("/api/settings").ReadAsync()).ToString())!; settings["requireStaffTwoStep"] = true;
        await admin.PutAsJsonAsync("/api/settings", settings).ReadAsync(400); // would lock this administrator out
        await admin.PostAsJsonAsync("/api/account/two-step/setup", new { currentPassword = "wrong" }).ReadAsync(400);
        var setup = await admin.PostAsJsonAsync("/api/account/two-step/setup", new { currentPassword = password }).ReadAsync(); Assert.StartsWith("<svg", setup.Text("qr")); var key = setup.Text("key");
        await admin.PostAsJsonAsync("/api/account/two-step/enable", new { code = "000000" }).ReadAsync(400);
        var on = await admin.PostAsJsonAsync("/api/account/two-step/enable", new { code = Totp(key) }).ReadAsync(); var spare = on.GetProperty("recoveryCodes").EnumerateArray().Select(c => c.GetString()!).ToList(); Assert.Equal(8, spare.Count);
        await admin.GetAsync("/api/users").ReadAsync(401);

        Task<HttpResponseMessage> SignIn(string? code) => web.PostAsJsonAsync("/api/auth/login", new { email = user.Email, password, code });
        var half = await SignIn(null).ReadAsync(); Assert.True(half.GetProperty("twoFactorRequired").GetBoolean()); Assert.Equal("", half.Text("accessToken"));
        await SignIn("000000").ReadAsync(401); Assert.NotEqual("", (await SignIn(Totp(key)).ReadAsync()).Text("accessToken"));
        Assert.NotEqual("", (await SignIn(spare[0]).ReadAsync()).Text("accessToken")); await SignIn(spare[0]).ReadAsync(401); // each works once

        admin = await store.As(user); await staff.GetAsync("/api/orders").ReadAsync();
        await admin.PutAsJsonAsync("/api/settings", settings).ReadAsync();
        try { await staff.GetAsync("/api/orders").ReadAsync(403); await admin.GetAsync("/api/orders").ReadAsync(); await admin.PostAsJsonAsync("/api/account/two-step/disable", new { currentPassword = password, code = Totp(key) }).ReadAsync(400); }
        finally { settings["requireStaffTwoStep"] = false; await admin.PutAsJsonAsync("/api/settings", settings).ReadAsync(); }
    }

    [Fact]
    public async Task The_report_counts_what_is_left_after_discounts_and_returns()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var known = await ProductAsync(cost: 60); var unknown = await ProductAsync(); var at = new DateTime(2025, 3, 10, 12, 0, 0, DateTimeKind.Utc);
        await store.DbAsync(async db =>
        {
            Order Make(string user, DateTime when, decimal discount, string? coupon, params OrderItem[] items) { var sub = items.Sum(i => i.Total); return new() { UserId = user, OrderNumber = Guid.NewGuid().ToString("N")[..10], CreatedAt = when, Status = OrderStatus.Delivered, SubTotal = sub, Discount = discount, CouponCode = coupon, Total = sub - discount + 15, ShippingCost = 15, Items = items.ToList() }; }
            OrderItem Item(Guid p, int n, decimal? cost) => new() { ProductId = p, ProductName = "x", Quantity = n, UnitPrice = 100, Total = 100 * n, UnitCost = cost };
            var a = Make("ann", at, 40, "SAVE", Item(known, 4, 60)); var b = Make("bob", at.AddDays(1), 0, null, Item(unknown, 1, null)); var cancelled = Make("eve", at, 0, "SAVE", Item(known, 9, 60)); cancelled.Status = OrderStatus.Cancelled;
            db.Orders.AddRange(a, b, cancelled, Make("bob", at.AddDays(-60), 0, null, Item(known, 1, 60)));
            db.ReturnRequests.Add(new ReturnRequest { Order = a, UserId = "ann", Status = ReturnStatus.Completed, Reason = "r", Items = { new ReturnItem { OrderItem = a.Items.First(), ProductId = known, ProductName = "x", Quantity = 1, UnitPrice = 100 } } });
            return await db.SaveChangesAsync();
        });
        var r = await admin.GetAsync("/api/reports/sales?from=2025-03-01&to=2025-03-31").ReadAsync(); var t = r.GetProperty("totals");
        Assert.Equal((2m, 4m, 370m, 180m, 270m, 1m), (t.Num("orders"), t.Num("units"), t.Num("revenue"), t.Num("cost"), t.Num("revenueWithCost"), t.Num("unitsWithoutCost"))); // 4 × 100 − 40 = 360, three quarters kept = 270
        var c = r.GetProperty("customers"); Assert.Equal((1m, 1m, 270m, 100m), (c.Num("new"), c.Num("returning"), c.Num("newRevenue"), c.Num("returningRevenue")));
        var s = r.GetProperty("coupons")[0]; Assert.Equal(("SAVE", 1m, 1m, 40m), (s.Text("code"), s.Num("orders"), s.Num("newCustomers"), s.Num("discount"))); Assert.Equal(2, r.GetProperty("days").GetArrayLength());
    }

    [Fact]
    public async Task A_newsletter_reaches_every_reader_once_and_nobody_who_left()
    {
        var (admin, _) = await store.PersonAsync("Admin"); string stays = $"s{Guid.NewGuid():N}@mail.test", leaves = $"l{Guid.NewGuid():N}@mail.test";
        await store.DbAsync(async db => { foreach (var e in new[] { stays, leaves }) db.NewsletterSubscribers.Add(new NewsletterSubscriber { Email = e, NormalizedEmail = e, UnsubscribeToken = Guid.NewGuid().ToString("N") }); return await db.SaveChangesAsync(); });
        var id = (await admin.PostAsJsonAsync("/api/campaigns", new { subject = "Spring", body = "<p>Hello</p><script>x()</script>" }).ReadAsync()).Id();
        await admin.PostAsJsonAsync($"/api/campaigns/{id}/schedule", new { }).ReadAsync(204); await admin.PostAsJsonAsync($"/api/campaigns/{id}/schedule", new { }).ReadAsync(400);
        await store.DbAsync(db => db.NewsletterSubscribers.Where(s => s.Email == leaves).ExecuteUpdateAsync(s => s.SetProperty(x => x.UnsubscribedAt, DateTime.UtcNow)));
        await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => store.RunAsync<Campaigns, int>(c => c.SendDueAsync(default)))); await store.RunAsync<Campaigns, int>(c => c.SendDueAsync(default));
        var mail = Assert.Single(store.Mail.To(stays)); Assert.Contains("unsubscribe?token=", mail.Body); Assert.DoesNotContain("script", mail.Body); Assert.Empty(store.Mail.To(leaves));
        Assert.Equal(CampaignStatus.Sent, await store.DbAsync(db => db.NewsletterCampaigns.Where(c => c.Id == id).Select(c => c.Status).FirstAsync()));
    }

    [Fact]
    public async Task A_forgotten_bag_is_mentioned_once_and_can_be_stopped()
    {
        var (web, user) = await store.PersonAsync(); var (busy, other) = await store.PersonAsync(); var id = await ProductAsync();
        foreach (var h in new[] { web, busy }) await h.PostAsJsonAsync("/api/cart/items", new { productId = id, quantity = 1 }).ReadAsync();
        await store.DbAsync(db => db.Carts.Where(c => c.UserId == user.Id).ExecuteUpdateAsync(s => s.SetProperty(c => c.ChangedAt, DateTime.UtcNow.AddHours(-5))));
        for (var i = 0; i < 2; i++) await store.RunAsync<BagReminders, int>(r => r.SendDueAsync(default));
        var mail = Assert.Single(store.Mail.To(user.Email!)); Assert.Empty(store.Mail.To(other.Email!));
        await store.CreateClient().PostAsJsonAsync("/api/bag-reminders/stop", new { token = Regex.Match(mail.Body, "token=([0-9a-f]+)").Groups[1].Value }).ReadAsync();
        Assert.False((await web.GetAsync("/api/account").ReadAsync()).GetProperty("bagReminders").GetBoolean());
    }

    [Fact]
    public async Task Photos_are_turned_upright_and_made_smaller()
    {
        var (admin, _) = await store.PersonAsync("Admin"); using var bitmap = new SKBitmap(1000, 500); bitmap.Erase(SKColors.Blue); for (var x = 0; x < 100; x++) for (var y = 0; y < 100; y++) bitmap.SetPixel(x, y, SKColors.Red);
        using var image = SKImage.FromBitmap(bitmap); var jpeg = image.Encode(SKEncodedImageFormat.Jpeg, 95).ToArray();
        // A note saying "turn a quarter clockwise", as phones write it.
        byte[] note = [0xFF, 0xE1, 0, 34, .. "Exif\0\0"u8, .. "MM\0*"u8, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
        Task<HttpResponseMessage> Send(byte[] b, string name) => admin.PostAsync("/api/upload", new MultipartFormDataContent { { new ByteArrayContent(b) { Headers = { ContentType = new("image/jpeg") } }, "file", name } });
        var url = (await Send([.. jpeg[..2], .. note, .. jpeg[2..]], "a.jpg").ReadAsync()).Text("url"); Assert.EndsWith("-w1600.webp", url);
        using var small = SKBitmap.Decode(Path.Combine(store.Photos, Path.GetFileName(url).Replace("-w1600", "-w400"))); Assert.Equal((400, 800), (small.Width, small.Height));
        Assert.True(small.GetPixel(380, 20).Red > 200 && small.GetPixel(20, 20).Red < 60); // the top left corner is now top right
        using var got = await store.CreateClient().GetAsync(url); Assert.True(got.IsSuccessStatusCode); Assert.Contains("immutable", got.Headers.CacheControl!.ToString());
        await Send("<script>alert(1)</script>"u8.ToArray(), "a.jpg").ReadAsync(400);
    }

    [Fact]
    public async Task Errors_are_counted_per_kind_and_kept_without_secrets()
    {
        var (admin, _) = await store.PersonAsync("Admin"); var web = store.CreateClient(); var mark = "Boom" + Guid.NewGuid().ToString("N")[..5].Replace('0', 'a').Replace('1', 'b');
        foreach (var n in new[] { 1, 2 }) await web.PostAsJsonAsync("/api/errors", new { message = $"{mark} item 12{n} for ana@mail.test", stack = "Error\n at a (main.js:1:2)", url = $"https://shop.test/reset-password?token=abc{n}" }).ReadAsync(204);
        var e = (await admin.GetAsync("/api/system/errors").ReadAsync()).EnumerateArray().Single(x => x.Text("message").Contains(mark[..4]) && x.Text("source") == "store");
        Assert.Equal(2, e.Num("count")); Assert.DoesNotContain("ana@", e.ToString()); Assert.DoesNotContain("abc", e.Text("url"));
        await admin.PostAsync($"/api/system/errors/{e.Num("id")}/resolve", null).ReadAsync(204);
    }

    [Fact]
    public async Task Contact_details_are_public_and_checked_and_can_be_emptied()
    {
        var (admin, _) = await store.PersonAsync("Admin");
        var settings = JsonSerializer.Deserialize<Dictionary<string, object?>>((await admin.GetAsync("/api/settings").ReadAsync()).ToString())!;
        foreach (var (field, wrong) in new[] { ("supportEmail", "not an address"), ("supportPhone", "call me"), ("instagram", "javascript:alert(1)"), ("facebook", "http://example.test") })
            await admin.PutAsJsonAsync("/api/settings", new Dictionary<string, object?>(settings) { [field] = wrong }).ReadAsync(400);

        await admin.PutAsJsonAsync("/api/settings", new Dictionary<string, object?>(settings) { ["supportEmail"] = " help@shop.test ", ["supportPhone"] = "+880 1711-111111", ["instagram"] = "https://instagram.com/shop" }).ReadAsync();
        var seen = await store.CreateClient().GetAsync("/api/settings").ReadAsync();
        Assert.Equal(("help@shop.test", "+880 1711-111111", "https://instagram.com/shop"), (seen.Text("supportEmail"), seen.Text("supportPhone"), seen.Text("instagram")));

        await admin.PutAsJsonAsync("/api/settings", new Dictionary<string, object?>(settings) { ["supportEmail"] = "  " }).ReadAsync();
        Assert.Equal("", (await admin.GetAsync("/api/settings").ReadAsync()).Text("supportEmail"));
    }
}
