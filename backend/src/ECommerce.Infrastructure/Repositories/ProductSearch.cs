using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using ECommerce.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Repositories;

/// <summary>
/// Finds products for what a shopper typed. Tries the closest meaning first and stops at the first that finds something:
/// every word in the product's name, category, brand, options or codes; beginnings and parts of words; the description;
/// then the same with spelling corrected. If nothing has every word, it shows other products of the same kind:
/// "car vacuum" falls back to vacuums, never to other things for cars.
/// </summary>
internal static class ProductSearch
{
    /// <param name="ShownFor">The words the results are for, when that isn't what was typed.</param>
    /// <param name="MainWord">Products with this in their name come first.</param>
    internal sealed record Found(IQueryable<Product> Products, string? ShownFor, string? MainWord);

    // What may stand around a word. Hyphens count, so "shirt" finds "T-Shirt".
    private const string Start = @"(^|[\s,.;:!?()/|&""+<>*-])", End = @"($|[\s,.;:!?()/|&""+<>*-])";
    private const int MaxWords = 8;
    private static readonly HashSet<string> Small = ["a", "an", "and", "the", "for", "with", "in", "of", "from", "to", "on", "or", "by", "without"];
    /// <summary>What follows these describes the thing before it: "vacuum for car".</summary>
    private static readonly HashSet<string> Describes = ["for", "with", "in", "from", "to", "on", "by", "without"];
    private static readonly HashSet<string> Amounts = ["set", "pack", "pair", "box", "piece", "bottle", "bag"];

    /// <param name="all">Products that may be found at all, before price, brand and category filters.</param>
    public static async Task<Found> FindAsync(IQueryable<Product> all, string typed, CancellationToken ct)
    {
        typed = typed.Trim();
        var byBarcode = all.Where(p => p.Barcode == typed || p.Variants.Any(v => !v.IsDeleted && v.Barcode == typed));
        if (await byBarcode.AnyAsync(ct)) return new(byBarcode, null, null);

        var (words, main) = Read(typed);
        if (words.Count == 0) return new(all.Where(p => false), null, null);

        if (await WithEveryWordAsync(all, words, main, ct) is { } exact) return new(exact, null, Whole(main));

        var known = await WordsInUseAsync(all, ct);
        var spelled = words.ToDictionary(w => w, w => Correct(w, known));
        if (spelled.Any(s => s.Key != s.Value))
        {
            words = words.Select(w => spelled[w]).Distinct().ToList();
            main = spelled[main];
            if (await WithEveryWordAsync(all, words, main, ct) is { } corrected) return new(corrected, string.Join(' ', words), Whole(main));
        }

        if (words.Count > 1)
        {
            // Another word may only stand in when the main one is known: "vacuum car" means a vacuum,
            // but "car vacuum" in a store without vacuums means there is nothing to show.
            var kinds = new List<string> { main };
            if (known.ContainsKey(Stem(main))) kinds.AddRange(words.AsEnumerable().Reverse().Where(w => w != main));
            foreach (var kind in kinds)
            {
                var pattern = Kind(kind);
                var same = all.Where(p => Regex.IsMatch(p.Name.Replace("'", "").Replace("’", ""), pattern) || Regex.IsMatch(p.Name.Replace("-", ""), pattern) || Regex.IsMatch(p.Category.Name, pattern));
                if (await same.AnyAsync(ct)) return new(same, kind, Whole(kind));
            }
        }
        return new(all.Where(p => false), null, null);
    }

