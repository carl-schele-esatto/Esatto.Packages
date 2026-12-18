using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The TicTac tab's API: <c>/umbraco/management/api/v1/esatto/devops/tictac/...</c>. The board's two gates (a backoffice sign-in and the DevOps
/// section) and a third: Esatto only (<see cref="EsattoAccessFilter"/>). A broken rule is answered the same way (<see cref="DevOpsController.ToResult"/>).
/// The API code is taken in and never sent out.
/// </summary>
[ApiController]
[VersionedApiBackOfficeRoute(DevOpsConstants.ApiRoute + "/tictac")]
[ApiExplorerSettings(GroupName = DevOpsConstants.ApiGroupName)]
[Authorize(Policy = AuthorizationPolicies.BackOfficeAccess)]
[ServiceFilter<DevOpsSectionAccessFilter>]
[ServiceFilter<EsattoAccessFilter>]
public sealed class TicTacController(TicTacService tictac) : ManagementApiControllerBase
{
    /// <summary>The options (never the code) and the list of activities.</summary>
    [HttpGet]
    [ProducesResponseType<TicTacOverview>(StatusCodes.Status200OK)]
    public IActionResult GetOverview() => Handle(() => Ok(tictac.Overview()));

    [HttpPut("options")]
    [ProducesResponseType<TicTacOverview>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> SaveOptions([FromBody] SaveTicTacOptionsRequest request, CancellationToken cancellationToken) =>
        HandleAsync(async () => Ok(await tictac.SaveOptionsAsync(request.Enabled, request.ProjectId, cancellationToken)));

    /// <summary>Stores the API code encrypted. It can be replaced or removed, never read.</summary>
    [HttpPut("code")]
    [ProducesResponseType<TicTacOverview>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult SaveCode([FromBody] SaveTicTacCodeRequest request) => Handle(() => Ok(tictac.SaveCode(request.Code)));

    [HttpDelete("code")]
    [ProducesResponseType<TicTacOverview>(StatusCodes.Status200OK)]
    public IActionResult RemoveCode() => Handle(() => Ok(tictac.RemoveCode()));

    /// <summary>Asks Tic-Tac to say hello with the saved code.</summary>
    [HttpPost("test")]
    [ProducesResponseType<TicTacTestResult>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> Test(CancellationToken cancellationToken) =>
        HandleAsync(async () => Ok(await tictac.TestAsync(cancellationToken)));

    /// <summary>The account's active Tic-Tac projects.</summary>
    [HttpGet("projects")]
    [ProducesResponseType<IReadOnlyList<TicTacProjectOption>>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetProjects(CancellationToken cancellationToken) =>
        HandleAsync(async () => Ok(await tictac.ProjectsAsync(cancellationToken)));

    [HttpPost("activities/{id:int}/retry")]
    [ProducesResponseType<TicTacOverview>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult RetryActivity(int id) => Handle(() => Ok(tictac.Retry(id)));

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
