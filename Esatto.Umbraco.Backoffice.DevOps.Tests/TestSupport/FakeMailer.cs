namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The site's mail for tests: records what is sent, can be unconfigured, and can fail (for every message or for one address).</summary>
public sealed class FakeMailer : IDevOpsMailer
{
    public bool IsConfigured { get; set; } = true;

    public string? FromAddress { get; set; } = "devops@site.test";

    public List<(string To, string Subject, string Body)> Sent { get; } = [];

    /// <summary>Thrown by every send when set.</summary>
    public Exception? Fails { get; set; }

    /// <summary>Thrown for a send to this address only.</summary>
    public Dictionary<string, Exception> FailsFor { get; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Runs inside each send, before it is recorded (to look at the world while a send is under way).</summary>
    public Action<string>? DuringSend { get; set; }

    public Task SendAsync(string to, string subject, string htmlBody, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        DuringSend?.Invoke(to);
        if (Fails is not null) throw Fails;
        if (FailsFor.TryGetValue(to, out var failure)) throw failure;

        Sent.Add((to, subject, htmlBody));
        return Task.CompletedTask;
    }
}

public sealed class FakeLinks : IDevOpsLinks
{
    public string? BoardUrl { get; set; } = "https://site.test/umbraco/section/devops";
}