    private static async Task<IQueryable<Product>?> WithEveryWordAsync(IQueryable<Product> all, List<string> words, string main, CancellationToken ct)
    {
        // The same letters written apart or together: "head phones" and "headphones".
        List<string> joined = [string.Concat(words)];
        var tries = new List<IQueryable<Product>> { InTitle(all, words, Whole) };
        if (words.Count > 1) tries.Add(OthersInDescription(all, words, main));
        tries.Add(InTitle(all, words, w => Start + Stem(w)));
        if (words.Count > 1) tries.Add(InTitle(all, joined, Whole));
        // Parts of words, but not single letters or pairs: those are in everything.
        if (words.All(w => w.Length > 2)) tries.Add(InTitle(all, words, Stem));
        if (words.Count == 1) { var pattern = Whole(main); tries.Add(all.Where(p => p.Description != null && Regex.IsMatch(p.Description, pattern, RegexOptions.IgnoreCase))); }
        foreach (var t in tries) if (await t.AnyAsync(ct)) return t;
        return null;
    }

    private static IQueryable<Product> InTitle(IQueryable<Product> q, List<string> words, Func<string, string> toPattern)
    {
        foreach (var word in words)
        {
            var pattern = toPattern(word);
            q = q.Where(p => Regex.IsMatch((p.Name + " " + p.Category.Name + " " + (p.Brand == null ? "" : p.Brand.Name) + " " + p.SKU).Replace("'", "").Replace("’", ""), pattern, RegexOptions.IgnoreCase)
                || Regex.IsMatch((p.Name + " " + (p.Brand == null ? "" : p.Brand.Name) + " " + p.SKU).Replace("-", ""), pattern, RegexOptions.IgnoreCase)
                || p.Variants.Any(v => !v.IsDeleted && (Regex.IsMatch(v.SKU + " " + v.Option1 + " " + v.Option2, pattern, RegexOptions.IgnoreCase) || Regex.IsMatch(v.SKU.Replace("-", ""), pattern, RegexOptions.IgnoreCase))));
        }
        return q;
    }

    /// <summary>The thing itself must be in the title; what describes it ("cotton throw") may be in the description.</summary>
    private static IQueryable<Product> OthersInDescription(IQueryable<Product> q, List<string> words, string main)
    {
        q = InTitle(q, [main], Whole);
        foreach (var word in words.Where(w => w != main))
        {
            var pattern = Whole(word);
            q = q.Where(p => Regex.IsMatch((p.Name + " " + p.Category.Name + " " + (p.Brand == null ? "" : p.Brand.Name) + " " + (p.Description ?? "")).Replace("'", "").Replace("’", ""), pattern, RegexOptions.IgnoreCase)
                || p.Variants.Any(v => !v.IsDeleted && Regex.IsMatch(v.Option1 + " " + v.Option2, pattern, RegexOptions.IgnoreCase)));
        }
        return q;
    }

    private static string Whole(string word)
    {
        var s = Stem(word);
        return Start + (s.Length > 3 && s[^1] == 'y' ? $"{s[..^1]}(y|ys|ies)" : $"{s}(s|es)?") + End;
    }

    /// <summary>
    /// The word names what the product is, rather than describing it: last in the name, or only followed by a size, a model or "for …".
    /// "Portable Car Vacuum 12V" is a vacuum and not a car. Case matters, to tell model names (SPF, XL) from ordinary words.
    /// </summary>
    private static string Kind(string word)
    {
        var s = Stem(word);
        var anyCase = string.Concat(s.Select(c => char.ToLowerInvariant(c) != char.ToUpperInvariant(c) ? $"[{char.ToLowerInvariant(c)}{char.ToUpperInvariant(c)}]" : c.ToString()));
        return Start + anyCase + @"([sS]|[eE][sS])?(\s*$|\s*[,(/|:&–—]|\s+-|\s+([fF]or|[wW]ith|[tT]o|[iI]n|[oO]f|[aA]nd|[bB]y|[sS]et|[pP]ack)(\s|$)|\s+[A-Z]{2,}(\s|$)|\s+[0-9])";
    }

