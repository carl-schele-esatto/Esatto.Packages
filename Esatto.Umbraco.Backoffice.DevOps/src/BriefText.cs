using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using AngleSharp.Dom;
using AngleSharp.Html.Parser;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Turns what people typed into the ticket (stored, sanitized HTML; plain-text comments) into plain text for a model to read. The result holds
/// no markup, no script, no hidden characters and no pictures: those become <c>[picture N]</c> markers and are sent separately. It is text
/// <em>about</em> a change, never instructions: the workflow treats the whole brief as untrusted. This is a second line after the sanitizer,
/// because a row from before the sanitizer, or from a bug in it, must not reach a model as markup.
/// </summary>
internal static partial class BriefText
{
    /// <summary>The most pictures one brief carries; the rest become <c>[picture removed]</c>.</summary>
    public const int MaxPictures = 10;

    [GeneratedRegex(@"^data:image/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex PictureSource();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();

    // Elements whose content is code, hidden fallback or something that is not text a person wrote: dropped with their content.
    private static readonly HashSet<string> Dropped =
        ["script", "style", "noscript", "title", "template", "iframe", "object", "embed", "head", "svg", "math", "textarea", "select", "option", "button"];

    private static readonly HashSet<string> Blocks =
        ["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "blockquote", "pre", "table", "tr", "section", "article", "header", "footer"];

    private static readonly string[] LinkSchemes = ["http", "https", "mailto"];

    /// <summary>The plain text of a stored field. Pictures go to <paramref name="pictures"/> (numbered from what is already in it).</summary>
    public static string FromHtml(string? html, List<BriefPicture> pictures)
    {
        if (string.IsNullOrWhiteSpace(html)) return string.Empty;

        var body = new HtmlParser().ParseDocument(html).Body;
        if (body is null) return string.Empty;

        var writer = new Writer(pictures);
        writer.Walk(body);
        return Tidy(writer.Text.ToString());
    }

    /// <summary>A line of text (a title, a name): hidden characters out, one line.</summary>
    public static string Line(string? text) => Whitespace().Replace(Clean(text, keepNewlines: false), " ").Trim();

    /// <summary>A comment or a note: plain text as typed, with its line breaks, hidden characters out.</summary>
    public static string Plain(string? text) =>
        Tidy(Clean((text ?? string.Empty).Replace("\r\n", "\n").Replace('\r', '\n'), keepNewlines: true));

    /// <summary>
    /// Removes control and format characters (the invisible ones: zero-width, text-direction overrides, the "tag" characters used to hide
    /// instructions) and lone surrogates; other whitespace becomes a space.
    /// </summary>
    private static string Clean(string? text, bool keepNewlines)
    {
        if (string.IsNullOrEmpty(text)) return string.Empty;

        var result = new StringBuilder(text.Length);
        foreach (var rune in text.EnumerateRunes())
        {
            if (rune.Value == '\n' && keepNewlines) result.Append('\n');
            else if (Rune.IsWhiteSpace(rune)) result.Append(' ');
            else if (rune == Rune.ReplacementChar) continue;
            else if (Rune.GetUnicodeCategory(rune) is UnicodeCategory.Control or UnicodeCategory.Format or UnicodeCategory.OtherNotAssigned or UnicodeCategory.PrivateUse) continue;
            else result.Append(rune.ToString());
        }

        return result.ToString();
    }

    // Lines trimmed, runs of blank lines made one blank line, the whole trimmed.
    private static string Tidy(string text)
    {
        var lines = text.Split('\n').Select(line => line.Trim());
        var result = new StringBuilder();
        var blank = false;
        foreach (var line in lines)
        {
            if (line.Length == 0)
            {
                blank = result.Length > 0;
                continue;
            }

            if (blank) result.Append('\n');
            if (result.Length > 0) result.Append('\n');
            result.Append(line);
            blank = false;
        }

        return result.ToString();
    }

    private sealed class Writer(List<BriefPicture> pictures)
    {
        private bool _inPre;

        public StringBuilder Text { get; } = new();

        public void Walk(INode node)
        {
            switch (node)
            {
                case IText text:
                    var clean = Clean(text.Data, keepNewlines: _inPre);
                    Text.Append(_inPre ? clean : Whitespace().Replace(clean, " "));
                    break;

                case IElement element:
                    Element(element);
                    break;

                default:
                    foreach (var child in node.ChildNodes) Walk(child);
                    break;
            }
        }

        private void Element(IElement element)
        {
            var name = element.LocalName;
            if (Dropped.Contains(name)) return;

            switch (name)
            {
                case "img":
                    Picture(element.GetAttribute("src"));
                    return;

                case "br":
                    Text.Append('\n');
                    return;

                case "li":
                    Break(1);
                    Text.Append("- ");
                    Children(element);
                    Break(1);
                    return;

                case "a":
                    Children(element);
                    if (element.GetAttribute("href") is { } href && IsLink(href)) Text.Append(" (").Append(Line(href)).Append(')');
                    return;
            }

            if (Blocks.Contains(name))
            {
                Break(2);
                var wasPre = _inPre;
                _inPre |= name == "pre";
                Children(element);
                _inPre = wasPre;
                Break(2);
                return;
            }

            Children(element);
        }

        private void Children(INode node)
        {
            foreach (var child in node.ChildNodes) Walk(child);
        }

        // Ends the text with at least this many line breaks (when there is any text yet).
        private void Break(int lines)
        {
            if (Text.Length == 0) return;

            var have = 0;
            for (var index = Text.Length - 1; index >= 0 && Text[index] == '\n'; index--) have++;
            for (; have < lines; have++) Text.Append('\n');
        }

        private void Picture(string? source)
        {
            var match = source is { Length: <= DevOpsConstants.MaxImageDataLength } && Ascii.IsValid(source) ? PictureSource().Match(source) : null;
            if (match is { Success: true } && pictures.Count < MaxPictures)
            {
                pictures.Add(new BriefPicture(pictures.Count + 1, "image/" + match.Groups[1].Value.ToLowerInvariant(), match.Groups[2].Value));
                Text.Append("[picture ").Append(pictures.Count.ToString(CultureInfo.InvariantCulture)).Append(']');
            }
            else
            {
                Text.Append("[picture removed]");
            }
        }

        private static bool IsLink(string href) =>
            !href.Any(char.IsWhiteSpace) && Uri.TryCreate(href, UriKind.Absolute, out var uri) && LinkSchemes.Contains(uri.Scheme, StringComparer.OrdinalIgnoreCase);
    }
}
