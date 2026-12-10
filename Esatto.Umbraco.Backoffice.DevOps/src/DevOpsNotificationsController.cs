using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The Notifications tab's API: <c>/umbraco/management/api/v1/esatto/devops/notifications/...</c>. The same two gates as the board (a backoffice
/// sign-in and the DevOps section), and a broken rule is answered the same way (<see cref="DevOpsController.ToResult"/>).
/// </summary>
[ApiController]
[VersionedApiBackOfficeRoute(DevOpsConstants.ApiRoute + "/notifications")]
[ApiExplorerSettings(GroupName = DevOpsConstants.ApiGroupName)]
[Authorize(Policy = AuthorizationPolicies.BackOfficeAccess)]
[ServiceFilter<DevOpsSectionAccessFilter>]
public sealed class DevOpsNotificationsController(NotificationService notifications) : ManagementApiControllerBase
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
