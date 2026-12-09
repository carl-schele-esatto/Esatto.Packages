using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Umbraco.Cms.Core.Security;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Lets a request through only for a signed-in backoffice user whose groups include the DevOps section. The manifest
/// condition only hides the section in the UI; this is what stops someone who calls the API directly.
/// </summary>
public sealed class DevOpsSectionAccessFilter(IBackOfficeSecurityAccessor accessor) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var sections = accessor.BackOfficeSecurity?.CurrentUser?.AllowedSections;
        if (sections is null || !sections.Contains(DevOpsConstants.SectionAlias, StringComparer.OrdinalIgnoreCase))
        {
            context.Result = new StatusCodeResult(StatusCodes.Status403Forbidden);
            return;
        }

        await next();
    }
}
