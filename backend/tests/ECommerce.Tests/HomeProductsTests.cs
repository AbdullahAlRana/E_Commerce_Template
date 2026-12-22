using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Tests;

public sealed class HomeProductsTests(PosDatabase data) : IClassFixture<PosDatabase>
{
    private async Task<ECommerce.Application.DTOs.Products.HomeProductsDto> HomeAsync()
    {
        await using var db = data.NewContext();
        return await new ProductService(null!, null!, null!, null!, db, null!).GetHomeAsync();
    }

    private async Task ChangeAsync(Guid id, Action<Product> change)
    {
        await using var db = data.NewContext();
        change(await db.Products.FirstAsync(p => p.Id == id));
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Lists_hold_the_right_products_in_the_right_order()
    {
        var small = await data.ProductAsync(100m); await ChangeAsync(small.Id, p => p.DiscountPrice = 90m);
        var big = await data.ProductAsync(20m); await ChangeAsync(big.Id, p => p.DiscountPrice = 10m);
        var soldOut = await data.ProductAsync(20m, 0); await ChangeAsync(soldOut.Id, p => { p.DiscountPrice = 5m; p.IsFeatured = true; });
        var hidden = await data.ProductAsync(20m); await ChangeAsync(hidden.Id, p => { p.DiscountPrice = 5m; p.IsActive = false; });
        var liked = await data.ProductAsync(); await ChangeAsync(liked.Id, p => { p.IsFeatured = true; p.AverageRating = 4.9; });
        var plain = await data.ProductAsync(); await ChangeAsync(plain.Id, p => { p.IsFeatured = true; p.AverageRating = 3; });

        var insights = new ProductInsightsService(data.NewContext());
        for (var i = 0; i < 2; i++) await insights.CheckInAsync(small.Id, Guid.NewGuid());
        await insights.RecordCartAddAsync(plain.Id, 1); // one bag add outranks two visits

        var home = await HomeAsync();
        Assert.Equal([big.Id, small.Id], home.OnSale.Select(p => p.Id));
        Assert.Equal([liked.Id, plain.Id], home.Picks.Select(p => p.Id));
        Assert.Equal([plain.Id, small.Id], home.Popular.Select(p => p.Id));
        Assert.Equal(plain.Id, home.Newest[0].Id);
        Assert.DoesNotContain(home.Newest, p => p.Id == soldOut.Id || p.Id == hidden.Id);
    }
}
