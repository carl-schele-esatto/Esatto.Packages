namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The SMTP transport for tests: records what it was asked to send, and can fail.</summary>
public sealed class FakeSmtpTransport : ISmtpTransport
{
    public List<(MailServerSettings Server, string To, string Subject, string Body)> Sent { get; } = [];

    /// <summary>Thrown by every send when set.</summary>
    public Exception? Fails { get; set; }

    public Task SendAsync(MailServerSettings server, string to, string subject, string htmlBody, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (Fails is not null) throw Fails;

        Sent.Add((server, to, subject, htmlBody));
        return Task.CompletedTask;
    }
}
