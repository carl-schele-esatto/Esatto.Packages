using Umbraco.Cms.Infrastructure.Scoping;
using Umbraco.Extensions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The notification tables over NPoco. Like <see cref="TicTacStore"/>: every call is one statement (or two that do not depend on each other).</summary>
public sealed class NotificationStore(IScopeProvider scopeProvider) : INotificationStore
{
    public IReadOnlyList<NotificationRuleEntity> Rules() => Run(scope =>
        scope.Database.Fetch<NotificationRuleEntity>(
            scope.SqlContext.Sql().Select<NotificationRuleEntity>().From<NotificationRuleEntity>().OrderBy<NotificationRuleEntity>(rule => rule.Id))
            .Select(RuleAsUtc).ToList());

    public NotificationRuleEntity? Rule(string eventKey) => Run(scope =>
        scope.Database.FirstOrDefault<NotificationRuleEntity>(
            scope.SqlContext.Sql().Select<NotificationRuleEntity>().From<NotificationRuleEntity>().Where<NotificationRuleEntity>(rule => rule.EventKey == eventKey)) is { } found
            ? RuleAsUtc(found)
            : null);

    public void SaveRule(NotificationRuleEntity rule) => Run(scope =>
    {
        if (rule.Id == 0) rule.Id = Convert.ToInt32(scope.Database.Insert(rule));
        else if (scope.Database.Update(rule) == 0) throw new InvalidOperationException($"{nameof(NotificationRuleEntity)} {rule.Id} is not in the database.");
        return 0;
    });

    public IReadOnlyList<NotificationMailEntity> Mails(int limit) => Run(scope =>
        scope.Database.SkipTake<NotificationMailEntity>(
                0, limit,
                scope.SqlContext.Sql().Select<NotificationMailEntity>().From<NotificationMailEntity>()
                    .OrderByDescending<NotificationMailEntity>(row => row.CreatedUtc, row => row.Id))
            .Select(MailAsUtc).ToList());

    public NotificationMailEntity? Mail(int id) => Run(scope =>
        scope.Database.FirstOrDefault<NotificationMailEntity>(
                scope.SqlContext.Sql().Select<NotificationMailEntity>().From<NotificationMailEntity>().Where<NotificationMailEntity>(row => row.Id == id)) is { } found
            ? MailAsUtc(found)
            : null);

    public int Insert(NotificationMailEntity row) => Run(scope => row.Id = Convert.ToInt32(scope.Database.Insert(row)));

    public void Update(NotificationMailEntity row) => Run(scope =>
    {
        // Like the in-memory store the services are tested on: a write to a row that is not there is an error, not a no-op.
        if (scope.Database.Update(row) == 0) throw new InvalidOperationException($"{nameof(NotificationMailEntity)} {row.Id} is not in the database.");
        return 0;
    });

    public bool Claim(int id, string from, string to, DateTime nowUtc) => Run(scope =>
        scope.Database.Execute(
            scope.SqlContext.Sql()
                .Update<NotificationMailEntity>(update => update.Set(row => row.State, to).Set(row => row.ChangedUtc, nowUtc))
                .Where<NotificationMailEntity>(row => row.Id == id && row.State == from)) == 1);

    public IReadOnlyList<int> IdsInState(string state, DateTime? changedBeforeUtc = null) => Run(scope =>
    {
        var sql = scope.SqlContext.Sql().Select<NotificationMailEntity>(row => row.Id).From<NotificationMailEntity>()
            .Where<NotificationMailEntity>(row => row.State == state);
        if (changedBeforeUtc is { } cutoff) sql = sql.Where<NotificationMailEntity>(row => row.ChangedUtc < cutoff);

        return scope.Database.Fetch<NotificationMailEntity>(sql.OrderBy<NotificationMailEntity>(row => row.Id)).Select(row => row.Id).ToList();
    });

    public int DeleteFinishedBefore(DateTime cutoffUtc) => Run(scope =>
        scope.Database.Execute(
            scope.SqlContext.Sql()
                .Delete<NotificationMailEntity>()
                .Where<NotificationMailEntity>(row => (row.State == NotificationStates.Sent || row.State == NotificationStates.Failed) && row.ChangedUtc < cutoffUtc)));

    private T Run<T>(Func<IScope, T> work)
    {
        using var scope = scopeProvider.CreateScope();
        var result = work(scope);
        scope.Complete();
        return result;
    }

    // The columns hold UTC, but the database hands back DateTime with Kind=Unspecified, which JSON would serialise without a "Z".
    private static NotificationMailEntity MailAsUtc(NotificationMailEntity row)
    {
        row.CreatedUtc = DateTime.SpecifyKind(row.CreatedUtc, DateTimeKind.Utc);
        row.ChangedUtc = DateTime.SpecifyKind(row.ChangedUtc, DateTimeKind.Utc);
        return row;
    }

    private static NotificationRuleEntity RuleAsUtc(NotificationRuleEntity row)
    {
        row.UpdatedUtc = DateTime.SpecifyKind(row.UpdatedUtc, DateTimeKind.Utc);
        return row;
    }
}
