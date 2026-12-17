#if NET11_0_OR_GREATER
using System.Security.Claims;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NSubstitute;
using Umbraco.Cms.Core.Configuration.Models;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;
using Xunit;

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink.Tests;

// Umbraco 19: how a share link lets an anonymous visitor see a draft. The visitor borrows the identity of the
// editor who made the link, for one page, on GET/HEAD only. Each test below that expects "no" is a way in that
// must stay closed.
public class SessionPreviewActivationTests
{
    private const string Page = "/about";
    private static readonly Guid Content = Guid.NewGuid();
    private static readonly Guid EditorKey = Guid.NewGuid();
    private static readonly ClaimsIdentity BorrowedIdentity = new("UmbracoBackOffice");

    private sealed class Rig
    {
        private readonly EphemeralDataProtectionProvider _keys = new();

        public IPreviewSessionService Session { get; } = Substitute.For<IPreviewSessionService>();
        public IBackOfficeUserManager Users { get; } = Substitute.For<IBackOfficeUserManager>();
        public ITimeLimitedDataProtector Grants { get; }
        public ITimeLimitedDataProtector Links { get; }
        public SessionPreviewActivation Sut { get; }

        public Rig(bool editorExists = true, bool approved = true, bool lockedOut = false)
        {
            Grants = _keys.CreateProtector(SessionPreviewActivation.GrantPurpose).ToTimeLimitedDataProtector();
            Links = _keys.CreateProtector(PreviewLinkController.ProtectorPurpose).ToTimeLimitedDataProtector();

            var editor = BackOfficeIdentityUser.CreateNew(new GlobalSettings(), "editor", "editor@example.com", "en-US");
            editor.IsApproved = approved;
            Users.FindByIdAsync(EditorKey.ToString()).Returns(editorExists ? editor : null);
            Users.IsLockedOutAsync(editor).Returns(lockedOut);

            var factory = Substitute.For<IUserClaimsPrincipalFactory<BackOfficeIdentityUser>>();
            factory.CreateAsync(editor).Returns(new ClaimsPrincipal(BorrowedIdentity));

            Sut = new SessionPreviewActivation(Session, Users, factory, Grants, NullLogger.Instance);
        }

        public string Grant(string? path = Page, Guid? editor = null, TimeSpan? lifetime = null)
            => Grants.Protect(new ShareToken(Content, path, editor ?? EditorKey).Format(), lifetime ?? TimeSpan.FromMinutes(5));

        public static DefaultHttpContext Request(string path = Page, string method = "GET", string? grantCookie = null)
        {
            var ctx = new DefaultHttpContext();
            ctx.Request.Method = method;
            ctx.Request.Path = path;
            if (grantCookie is not null) ctx.Request.Headers.Cookie = $"UMB_PREVIEW=preview; {PreviewLinkMiddleware.MarkerCookieName}={grantCookie}";
            return ctx;
        }

        public bool RanAsEditor(HttpContext ctx) => ctx.User.Identities.Contains(BorrowedIdentity);
    }

    // ---- redeeming a link --------------------------------------------------------------------------------

    [Fact]
    public void Only_a_link_that_names_an_editor_and_a_page_can_be_redeemed()
    {
        var sut = new Rig().Sut;

        Assert.True(sut.Accepts(new ShareToken(Content, Page, EditorKey)));
        Assert.False(sut.Accepts(new ShareToken(Content, Page, null)));   // made before Umbraco 19
        Assert.False(sut.Accepts(new ShareToken(Content, null, null)));   // made before 1.0.4
    }

    [Fact]
    public async Task Redeeming_sets_the_preview_flag_and_a_protected_grant_for_that_editor_and_page()
    {
        var rig = new Rig();
        var ctx = Rig.Request();
        var options = new CookieOptions { Path = Page, HttpOnly = true, MaxAge = TimeSpan.FromMinutes(5) };

        Assert.True(await rig.Sut.TryGrantAsync(ctx, new ShareToken(Content, Page, EditorKey), options));

        var cookies = ctx.Response.Headers.SetCookie.ToString();
        Assert.Contains("UMB_PREVIEW=preview", cookies);
        Assert.Contains($"{PreviewLinkMiddleware.MarkerCookieName}=", cookies);
        Assert.Contains("httponly", cookies, StringComparison.OrdinalIgnoreCase);

        // The grant is the editor and page, protected: not readable as a plain value.
        var grant = Uri.UnescapeDataString(cookies.Split($"{PreviewLinkMiddleware.MarkerCookieName}=")[1].Split(';')[0]);
        Assert.DoesNotContain(EditorKey.ToString("N"), grant);
        Assert.Equal(new ShareToken(Content, Page, EditorKey), ShareToken.Parse(rig.Grants.Unprotect(grant)));
    }

