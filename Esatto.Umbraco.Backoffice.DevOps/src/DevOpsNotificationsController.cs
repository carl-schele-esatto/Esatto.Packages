using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The Notifications tab's API: <c>/umbraco/management/api/v1/esatto/devops/notifications/...</c>. The board's two gates (a backoffice sign-in and
/// the DevOps section) and a third: Esatto only (<see cref="EsattoAccessFilter"/>), because every action here changes how the site sends mail.
/// A broken rule is answered the same way (<see cref="DevOpsController.ToResult"/>).
/// </summary>
[ApiController]
[VersionedApiBackOfficeRoute(DevOpsConstants.ApiRoute + "/notifications")]
[ApiExplorerSettings(GroupName = DevOpsConstants.ApiGroupName)]
[Authorize(Policy = AuthorizationPolicies.BackOfficeAccess)]
[ServiceFilter<DevOpsSectionAccessFilter>]
[ServiceFilter<EsattoAccessFilter>]
public sealed class DevOpsNotificationsController(NotificationService notifications, MailSettingsService mailSettings) : ManagementApiControllerBase
{
    /// <summary>The events (on or off, with their addresses), whether the site can send mail, and the latest emails.</summary>
    [HttpGet]
    [ProducesResponseType<NotificationsOverview>(StatusCodes.Status200OK)]
    public IActionResult GetOverview() => Handle(() => Ok(notifications.Overview()));

    [HttpPut("events/{key}")]
    [ProducesResponseType<NotificationsOverview>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult SaveEvent(string key, [FromBody] SaveNotificationEventRequest request) =>
        Handle(() => Ok(notifications.SaveEvent(key, request.Enabled, request.Recipients)));

    /// <summary>Sends one email at once, to see whether the site's mail works.</summary>
    [HttpPost("test")]
    [ProducesResponseType<TestMailResult>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> SendTest([FromBody] SendTestMailRequest request, CancellationToken cancellationToken) =>
        HandleAsync(async () => Ok(await notifications.SendTestAsync(request.Address, cancellationToken)));

    [HttpPost("mails/{id:int}/retry")]
    [ProducesResponseType<NotificationsOverview>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult RetryMail(int id) => Handle(() => Ok(notifications.Retry(id)));

    /// <summary>The mail server saved here (never its password: only whether there is one), or the empty form while the site's own settings are in use.</summary>
    [HttpGet("mail-settings")]
    [ProducesResponseType<MailSettingsView>(StatusCodes.Status200OK)]
    public IActionResult GetMailSettings() => Handle(() => Ok(mailSettings.Get()));

    /// <summary>Saves the mail server. A blank password keeps the saved one.</summary>
    [HttpPut("mail-settings")]
    [ProducesResponseType<MailSettingsView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult SaveMailSettings([FromBody] SaveMailSettingsRequest request) => Handle(() => Ok(mailSettings.Save(request)));

    /// <summary>Forgets the saved mail server and its password; the site's own mail settings are used again.</summary>
    [HttpDelete("mail-settings")]
    [ProducesResponseType<MailSettingsView>(StatusCodes.Status200OK)]
    public IActionResult RemoveMailSettings() => Handle(() => Ok(mailSettings.Remove()));

    private static IActionResult Handle(Func<IActionResult> action)
    {
        try
        {
            return action();
        }
        catch (DevOpsException exception)
        {
            return DevOpsController.ToResult(exception);
        }
    }

    private static async Task<IActionResult> HandleAsync(Func<Task<IActionResult>> action)
    {
        try
        {
            return await action();
        }
        catch (DevOpsException exception)
        {
            return DevOpsController.ToResult(exception);
        }
    }
}
