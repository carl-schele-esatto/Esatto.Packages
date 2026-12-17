#if NET11_0_OR_GREATER
using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Logging;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink;

/// <summary>
/// Umbraco 19: the preview token is gone. Showing drafts takes three things on the request, all of which
/// Umbraco normally gets from a logged-in backoffice user: the <c>UMB_PREVIEW</c> cookie, a backoffice
/// identity on <c>HttpContext.User</c>, and a started preview session. Calling only
/// <see cref="IPreviewSessionService.Start"/> is not enough: Umbraco then asks which backoffice user the
/// session belongs to and shows no draft when there is none.
/// </summary>
/// <remarks>
/// <para>
/// So a share link borrows the identity of the editor who made it (<see cref="ShareToken.EditorKey"/>), built
/// by Umbraco's own claims factory so it is exactly what a login would produce. Umbraco then applies that
/// editor's permissions (section, start nodes, browse): the link never shows more than its maker could see.
/// </para>
/// <para>
/// The borrowed identity lasts for one request at a time and only on the page the link is bound to:
/// GET/HEAD, exact path, a grant cookie that is data-protected (a purpose of its own, so a link token cannot
/// be used as one), five minutes long, and an editor who is still approved and not locked out.
/// </para>
/// </remarks>
internal sealed class SessionPreviewActivation(
    IPreviewSessionService previewSession,
    IBackOfficeUserManager users,
    IUserClaimsPrincipalFactory<BackOfficeIdentityUser> claimsFactory,
    ITimeLimitedDataProtector grantProtector,
    ILogger logger) : IPreviewActivation
{
    /// <summary>DataProtection purpose of the grant cookie. Not the link's purpose: see <see cref="PreviewLinkController.ProtectorPurpose"/>.</summary>
    public const string GrantPurpose = PreviewLinkController.ProtectorPurpose + ".Grant";

    public static readonly TimeSpan GrantLifetime = TimeSpan.FromMinutes(5);

    /// <summary>What Umbraco 19 itself puts in <c>UMB_PREVIEW</c>. It only checks that the cookie is not empty.</summary>
    public const string PreviewCookieValue = "preview";

    // A link made before Umbraco 19 has no editor in it, and nothing to borrow an identity from.
    public bool Accepts(ShareToken token) => token.EditorKey is not null && token.MintedPath is not null;

    public Task<bool> TryGrantAsync(HttpContext context, ShareToken token, CookieOptions cookieOptions)
    {
        // UMB_PREVIEW is only a flag now (the value is not checked); the grant cookie is the credential.
        // It doubles as the marker PreviewBadgeSuppressionMiddleware looks for.
        context.Response.Cookies.Append(Constants.Web.PreviewCookieName, PreviewCookieValue, cookieOptions);
        context.Response.Cookies.Append(
            PreviewLinkMiddleware.MarkerCookieName,
            grantProtector.Protect(token.Format(), GrantLifetime),
            cookieOptions);
        return Task.FromResult(true);
    }

    public async Task ApplyAsync(HttpContext context)
    {
        if (!context.Request.Cookies.TryGetValue(PreviewLinkMiddleware.MarkerCookieName, out var grant)
            || string.IsNullOrEmpty(grant))
        {
            return;
        }

        // Nothing that changes state ever runs as the borrowed editor.
        if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method)) return;

        ShareToken token;
        try
        {
            token = ShareToken.Parse(grantProtector.Unprotect(grant));
        }
        catch (Exception ex) when (ex is CryptographicException or FormatException)
        {
            // Expired or not ours: the visitor just gets the published page.
            return;
        }

        if (token.EditorKey is not { } editorKey || token.MintedPath is null) return;

        // The grant is for one page. The cookie is path-scoped too, but that is the browser's rule, not ours.
        if (!string.Equals(PreviewLinkController.NormalizePath(context.Request.Path.Value), token.MintedPath, StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        var editor = await users.FindByIdAsync(editorKey.ToString());
        if (editor is null || !editor.IsApproved || await users.IsLockedOutAsync(editor))
        {
            logger.LogWarning(
                "[PreviewLink] The editor {EditorKey} who made this link is gone, not approved or locked out; showing the published page.",
                editorKey);
            return;
        }

        foreach (var identity in (await claimsFactory.CreateAsync(editor)).Identities)
        {
            context.User.AddIdentity(identity);
        }

        previewSession.Start();

        // A draft must never end up in a shared cache and be served to everyone.
        context.Response.OnStarting(() =>
        {
            context.Response.Headers.CacheControl = "no-store, private";
            return Task.CompletedTask;
        });
    }
}
#endif
