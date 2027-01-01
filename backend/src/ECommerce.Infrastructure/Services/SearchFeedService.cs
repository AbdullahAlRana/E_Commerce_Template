using System.Globalization;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public sealed partial class SearchFeedService(AppDbContext db, ICategoryService categories, IStoreSettingsService settings) : ISearchFeedService
{
    /// <summary>The sitemap standard allows 50,000 addresses in one file; the rest is left for categories and help pages.</summary>
    private const int MaxProducts = 48_000;
    private static readonly XNamespace Map = "http://www.sitemaps.org/schemas/sitemap/0.9", Image = "http://www.google.com/schemas/sitemap-image/1.1", G = "http://base.google.com/ns/1.0";
    private static readonly string[] StaticPages = ["/", "/products", "/contact", "/help/shipping", "/help/returns", "/help/faq", "/help/accessibility", "/legal/privacy", "/legal/terms", "/legal/cookies"];

    public async Task<string> SitemapAsync(string siteUrl, CancellationToken ct = default)
    {
        var root = siteUrl.TrimEnd('/');
        var products = await db.Products.AsNoTracking().Where(p => p.IsActive && !p.IsDeleted)
            .OrderByDescending(p => p.UpdatedAt ?? p.CreatedAt).ThenBy(p => p.Id).Take(MaxProducts)
            .Select(p => new { p.Slug, Changed = p.UpdatedAt ?? p.CreatedAt, Images = p.Images.OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).Select(i => i.Url).ToList() })
            .ToListAsync(ct);

        var urls = StaticPages.Select(p => new XElement(Map + "url", new XElement(Map + "loc", root + p))).ToList();
        void Walk(IEnumerable<ECommerce.Application.DTOs.Categories.CategoryTreeNode> nodes)
        {
            foreach (var c in nodes)
            {
                if (c.TotalProductCount > 0) urls.Add(new XElement(Map + "url", new XElement(Map + "loc", root + CategoryPath(c.Id, c.Name))));
                Walk(c.Children);
            }
        }
        Walk(await categories.GetTreeAsync(false, ct));
        urls.AddRange(products.Select(p => new XElement(Map + "url",
            new XElement(Map + "loc", $"{root}/products/{p.Slug}"),
            new XElement(Map + "lastmod", p.Changed.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)),
            p.Images.Take(10).Select(u => new XElement(Image + "image", new XElement(Image + "loc", Absolute(root, u)))))));
        return Write(new XElement(Map + "urlset", new XAttribute(XNamespace.Xmlns + "image", Image), urls));
    }

    public async Task<string> GoogleProductsAsync(string siteUrl, CancellationToken ct = default)
    {
        var root = siteUrl.TrimEnd('/');
        var store = await settings.GetAsync(ct);
        var paths = new Dictionary<Guid, string>();
        void Walk(IEnumerable<ECommerce.Application.DTOs.Categories.CategoryTreeNode> nodes, string prefix)
        {
            foreach (var c in nodes) { paths[c.Id] = prefix + c.Name; Walk(c.Children, paths[c.Id] + " > "); }
        }
        Walk(await categories.GetTreeAsync(false, ct), "");

        // Google rejects items without a price or a photo.
        var products = await db.Products.AsNoTracking().Include(p => p.Brand).Include(p => p.Images)
            .Where(p => p.IsActive && !p.IsDeleted && p.Price > 0 && p.Images.Any()).OrderBy(p => p.CreatedAt).ThenBy(p => p.Id).ToListAsync(ct);
        string Money(decimal v) => v.ToString("0.00", CultureInfo.InvariantCulture) + " " + store.Currency;
        var items = products.Select(p =>
        {
            var images = p.Images.OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).Select(i => Absolute(root, i.Url)).ToList();
            var text = PlainText(p.Description);
            var gtin = Gtin(p.Barcode);
            return new XElement("item",
                new XElement(G + "id", Clip(p.SKU, 50)),
                new XElement(G + "title", Clip(Clean(p.Name), 150)),
                new XElement(G + "description", Clip(text.Length > 0 ? text : Clean(p.Name), 5000)),
                new XElement(G + "link", $"{root}/products/{p.Slug}"),
                new XElement(G + "image_link", images[0]),
                images.Skip(1).Take(10).Select(u => new XElement(G + "additional_image_link", u)),
                new XElement(G + "availability", p.StockQuantity > 0 ? "in_stock" : "out_of_stock"),
                new XElement(G + "price", Money(p.Price)),
                p.DiscountPrice is > 0 && p.DiscountPrice < p.Price ? new XElement(G + "sale_price", Money(p.DiscountPrice.Value)) : null,
                new XElement(G + "condition", "new"),
                p.Brand is { } b ? new XElement(G + "brand", Clip(Clean(b.Name), 70)) : null,
                gtin != null ? new XElement(G + "gtin", gtin) : null,
                gtin == null && p.Brand == null ? new XElement(G + "identifier_exists", "no") : null,
                paths.TryGetValue(p.CategoryId, out var path) ? new XElement(G + "product_type", Clip(Clean(path), 750)) : null);
        });
        return Write(new XElement("rss", new XAttribute("version", "2.0"), new XAttribute(XNamespace.Xmlns + "g", G),
            new XElement("channel", new XElement("title", Clean(store.StoreName)), new XElement("link", root), new XElement("description", Clean(store.StoreName) + " products"), items)));
    }

    public async Task<string> MarkdownProductsAsync(string siteUrl, CancellationToken ct = default)
    {
        var root = siteUrl.TrimEnd('/');
        var store = await settings.GetAsync(ct);
        var products = await db.Products.AsNoTracking().Where(p => p.IsActive && !p.IsDeleted)
            .OrderBy(p => p.Name).ThenBy(p => p.Id).Take(MaxProducts)
            .Select(p => new
            {
                p.Name, p.Slug, p.Description, p.Price, p.DiscountPrice, p.StockQuantity, p.CategoryId, p.AverageRating, p.ReviewCount, p.Option1Name, p.Option2Name, Brand = p.Brand == null ? null : p.Brand.Name,
                Options = p.Variants.Where(v => !v.IsDeleted).OrderBy(v => v.SortOrder).Select(v => new { v.Option1, v.Option2, v.PriceExtra }).ToList()
            }).ToListAsync(ct);
        var byCategory = products.ToLookup(p => p.CategoryId);
        string Money(decimal v) => v.ToString("0.00", CultureInfo.InvariantCulture) + " " + store.Currency;
        static string Line(string s) => Spaces().Replace(Clean(s), " ").Replace('[', '(').Replace(']', ')');

        var text = new StringBuilder($"# {Line(store.StoreName)}: all products\n\n> {products.Count} products. Prices are in {store.Currency}. Prices and stock change during the day: the product page is always right.\n");
        void Write(IEnumerable<ECommerce.Application.DTOs.Categories.CategoryTreeNode> nodes, string prefix)
        {
            foreach (var c in nodes)
            {
                if (byCategory[c.Id].Any()) text.Append($"\n## {prefix}{Line(c.Name)}\n\n");
                foreach (var p in byCategory[c.Id])
                {
                    var onSale = p.DiscountPrice is > 0 && p.DiscountPrice < p.Price; var price = onSale ? p.DiscountPrice!.Value : p.Price;
                    var extras = p.Options.Select(o => o.PriceExtra).DefaultIfEmpty(0).ToList();
                    text.Append($"- [{Line(p.Name)}]({root}/products/{p.Slug}): {(extras.Min() != extras.Max() ? "from " : "")}{Money(price + extras.Min())}");
                    if (onSale) text.Append($" (usually {Money(p.Price + extras.Min())})");
                    text.Append(p.StockQuantity > 0 ? ", in stock." : ", sold out.");
                    if (p.Brand != null) text.Append($" Brand: {Line(p.Brand)}.");
                    if (p.Option1Name != null && p.Options.Count > 0) text.Append($" {Line(p.Option1Name)}: {string.Join(", ", p.Options.Select(o => Line(o.Option1)).Distinct())}.");
                    if (p.Option2Name != null && p.Options.Count > 0) text.Append($" {Line(p.Option2Name)}: {string.Join(", ", p.Options.Select(o => Line(o.Option2 ?? "")).Where(o => o.Length > 0).Distinct())}.");
                    if (p.ReviewCount > 0) text.Append($" Rated {p.AverageRating.ToString("0.0", CultureInfo.InvariantCulture)} out of 5 by {p.ReviewCount}.");
                    var about = Line(PlainText(p.Description));
                    if (about.Length > 0) text.Append(' ').Append(about.Length > 400 ? Clip(about, 400) + "…" : about);
                    text.Append('\n');
                }
                Write(c.Children, prefix + Line(c.Name) + " > ");
            }
        }
        Write(await categories.GetTreeAsync(false, ct), "");
        return text.ToString();
    }

    /// <summary>"/category/home-living-19e41ee3". The storefront builds the same address in category-link.ts; the id part keeps it working after a rename.</summary>
    public static string CategoryPath(Guid id, string name)
    {
        var slug = ProductService.Slugify(name);
        return $"/category/{(slug.Length > 0 ? slug + "-" : "")}{id.ToString("N")[..8]}";
    }

    /// <summary>The barcode when it is a real, worldwide product number. In-house codes must not be sent to Google as one.</summary>
    public static string? Gtin(string? barcode)
    {
        if (barcode is not { Length: 8 or 12 or 13 or 14 } || !barcode.All(char.IsAsciiDigit)) return null;
        var full = barcode.PadLeft(14, '0');
        // 2… (EAN-13) and 02/04… (UPC) are reserved for use inside a store.
        if (barcode.Length is 12 or 13 && (full[1] == '2' || full.StartsWith("002") || full.StartsWith("004"))) return null;
        if (barcode.Length == 8 && barcode[0] is '0' or '2') return null;
        var sum = full.Take(13).Select((c, i) => (c - '0') * (i % 2 == 0 ? 3 : 1)).Sum();
        return (10 - sum % 10) % 10 == full[13] - '0' ? barcode : null;
    }

    private static string Absolute(string root, string url) => url.StartsWith('/') ? root + url : url;
    private static string Clip(string s, int max) => s.Length <= max ? s : s[..(char.IsHighSurrogate(s[max - 1]) ? max - 1 : max)];
    private static string PlainText(string? html) => Clean(Spaces().Replace(WebUtility.HtmlDecode(Tags().Replace(html ?? "", " ")), " "));
    /// <summary>Drops characters XML can't hold, which would make the whole file unreadable.</summary>
    private static string Clean(string s)
    {
        var sb = new StringBuilder(s.Length);
        for (var i = 0; i < s.Length; i++)
        {
            if (XmlConvert.IsXmlChar(s[i])) sb.Append(s[i]);
            else if (i + 1 < s.Length && XmlConvert.IsXmlSurrogatePair(s[i + 1], s[i])) sb.Append(s[i]).Append(s[++i]);
        }
        return sb.ToString().Trim();
    }
    private static string Write(XElement root) => "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" + root.ToString(SaveOptions.DisableFormatting);

    [GeneratedRegex("<[^>]*>")] private static partial Regex Tags();
    [GeneratedRegex(@"\s+")] private static partial Regex Spaces();
}
