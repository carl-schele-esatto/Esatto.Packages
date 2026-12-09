using System.Buffers;
using System.Text.RegularExpressions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>What a field looks like before it is parsed: how much markup, how many tags, how many start tags that make the parser work hard.</summary>
public readonly record struct RichTextShape(int MarkupLength, int Tags, int Links);

/// <summary>Measures rich text: before it is parsed (to refuse what would make the parser work too hard) and after it is sanitized (the text limit).</summary>
public static partial class RichTextSize
{
    // The tag the sanitizer writes for a stored picture: <img src="data:image/png;base64,..." alt="..."> (nothing else survives in it).
    [GeneratedRegex("""<img src="data:image/[a-z]+;base64,[A-Za-z0-9+/=]*"[^>]*>""", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex PictureTag();

    private const string DataMarker = "base64,";

    private static readonly SearchValues<char> Base64Characters =
        SearchValues.Create("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=");

    /// <summary>
    /// The shape of a field as it arrives, in one pass and without parsing it. The data of a picture (the run of base64 characters after
    /// <c>base64,</c>) is left out of the markup length: it holds no markup (no quote, space or angle bracket can be in it, so wherever it sits it
    /// is one piece of text or one attribute value), and a field may hold five of them of about 2.8 million characters each.
    /// </summary>
    public static RichTextShape Measure(string? html)
    {
        if (string.IsNullOrEmpty(html)) return default;

        var text = html.AsSpan();
        var data = 0;
        var from = 0;
        while (from < text.Length)
        {
            var found = text[from..].IndexOf(DataMarker, StringComparison.OrdinalIgnoreCase);
            if (found < 0) break;

            var start = from + found + DataMarker.Length;
            var run = text[start..].IndexOfAnyExcept(Base64Characters);
            var length = run < 0 ? text.Length - start : run;
            data += length;
            from = start + length;
        }

        return new RichTextShape(text.Length - data, text.Count('<'), CountLinkStarts(text));
    }

    /// <summary>The start tags <c>&lt;a</c> and <c>&lt;nobr</c> (any case): the two that make an HTML parser look back through everything still open.</summary>
    private static int CountLinkStarts(ReadOnlySpan<char> text)
    {
        var count = 0;
        var from = 0;
        while (from < text.Length)
        {
            var bracket = text[from..].IndexOf('<');
            if (bracket < 0) break;

            var after = from + bracket + 1;
            var rest = text[after..];
            if (rest.Length > 0 && (rest[0] is 'a' or 'A' || rest.StartsWith("nobr", StringComparison.OrdinalIgnoreCase))) count++;
            from = after;
        }

        return count;
    }

    /// <summary>The length of <paramref name="sanitizedHtml"/> without its picture tags.</summary>
    public static int TextLength(string sanitizedHtml) => PictureTag().Replace(sanitizedHtml, string.Empty).Length;
}
