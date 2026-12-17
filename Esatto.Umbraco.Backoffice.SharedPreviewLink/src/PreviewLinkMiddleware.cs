using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Primitives;
using Umbraco.Cms.Core.Models.PublishedContent;
using Umbraco.Cms.Core.PublishedCache;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Core.Services.Navigation;
using Umbraco.Cms.Core.Web;
using Umbraco.Extensions;

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink;

public static class PreviewLinkMiddlewareExtension
{
    /// <summary>
    /// Adds the preview-link middlewares to the request pipeline. Call BEFORE
    /// <c>app.UseUmbraco()</c> so the preview cookies set by the validation
    /// middleware affect Umbraco's content resolution, and so the
    /// suppression middleware can wrap Umbraco's HTML response.
    /// </summary>
    /// <remarks>
    /// Registration order matters: <see cref="PreviewBadgeSuppressionMiddleware"/>
    /// is registered first so it is OUTERMOST in the pipeline — it wraps the
    /// response body, then delegates inward to
    /// <see cref="PreviewLinkMiddleware"/> (which handles share-link
    /// validation + cookie setup) and the rest of the pipeline. On the way
    /// out, the suppression middleware sees Umbraco's rendered HTML last and
    /// injects the hide-style before flushing to the client.
    /// </remarks>
    public static IApplicationBuilder UsePreviewLink(this IApplicationBuilder builder)
    {
        builder.UseMiddleware<PreviewBadgeSuppressionMiddleware>();
        builder.UseMiddleware<PreviewLinkMiddleware>();
        return builder;
    }
}

/// <summary>
/// Validates shareable preview links minted by <see cref="PreviewLinkController"/>.
/// Runs BEFORE Umbraco's pipeline so the preview cookies set here
/// take effect on the follow-up request's content resolution.
/// </summary>
/// <remarks>
/// Flow when <c>?preview-token=…</c> is present:
/// <list type="number">
///   <item><see cref="ITimeLimitedDataProtector.Unprotect(string)"/> — catches
///   tampered, malformed, and expired tokens (all surface as
///   <see cref="System.Security.Cryptography.CryptographicException"/>).</item>
///   <item>Look up content by the unprotected GUID.</item>
///   <item>Compute canonical URL path for the content; if it doesn't match the
///   request path → 404 (token is hard-bound to one page).</item>
///   <item>Switch preview on for the follow-up request (<see cref="IPreviewActivation"/>): on Umbraco
///   17/18 an Umbraco preview token for the super user in the <c>UMB_PREVIEW</c> cookie; on Umbraco 19
///   the <c>UMB_PREVIEW</c> flag plus a grant cookie that makes the next request run as the editor who
///   made the link. Both cookies have <c>Path</c> scoped to the canonical page path + a 5-minute
///   <c>MaxAge</c>, so they expire fast and don't send on unrelated URLs.</item>
///   <item>302 redirect to the same URL minus the <c>preview-token</c> param so
///   the browser sends the now-present cookies on the follow-up request.</item>
///   <item>Umbraco renders the page in preview mode.</item>
/// </list>
/// The Umbraco-version-specific entry points (<c>InvokeAsync</c>) are in <c>PreviewLinkMiddleware.Versions.cs</c>;
/// both run <see cref="InvokeCoreAsync"/>.
/// </remarks>
public partial class PreviewLinkMiddleware
{
    public const string QueryParam = "preview-token";
    public const string ErrorItemsKey = "backoffice-preview-link-error";

    /// <summary>
    /// Marker cookie set alongside <c>UMB_PREVIEW</c> when activating preview
    /// via a share link. <see cref="PreviewBadgeSuppressionMiddleware"/> reads
    /// this cookie to decide whether to hide the Umbraco preview badge —
    /// recipients of share links shouldn't see the "End preview" toolbar
    /// (no backoffice access to return to); editors using "Save and preview"
    /// still see it because they never receive this cookie.
    /// </summary>
    public const string MarkerCookieName = "BackofficePreviewLinkShare";

    private readonly RequestDelegate _next;
    private readonly ITimeLimitedDataProtector _protector;
    private readonly ILogger<PreviewLinkMiddleware> _logger;

    public PreviewLinkMiddleware(
        RequestDelegate next,
        IDataProtectionProvider dataProtectionProvider,
        ILogger<PreviewLinkMiddleware> logger)
    {
        _next = next;
        _protector = dataProtectionProvider
            .CreateProtector(PreviewLinkController.ProtectorPurpose)
            .ToTimeLimitedDataProtector();
        _logger = logger;
        CreateVersionSpecificProtectors(dataProtectionProvider);
    }

