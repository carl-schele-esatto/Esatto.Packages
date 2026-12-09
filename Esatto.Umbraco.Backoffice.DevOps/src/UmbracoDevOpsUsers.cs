using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Security;
using Umbraco.Cms.Core.Services;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The board's view of the backoffice users, over Umbraco's own user service and the signed-in user.</summary>
public sealed class UmbracoDevOpsUsers(IUserService userService, IBackOfficeSecurityAccessor security) : IDevOpsUsers
{
    // Everyone who can still be given work: not disabled. API users (for machine access) are people-less, so they are left out.
    private static readonly UserState[] Assignable = [UserState.Active, UserState.Inactive, UserState.Invited, UserState.LockedOut];

    public Guid? CurrentKey => security.BackOfficeSecurity?.CurrentUser?.Key;

    public IReadOnlyList<DevOpsUser> All() =>
        userService.GetAll(0, int.MaxValue, out _, "username", Direction.Ascending, Assignable, null, null)
            .Where(user => user.Kind == UserKind.Default)
            .Select(user => new DevOpsUser(user.Key, DisplayName(user)))
            .OrderBy(user => user.Name, StringComparer.CurrentCultureIgnoreCase)
            .ToList();

    public IReadOnlyDictionary<Guid, string> Names(IEnumerable<Guid> keys)
    {
        var wanted = keys.Distinct().ToList();
        if (wanted.Count == 0) return new Dictionary<Guid, string>();

        return userService.GetAsync(wanted).GetAwaiter().GetResult()
            .ToDictionary(user => user.Key, DisplayName);
    }

    public bool Exists(Guid key) => userService.GetAsync(key).GetAwaiter().GetResult() is not null;

    private static string DisplayName(IUser user) => string.IsNullOrWhiteSpace(user.Name) ? user.Username : user.Name;
}
