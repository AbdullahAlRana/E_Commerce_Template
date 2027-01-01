using System.Xml.Linq;
using ECommerce.Application.DTOs.Products;
using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using ECommerce.Infrastructure.Repositories;
using ECommerce.Infrastructure.Services;

namespace ECommerce.Tests;

public sealed class SearchFeedTests(PosDatabase data) : IClassFixture<PosDatabase>
{
    private const string Site = "https://shop.test";
    private static readonly XNamespace Map = "http://www.sitemaps.org/schemas/sitemap/0.9", G = "http://base.google.com/ns/1.0";

    private sealed class Settings : IStoreSettingsService
    {
        public Task<StoreSettingsDto> GetAsync(CancellationToken ct = default) => Task.FromResult(new StoreSettingsDto { StoreName = "Tom & Co", Currency = "EUR" });
        public Task<StoreSettingsDto> UpdateAsync(UpdateStoreSettingsRequest request, CancellationToken ct = default) => throw new NotSupportedException();
    }
    private static CategoryService Categories(AppDbContext db) => new(new CategoryRepository(db), new UnitOfWork(db), db);
    private static SearchFeedService Feed(AppDbContext db) => new(db, Categories(db), new Settings());
    private static ProductService Products(AppDbContext db) => new(new ProductRepository(db), new CategoryRepository(db), new BrandRepository(db), new UnitOfWork(db), db, Categories(db));
    private static UpdateProductRequest Rename(Product p, string name) => new() { Name = name, SKU = p.SKU, Price = p.Price, StockQuantity = p.StockQuantity, CategoryId = p.CategoryId, IsActive = true };

    private async Task EditAsync(Guid id, Action<Product> change)
    {
        await using var db = data.NewContext();
        var p = (await db.Products.FindAsync(id))!;
        change(p);
        await db.SaveChangesAsync();
    }
    private async Task AddImageAsync(Guid id, string url) { await using var db = data.NewContext(); db.ProductImages.Add(new ProductImage { ProductId = id, Url = url, IsPrimary = true }); await db.SaveChangesAsync(); }

    [Fact]
    public async Task Sitemap_lists_live_products_and_categories_only()
    {
        var live = await data.ProductAsync(); var hidden = await data.ProductAsync();
        await EditAsync(hidden.Id, p => p.IsActive = false);
        await AddImageAsync(live.Id, "/uploads/a.jpg");
        await using var db = data.NewContext();
        var xml = await Feed(db).SitemapAsync(Site + "/");
        var urls = XDocument.Parse(xml).Descendants(Map + "loc").Select(e => e.Value).ToList();
        Assert.Contains($"{Site}/products/{live.Slug}", urls);
        Assert.DoesNotContain($"{Site}/products/{hidden.Slug}", urls);
        Assert.Contains(Site + SearchFeedService.CategoryPath(live.CategoryId, "Test"), urls);
        Assert.Contains(Site + "/uploads/a.jpg", xml);
    }

    [Fact]
    public async Task Google_feed_has_prices_stock_and_plain_text()
    {
        var p = await data.ProductAsync(20m, 0); var noPhoto = await data.ProductAsync();
        await AddImageAsync(p.Id, "/uploads/b.jpg");
        await EditAsync(p.Id, x => { x.DiscountPrice = 15m; x.Description = "<p>Soft &amp; warm\u0001</p><p>Wool</p>"; x.Barcode = "4006381333931"; });
        await using var db = data.NewContext();
        var items = XDocument.Parse(await Feed(db).GoogleProductsAsync(Site)).Descendants("item").ToList();
        var item = items.Single(i => i.Element(G + "id")!.Value == p.SKU);
        Assert.DoesNotContain(items, i => i.Element(G + "id")!.Value == noPhoto.SKU);
        string V(string n) => item.Element(G + n)!.Value;
        Assert.Equal(("20.00 EUR", "15.00 EUR", "out_of_stock", "Soft & warm Wool", "4006381333931", Site + "/uploads/b.jpg"), (V("price"), V("sale_price"), V("availability"), V("description"), V("gtin"), V("image_link")));
    }

    [Fact]
    public async Task Assistants_get_every_product_on_one_plain_line()
    {
        var p = await data.ProductAsync(20m, 0); var hidden = await data.ProductAsync();
        await EditAsync(hidden.Id, x => x.IsActive = false);
        await EditAsync(p.Id, x => { x.Name = "Mug [blue]"; x.DiscountPrice = 15m; x.Description = "<p>Soft &amp; warm</p>\n<p>## Wool</p>"; });
        await using var db = data.NewContext();
        var text = await Feed(db).MarkdownProductsAsync(Site + "/");
        Assert.Contains($"\n- [Mug (blue)]({Site}/products/{p.Slug}): 15.00 EUR (usually 20.00 EUR), sold out. Soft & warm ## Wool\n", text);
        Assert.DoesNotContain(hidden.Slug, text);
    }

    [Theory]
    [InlineData("4006381333931", true)]   // EAN-13
    [InlineData("036000291452", true)]    // UPC-A
    [InlineData("4006381333932", false)]  // wrong check digit
    [InlineData("2000000000008", false)]  // in-store code
    [InlineData("ABC-123", false)]
    [InlineData(null, false)]
    public void Only_real_product_numbers_are_sent(string? barcode, bool real) => Assert.Equal(real ? barcode : null, SearchFeedService.Gtin(barcode));

    [Fact]
    public async Task Renamed_product_is_found_by_its_old_address()
    {
        var p = await data.ProductAsync();
        await using (var db = data.NewContext()) await Products(db).UpdateAsync(p.Id, Rename(p, "Oak Side Table"));
        await using (var db = data.NewContext()) await Products(db).UpdateAsync(p.Id, Rename(p, "Oak Coffee Table"));
        await using (var db = data.NewContext())
        {
            Assert.Equal("oak-coffee-table", (await Products(db).GetBySlugAsync(p.Slug))!.Slug);
            Assert.Equal("oak-coffee-table", (await Products(db).GetBySlugAsync("oak-side-table"))!.Slug);
        }
        // Going back to an earlier name must not leave the address redirecting to itself.
        await using (var db = data.NewContext()) await Products(db).UpdateAsync(p.Id, Rename(p, "Oak Side Table"));
        // Another product may take over a freed address.
        var other = await data.ProductAsync();
        await using (var db = data.NewContext()) await Products(db).UpdateAsync(other.Id, Rename(other, "Oak Coffee Table"));
        await using (var db = data.NewContext())
        {
            Assert.Equal((p.Id, "oak-side-table"), ((await Products(db).GetBySlugAsync("oak-side-table"))!.Id, (await Products(db).GetBySlugAsync("oak-side-table"))!.Slug));
            Assert.Equal(other.Id, (await Products(db).GetBySlugAsync("oak-coffee-table"))!.Id);
        }
    }
}