    // Implemented only where the Umbraco version needs more than the link protector (Umbraco 19).
    partial void CreateVersionSpecificProtectors(IDataProtectionProvider dataProtectionProvider);

    private async Task InvokeCoreAsync(
        HttpContext context,
        IUmbracoContextFactory umbracoContextFactory,
        IDocumentNavigationQueryService navigation,
        IDocumentUrlService documentUrlService,
        IPreviewActivation activation)
    {
        if (!context.Request.Query.TryGetValue(QueryParam, out var tokenValues)
            || string.IsNullOrWhiteSpace(tokenValues.ToString()))
        {
            await activation.ApplyAsync(context);
            await _next(context);
            return;
        }

        var token = tokenValues.ToString();

        ShareToken share;
        try
        {
            // Payload: see ShareToken. The embedded path is the authoritative URL the mint
            // side computed in the full Umbraco context.
            share = ShareToken.Parse(_protector.Unprotect(token));
        }
        catch (System.Security.Cryptography.CryptographicException ex)
        {
            // The token could not be decrypted/validated. This is the genuine-expiry case
            // (link older than its 7-day lifetime) — but it ALSO fires when the host's
            // DataProtection key ring differs from the one that minted the token. That
            // happens when the consuming app does NOT persist its DataProtection keys:
            // every link minted before an app restart then fails here ("The payload was
            // invalid"). Logged rather than silently swallowed so it isn't misdiagnosed as
            // simple expiry — see README → Requirements for the key-persistence prerequisite.
            _logger.LogWarning(ex,
                "[PreviewLink] Token failed to decrypt/validate: {Reason}. If the link is not "
                + "genuinely older than 7 days, the host's DataProtection keys are most likely "
                + "not persisted across app restarts.",
                ex.Message);
            await RenderErrorAsync(context, "expired", StatusCodes.Status410Gone);
            return;
        }
        catch (FormatException ex)
        {
            _logger.LogWarning(ex,
                "[PreviewLink] Decrypted token was not a valid content key.");
            await RenderErrorAsync(context, "invalid", StatusCodes.Status400BadRequest);
            return;
        }

        if (!activation.Accepts(share))
        {
            // Umbraco 19: a link made before the upgrade names no editor to borrow an identity from.
            _logger.LogWarning(
                "[PreviewLink] The link for content {ContentKey} was made before Umbraco 19 and names no editor; "
                + "make a new link.",
                share.ContentKey);
            await RenderErrorAsync(context, "expired", StatusCodes.Status410Gone);
            return;
        }

        var contentKey = share.ContentKey;
        var mintedPath = share.MintedPath;

        // Resolve the content. Middleware runs before UseUmbraco(), so create an explicit
        // UmbracoContext via the factory; dispose before handing off so Umbraco's pipeline
        // creates the request-scoped context that renders the page. preview: true so
        // DRAFT-only content is resolvable — the whole point of a preview link. For legacy
        // tokens (no embedded path) also build the content-relative path for the fallback.
        string? relativePath = null;
        using (var ctxRef = umbracoContextFactory.EnsureUmbracoContext())
        {
            var content = ctxRef.UmbracoContext.Content?.GetById(preview: true, contentKey);
            if (content == null)
            {
                _logger.LogWarning(
                    "[PreviewLink] Content not found for key {ContentKey} (preview: true)",
                    contentKey);
                await RenderErrorAsync(context, "notfound", StatusCodes.Status404NotFound);
                return;
            }

            if (mintedPath is null)
            {
                // The content's path RELATIVE to its culture/domain root: the segments
                // BELOW the root node, "" for the home/root page. Excludes any culture/
                // domain prefix (e.g. "/en"), which is reconciled in the fallback matcher.
                var cultureCode = content.GetCultureFromDomains();
                relativePath = DraftContentPath.RelativePath(navigation, documentUrlService, contentKey, cultureCode);
            }
        }

        // Original-case request path for the cookie + redirect.
        var rawRequestPath = context.Request.Path.Value ?? "/";

        // Verify the request URL belongs to the token's content so a token can't be reused
        // to preview a different page.
        bool pathOk;
        if (mintedPath is not null)
        {
            // 1.0.4+ token: exact match against the authoritative path the mint side
            // recorded — tight across every routing config (culture-in-path, domains, root).
            pathOk = string.Equals(
                PreviewLinkController.NormalizePath(rawRequestPath),
                mintedPath,
                StringComparison.OrdinalIgnoreCase);
        }
        else
        {
            // Legacy token (pre-1.0.4, no embedded path): the request may carry a leading
            // culture/domain prefix (e.g. "/en") the content-relative path omits, so match
            // the relative segments against the TAIL of the request (≤1 prefix segment).
            var requestPath = rawRequestPath.TrimEnd('/').ToLowerInvariant();
            pathOk = RequestPathMatchesContent(requestPath, relativePath!);
        }

        if (!pathOk)
        {
            _logger.LogWarning(
                "[PreviewLink] Path mismatch for key {ContentKey}: expected='{Expected}' request='{Request}'",
                contentKey, mintedPath ?? relativePath, rawRequestPath);
            await RenderErrorAsync(context, "notfound", StatusCodes.Status404NotFound);
            return;
        }

        // Cookie Path scoped to the request path (the URL the recipient is on,
        // and the target of the 302 below), trimmed of any trailing slash. This
        // is correct regardless of culture/domain prefixing; the previously-used
        // reconstructed path dropped the culture prefix and broke prefixed sites.
        // RFC 6265 path matching: Path "/foo" is sent on "/foo" and "/foo/sub";
        // a trailing slash ("/foo/") would NOT be sent on "/foo".
        var cookiePath = rawRequestPath.TrimEnd('/');
        if (cookiePath.Length == 0) cookiePath = "/";
        var cookieOptions = new CookieOptions
        {
            Path = cookiePath,
            HttpOnly = true,
            Secure = context.Request.IsHttps,
            SameSite = SameSiteMode.Lax,
            MaxAge = TimeSpan.FromMinutes(5),
        };

        if (!await activation.TryGrantAsync(context, share, cookieOptions))
        {
            await RenderErrorAsync(context, "invalid", StatusCodes.Status500InternalServerError);
            return;
        }

        // Cookies set via Response.Cookies.Append only take effect on the NEXT
        // request — context.Request.Cookies is parsed once at request start and
        // never updated. So we can't just call _next(context) here: Umbraco's
        // pipeline would run without seeing the UMB_PREVIEW cookie, fall back
        // to published mode, and 404 on draft-only pages.
        //
        // Mirror Umbraco's own backoffice "Preview" flow: set the cookie, then
        // 302 the browser back to the same URL minus the preview-token. The
        // browser follows the redirect with the now-present cookie, Umbraco
        // enters preview mode, and the draft renders.
        var query = QueryHelpers.ParseQuery(context.Request.QueryString.ToString());
        query.Remove(QueryParam);
        var redirectQuery = QueryString.Create(
            query.Select(kv => new KeyValuePair<string, StringValues>(kv.Key, kv.Value)));
        var redirectUrl = context.Request.Path + redirectQuery;
        context.Response.Redirect(redirectUrl);
    }

