using Microsoft.AspNetCore.Http;

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink;

/// <summary>
/// The one part of a share link that depends on the Umbraco version: how a visitor is allowed to see drafts.
/// Everything else (checking the token, finding the page, binding it to its URL, the error pages) is the same
/// code in <see cref="PreviewLinkMiddleware"/>.
/// </summary>
/// <remarks>
/// Umbraco 17 and 18 turn a cookie holding a data-protected preview token into a backoffice identity
/// (<see cref="TokenPreviewActivation"/>). Umbraco 19 removed that: preview needs a real backoffice identity
/// on the request plus a preview session (<see cref="SessionPreviewActivation"/>).
/// </remarks>
internal interface IPreviewActivation
{
    /// <summary>Whether a verified share token can be honoured by this Umbraco version.</summary>
    bool Accepts(ShareToken token);

    /// <summary>
    /// The token is verified and bound to the requested page: set the cookies that switch preview on for the
    /// follow-up request. False if that could not be done.
    /// </summary>
    Task<bool> TryGrantAsync(HttpContext context, ShareToken token, CookieOptions cookieOptions);

    /// <summary>Runs on every request that is not redeeming a token, before Umbraco's own pipeline.</summary>
    Task ApplyAsync(HttpContext context);
}