    // ---- using the grant ---------------------------------------------------------------------------------

    [Fact]
    public async Task A_valid_grant_on_its_page_runs_the_request_as_the_editor_in_a_preview_session()
    {
        var rig = new Rig();
        var ctx = Rig.Request(grantCookie: rig.Grant());

        await rig.Sut.ApplyAsync(ctx);

        Assert.True(rig.RanAsEditor(ctx));
        rig.Session.Received(1).Start();
    }

    [Fact]
    public async Task The_page_is_matched_the_way_the_link_was_made_case_and_trailing_slash_do_not_matter()
    {
        var rig = new Rig();
        var ctx = Rig.Request("/About/", grantCookie: rig.Grant());

        await rig.Sut.ApplyAsync(ctx);

        Assert.True(rig.RanAsEditor(ctx));
    }

    [Fact]
    public async Task HEAD_is_allowed_like_GET()
    {
        var rig = new Rig();
        var ctx = Rig.Request(method: "HEAD", grantCookie: rig.Grant());

        await rig.Sut.ApplyAsync(ctx);

        Assert.True(rig.RanAsEditor(ctx));
    }

    [Fact]
    public async Task The_sub_path_of_the_page_is_not_the_page()
    {
        // The cookie is sent on /about/anything too (browser path rules); the grant is not good there.
        var rig = new Rig();
        var ctx = Rig.Request("/about/team", grantCookie: rig.Grant());

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
        rig.Session.DidNotReceive().Start();
    }

    [Theory]
    [InlineData("POST")]
    [InlineData("PUT")]
    [InlineData("DELETE")]
    [InlineData("PATCH")]
    public async Task Nothing_that_changes_state_runs_as_the_editor(string method)
    {
        var rig = new Rig();
        var ctx = Rig.Request(method: method, grantCookie: rig.Grant());

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
        rig.Session.DidNotReceive().Start();
    }

    [Fact]
    public async Task No_grant_cookie_is_the_published_page()
    {
        var rig = new Rig();
        var ctx = Rig.Request();

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
        rig.Session.DidNotReceive().Start();
    }

    [Fact]
    public async Task A_tampered_grant_is_the_published_page()
    {
        var rig = new Rig();
        var grant = rig.Grant();
        var ctx = Rig.Request(grantCookie: grant[..^2] + (grant.EndsWith("AA") ? "BB" : "AA"));

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
        rig.Session.DidNotReceive().Start();
    }

    [Fact]
    public async Task An_expired_grant_is_the_published_page()
    {
        var rig = new Rig();
        var expired = rig.Grants.Protect(new ShareToken(Content, Page, EditorKey).Format(), DateTimeOffset.UtcNow.AddSeconds(-1));
        var ctx = Rig.Request(grantCookie: expired);

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
    }

    [Fact]
    public async Task A_link_token_cannot_be_used_as_a_grant_cookie()
    {
        // A link lasts 7 days and sits in a URL; a grant lasts 5 minutes. They are protected for different
        // purposes, so the long-lived one is not accepted where the short-lived one is expected.
        var rig = new Rig();
        var linkToken = rig.Links.Protect(new ShareToken(Content, Page, EditorKey).Format(), TimeSpan.FromDays(7));
        var ctx = Rig.Request(grantCookie: linkToken);

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
        rig.Session.DidNotReceive().Start();
    }

    [Fact]
    public async Task A_grant_without_an_editor_is_the_published_page()
    {
        var rig = new Rig();
        var ctx = Rig.Request(grantCookie: rig.Grants.Protect(new ShareToken(Content, Page, null).Format(), TimeSpan.FromMinutes(5)));

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
    }

    [Fact]
    public async Task A_grant_for_an_editor_who_is_gone_is_the_published_page()
    {
        var rig = new Rig(editorExists: false);
        var ctx = Rig.Request(grantCookie: rig.Grant());

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
        rig.Session.DidNotReceive().Start();
    }

    [Fact]
    public async Task A_grant_for_an_editor_who_is_not_approved_is_the_published_page()
    {
        var rig = new Rig(approved: false);
        var ctx = Rig.Request(grantCookie: rig.Grant());

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
        rig.Session.DidNotReceive().Start();
    }

    [Fact]
    public async Task A_grant_for_an_editor_who_is_locked_out_is_the_published_page()
    {
        var rig = new Rig(lockedOut: true);
        var ctx = Rig.Request(grantCookie: rig.Grant());

        await rig.Sut.ApplyAsync(ctx);

        Assert.False(rig.RanAsEditor(ctx));
        rig.Session.DidNotReceive().Start();
    }
}
#endif
