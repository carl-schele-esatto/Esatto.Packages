using MailKit.Net.Smtp;
using MailKit.Security;
using MimeKit;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>Sends one message through one SMTP server. Throws when it cannot (the text of the exception is shown on the Notifications tab).</summary>
public interface ISmtpTransport
{
    Task SendAsync(MailServerSettings server, string to, string subject, string htmlBody, CancellationToken cancellationToken);
}

/// <summary>
/// The real transport, on MailKit. A new connection for every message (a notification mail is rare and the connection is not kept open).
/// The server's certificate is checked the normal way; there is no switch to accept a bad one. <see cref="MailSecurity.StartTls"/> is
/// required, not "if the server can": a server that does not offer it fails the send before anything secret is sent.
/// </summary>
public sealed class MailKitSmtpTransport : ISmtpTransport
{
    /// <summary>The longest the whole send may take. When it passes, the send ends with a <see cref="TimeoutException"/>.</summary>
    public TimeSpan Timeout { get; init; } = MailSettingsConstants.SendTimeout;

    public async Task SendAsync(MailServerSettings server, string to, string subject, string htmlBody, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var message = new MimeMessage();
        message.From.Add(new MailboxAddress(server.FromName, server.FromAddress));
        message.To.Add(new MailboxAddress(null, to));
        message.Subject = subject;
        message.Body = new BodyBuilder { HtmlBody = htmlBody }.ToMessageBody();

        // The caller's token, and the time limit on top of it. Which of the two ended the send decides the kind of exception below.
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(Timeout);

        using var client = new SmtpClient
        {
            // MailKit's own socket time-out is the second line of defence: the limit above is meant to fire first, with a message that says why.
            Timeout = (int)(Timeout.TotalMilliseconds + 5000),
        };

        try
        {
            await client.ConnectAsync(server.Host, server.Port, SocketOptions(server.Security), limit.Token);
            if (server.Username is not null)
                await client.AuthenticateAsync(server.Username, server.Password ?? string.Empty, limit.Token);
            await client.SendAsync(message, limit.Token);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new TimeoutException($"The mail server {server.Host}:{server.Port} did not answer within {Timeout.TotalSeconds:0} seconds.");
        }
        catch (AuthenticationException exception)
        {
            throw new InvalidOperationException($"The mail server did not accept the user name or password. {exception.Message}", exception);
        }

        // The message is delivered. Failing to say goodbye must not make a delivered message look failed (it would then be sent again);
        // disposing the client closes the connection anyway.
        try
        {
            await client.DisconnectAsync(true, limit.Token);
        }
        catch (Exception)
        {
        }
    }

    private static SecureSocketOptions SocketOptions(string security) => security switch
    {
        MailSecurity.None => SecureSocketOptions.None,
        MailSecurity.StartTls => SecureSocketOptions.StartTls,
        MailSecurity.SslOnConnect => SecureSocketOptions.SslOnConnect,
        _ => throw new InvalidOperationException($"\"{security}\" is not a way of securing the connection to the mail server."),
    };
}
