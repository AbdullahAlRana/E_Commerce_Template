using System.Globalization;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Products;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

/// <summary>
/// Adds and updates products from a CSV file with the columns of the export. Products are matched by SKU. A column that isn't in
/// the file is left alone, so a file with only SKU and Stock changes nothing but the stock.
/// </summary>
public sealed class ProductImport(AppDbContext db, IProductService products) : IProductImport
{
    public static readonly string[] Columns = ["SKU", "Name", "Barcode", "Category", "Brand", "Price", "Sale price", "Cost", "Stock", "Live", "Featured",
        "Option 1 name", "Option 1", "Option 2 name", "Option 2", "Option SKU", "Extra price", "Photos", "Description", "URL name", "Added (UTC)"];
    private const int MaxLines = 5001, MaxDepth = 5;
    private const string Between = " > ";

    private sealed class Row(int line, string[] cells, Dictionary<string, int> columns)
    {
        public int Line => line;
        public bool Has(string column) => columns.ContainsKey(column);
        public string? this[string column] => columns.TryGetValue(column, out var i) && i < cells.Length && !string.IsNullOrWhiteSpace(cells[i]) ? cells[i].Trim() : null;
    }
    private sealed class Problem(int line, string message) : Exception(message) { public int Line => line; }

    public static List<(Guid Id, string Path)> CategoryPaths(IReadOnlyCollection<Category> all)
    {
        var byId = all.ToDictionary(c => c.Id);
        return all.Select(c => { var names = new List<string>(); for (Category? x = c; x != null && names.Count < 10; x = x.ParentCategoryId is { } p ? byId.GetValueOrDefault(p) : null) names.Insert(0, x.Name); return (c.Id, string.Join(Between, names)); }).ToList();
    }

