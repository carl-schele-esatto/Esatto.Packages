using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using NSubstitute;
using Umbraco.Cms.Core.Configuration.Models;
using Umbraco.Cms.Core.Hosting;
using Umbraco.Cms.Core.Mail;
using Umbraco.Cms.Core.Models.Email;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The two thin adapters over Umbraco: mail goes through the site's own sender, and the link is made from the request.</summary>
public class UmbracoDevOpsMailTests
{
    private readonly IEmailSender _sender = Substitute.For<IEmailSender>();
    private readonly IOptionsMonitor<GlobalSettings> _settings = Substitute.For<IOptionsMonitor<GlobalSettings>>();

    public UmbracoDevOpsMailTests() => _settings.CurrentValue.Returns(new GlobalSettings { Smtp = new SmtpSettings { From = "devops@site.test" } });

    private UmbracoDevOpsMailer Mailer() => new(_sender, _settings);

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void The_site_can_send_mail_when_its_own_sender_says_so(bool can)
    {
        _sender.CanSendRequiredEmail().Returns(can);

        Assert.Equal(can, Mailer().IsConfigured);
    }

    [Fact]
    public void The_from_address_is_the_one_in_the_sites_mail_settings_or_none()
    {
        Assert.Equal("devops@site.test", Mailer().FromAddress);

        _settings.CurrentValue.Returns(new GlobalSettings { Smtp = new SmtpSettings { From = "" } });
        Assert.Null(Mailer().FromAddress);
    }

    [Fact]
    public async Task A_message_goes_through_the_sites_sender_as_html_to_one_address()
    {
        await Mailer().SendAsync("anna@example.com", "The subject", "<p>Body</p>", default);

        await _sender.Received(1).SendAsync(
            Arg.Is<EmailMessage>(message => message.Subject == "The subject" && message.Body == "<p>Body</p>" && message.IsBodyHtml && message.To!.Single() == "anna@example.com"),
            Arg.Any<string>(),
            Arg.Any<bool>(),
            Arg.Any<TimeSpan?>());
    }

    [Fact]
    public async Task A_failure_of_the_sender_reaches_the_caller()
    {
        _sender.SendAsync(Arg.Any<EmailMessage>(), Arg.Any<string>(), Arg.Any<bool>(), Arg.Any<TimeSpan?>()).Returns(Task.FromException(new InvalidOperationException("no smtp")));

        await Assert.ThrowsAsync<InvalidOperationException>(() => Mailer().SendAsync("a@example.com", "s", "b", default));
    }

    [Fact]
    public async Task A_stopped_send_does_not_start()
    {
        using var stop = new CancellationTokenSource();
        await stop.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Mailer().SendAsync("a@example.com", "s", "b", stop.Token));

        await _sender.DidNotReceiveWithAnyArgs().SendAsync(default!, default!, default, default);
    }

    // ---- the link ----

    private static UmbracoDevOpsLinks Links(HttpContext? context)
    {
        var accessor = Substitute.For<IHttpContextAccessor>();
        accessor.HttpContext.Returns(context);
        var hosting = Substitute.For<IHostingEnvironment>();
        hosting.ToAbsolute(Arg.Any<string>()).Returns(call => call.Arg<string>().Replace("~", string.Empty));
        return new UmbracoDevOpsLinks(accessor, hosting);
    }

    [Fact]
    public void The_board_address_is_made_from_the_request()
    {
        var context = new DefaultHttpContext();
        context.Request.Scheme = "https";
        context.Request.Host = new HostString("site.test");

        Assert.Equal("https://site.test/umbraco/section/devops", Links(context).BoardUrl);
    }

    [Fact]
    public void The_board_address_keeps_a_port()
    {
        var context = new DefaultHttpContext();
        context.Request.Scheme = "http";
        context.Request.Host = new HostString("localhost", 5100);

        Assert.Equal("http://localhost:5100/umbraco/section/devops", Links(context).BoardUrl);
    }

    [Fact]
    public void Outside_a_request_there_is_no_address()
    {
        Assert.Null(Links(null).BoardUrl);
    }
}
