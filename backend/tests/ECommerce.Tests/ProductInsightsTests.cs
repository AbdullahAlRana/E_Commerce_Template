using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Tests;

public sealed class ProductInsightsTests(PosDatabase data) : IClassFixture<PosDatabase>
{
    private ProductInsightsService Service() => new(data.NewContext());

    private async Task ViewAsync(Guid product, Guid visitor, TimeSpan ago)
    {
        await using var db = data.NewContext();
        var at = DateTime.UtcNow - ago;
        db.ProductViews.Add(new ProductView { ProductId = product, VisitorId = visitor, StartedAt = at, LastSeenAt = at, LiveUntil = at + ProductInsightsService.LiveFor });
        await db.SaveChangesAsync();
    }

    private async Task OrderAsync(Guid product, int quantity, OrderStatus status = OrderStatus.Delivered)
    {
        await using var db = data.NewContext();
        db.Orders.Add(new Order { UserId = PosDatabase.AdminId, OrderNumber = Guid.NewGuid().ToString("N"), Status = status,
            Items = { new OrderItem { ProductId = product, ProductName = "P", Quantity = quantity, UnitPrice = 1, Total = quantity } } });
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Viewers_are_people_not_tabs_and_drop_when_they_leave()
    {
        var p = await data.ProductAsync(); Guid a = Guid.NewGuid(), b = Guid.NewGuid();
        Assert.Equal(1, await Service().CheckInAsync(p.Id, a));
        Assert.Equal(1, await Service().CheckInAsync(p.Id, a));
        Assert.Equal(2, await Service().CheckInAsync(p.Id, b));
        await Service().LeaveAsync(p.Id, a);
        Assert.Equal(1, await Service().ViewersAsync(p.Id));
        // Coming straight back is the same visit.
        Assert.Equal(2, await Service().CheckInAsync(p.Id, a));
        Assert.Equal(2, (await Service().GetProductAsync(p.Id))!.Visits30d);
    }

    [Fact]
    public async Task A_page_that_stops_checking_in_is_no_longer_open_and_a_later_return_is_a_new_visit()
    {
        var p = await data.ProductAsync(); var visitor = Guid.NewGuid();
        await ViewAsync(p.Id, visitor, TimeSpan.FromMinutes(31));
        Assert.Equal(0, await Service().ViewersAsync(p.Id));
        Assert.Equal(1, await Service().CheckInAsync(p.Id, visitor));
        var insights = (await Service().GetProductAsync(p.Id))!;
        Assert.Equal((2, 1), (insights.Visits30d, insights.Visitors30d));
    }

    [Fact]
    public async Task Hidden_and_unknown_products_are_not_tracked()
    {
        var p = await data.ProductAsync();
        await using (var db = data.NewContext()) await db.Products.Where(x => x.Id == p.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.IsActive, false));
        Assert.Null(await Service().CheckInAsync(p.Id, Guid.NewGuid()));
        Assert.False(await Service().RecordCartAddAsync(p.Id, 1));
        Assert.Null(await Service().CheckInAsync(Guid.NewGuid(), Guid.NewGuid()));
        Assert.Null(await Service().GetProductAsync(Guid.NewGuid()));
    }

    [Fact]
    public async Task Product_figures_use_their_own_periods_and_skip_cancelled_orders()
    {
        var p = await data.ProductAsync();
        foreach (var days in new[] { 0.5, 3, 20, 40 }) await ViewAsync(p.Id, Guid.NewGuid(), TimeSpan.FromDays(days));
        await Service().RecordCartAddAsync(p.Id, 3);
        await OrderAsync(p.Id, 2); await OrderAsync(p.Id, 4); await OrderAsync(p.Id, 9, OrderStatus.Cancelled);
        var r = (await Service().GetProductAsync(p.Id))!;
        Assert.Equal((1, 2, 3), (r.Visits24h, r.Visits7d, r.Visits30d));
        Assert.Equal((1, 2, 6), (r.CartAdds30d, r.Orders30d, r.UnitsOrdered30d));
        Assert.Equal(30, r.Daily.Count);
        Assert.Equal(3, r.Daily.Sum(d => d.Visits));
    }

    [Fact]
    public async Task Rankings_put_the_right_product_first()
    {
        // Big numbers, because the other tests share this database.
        var live = await data.ProductAsync(); var noticed = await data.ProductAsync(); var added = await data.ProductAsync(); var ordered = await data.ProductAsync();
        for (var i = 0; i < 6; i++) await Service().CheckInAsync(live.Id, Guid.NewGuid());
        for (var i = 0; i < 12; i++) await ViewAsync(noticed.Id, Guid.NewGuid(), TimeSpan.FromHours(5));
        for (var i = 0; i < 5; i++) await Service().RecordCartAddAsync(added.Id, 2);
        await OrderAsync(ordered.Id, 50);
        var r = await Service().GetStoreAsync(7);
        Assert.Equal((live.Id, 6, 6), (r.PopularNow[0].ProductId, r.PopularNow[0].Value, r.PopularNow[0].Detail));
        Assert.Equal((noticed.Id, 12), (r.MostNoticed[0].ProductId, r.MostNoticed[0].Value));
        Assert.Equal((added.Id, 5, 10), (r.MostAdded[0].ProductId, r.MostAdded[0].Value, r.MostAdded[0].Detail));
        Assert.Equal((ordered.Id, 50, 1), (r.MostOrdered[0].ProductId, r.MostOrdered[0].Value, r.MostOrdered[0].Detail));
        Assert.DoesNotContain(r.PopularNow, x => x.ProductId == noticed.Id);
        Assert.True(r.ViewersNow >= 6 && r.Visits >= 18);
    }

    [Fact]
    public async Task Old_activity_is_removed()
    {
        var p = await data.ProductAsync();
        await ViewAsync(p.Id, Guid.NewGuid(), TimeSpan.FromDays(91)); await ViewAsync(p.Id, Guid.NewGuid(), TimeSpan.FromDays(1));
        await Service().DeleteOldAsync();
        await using var db = data.NewContext();
        Assert.Equal(1, await db.ProductViews.CountAsync(v => v.ProductId == p.Id));
    }
}
