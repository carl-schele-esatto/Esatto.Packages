using System.Net;
using System.Net.Sockets;
using System.Text;
using MimeKit;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The real transport (MailKit) against <see cref="StubSmtpServer"/>: what goes over the wire, when it signs in, and what happens when the
/// server refuses, hangs, or is not there. The encrypted connection itself (STARTTLS, SSL/TLS) needs a real server and is not covered here.
/// </summary>
public class MailKitSmtpTransportTests
{
    private static MailServerSettings Server(StubSmtpServer stub, string? user = null, string? password = null, string security = MailSecurity.None) =>
        new("127.0.0.1", stub.Port, security, user, password, "devops@example.com", "Esatto DevOps");

    private static MimeMessage Parse(string? data)
    {
        Assert.NotNull(data);
        return MimeMessage.Load(new MemoryStream(Encoding.Latin1.GetBytes(data)));
    }

    [Fact]
    public async Task A_message_arrives_with_the_sender_the_recipient_the_subject_and_an_html_body()
    {
        using var stub = new StubSmtpServer();

        await new MailKitSmtpTransport().SendAsync(Server(stub), "anna@example.com", "The subject", "<p>Hello <b>there</b></p>", default);

        Assert.Equal("devops@example.com", stub.MailFrom);
        Assert.Equal(["anna@example.com"], stub.Recipients);
        var message = Parse(stub.Data);
        var from = Assert.Single(message.From.Mailboxes);
        Assert.Equal(("Esatto DevOps", "devops@example.com"), (from.Name, from.Address));
        Assert.Equal("anna@example.com", Assert.Single(message.To.Mailboxes).Address);
        Assert.Equal("The subject", message.Subject);
        Assert.Contains("<p>Hello <b>there</b></p>", message.HtmlBody);
    }

    [Fact]
    public async Task Letters_outside_ascii_survive_in_the_subject_and_the_body()
    {
        using var stub = new StubSmtpServer();

        await new MailKitSmtpTransport().SendAsync(Server(stub), "anna@example.com", "Kort på åäö – klart", "<p>Räksmörgås, ärende ✓</p>", default);

        var message = Parse(stub.Data);
        Assert.Equal("Kort på åäö – klart", message.Subject);
        Assert.Contains("Räksmörgås, ärende ✓", message.HtmlBody);
    }

    [Fact]
    public async Task A_sender_without_a_name_is_just_the_address()
    {
        using var stub = new StubSmtpServer();

        await new MailKitSmtpTransport().SendAsync(Server(stub) with { FromName = null }, "anna@example.com", "s", "b", default);

        var from = Assert.Single(Parse(stub.Data).From.Mailboxes);
        Assert.Equal(("", "devops@example.com"), (from.Name, from.Address));
    }

    [Fact]
    public async Task With_a_user_name_it_signs_in_with_it_and_the_password_before_sending()
    {
        using var stub = new StubSmtpServer("devops@example.com", "pw-1");

        await new MailKitSmtpTransport().SendAsync(Server(stub, "devops@example.com", "pw-1"), "anna@example.com", "s", "b", default);

        Assert.Equal(("devops@example.com", "pw-1"), stub.Credentials);
        Assert.NotNull(stub.Data);
    }

    [Fact]
    public async Task Without_a_user_name_it_does_not_sign_in_even_when_the_server_offers_it()
    {
        using var stub = new StubSmtpServer("devops@example.com", "pw-1");

        await new MailKitSmtpTransport().SendAsync(Server(stub), "anna@example.com", "s", "b", default);

        Assert.Null(stub.Credentials);
        Assert.NotNull(stub.Data);
    }

    [Fact]
    public async Task A_refused_sign_in_fails_without_sending_and_the_message_does_not_contain_the_password()
    {
        using var stub = new StubSmtpServer("devops@example.com", "pw-right");

        var exception = await Assert.ThrowsAnyAsync<Exception>(() =>
            new MailKitSmtpTransport().SendAsync(Server(stub, "devops@example.com", "pw-wrong-123"), "anna@example.com", "s", "b", default));

        Assert.DoesNotContain("pw-wrong-123", exception.ToString());
        Assert.Contains("user name or password", exception.Message);
        Assert.Contains("535", exception.Message);
        Assert.Null(stub.Data);
    }

    [Fact]
    public async Task A_server_that_cannot_encrypt_is_not_used_when_encryption_was_asked_for_and_nothing_secret_is_sent()
    {
        // STARTTLS is required, not "if you can": a server that does not offer it (or an attacker removing the offer) must fail the send
        // before the password goes over the wire.
        using var stub = new StubSmtpServer("devops@example.com", "pw-1");

        await Assert.ThrowsAnyAsync<Exception>(() =>
            new MailKitSmtpTransport().SendAsync(Server(stub, "devops@example.com", "pw-1", MailSecurity.StartTls), "anna@example.com", "s", "b", default));

        Assert.Null(stub.Credentials);
        Assert.Null(stub.Data);
    }

    [Fact]
    public async Task A_server_that_never_answers_ends_as_a_timeout_with_a_message()
    {
        using var stub = new StubSmtpServer(silent: true);

        var exception = await Assert.ThrowsAsync<TimeoutException>(() =>
            new MailKitSmtpTransport { Timeout = TimeSpan.FromMilliseconds(400) }.SendAsync(Server(stub), "anna@example.com", "s", "b", default));

        Assert.Contains("127.0.0.1", exception.Message);
        Assert.Contains("did not answer", exception.Message);
    }

    [Fact]
    public async Task The_callers_own_stop_stays_a_cancellation_and_is_not_taken_for_a_timeout()
    {
        using var stub = new StubSmtpServer(silent: true);
        using var stop = new CancellationTokenSource(TimeSpan.FromMilliseconds(200));

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            new MailKitSmtpTransport { Timeout = TimeSpan.FromSeconds(20) }.SendAsync(Server(stub), "anna@example.com", "s", "b", stop.Token));
    }

    [Fact]
    public async Task A_send_that_was_stopped_before_it_began_does_not_connect()
    {
        using var stub = new StubSmtpServer();
        using var stop = new CancellationTokenSource();
        await stop.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            new MailKitSmtpTransport().SendAsync(Server(stub), "anna@example.com", "s", "b", stop.Token));

        Assert.Empty(stub.Commands);
    }

    [Fact]
    public async Task A_port_nobody_listens_on_fails()
    {
        var closed = new TcpListener(IPAddress.Loopback, 0);
        closed.Start();
        var port = ((IPEndPoint)closed.LocalEndpoint).Port;
        closed.Stop();

        await Assert.ThrowsAnyAsync<Exception>(() =>
            new MailKitSmtpTransport().SendAsync(new MailServerSettings("127.0.0.1", port, MailSecurity.None, null, null, "devops@example.com", null), "anna@example.com", "s", "b", default));
    }
}