    private async Task RenderErrorAsync(
        HttpContext context,
        string variant,
        int statusCode)
    {
        context.Items[ErrorItemsKey] = variant;
        context.Response.StatusCode = statusCode;

        // Rewrite to the error endpoint. PreviewLinkErrorController serves the
        // friendly view.
        context.Request.Path = "/preview-link-error";
        context.Request.QueryString = QueryString.Empty;

        await _next(context);
    }

    // True when the request path corresponds to the token's content. The content-
    // relative segments must match the TAIL of the request path; any leading
    // remainder is the culture/domain path prefix (e.g. "/en") and is allowed up to
    // one segment. Both inputs are expected lowercased and trailing-slash-trimmed.
    //
    // Examples (relativePath ⇒ accepted request paths): "/about" ⇒ "/about",
    // "/en/about"; "" (home) ⇒ "/", "/en". Rejected: "/about" ⇒ "/en/contact"
    // (tail mismatch) or "/a/b/about" (prefix longer than one segment).
    private static bool RequestPathMatchesContent(string requestPath, string relativePath)
    {
        var reqSegs = requestPath.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var relSegs = relativePath.Split('/', StringSplitOptions.RemoveEmptyEntries);

        if (reqSegs.Length < relSegs.Length) return false;

        // The relative segments must be the suffix of the request segments.
        var offset = reqSegs.Length - relSegs.Length;
        for (var i = 0; i < relSegs.Length; i++)
        {
            if (!string.Equals(reqSegs[offset + i], relSegs[i], StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
        }

        // Allow at most one leading prefix segment (a culture/domain path like "/en").
        // 0 = no prefix (invariant or hostname-routed); 1 = culture-in-path.
        return offset <= 1;
    }
}
