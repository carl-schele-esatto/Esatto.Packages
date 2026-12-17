#if NET11_0_OR_GREATER
using System.Security.Claims;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NSubstitute;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Configuration.Models;
using Umbraco.Cms.Core.Models.PublishedContent;
using Umbraco.Cms.Core.PublishedCache;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Core.Services.Navigation;
using Umbraco.Cms.Core.Web;
using Xunit;

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink.Tests;

// The Umbraco 19 build of the middleware, through its real InvokeAsync: a link is redeemed for cookies and a
// redirect, and every later request goes through the grant. (The Umbraco 17/18 build is PreviewLinkMiddlewareTests.)
public class PreviewLinkMiddlewareSessionTests
{
    private const string Page = "/about";
    private static readonly Guid Content = Guid.NewGuid();
    private static readonly Guid EditorKey = Guid.NewGuid();

    private sealed class Rig
    {
        private readonly EphemeralDataProtectionProvider _keys = new();

        public RequestDelegateProbe Next { get; } = new();
        public IPreviewSessionService Session { get; } = Substitute.For<IPreviewSessionService>();
        public IBackOfficeUserManager Users { get; } = Substitute.For<IBackOfficeUserManager>();
        public IUserClaimsPrincipalFactory<BackOfficeIdentityUser> Claims { get; } = Substitute.For<IUserClaimsPrincipalFactory<BackOfficeIdentityUser>>();
        public IUmbracoContextFactory ContextFactory { get; } = Substitute.For<IUmbracoContextFactory>();
        public ITimeLimitedDataProtector Links { get; }
        public ITimeLimitedDataProtector Grants { get; }
        public PreviewLinkMiddleware Sut { get; }

        public Rig(bool contentExists = true)
        {
            Links = _keys.CreateProtector(PreviewLinkController.ProtectorPurpose).ToTimeLimitedDataProtector();
            Grants = _keys.CreateProtector(SessionPreviewActivation.GrantPurpose).ToTimeLimitedDataProtector();
            Sut = new PreviewLinkMiddleware(Next.Invoke, _keys, NullLogger<PreviewLinkMiddleware>.Instance);

            var published = Substitute.For<IPublishedContentCache>();
            published.GetById(true, Content).Returns(contentExists ? Substitute.For<IPublishedContent>() : null);
            var umbracoContext = Substitute.For<IUmbracoContext>();
            umbracoContext.Content.Returns(published);
            ContextFactory.EnsureUmbracoContext().Returns(new UmbracoContextReference(umbracoContext, false, Substitute.For<IUmbracoContextAccessor>()));

            var editor = BackOfficeIdentityUser.CreateNew(new GlobalSettings(), "editor", "editor@example.com", "en-US");
            editor.IsApproved = true;
            Users.FindByIdAsync(EditorKey.ToString()).Returns(editor);
            Claims.CreateAsync(editor).Returns(new ClaimsPrincipal(new ClaimsIdentity("UmbracoBackOffice")));
        }

        public string Link(string? path = Page, bool withEditor = true)
            => Links.Protect(new ShareToken(Content, path, withEditor ? EditorKey : null).Format(), TimeSpan.FromDays(7));

        public Task InvokeAsync(HttpContext ctx)
            => Sut.InvokeAsync(ctx, ContextFactory, Session, Users, Claims, Substitute.For<IDocumentNavigationQueryService>(), Substitute.For<IDocumentUrlService>());

        public static DefaultHttpContext Request(string path = Page, string? token = null)
        {
            var ctx = new DefaultHttpContext();
            ctx.Request.Method = HttpMethods.Get;   // a DefaultHttpContext has none; a real request always does
            ctx.Request.Path = path;
            if (token is not null) ctx.Request.QueryString = QueryString.Create(PreviewLinkMiddleware.QueryParam, token);
            return ctx;
        }
    }

