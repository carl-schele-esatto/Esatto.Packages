using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The brief a workflow run fetches: <c>GET /esatto-devops/agent/brief?run=&lt;id&gt;</c> with <c>Authorization: Bearer &lt;run token&gt;</c>.
/// It is deliberately <em>not</em> a Management API route (no back-office sign-in applies; the run token is the only gate) and not in the
/// OpenAPI document. Read-only, and every answer says not to cache it: a brief can hold a client's text and pictures.
/// </summary>
[Route("esatto-devops/agent/brief")]
[AllowAnonymous]
[ApiExplorerSettings(IgnoreApi = true)]
public sealed class AgentBriefController(AgentBrief brief) : ControllerBase
{
    private const string Scheme = "Bearer ";

    [HttpGet]
    public IActionResult Get([FromQuery] int run)
    {
        Response.Headers.CacheControl = "no-store";

        var header = Request.Headers.Authorization.ToString();
        if (!header.StartsWith(Scheme, StringComparison.OrdinalIgnoreCase) || header[Scheme.Length..].Trim() is not { Length: > 0 } token)
        {
            Response.Headers.WWWAuthenticate = "Bearer";
            return StatusCode(StatusCodes.Status401Unauthorized);
        }

        var result = brief.Build(run, token);
        return result.Outcome switch
        {
            BriefOutcome.Ok => Ok(result.Brief),
            BriefOutcome.Gone => StatusCode(StatusCodes.Status410Gone),
            BriefOutcome.NotFound => StatusCode(StatusCodes.Status404NotFound),
            _ => StatusCode(StatusCodes.Status403Forbidden),
        };
    }
}
