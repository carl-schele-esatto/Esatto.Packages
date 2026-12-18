using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>Who is asking, for the client to decide which actions to offer. The server decides again on every call.</summary>
public sealed record AgentMe(bool IsEsatto);

/// <summary>The client's reason a change on Test is not right. It becomes a comment on the ticket, and the next run is told it.</summary>
public sealed record NeedsChangesRequest(string Comment);

/// <summary>
/// The agent's endpoints: <c>/umbraco/management/api/v1/esatto/devops/agent/...</c>. The board's two gates (a backoffice sign-in and the DevOps
/// section) for everything; what only Esatto may do carries <see cref="EsattoAccessFilter"/> as well, and the service checks the role again.
/// A broken rule is answered like everywhere else on the board (<see cref="DevOpsController.ToResult"/>). The private key is taken in by
/// <see cref="SaveSettings"/> and never sent out.
/// </summary>
[ApiController]
[VersionedApiBackOfficeRoute(DevOpsConstants.ApiRoute + "/agent")]
[ApiExplorerSettings(GroupName = DevOpsConstants.ApiGroupName)]
[Authorize(Policy = AuthorizationPolicies.BackOfficeAccess)]
[ServiceFilter<DevOpsSectionAccessFilter>]
public sealed class DevOpsAgentController(AgentService agent, AgentSettingsService settings, IDevOpsRoles roles) : ManagementApiControllerBase
{
    [HttpGet("me")]
    [ProducesResponseType<AgentMe>(StatusCodes.Status200OK)]
    public IActionResult GetMe() => Ok(new AgentMe(roles.IsEsatto));

    /// <summary>The newest run of a ticket; 204 when it never had one.</summary>
    [HttpGet("run/{ticketId:int}")]
    [ProducesResponseType<AgentRunView>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public IActionResult GetRun(int ticketId) => Handle(() => agent.Run(ticketId) is { } run ? Ok(run) : NoContent());

    /// <summary>
    /// The newest run of each of the tickets in one call (<c>?ticketIds=1&amp;ticketIds=2</c>, at most <see cref="AgentService.RunsMax"/>), for a board
    /// that shows every card's state. A ticket without a run is left out. Reads the site's own table only.
    /// </summary>
    [HttpGet("runs")]
    [ProducesResponseType<IReadOnlyList<AgentRunView>>(StatusCodes.Status200OK)]
    public IActionResult GetRuns([FromQuery] int[] ticketIds) => Handle(() => Ok(agent.Runs(ticketIds ?? [])));

    [HttpPost("run/{ticketId:int}/hand")]
    [ServiceFilter<EsattoAccessFilter>]
    [ProducesResponseType<AgentRunView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Hand(int ticketId, CancellationToken cancellationToken) =>
        HandleAsync(async () => Ok(await agent.HandToClaudeAsync(ticketId, cancellationToken)));

    [HttpPost("run/{ticketId:int}/approve")]
    [ProducesResponseType<AgentRunView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult Approve(int ticketId) => Handle(() => Ok(agent.Approve(ticketId)));

    [HttpPost("run/{ticketId:int}/needs-changes")]
    [ProducesResponseType<AgentRunView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult NeedsChanges(int ticketId, [FromBody] NeedsChangesRequest request) =>
        Handle(() => Ok(agent.NeedsChanges(ticketId, request.Comment)));

    [HttpPost("run/{ticketId:int}/allow-test")]
    [ServiceFilter<EsattoAccessFilter>]
    [ProducesResponseType<AgentRunView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult AllowTest(int ticketId) => Handle(() => Ok(agent.AllowTest(ticketId)));

    [HttpPost("run/{ticketId:int}/take-off")]
    [ServiceFilter<EsattoAccessFilter>]
    [ProducesResponseType<AgentRunView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult TakeOff(int ticketId) => Handle(() => Ok(agent.TakeOffTest(ticketId)));

    /// <summary>Whether the loop can do its work: set up, key readable, when GitHub was last read, what was wrong, whether Test is stuck.</summary>
    [HttpGet("status")]
    [ServiceFilter<EsattoAccessFilter>]
    [ProducesResponseType<AgentStatus>(StatusCodes.Status200OK)]
    public IActionResult GetStatus() => Handle(() => Ok(agent.Status()));

    /// <summary>Asks for Test to be rebuilt at the next poll, also when the set is the one that is already there.</summary>
    [HttpPost("test/rebuild")]
    [ServiceFilter<EsattoAccessFilter>]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public IActionResult RebuildTest() => Handle(() =>
    {
        agent.RebuildTestNow();
        return NoContent();
    });

    [HttpGet("settings")]
    [ServiceFilter<EsattoAccessFilter>]
    [ProducesResponseType<AgentSettingsView>(StatusCodes.Status200OK)]
    public IActionResult GetSettings() => Handle(() => Ok(settings.Get()));

    /// <summary>A blank key keeps the saved one. A request that is not valid saves nothing.</summary>
    [HttpPut("settings")]
    [ServiceFilter<EsattoAccessFilter>]
    [ProducesResponseType<AgentSettingsView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult SaveSettings([FromBody] SaveAgentSettingsRequest request) => Handle(() => Ok(settings.Save(request)));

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
