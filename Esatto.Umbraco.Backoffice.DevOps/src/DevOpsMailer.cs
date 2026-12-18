using Microsoft.Extensions.DependencyInjection;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The mailer the package registers. When a mail server is saved on the Notifications tab (<see cref="MailSettingsService.Current"/>) mail goes
/// through it; otherwise through the site's own mail settings, as before the tab had a form. It is decided at every call, so a change on the
/// tab applies at once. When the saved server cannot be used (its password cannot be read) the send fails and says so; it never quietly
/// goes through another server instead.
/// </summary>
public sealed class DevOpsMailer(
    MailSettingsService settings,
    ISmtpTransport smtp,
    [FromKeyedServices(DevOpsMailer.SiteMailerKey)] IDevOpsMailer site) : IDevOpsMailer
{
    /// <summary>The key the site's own mailer (<see cref="UmbracoDevOpsMailer"/>) is registered under, so that it can sit behind this one.</summary>
    public const string SiteMailerKey = "site";

    public bool IsConfigured => settings.Current() is not null || site.IsConfigured;

    public string? FromAddress => settings.Current()?.FromAddress ?? site.FromAddress;

    public async Task SendAsync(string to, string subject, string htmlBody, CancellationToken cancellationToken)
    {
        if (settings.Current() is not { } server)
        {
            await site.SendAsync(to, subject, htmlBody, cancellationToken);
            return;
        }

        if (server.Username is not null && server.Password is null)
        {
            throw new InvalidOperationException(
                "The saved mail password can no longer be read (the site's data protection keys have changed). Enter the password again under Mail server.");
        }

        await smtp.SendAsync(server, to, subject, htmlBody, cancellationToken);
    }
}
