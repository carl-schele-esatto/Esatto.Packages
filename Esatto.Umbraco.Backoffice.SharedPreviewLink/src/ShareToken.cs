namespace Esatto.Umbraco.Backoffice.SharedPreviewLink;

/// <summary>
/// What a share token (and, on Umbraco 19, the short-lived grant cookie made from it) carries. One place for
/// the payload format, shared by <see cref="PreviewLinkController"/> (mint) and <see cref="PreviewLinkMiddleware"/>
/// (verify).
/// </summary>
/// <remarks>
/// Three generations of payload, all readable:
/// <list type="bullet">
///   <item><c>{content}</c> — before 1.0.4: the content key only; the middleware works the page path out itself.</item>
///   <item><c>{content}|{path}</c> — 1.0.4 and later: plus the exact URL path the mint side resolved.</item>
///   <item><c>{content}|{editor}|{path}</c> — Umbraco 19: plus the key of the editor who made the link. Umbraco 19
///   shows drafts only to a real backoffice user, so the link borrows that editor's identity (and so their
///   permissions) for the one page it is bound to. The path comes last because it is free text.</item>
/// </list>
/// Keys are GUIDs in "N" format. A path always starts with "/" (see <see cref="PreviewLinkController.NormalizePath"/>),
/// so it can never be mistaken for the 32-character editor key that precedes it.
/// </remarks>
internal sealed record ShareToken(Guid ContentKey, string? MintedPath, Guid? EditorKey)
{
    private const char Separator = '|';
    private const string GuidFormat = "N";
    private const int GuidLength = 32;

    public string Format() => (MintedPath, EditorKey) switch
    {
        (null, _) => ContentKey.ToString(GuidFormat),
        (var path, null) => $"{ContentKey.ToString(GuidFormat)}{Separator}{path}",
        (var path, var editor) => $"{ContentKey.ToString(GuidFormat)}{Separator}{editor.Value.ToString(GuidFormat)}{Separator}{path}",
    };

    /// <exception cref="FormatException">The payload does not start with a content key.</exception>
    public static ShareToken Parse(string payload)
    {
        var sep = payload.IndexOf(Separator);
        if (sep < 0) return new ShareToken(Guid.ParseExact(payload, GuidFormat), null, null);

        var contentKey = Guid.ParseExact(payload.AsSpan(0, sep), GuidFormat);
        var rest = payload.AsSpan(sep + 1);

        if (rest.Length > GuidLength && rest[GuidLength] == Separator
            && Guid.TryParseExact(rest[..GuidLength], GuidFormat, out var editorKey))
        {
            return new ShareToken(contentKey, rest[(GuidLength + 1)..].ToString(), editorKey);
        }

        return new ShareToken(contentKey, rest.ToString(), null);
    }
}
