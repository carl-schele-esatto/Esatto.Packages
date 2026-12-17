#if !NET11_0_OR_GREATER
using Microsoft.AspNetCore.Http;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Preview;

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink;

/// <summary>
/// Umbraco 17 and 18: preview is a cookie (<c>UMB_PREVIEW</c>) holding a data-protected token that Umbraco
/// turns into a backoffice identity. The token is minted for the super user: the preview infrastructure
/// needs SOME user identity, and any backoffice user works.
/// </summary>
internal sealed class TokenPreviewActivation(IPreviewTokenGenerator previewTokenGenerator) : IPreviewActivation
{
    public bool Accepts(ShareToken token) => true;

    public async Task<bool> TryGrantAsync(HttpContext context, ShareToken token, CookieOptions cookieOptions)
    {
        var tokenAttempt = await previewTokenGenerator.GenerateTokenAsync(Constants.Security.SuperUserKey);
        if (!tokenAttempt.Success || string.IsNullOrEmpty(tokenAttempt.Result)) return false;

        context.Response.Cookies.Append(
            Constants.Web.PreviewCookieName,
            tokenAttempt.Result,
            cookieOptions);

        // Marker cookie: hides the Umbraco preview badge for share-link recipients.
        // PreviewBadgeSuppressionMiddleware reads this on the follow-up request.
        // Same Path + MaxAge as the preview cookie so it expires in lockstep.
        context.Response.Cookies.Append(
            PreviewLinkMiddleware.MarkerCookieName,
            "1",
            cookieOptions);

        return true;
    }

    // On the redirected request the browser sends every matching UMB_PREVIEW: the share
    // link's path-scoped cookie first, then any site-wide one left by the backoffice
    // "Preview" button. ASP.NET Core keeps the LAST duplicate, so if that site-wide cookie
    // is stale (e.g. minted under a previous DataProtection key ring) Umbraco fails to
    // verify it, drops out of preview mode and renders the draft as a 404. Rewrite the
    // Cookie header so only the first verifiable UMB_PREVIEW remains.
    public async Task ApplyAsync(HttpContext context)
    {
        const string prefix = Constants.Web.PreviewCookieName + "=";

        var pairs = context.Request.Headers.Cookie
            .SelectMany(header => (header ?? string.Empty).Split(';'))
            .Select(pair => pair.Trim())
            .Where(pair => pair.Length > 0)
            .ToList();
        var previewPairs = pairs.Where(pair => pair.StartsWith(prefix, StringComparison.Ordinal)).ToList();
        if (previewPairs.Count < 2) return;

        string? keep = null;
        foreach (var pair in previewPairs)
        {
            var value = Uri.UnescapeDataString(pair.Substring(prefix.Length).Trim('"'));
            if ((await previewTokenGenerator.VerifyAsync(value)).Success)
            {
                keep = pair;
                break;
            }
        }

        // None verifies: leave the header alone, Umbraco renders non-preview either way.
        if (keep is null) return;

        var rewritten = new List<string>(pairs.Count);
        var kept = false;
        foreach (var pair in pairs)
        {
            if (!pair.StartsWith(prefix, StringComparison.Ordinal))
            {
                rewritten.Add(pair);
            }
            else if (!kept && pair == keep)
            {
                rewritten.Add(pair);
                kept = true;
            }
        }

        // RequestCookiesFeature re-parses when the Cookie header changes, so Umbraco's
        // later Request.Cookies reads see the rewritten set.
        context.Request.Headers.Cookie = string.Join("; ", rewritten);
    }
}
#endif