    public async Task<ImportResultDto> RunAsync(string csv, bool apply, bool createMissing, CancellationToken ct = default)
    {
        var lines = CsvReader.Read(csv, MaxLines);
        if (lines.Count < 2) throw new InvalidOperationException("The file has no products. The first line must hold the column names.");
        var columns = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        for (var i = 0; i < lines[0].Length; i++) if (Columns.Contains(lines[0][i].Trim(), StringComparer.OrdinalIgnoreCase) && !columns.TryAdd(lines[0][i].Trim(), i)) throw new InvalidOperationException($"The column “{lines[0][i].Trim()}” is in the file twice.");
        if (!columns.ContainsKey("SKU")) throw new InvalidOperationException("The file needs a column called SKU. Export your products to get a file with the right columns.");
        if (columns.Count == 1) throw new InvalidOperationException("No other known columns were found. Export your products to get a file with the right columns.");

        var problems = new List<ImportProblemDto>();
        var rows = lines.Skip(1).Select((cells, i) => new Row(i + 2, cells, columns)).ToList();
        foreach (var r in rows.Where(r => r["SKU"] == null)) problems.Add(new(r.Line, null, "The SKU is missing."));
        var groups = rows.Where(r => r["SKU"] != null).GroupBy(r => r["SKU"]!, StringComparer.OrdinalIgnoreCase).ToList();

        var categories = await db.Categories.AsNoTracking().Where(c => !c.IsDeleted).ToListAsync(ct);
        var paths = CategoryPaths(categories);
        var brands = (await db.Brands.AsNoTracking().Where(b => !b.IsDeleted).Select(b => new { b.Id, b.Name }).ToListAsync(ct)).GroupBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First().Id, StringComparer.OrdinalIgnoreCase);
        var skus = groups.Select(g => g.Key.ToUpper()).ToList();
        var found = (await db.Products.AsNoTracking().Include(p => p.Images).Include(p => p.Variants.Where(v => !v.IsDeleted)).AsSplitQuery().Where(p => !p.IsDeleted && skus.Contains(p.SKU.ToUpper())).ToListAsync(ct)).ToLookup(p => p.SKU, StringComparer.OrdinalIgnoreCase);
        var newCategories = new SortedSet<string>(StringComparer.OrdinalIgnoreCase); var newBrands = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);

        Guid? CategoryOf(Row r)
        {
            var parts = r["Category"]!.Split('>', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
            var path = string.Join(Between, parts);
            var exact = paths.FirstOrDefault(p => p.Path.Equals(path, StringComparison.OrdinalIgnoreCase));
            if (exact.Path != null) return exact.Id;
            var byName = parts.Length == 1 ? categories.Where(c => c.Name.Equals(path, StringComparison.OrdinalIgnoreCase)).ToList() : [];
            if (byName.Count == 1) return byName[0].Id;
            if (byName.Count > 1) throw new Problem(r.Line, $"There are several categories called “{path}”. Write the whole path, such as “{paths.First(p => p.Id == byName[0].Id).Path}”.");
            if (!createMissing) throw new Problem(r.Line, $"The category “{path}” doesn’t exist.");
            if (parts.Length is 0 or > MaxDepth) throw new Problem(r.Line, $"Categories can be at most {MaxDepth} levels deep.");
            newCategories.Add(path);
            return null;
        }

        var plan = new List<(Product? Existing, CreateProductRequest Request, string? Category, string? Brand, bool Changed)>();
        foreach (var g in groups)
        {
            try
            {
                var first = g.First();
                var matches = found[g.Key].ToList();
                if (matches.Count > 1) throw new Problem(first.Line, "Several products have this SKU, so it isn’t clear which one to change.");
                var old = matches.FirstOrDefault();
                foreach (var need in old == null ? new[] { "Name", "Category", "Price" } : []) if (first[need] == null) throw new Problem(first.Line, $"This is a new product, so it needs a {need.ToLowerInvariant()}.");
                var r = new CreateProductRequest
                {
                    SKU = old?.SKU ?? g.Key, Name = first["Name"] ?? old!.Name,
                    Description = first.Has("Description") ? first["Description"] : old?.Description,
                    Price = Money(first, "Price") ?? old!.Price,
                    DiscountPrice = first.Has("Sale price") ? Money(first, "Sale price") : old?.DiscountPrice,
                    CostPrice = first.Has("Cost") ? Money(first, "Cost") : old?.CostPrice, LowStockThreshold = old?.LowStockThreshold,
                    IsActive = Yes(first, "Live") ?? old?.IsActive ?? true, IsFeatured = Yes(first, "Featured") ?? old?.IsFeatured ?? false,
                    ImageUrls = first.Has("Photos") ? Photos(first) : old?.Images.OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).Select(i => i.Url).ToList() ?? [],
                    BrandId = old?.BrandId, CategoryId = old?.CategoryId ?? Guid.Empty
                };
                if (r.Name.Length > 200) throw new Problem(first.Line, "The name is longer than 200 characters.");
                if (r.DiscountPrice is { } sale && (sale >= r.Price || sale <= 0)) throw new Problem(first.Line, "The sale price must be lower than the price.");
                string? category = null, brand = null;
                if (first["Category"] != null) { if (CategoryOf(first) is { } id) r.CategoryId = id; else category = string.Join(Between, first["Category"]!.Split('>', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)); }
                if (first.Has("Brand"))
                {
                    r.BrandId = null; brand = first["Brand"];
                    if (brand != null && brands.TryGetValue(brand, out var bid)) { r.BrandId = bid; brand = null; }
                    else if (brand != null && !createMissing) throw new Problem(first.Line, $"The brand “{brand}” doesn’t exist.");
                    else if (brand != null) newBrands.Add(brand);
                }
                Options(g.ToList(), old, r);
                plan.Add((old, r, category, brand, old == null || category != null || brand != null || Differs(old, r)));
            }
            catch (Problem p) { problems.Add(new(p.Line, g.Key, p.Message)); }
        }
        // Barcodes must be unique across the file and the store.
        var codes = plan.SelectMany(p => (p.Request.Variants?.Select(v => v.Barcode) ?? []).Append(p.Request.Barcode).Where(b => b != null).Select(b => (Code: b!, p.Request.SKU))).ToList();
        foreach (var twice in codes.GroupBy(c => c.Code).Where(c => c.Count() > 1)) problems.Add(new(0, twice.Last().SKU, $"The barcode {twice.Key} is used more than once in the file."));

        int created = plan.Count(p => p.Existing == null), updated = plan.Count(p => p.Existing != null && p.Changed), same = plan.Count(p => !p.Changed);
        ImportResultDto Result(bool applied) => new(applied, created, updated, same, problems.OrderBy(p => p.Line).Take(200).ToList(), newCategories.ToList(), newBrands.ToList());
        // All or nothing at this point: a half-understood file must not change the shop.
        if (!apply || problems.Count > 0) return Result(false);

        var categoryIds = await CreateCategoriesAsync(newCategories, paths, ct);
        foreach (var name in newBrands) { var b = new Brand { Name = name }; db.Brands.Add(b); await db.SaveChangesAsync(ct); brands[name] = b.Id; }
        created = updated = 0;
        foreach (var (old, r, category, brand, _) in plan.Where(p => p.Changed))
        {
            if (category != null) r.CategoryId = categoryIds[category];
            if (brand != null) r.BrandId = brands[brand];
            // One product can still fail, for example on a barcode another product has. The others go on.
            try { if (old == null) { await products.CreateAsync(r, ct); created++; } else if (await ((ProductService)products).SaveAsync(old.Id, r, StockReason.Import, ct)) updated++; }
            catch (InvalidOperationException e) { db.ChangeTracker.Clear(); problems.Add(new(0, r.SKU, e.Message)); }
        }
        return Result(true);
    }

    /// <summary>Reads the option columns, or the plain barcode and stock of a product without options.</summary>
    private static void Options(List<Row> rows, Product? old, CreateProductRequest r)
    {
        var first = rows[0];
        var withOptions = first.Has("Option 1") ? rows.Any(x => x["Option 1"] != null) : old?.Variants.Count > 0;
        if (!withOptions)
        {
            if (rows.Count > 1) throw new Problem(rows[1].Line, "This SKU is in the file twice. Several lines are only for products with options.");
            r.Barcode = first.Has("Barcode") ? first["Barcode"] : old?.Barcode;
            if (first.Has("Option 1") && old?.Variants.Count > 0) r.Variants = [];
            r.StockQuantity = first.Has("Stock") ? Count(first) : old?.StockQuantity ?? 0;
            // Leave the stock alone when the file says nothing about it, even if something is sold right now.
            if (!first.Has("Stock") && old != null) r.StockWas = r.StockQuantity;
            return;
        }
        r.Barcode = old?.Barcode;
        if (!first.Has("Option 1"))
        {
            // Without option columns the file can't say which option it means.
            if (first.Has("Stock")) throw new Problem(first.Line, "This product has options, so the file needs the column “Option 1” to set their stock.");
            if (rows.Count > 1) throw new Problem(rows[1].Line, "This SKU is in the file twice.");
            r.Variants = null; return;
        }
        r.Option1Name = first["Option 1 name"] ?? old?.Option1Name ?? throw new Problem(first.Line, "Fill in “Option 1 name”, such as Size.");
        r.Option2Name = first.Has("Option 2 name") ? first["Option 2 name"] : old?.Option2Name;
        var used = new HashSet<Guid>();
        r.Variants = rows.Select(x =>
        {
            var o1 = x["Option 1"] ?? throw new Problem(x.Line, $"Fill in the {r.Option1Name.ToLowerInvariant()}.");
            var o2 = r.Option2Name == null ? null : x["Option 2"] ?? throw new Problem(x.Line, $"Fill in the {r.Option2Name.ToLowerInvariant()}.");
            var v = old?.Variants.FirstOrDefault(y => y.Option1.Equals(o1, StringComparison.OrdinalIgnoreCase) && y.Option2.Equals(o2 ?? "", StringComparison.OrdinalIgnoreCase));
            if (v != null && !used.Add(v.Id)) throw new Problem(x.Line, "This option is in the file twice.");
            var stock = x.Has("Stock") ? Count(x) : v?.StockQuantity ?? 0;
            return new ProductVariantRequest
            {
                Id = v?.Id, Option1 = o1, Option2 = o2, SKU = x["Option SKU"] ?? v?.SKU, Barcode = x.Has("Barcode") ? x["Barcode"] : v?.Barcode, ImageUrl = v?.ImageUrl,
                PriceExtra = x.Has("Extra price") ? Money(x, "Extra price") ?? 0 : v?.PriceExtra ?? 0,
                CostPrice = x.Has("Cost") ? (Money(x, "Cost") is { } c && c != r.CostPrice ? c : null) : v?.CostPrice,
                StockQuantity = stock, StockWas = x.Has("Stock") ? null : v?.StockQuantity
            };
        }).ToList();
        if (old == null) return;
        // Options that aren't in the file stay as they are: a file about one size must not delete the others.
        r.Variants.AddRange(old.Variants.Where(v => !used.Contains(v.Id)).OrderBy(v => v.SortOrder).Select(v => new ProductVariantRequest { Id = v.Id, Option1 = v.Option1, Option2 = v.Option2, SKU = v.SKU, Barcode = v.Barcode, ImageUrl = v.ImageUrl, PriceExtra = v.PriceExtra, CostPrice = v.CostPrice, StockQuantity = v.StockQuantity, StockWas = v.StockQuantity }));
    }

    private static bool Differs(Product o, CreateProductRequest r)
        => o.Name != r.Name || (o.Description ?? "") != (r.Description ?? "") || o.Price != r.Price || o.DiscountPrice != r.DiscountPrice || o.CostPrice != r.CostPrice || o.IsActive != r.IsActive || o.IsFeatured != r.IsFeatured
            || o.Barcode != r.Barcode || o.CategoryId != r.CategoryId || o.BrandId != r.BrandId || !o.Images.OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).Select(i => i.Url).SequenceEqual(r.ImageUrls)
            || (o.Variants.Count == 0 && r.Variants is not { Count: > 0 } && o.StockQuantity != r.StockQuantity)
            || (r.Variants != null && (r.Variants.Count != o.Variants.Count || o.Option1Name != r.Option1Name || o.Option2Name != r.Option2Name || r.Variants.Any(w => o.Variants.FirstOrDefault(v => v.Id == w.Id) is not { } v
                || v.Option1 != w.Option1 || v.Option2 != (w.Option2 ?? "") || v.SKU != w.SKU || v.Barcode != w.Barcode || v.PriceExtra != w.PriceExtra || v.CostPrice != w.CostPrice || v.StockQuantity != w.StockQuantity)));

    private async Task<Dictionary<string, Guid>> CreateCategoriesAsync(IEnumerable<string> wanted, List<(Guid Id, string Path)> paths, CancellationToken ct)
    {
        var ids = paths.GroupBy(p => p.Path, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First().Id, StringComparer.OrdinalIgnoreCase);
        foreach (var path in wanted)
        {
            Guid? parent = null; var sofar = "";
            foreach (var name in path.Split(Between))
            {
                sofar = sofar == "" ? name : sofar + Between + name;
                if (!ids.TryGetValue(sofar, out var id))
                {
                    var c = new Category { Name = name, ParentCategoryId = parent };
                    db.Categories.Add(c); await db.SaveChangesAsync(ct);
                    ids[sofar] = id = c.Id;
                }
                parent = id;
            }
        }
        return ids;
    }

    private static decimal? Money(Row r, string column)
    {
        if (r[column] is not { } text) return null;
        // "1,250.50" and "1250.50" are clear. "12,50" could mean two things, so ask.
        if (!System.Text.RegularExpressions.Regex.IsMatch(text, @"^(\d{1,9}|\d{1,3}(,\d{3})+)(\.\d{1,2})?$") || !decimal.TryParse(text, NumberStyles.AllowDecimalPoint | NumberStyles.AllowThousands, CultureInfo.InvariantCulture, out var v))
            throw new Problem(r.Line, $"“{text}” isn’t a valid {column.ToLowerInvariant()}. Write it like 1250.50.");
        return v;
    }
    private static int Count(Row r) => int.TryParse(r["Stock"] ?? "0", NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n <= 1_000_000 ? n : throw new Problem(r.Line, $"“{r["Stock"]}” isn’t a valid stock. Use a whole number.");
    private static bool? Yes(Row r, string column) => r[column]?.ToLowerInvariant() switch { null => null, "yes" or "true" or "1" or "y" => true, "no" or "false" or "0" or "n" => false, var other => throw new Problem(r.Line, $"{column} must be Yes or No, not “{other}”.") };
    private static List<string> Photos(Row r)
    {
        var urls = (r["Photos"] ?? "").Split('|', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).ToList();
        if (urls.FirstOrDefault(u => u.Length > 500 || !(u.StartsWith("/uploads/", StringComparison.Ordinal) || (Uri.TryCreate(u, UriKind.Absolute, out var x) && x.Scheme is "https" or "http"))) is { } bad) throw new Problem(r.Line, $"“{bad}” isn’t a web address of a photo.");
        return urls;
    }
}
