using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Options;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Security;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Who counts as Esatto. A client has the DevOps section and nothing more; an Esatto person is also in one Umbraco user group, set here by its
/// alias (<c>Esatto:DevOps:EsattoGroupAlias</c> in configuration). The default is the built-in Administrators group, which is what the Esatto
/// team already is on a client's site; a site that wants a group of its own names it.
/// </summary>
public sealed class EsattoAccessOptions
{
    public const string SectionName = "Esatto:DevOps";

    public string EsattoGroupAlias { get; set; } = "admin";
}

/// <summary>Whether the signed-in backoffice user is Esatto. The same rule as <see cref="EsattoAccessFilter"/>, for services and the "me" endpoint.</summary>
public interface IDevOpsRoles
{
    bool IsEsatto { get; }
}

/// <inheritdoc />
public sealed class DevOpsRoles(IBackOfficeSecurityAccessor accessor, IOptions<EsattoAccessOptions> options) : IDevOpsRoles
{
    public bool IsEsatto => EsattoAccess.IsEsatto(accessor.BackOfficeSecurity?.CurrentUser, options.Value.EsattoGroupAlias);
}

internal static class EsattoAccess
{
    /// <summary>A blank alias matches nobody: a missing setting must not turn into "everybody is Esatto".</summary>
    public static bool IsEsatto(IUser? user, string? alias) =>
        !string.IsNullOrWhiteSpace(alias)
        && user?.Groups.Any(group => string.Equals(group.Alias, alias.Trim(), StringComparison.OrdinalIgnoreCase)) == true;
}

/// <summary>
/// Lets a request through only for a backoffice user in the Esatto group. It sits next to <see cref="DevOpsSectionAccessFilter"/> (which
/// stays: both must pass) on what a client must not touch: the Tic-Tac code, the mail server and the notification rules. The manifest only
/// hides those tabs; this is what stops a client who calls the API directly.
/// </summary>
public sealed class EsattoAccessFilter(IBackOfficeSecurityAccessor accessor, IOptions<EsattoAccessOptions> options) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        if (!EsattoAccess.IsEsatto(accessor.BackOfficeSecurity?.CurrentUser, options.Value.EsattoGroupAlias))
        {
            context.Result = new StatusCodeResult(StatusCodes.Status403Forbidden);
            return;
        }

        await next();
    }
}
