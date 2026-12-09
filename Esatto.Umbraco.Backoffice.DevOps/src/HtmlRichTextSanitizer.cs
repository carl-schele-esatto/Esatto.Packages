using System.Text;
using System.Text.RegularExpressions;
using AngleSharp.Dom;
using Ganss.Xss;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The only way rich text gets into the database. An allow-list: anything not named here is removed, and a removed
/// element keeps its text. Built once; the sanitizer is safe to share between threads as long as nobody changes it.
/// A picture is kept only when it is stored in the text itself (a data: URI of a png, jpeg, gif or webp, within the size and
/// count limits); a picture fetched from an address, a link to a data: or script address, and every other attribute is removed.
/// </summary>
public sealed partial class HtmlRichTextSanitizer : IRichTextSanitizer
{
    private const int MaxAltLength = 500;

    [GeneratedRegex(@"^data:image/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex PictureSource();

    // Browsers ignore tabs, newlines and other control characters inside a URL, so a scheme is judged without them.
    [GeneratedRegex(@"[\s\u0000-\u001f\u007f-\u009f]")]
    private static partial Regex Invisible();

    private static readonly string[] Tags =
        ["p", "br", "h1", "h2", "h3", "h4", "strong", "b", "em", "i", "s", "ul", "ol", "li", "blockquote", "code", "pre", "a", "img"];

    private static readonly string[] Schemes = ["http", "https", "mailto"];

    // Elements whose content is code or hidden fallback, never text a person wrote: removed with their content, not unwrapped.
    private static readonly HashSet<string> DropWithContent = ["script", "style", "noscript", "title"];

    private readonly HtmlSanitizer _sanitizer;

    public HtmlRichTextSanitizer()
    {
        // Start from the library's defaults only to keep its URI screening (href is checked against AllowedSchemes);
        // everything that decides what survives is set explicitly below.
        _sanitizer = new HtmlSanitizer { KeepChildNodes = true };

        _sanitizer.AllowedTags.Clear();
        foreach (var tag in Tags) _sanitizer.AllowedTags.Add(tag);

        _sanitizer.AllowedAttributes.Clear();
        _sanitizer.AllowedAttributes.Add("href");
        _sanitizer.AllowedAttributes.Add("src");
        _sanitizer.AllowedAttributes.Add("alt");

        // "data" lets a picture's src through the library's URI screening; the DOM pass below then allows it on <img> only, and
        // only in the exact form PictureSource accepts. Links are re-checked there against Schemes, so a data: link cannot survive.
        _sanitizer.AllowedSchemes.Clear();
        foreach (var scheme in Schemes) _sanitizer.AllowedSchemes.Add(scheme);
        _sanitizer.AllowedSchemes.Add("data");

        _sanitizer.AllowedClasses.Clear();
        _sanitizer.AllowedCssProperties.Clear();

        _sanitizer.RemovingTag += (_, e) =>
        {
            if (DropWithContent.Contains(e.Tag.LocalName))
                e.Tag.TextContent = string.Empty;
        };

        _sanitizer.PostProcessNode += (_, e) =>
        {
            if (e.Node is IElement { LocalName: "a" } link)
                link.SetAttribute("rel", "noopener noreferrer");
        };

        _sanitizer.PostProcessDom += (_, e) => RestrictPicturesAndLinks(e.Document);
    }

    private static void RestrictPicturesAndLinks(IDocument document)
    {
        var pictures = 0;
        foreach (var element in document.Body?.QuerySelectorAll("*").ToList() ?? [])
        {
            switch (element.LocalName)
            {
                case "img":
                    if (pictures >= DevOpsConstants.MaxImagesPerField || !IsPicture(element.GetAttribute("src")))
                    {
                        element.Remove();
                        break;
                    }

                    pictures++;
                    foreach (var name in element.Attributes.Select(attribute => attribute.Name).Where(name => name is not ("src" or "alt")).ToList())
                        element.RemoveAttribute(name);
                    if (element.GetAttribute("alt") is { Length: > MaxAltLength } alt)
                        element.SetAttribute("alt", CutAlt(alt));
                    break;

                case "a":
                    if (element.GetAttribute("href") is { } href && !IsAllowedLink(href))
                        element.RemoveAttribute("href");
                    element.RemoveAttribute("src");
                    element.RemoveAttribute("alt");
                    break;

                default:
                    element.RemoveAttribute("src");
                    element.RemoveAttribute("alt");
                    element.RemoveAttribute("href");
                    break;
            }
        }
    }

    private static bool IsPicture(string? src) =>
        // Ascii.IsValid first: case-insensitive matching treats a few non-ASCII characters (the Kelvin sign for k) as letters.
        src is { Length: <= DevOpsConstants.MaxImageDataLength } && Ascii.IsValid(src) && PictureSource().IsMatch(src);

    private static string CutAlt(string alt) =>
        char.IsHighSurrogate(alt[MaxAltLength - 1]) ? alt[..(MaxAltLength - 1)] : alt[..MaxAltLength];

    /// <summary>No scheme (a relative or in-page link), or one of <see cref="Schemes"/>.</summary>
    private static bool IsAllowedLink(string href)
    {
        var url = Invisible().Replace(href, string.Empty);
        var colon = url.IndexOf(':');
        if (colon < 0) return true;

        var delimiter = url.IndexOfAny(['/', '?', '#']);
        if (delimiter >= 0 && delimiter < colon) return true; // the colon belongs to a path or a query, not to a scheme

        return Schemes.Contains(url[..colon], StringComparer.OrdinalIgnoreCase);
    }

    public string Sanitize(string? html) =>
        string.IsNullOrWhiteSpace(html) ? string.Empty : _sanitizer.Sanitize(html);
}