    /// <summary>The words that matter, and the one that says what is wanted: the last before "for", "with" and so on.</summary>
    private static (List<string> Words, string Main) Read(string typed)
    {
        var all = Split(typed);
        var words = all.Where(w => !Small.Contains(w)).Distinct().Take(MaxWords).ToList();
        if (words.Count == 0) words = all.Distinct().Take(MaxWords).ToList();
        if (words.Count == 0) return (words, "");
        // "set of knives" asks for knives.
        if (all.Count > 2 && Amounts.Contains(Stem(all[0])) && all[1] == "of") all = all.Skip(2).ToList();
        var main = all.TakeWhile(w => !Describes.Contains(w)).LastOrDefault(words.Contains) ?? words[^1];
        return (words, main);
    }

    /// <summary>Lowercase words of letters and digits; hyphens and apostrophes inside a word are dropped, as they are in the titles.</summary>
    private static List<string> Split(string text)
    {
        var s = new StringBuilder();
        foreach (var c in text.ToLowerInvariant().Normalize(NormalizationForm.FormC))
            if (char.IsLetterOrDigit(c) || char.GetUnicodeCategory(c) is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark) s.Append(c);
            else if (c is not ('-' or '\'' or '’')) s.Append(' ');
        return s.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries).ToList();
    }

    /// <summary>Mugs → mug, boxes → box, batteries → battery.</summary>
    private static string Stem(string w)
    {
        if (w.Length < 4 || w[^1] != 's' || w[^2] is 's' or 'u' or 'i') return w;
        if (w.Length > 4 && w.EndsWith("ies")) return w[..^3] + "y";
        if (w.EndsWith("sses") || w.EndsWith("xes") || w.EndsWith("ches") || w.EndsWith("shes") || w.EndsWith("zzes")) return w[..^2];
        return w[..^1];
    }

    /// <summary>Every word in product, category and brand names, with how often it is used.</summary>
    private static async Task<Dictionary<string, int>> WordsInUseAsync(IQueryable<Product> all, CancellationToken ct)
    {
        var titles = await all.Select(p => p.Name + " " + p.Category.Name + " " + (p.Brand == null ? "" : p.Brand.Name)).ToListAsync(ct);
        var words = new Dictionary<string, int>();
        // Parts of hyphenated words are words too.
        foreach (var w in titles.SelectMany(t => Split(t).Concat(t.Contains('-') ? Split(t.Replace('-', ' ')) : []))) { var s = Stem(w); words[s] = words.GetValueOrDefault(s) + 1; }
        return words;
    }

    /// <summary>The closest word the store uses, or the word itself when it is known, short or unlike anything.</summary>
    private static string Correct(string word, Dictionary<string, int> known)
    {
        var w = Stem(word);
        if (w.Length < 4 || w.Any(char.IsDigit) || known.Keys.Any(k => k.Contains(w))) return word;
        var allowed = w.Length < 6 ? 1 : 2;
        return known.Where(k => k.Key.Length > 2 && Math.Abs(k.Key.Length - w.Length) <= allowed)
            .Select(k => (k.Key, k.Value, Off: Distance(w, k.Key))).Where(k => k.Off <= allowed)
            .OrderBy(k => k.Off).ThenBy(k => k.Key[0] == w[0] ? 0 : 1).ThenByDescending(k => k.Value).ThenBy(k => k.Key, StringComparer.Ordinal)
            .Select(k => k.Key).FirstOrDefault() ?? word;
    }

    /// <summary>How many letters are wrong, missing, extra or swapped with their neighbour.</summary>
    private static int Distance(string a, string b)
    {
        var d = new int[a.Length + 1, b.Length + 1];
        for (var i = 0; i <= a.Length; i++) d[i, 0] = i;
        for (var j = 0; j <= b.Length; j++) d[0, j] = j;
        for (var i = 1; i <= a.Length; i++)
            for (var j = 1; j <= b.Length; j++)
            {
                var cost = a[i - 1] == b[j - 1] ? 0 : 1;
                d[i, j] = Math.Min(Math.Min(d[i - 1, j] + 1, d[i, j - 1] + 1), d[i - 1, j - 1] + cost);
                if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) d[i, j] = Math.Min(d[i, j], d[i - 2, j - 2] + 1);
            }
        return d[a.Length, b.Length];
    }
}
