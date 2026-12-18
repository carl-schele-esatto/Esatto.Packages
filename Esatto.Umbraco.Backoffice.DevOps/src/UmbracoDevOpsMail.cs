using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Configuration.Models;
using Umbraco.Cms.Core.Hosting;
using Umbraco.Cms.Core.Mail;
using Umbraco.Cms.Core.Models.Email;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The site's own mail, over Umbraco's sender: whatever the site has set under <c>Umbraco:CMS:Global:Smtp</c> (a server, or a pick-up folder)
/// is what is used. This is what <see cref="DevOpsMailer"/> falls back to while no mail server is saved on the Notifications tab.
/// </summary>
public sealed class UmbracoDevOpsMailer(IEmailSender emailSender, IOptionsMonitor<GlobalSettings> globalSettings) : IDevOpsMailer
{
    private const string EmailType = "Esatto DevOps notification";

    public bool IsConfigured => emailSender.CanSendRequiredEmail();

    public string? FromAddress => globalSettings.CurrentValue.Smtp?.From is { Length: > 0 } from ? from : null;

    public Task SendAsync(string to, string subject, string htmlBody, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();

        // No From on the message: Umbraco's sender then uses the site's own From setting.
        return emailSender.SendAsync(new EmailMessage(null, to, subject, htmlBody, true), EmailType);
    }
}

/// <summary>The board's address, made from the request being served (the scheme and host the user is on) and the backoffice path.</summary>
public sealed class UmbracoDevOpsLinks(IHttpContextAccessor httpContextAccessor, IHostingEnvironment hosting) : IDevOpsLinks
{
    public string? BoardUrl =>
        httpContextAccessor.HttpContext?.Request is { } request && request.Host.HasValue
            ? $"{request.Scheme}://{request.Host}{hosting.ToAbsolute(Constants.System.DefaultUmbracoPath)}/section/{DevOpsConstants.SectionPath}"
            : null;
}
