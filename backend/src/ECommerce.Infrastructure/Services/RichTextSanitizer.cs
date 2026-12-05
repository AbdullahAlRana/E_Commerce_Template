using Ganss.Xss;

namespace ECommerce.Infrastructure.Services;

/// <summary>
/// Cleans admin-authored rich text (product descriptions) before it is stored. Only formatting the
/// editor can produce survives: headings, lists, tables, links, images and a few text styles.
/// Scripts, event handlers, iframes and other active content are removed.
/// </summary>
public static class RichTextSanitizer
{
    private static readonly HtmlSanitizer Sanitizer = Create();

    private static HtmlSanitizer Create()
    {
        var s = new HtmlSanitizer();
        s.AllowedTags.Clear();
        foreach (var tag in new[] { "p", "br", "hr", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "mark", "span", "sub", "sup",
                     "ul", "ol", "li", "blockquote", "code", "pre", "a", "img", "table", "thead", "tbody", "tr", "th", "td", "colgroup", "col" })
            s.AllowedTags.Add(tag);
        s.AllowedAttributes.Clear();
        foreach (var attr in new[] { "href", "target", "rel", "src", "alt", "title", "width", "height", "colspan", "rowspan", "style", "data-type" })
            s.AllowedAttributes.Add(attr);
        s.AllowedCssProperties.Clear();
        foreach (var css in new[] { "color", "background-color", "font-size", "text-align", "font-weight", "font-style", "text-decoration", "min-width", "width" })
            s.AllowedCssProperties.Add(css);
        s.AllowedSchemes.Clear();
        foreach (var scheme in new[] { "http", "https", "mailto" }) s.AllowedSchemes.Add(scheme);
        s.AllowDataAttributes = false;
        // Links that open elsewhere must not get a handle on this window.
        s.PostProcessNode += (_, e) =>
        {
            if (e.Node is AngleSharp.Dom.IElement el && el.TagName.Equals("A", StringComparison.OrdinalIgnoreCase) && el.GetAttribute("target") == "_blank")
                el.SetAttribute("rel", "noopener noreferrer");
        };
        return s;
    }

    public static string? Clean(string? html)
    {
        if (string.IsNullOrWhiteSpace(html)) return null;
        var cleaned = Sanitizer.Sanitize(html).Trim();
        // An editor left empty produces "<p></p>"; store that as no description.
        var textOnly = System.Text.RegularExpressions.Regex.Replace(cleaned, "<[^>]+>", "").Trim();
        return textOnly.Length == 0 && !cleaned.Contains("<img", StringComparison.OrdinalIgnoreCase) ? null : cleaned;
    }
}
