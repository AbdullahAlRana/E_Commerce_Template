using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Repositories;

namespace ECommerce.Tests;

public sealed class ProductSearchFixture : IAsyncLifetime
{
    public PosDatabase Data { get; } = new();

    public async Task InitializeAsync()
    {
        await Data.InitializeAsync();
        await using var db = Data.NewContext();
        var categories = new[] { "Automotive", "Beauty & Care", "Kitchen & Dining", "Clothing", "Electronics", "Home" }.ToDictionary(n => n, n => new Category { Id = Guid.NewGuid(), Name = n });
        db.Categories.AddRange(categories.Values);
        void Add(string name, string category, string? about = null, string? sku = null, params string[] options)
        {
            var id = Guid.NewGuid();
            db.Products.Add(new Product
            {
                Id = id, Name = name, Slug = id.ToString("N"), SKU = sku ?? id.ToString("N")[..10], Price = name.Length, StockQuantity = 5, CategoryId = categories[category].Id, IsActive = true, Description = about,
                Variants = options.Select(o => new ProductVariant { Id = Guid.NewGuid(), Option1 = o, SKU = id.ToString("N")[..6] + o, StockQuantity = 1 }).ToList()
            });
        }
        Add("Portable Car Vacuum", "Automotive", "Cleans crumbs from seats.", "AU-DEMO-10");
        Add("Cordless Stick Vacuum 500W", "Home");
        Add("Microfiber Car Care Kit", "Automotive", "Use it after you vacuum the seats.");
        Add("Magnetic Car Phone Mount", "Automotive");
        Add("Wireless Headphones", "Electronics");
        Add("Bluetooth Speaker XL", "Electronics");
        Add("Everyday Cotton T-Shirt", "Clothing", null, null, "Red", "Blue");
        Add("Insulated Travel Mug", "Kitchen & Dining");
        Add("Waffle Throw", "Home", "<p>Soft cotton for the sofa.</p>");
        Add("Hydrating Face Cream", "Beauty & Care");
        Add("Men's Leather Belt", "Clothing");
        await db.SaveChangesAsync();
    }

    public Task DisposeAsync() => Data.DisposeAsync();
}

public sealed class ProductSearchTests(ProductSearchFixture fixture) : IClassFixture<ProductSearchFixture>
{
    private async Task<(string Names, string? ShownFor)> SearchAsync(string typed, decimal? maxPrice = null)
    {
        await using var db = fixture.Data.NewContext();
        var (items, total, shownFor) = await new ProductRepository(db).SearchAsync(typed, null, null, null, maxPrice, null, 1, 20, null);
        Assert.Equal(items.Count, total);
        return (string.Join(", ", items.Select(p => p.Name).Order(StringComparer.Ordinal)), shownFor);
    }

    [Theory]
    // Every word, in any order, and only what has all of them.
    [InlineData("car vacuum", "Portable Car Vacuum")]
    [InlineData("vacuum car", "Portable Car Vacuum")]
    [InlineData("portable vacuum", "Portable Car Vacuum")]
    [InlineData("vacuum for the car", "Portable Car Vacuum")]
    [InlineData("  vacuum ", "Cordless Stick Vacuum 500W, Portable Car Vacuum")]
    // "car" isn't "care" or "cardigan".
    [InlineData("car", "Magnetic Car Phone Mount, Microfiber Car Care Kit, Portable Car Vacuum")]
    // One and many, hyphens, apostrophes, words written apart or together.
    [InlineData("mugs", "Insulated Travel Mug")]
    [InlineData("headphone wireless", "Wireless Headphones")]
    [InlineData("head phones", "Wireless Headphones")]
    [InlineData("t shirt", "Everyday Cotton T-Shirt")]
    [InlineData("tshirt", "Everyday Cotton T-Shirt")]
    [InlineData("t-shirts", "Everyday Cotton T-Shirt")]
    [InlineData("mens belt", "Men's Leather Belt")]
    [InlineData("men belt", "Men's Leather Belt")]
    // Still typing.
    [InlineData("vac", "Cordless Stick Vacuum 500W, Portable Car Vacuum")]
    [InlineData("car vac", "Portable Car Vacuum")]
    // Options, codes, categories and, for what describes the thing, the description.
    [InlineData("red shirt", "Everyday Cotton T-Shirt")]
    [InlineData("AU-DEMO-10", "Portable Car Vacuum")]
    [InlineData("demo-10", "Portable Car Vacuum")]
    [InlineData("dining", "Insulated Travel Mug")]
    [InlineData("cotton throw", "Waffle Throw")]
    public async Task Finds_what_was_meant(string typed, string expected)
    {
        var (names, shownFor) = await SearchAsync(typed);
        Assert.Equal(expected, names);
        Assert.Null(shownFor);
    }

    [Theory]
    // No such vacuum: other vacuums, never other things for cars.
    [InlineData("red vacuum", "Cordless Stick Vacuum 500W, Portable Car Vacuum", "vacuum")]
    [InlineData("truck vacuum", "Cordless Stick Vacuum 500W, Portable Car Vacuum", "vacuum")]
    [InlineData("vacuum for boats", "Cordless Stick Vacuum 500W, Portable Car Vacuum", "vacuum")]
    [InlineData("green mugs", "Insulated Travel Mug", "mugs")]
    [InlineData("kitchen speaker", "Bluetooth Speaker XL", "speaker")]
    // Spelling.
    [InlineData("vaccum", "Cordless Stick Vacuum 500W, Portable Car Vacuum", "vacuum")]
    [InlineData("car vaccum", "Portable Car Vacuum", "car vacuum")]
    [InlineData("portible vacuum", "Portable Car Vacuum", "portable vacuum")]
    [InlineData("headfones", "Wireless Headphones", "headphone")]
    [InlineData("pink vaccum", "Cordless Stick Vacuum 500W, Portable Car Vacuum", "vacuum")]
    public async Task Says_when_it_shows_something_else(string typed, string expected, string shownFor)
        => Assert.Equal((expected, shownFor), await SearchAsync(typed));

    [Theory]
    // The store has things for cars, but that isn't what these ask for.
    [InlineData("car battery")]
    [InlineData("sports car")]
    [InlineData("piano")]
    [InlineData("%")]
    [InlineData("(")]
    public async Task Shows_nothing_rather_than_something_unrelated(string typed)
        => Assert.Equal(("", null), await SearchAsync(typed));

    [Fact]
    public async Task Filters_narrow_a_search_and_never_widen_it()
        => Assert.Equal(("", null), await SearchAsync("car vacuum", 1m));
}
