using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The mailer the package registers: the mail server saved in the backoffice when there is one, otherwise the site's own mail settings.
/// </summary>
public class DevOpsMailerTests
{
    private readonly InMemoryMailSettingsStore _store = new();
    private readonly MailSettingsService _settings;
    private readonly FakeSmtpTransport _transport = new();
    private readonly FakeMailer _site = new() { FromAddress = "site@site.test" };
    private readonly DevOpsMailer _mailer;

    public DevOpsMailerTests()
    {
        _settings = new MailSettingsService(_store, new MailPasswordVault(new EphemeralDataProtectionProvider()), new FakeTimeProvider(new DateTimeOffset(2026, 12, 16, 10, 0, 0, TimeSpan.Zero)));
        _mailer = new DevOpsMailer(_settings, _transport, _site);
    }

    private static SaveMailSettingsRequest OneCom { get; } = new(
        "send.one.com", 587, MailSecurity.StartTls, "devops@example.com", "pw-1", "devops@example.com", "Esatto DevOps");

    // ---- nothing saved: the site's own ----

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Without_a_saved_server_the_site_decides_whether_mail_is_set_up(bool siteCanSend)
    {
        _site.IsConfigured = siteCanSend;

        Assert.Equal(siteCanSend, _mailer.IsConfigured);
    }

    [Fact]
    public void Without_a_saved_server_the_from_address_is_the_sites()
    {
        Assert.Equal("site@site.test", _mailer.FromAddress);

        _site.FromAddress = null;
        Assert.Null(_mailer.FromAddress);
    }

    [Fact]
    public async Task Without_a_saved_server_a_message_goes_through_the_site_s_own_sender()
    {
        await _mailer.SendAsync("anna@example.com", "Subject", "<p>Body</p>", default);

        Assert.Equal(("anna@example.com", "Subject", "<p>Body</p>"), Assert.Single(_site.Sent));
        Assert.Empty(_transport.Sent);
    }

    // ---- a saved server wins ----

    [Fact]
    public void A_saved_server_counts_as_mail_being_set_up_even_when_the_site_has_none()
    {
        _site.IsConfigured = false;
        _settings.Save(OneCom);

        Assert.True(_mailer.IsConfigured);
    }

    [Fact]
    public void A_saved_server_s_from_address_is_the_one_shown()
    {
        _settings.Save(OneCom with { FromAddress = "noreply@example.com" });

        Assert.Equal("noreply@example.com", _mailer.FromAddress);
    }

    [Fact]
    public async Task With_a_saved_server_a_message_goes_through_it_and_not_through_the_site()
    {
        _settings.Save(OneCom);

        await _mailer.SendAsync("anna@example.com", "Subject", "<p>Body</p>", default);

        var (server, to, subject, body) = Assert.Single(_transport.Sent);
        Assert.Equal(("send.one.com", 587, MailSecurity.StartTls, "devops@example.com", "pw-1", "devops@example.com", "Esatto DevOps"), (server.Host, server.Port, server.Security, server.Username, server.Password, server.FromAddress, server.FromName));
        Assert.Equal(("anna@example.com", "Subject", "<p>Body</p>"), (to, subject, body));
        Assert.Empty(_site.Sent);
    }

    [Fact]
    public async Task Removing_the_saved_server_goes_back_to_the_site()
    {
        _settings.Save(OneCom);
        _settings.Remove();

        await _mailer.SendAsync("anna@example.com", "Subject", "Body", default);

        Assert.Single(_site.Sent);
        Assert.Empty(_transport.Sent);
        Assert.Equal("site@site.test", _mailer.FromAddress);
    }

    [Fact]
    public async Task A_failure_of_the_saved_server_reaches_the_caller_and_does_not_fall_back_to_the_site()
    {
        _settings.Save(OneCom);
        _transport.Fails = new InvalidOperationException("535 authentication failed");

        var exception = await Assert.ThrowsAsync<InvalidOperationException>(() => _mailer.SendAsync("a@example.com", "s", "b", default));

        Assert.Equal("535 authentication failed", exception.Message);
        Assert.Empty(_site.Sent);
    }

    [Fact]
    public async Task A_saved_password_that_can_no_longer_be_read_fails_the_send_with_a_message_and_does_not_use_another_server()
    {
        // The key ring was replaced since the password was saved.
        _store.Save(new MailSettingsEntity
        {
            Host = "send.one.com", Port = 587, Security = MailSecurity.StartTls, Username = "devops@example.com",
            Password = new MailPasswordVault(new EphemeralDataProtectionProvider()).Protect("old"), FromAddress = "devops@example.com",
        });

        Assert.True(_mailer.IsConfigured);
        var exception = await Assert.ThrowsAsync<InvalidOperationException>(() => _mailer.SendAsync("a@example.com", "s", "b", default));

        Assert.Contains("password", exception.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Empty(_transport.Sent);
        Assert.Empty(_site.Sent);
    }

    [Fact]
    public async Task A_stopped_send_does_not_start()
    {
        _settings.Save(OneCom);
        using var stop = new CancellationTokenSource();
        await stop.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => _mailer.SendAsync("a@example.com", "s", "b", stop.Token));

        Assert.Empty(_transport.Sent);
    }
}