    [Fact]
    public async Task A_valid_link_sets_the_preview_cookies_and_redirects_to_the_same_page_without_the_token()
    {
        var rig = new Rig();
        var ctx = Rig.Request(token: rig.Link());

        await rig.InvokeAsync(ctx);

        Assert.Equal(StatusCodes.Status302Found, ctx.Response.StatusCode);
        Assert.Equal(Page, ctx.Response.Headers.Location.ToString());
        var cookies = ctx.Response.Headers.SetCookie.ToString();
        Assert.Contains("UMB_PREVIEW=preview", cookies);
        Assert.Contains($"{PreviewLinkMiddleware.MarkerCookieName}=", cookies);
        Assert.Contains($"path={Page}", cookies, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("max-age=300", cookies, StringComparison.OrdinalIgnoreCase);
        Assert.False(rig.Next.WasCalled);
    }

    [Fact]
    public async Task A_link_for_a_different_page_than_the_one_requested_is_not_found()
    {
        var rig = new Rig();
        var ctx = Rig.Request("/contact", token: rig.Link(path: "/about"));

        await rig.InvokeAsync(ctx);

        Assert.Equal("notfound", ctx.Items[PreviewLinkMiddleware.ErrorItemsKey]);
        Assert.Equal(StatusCodes.Status404NotFound, ctx.Response.StatusCode);
        Assert.DoesNotContain("UMB_PREVIEW", ctx.Response.Headers.SetCookie.ToString());
    }

    [Fact]
    public async Task A_link_to_content_that_is_gone_is_not_found()
    {
        var rig = new Rig(contentExists: false);
        var ctx = Rig.Request(token: rig.Link());

        await rig.InvokeAsync(ctx);

        Assert.Equal("notfound", ctx.Items[PreviewLinkMiddleware.ErrorItemsKey]);
        Assert.Equal(StatusCodes.Status404NotFound, ctx.Response.StatusCode);
    }

    [Fact]
    public async Task A_link_made_before_umbraco_19_has_no_editor_and_is_expired()
    {
        var rig = new Rig();
        var ctx = Rig.Request(token: rig.Link(withEditor: false));

        await rig.InvokeAsync(ctx);

        Assert.Equal("expired", ctx.Items[PreviewLinkMiddleware.ErrorItemsKey]);
        Assert.Equal(StatusCodes.Status410Gone, ctx.Response.StatusCode);
        Assert.DoesNotContain("UMB_PREVIEW", ctx.Response.Headers.SetCookie.ToString());
    }

    [Fact]
    public async Task A_garbage_token_is_expired()
    {
        var rig = new Rig();
        var ctx = Rig.Request(token: "garbage-token");

        await rig.InvokeAsync(ctx);

        Assert.Equal("expired", ctx.Items[PreviewLinkMiddleware.ErrorItemsKey]);
        Assert.Equal(StatusCodes.Status410Gone, ctx.Response.StatusCode);
    }

    [Fact]
    public async Task A_grant_cookie_is_applied_before_the_request_goes_on_to_Umbraco()
    {
        var rig = new Rig();
        var ctx = Rig.Request();
        var grant = rig.Grants.Protect(new ShareToken(Content, Page, EditorKey).Format(), TimeSpan.FromMinutes(5));
        ctx.Request.Headers.Cookie = $"UMB_PREVIEW=preview; {PreviewLinkMiddleware.MarkerCookieName}={grant}";

        await rig.InvokeAsync(ctx);

        Assert.True(rig.Next.WasCalled);
        rig.Session.Received(1).Start();
        Assert.Contains(ctx.User.Identities, i => i.AuthenticationType == "UmbracoBackOffice");
    }

    [Fact]
    public async Task A_request_without_a_token_or_grant_just_goes_on()
    {
        var rig = new Rig();
        var ctx = Rig.Request();

        await rig.InvokeAsync(ctx);

        Assert.True(rig.Next.WasCalled);
        rig.Session.DidNotReceive().Start();
    }
}
#endif
