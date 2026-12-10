using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The board's API: <c>/umbraco/management/api/v1/esatto/devops/...</c>, called by <c>Client/src/devops-api.ts</c>.
/// Two gates: a backoffice sign-in, and the DevOps section (<see cref="DevOpsSectionAccessFilter"/>).
/// </summary>
/// <remarks>
/// The services hold the rules. Here a rule that was broken (<see cref="DevOpsException"/>) becomes an answer:
/// 404 for something that no longer exists, 403 for someone else's comment, 400 with the error's name for anything else.
/// </remarks>
[ApiController]
[VersionedApiBackOfficeRoute(DevOpsConstants.ApiRoute)]
[ApiExplorerSettings(GroupName = DevOpsConstants.ApiGroupName)]
[Authorize(Policy = AuthorizationPolicies.BackOfficeAccess)]
[ServiceFilter<DevOpsSectionAccessFilter>]
public sealed class DevOpsController(BoardService board, TicketService tickets, CommentService comments, IDevOpsUsers users)
    : ManagementApiControllerBase
{
    [HttpGet("board")]
    [ProducesResponseType<BoardView>(StatusCodes.Status200OK)]
    public IActionResult GetBoard() => Handle(() => Ok(board.Get()));

    [HttpPut("board/columns")]
    [ProducesResponseType<BoardView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult SaveColumns([FromBody] SaveColumnsRequest request) => Handle(() => Ok(board.SaveColumns(request.Columns)));

    [HttpPost("tickets")]
    [ProducesResponseType<TicketView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public IActionResult CreateTicket([FromBody] CreateTicketRequest request) => Handle(() => Ok(tickets.Create(request.Title)));

    [HttpGet("tickets/{id:int}")]
    [ProducesResponseType<TicketView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult GetTicket(int id) => Handle(() => Ok(tickets.Get(id)));

    [HttpPut("tickets/{id:int}")]
    [ProducesResponseType<TicketView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult UpdateTicket(int id, [FromBody] TicketEdit edit) => Handle(() => Ok(tickets.Update(id, edit)));

    [HttpPost("tickets/{id:int}/move")]
    [ProducesResponseType<MoveResult>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult MoveTicket(int id, [FromBody] MoveTicketRequest request) =>
        Handle(() => Ok(tickets.Move(id, request.ColumnId, request.Index)));

    [HttpDelete("tickets/{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult DeleteTicket(int id) => Handle(() =>
    {
        tickets.Delete(id);
        return NoContent();
    });

    [HttpPost("tickets/{id:int}/comments")]
    [ProducesResponseType<CommentView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult AddComment(int id, [FromBody] CommentRequest request) => Handle(() => Ok(comments.Add(id, request.Text)));

    [HttpPut("comments/{id:int}")]
    [ProducesResponseType<CommentView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult EditComment(int id, [FromBody] CommentRequest request) => Handle(() => Ok(comments.Edit(id, request.Text)));

    [HttpDelete("comments/{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public IActionResult DeleteComment(int id) => Handle(() =>
    {
        comments.Delete(id);
        return NoContent();
    });

    /// <summary>The backoffice users a ticket can be assigned to.</summary>
    [HttpGet("users")]
    [ProducesResponseType<IReadOnlyList<DevOpsUser>>(StatusCodes.Status200OK)]
    public IActionResult GetUsers() => Handle(() => Ok(users.All()));

    /// <summary>The start of every problem's <c>type</c>: a stable URN per error, naming it without being an address to open.</summary>
    public const string ProblemTypePrefix = "urn:esatto:devops:problem:";

    /// <summary>
    /// The one place a broken rule becomes an HTTP answer: a <see cref="ProblemDetails"/> whose <c>error</c> is the error's name and
    /// <c>message</c> a sentence for people. <c>type</c>, <c>title</c> and <c>status</c> are always set on purpose: the backoffice's HTTP
    /// interceptor keeps an error body only when it has all three, and otherwise swaps in a generic problem in which the error name is
    /// gone and every refusal would look the same to the client.
    /// </summary>
    public static IActionResult ToResult(DevOpsException exception)
    {
        var status = exception.Error switch
        {
            DevOpsError.TicketNotFound or DevOpsError.ColumnNotFound or DevOpsError.CommentNotFound or DevOpsError.TicTacActivityNotFound
                or DevOpsError.NotificationEventNotFound or DevOpsError.NotificationMailNotFound => StatusCodes.Status404NotFound,
            DevOpsError.Forbidden => StatusCodes.Status403Forbidden,
            _ => StatusCodes.Status400BadRequest,
        };

        var problem = new ProblemDetails
        {
            Type = ProblemTypePrefix + exception.Error,
            Status = status,
            Title = status switch
            {
                StatusCodes.Status404NotFound => "That no longer exists.",
                StatusCodes.Status403Forbidden => "That is not allowed.",
                _ => "The request is not valid.",
            },
        };
        problem.Extensions["error"] = exception.Error.ToString();
        problem.Extensions["message"] = exception.Message;

        return status switch
        {
            StatusCodes.Status404NotFound => new NotFoundObjectResult(problem),
            StatusCodes.Status403Forbidden => new ObjectResult(problem) { StatusCode = status },
            _ => new BadRequestObjectResult(problem),
        };
    }

    private static IActionResult Handle(Func<IActionResult> action)
    {
        try
        {
            return action();
        }
        catch (DevOpsException exception)
        {
            return ToResult(exception);
        }
    }
}
