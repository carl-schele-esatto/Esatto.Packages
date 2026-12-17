// The entry point ASP.NET Core calls is convention-based: its parameters are resolved from DI per request. What
// the middleware needs from Umbraco differs between versions, so there are two: the net10.0 build (Umbraco 17
// and 18) and the net11.0 build (Umbraco 19). Both hand the request to the same PreviewLinkMiddleware.InvokeCoreAsync.
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Umbraco.Cms.Core.Services.Navigation;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Core.Web;

#if NET11_0_OR_GREATER
using Microsoft.AspNetCore.Identity;
using Umbraco.Cms.Core.Security;
#else
using Umbraco.Cms.Core.Preview;
using Umbraco.Cms.Core.Routing;
#endif

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink;

public partial class PreviewLinkMiddleware
{
#if NET11_0_OR_GREATER
    private ITimeLimitedDataProtector _grantProtector = null!;

    partial void CreateVersionSpecificProtectors(IDataProtectionProvider dataProtectionProvider)
        => _grantProtector = dataProtectionProvider
            .CreateProtector(SessionPreviewActivation.GrantPurpose)
            .ToTimeLimitedDataProtector();

    public Task InvokeAsync(
        HttpContext context,
        IUmbracoContextFactory umbracoContextFactory,
        IPreviewSessionService previewSession,
        IBackOfficeUserManager users,
        IUserClaimsPrincipalFactory<BackOfficeIdentityUser> claimsFactory,
        IDocumentNavigationQueryService navigation,
        IDocumentUrlService documentUrlService)
        => InvokeCoreAsync(
            context,
            umbracoContextFactory,
            navigation,
            documentUrlService,
            new SessionPreviewActivation(previewSession, users, claimsFactory, _grantProtector, _logger));
#else
    public Task InvokeAsync(
        HttpContext context,
        IUmbracoContextFactory umbracoContextFactory,
        IPublishedUrlProvider urlProvider,
        IPreviewTokenGenerator previewTokenGenerator,
        IDocumentNavigationQueryService navigation,
        IDocumentUrlService documentUrlService)
        => InvokeCoreAsync(
            context,
            umbracoContextFactory,
            navigation,
            documentUrlService,
            new TokenPreviewActivation(previewTokenGenerator));
#endif
}
