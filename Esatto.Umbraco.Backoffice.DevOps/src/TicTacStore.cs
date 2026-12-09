using Umbraco.Cms.Infrastructure.Scoping;
using Umbraco.Extensions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The TicTac tables. Unlike <see cref="IDevOpsStore"/> there is no transaction around several steps: every call is one statement (or two
/// that do not depend on each other), and <see cref="Claim"/> is the one place where "only if it is still in that state" matters.
/// </summary>
public interface ITicTacStore
{
    /// <summary>The one settings row, or null while nothing has been saved.</summary>
    TicTacSettingsEntity? Settings();

    /// <summary>Inserts the row when <c>Id</c> is 0 (and sets it), otherwise updates it.</summary>
    void SaveSettings(TicTacSettingsEntity settings);

    /// <summary>The newest rows first, at most <paramref name="limit"/>.</summary>
    IReadOnlyList<TicTacActivityEntity> Activities(int limit);

    TicTacActivityEntity? Activity(int id);

    /// <summary>Returns the new id and also sets it on <paramref name="row"/>.</summary>
    int Insert(TicTacActivityEntity row);

    void Update(TicTacActivityEntity row);

    /// <summary>
    /// Moves the row from <paramref name="from"/> to <paramref name="to"/> (and sets its changed time) in one statement; false when it was
    /// not in <paramref name="from"/>, i.e. someone else changed it first. Nothing else about the row is touched.
    /// </summary>
    bool Claim(int id, string from, string to, DateTime nowUtc);

    /// <summary>The ids of the rows in a state, oldest first; with <paramref name="changedBeforeUtc"/> only those not changed since then.</summary>
    IReadOnlyList<int> IdsInState(string state, DateTime? changedBeforeUtc = null);
}

public sealed class TicTacStore(IScopeProvider scopeProvider) : ITicTacStore
{
    public TicTacSettingsEntity? Settings() => Run(scope =>
        scope.Database.FirstOrDefault<TicTacSettingsEntity>(
            scope.SqlContext.Sql().Select<TicTacSettingsEntity>().From<TicTacSettingsEntity>().OrderBy<TicTacSettingsEntity>(settings => settings.Id)));

    public void SaveSettings(TicTacSettingsEntity settings) => Run(scope =>
    {
        if (settings.Id == 0) settings.Id = Convert.ToInt32(scope.Database.Insert(settings));
        else if (scope.Database.Update(settings) == 0) throw new InvalidOperationException($"{nameof(TicTacSettingsEntity)} {settings.Id} is not in the database.");
        return 0;
    });

    public IReadOnlyList<TicTacActivityEntity> Activities(int limit) => Run(scope =>
        scope.Database.SkipTake<TicTacActivityEntity>(
                0, limit,
                scope.SqlContext.Sql().Select<TicTacActivityEntity>().From<TicTacActivityEntity>()
                    .OrderByDescending<TicTacActivityEntity>(row => row.CreatedUtc, row => row.Id))
            .Select(AsUtc).ToList());

    public TicTacActivityEntity? Activity(int id) => Run(scope =>
        scope.Database.FirstOrDefault<TicTacActivityEntity>(
                scope.SqlContext.Sql().Select<TicTacActivityEntity>().From<TicTacActivityEntity>().Where<TicTacActivityEntity>(row => row.Id == id)) is { } found
            ? AsUtc(found)
            : null);

    public int Insert(TicTacActivityEntity row) => Run(scope => row.Id = Convert.ToInt32(scope.Database.Insert(row)));

    public void Update(TicTacActivityEntity row) => Run(scope =>
    {
        // Like the in-memory store the services are tested on: a write to a row that is not there is an error, not a no-op.
        if (scope.Database.Update(row) == 0) throw new InvalidOperationException($"{nameof(TicTacActivityEntity)} {row.Id} is not in the database.");
        return 0;
    });

    public bool Claim(int id, string from, string to, DateTime nowUtc) => Run(scope =>
        scope.Database.Execute(
            scope.SqlContext.Sql()
                .Update<TicTacActivityEntity>(update => update.Set(row => row.State, to).Set(row => row.ChangedUtc, nowUtc))
                .Where<TicTacActivityEntity>(row => row.Id == id && row.State == from)) == 1);

    public IReadOnlyList<int> IdsInState(string state, DateTime? changedBeforeUtc = null) => Run(scope =>
    {
        var sql = scope.SqlContext.Sql().Select<TicTacActivityEntity>(row => row.Id).From<TicTacActivityEntity>()
            .Where<TicTacActivityEntity>(row => row.State == state);
        if (changedBeforeUtc is { } cutoff) sql = sql.Where<TicTacActivityEntity>(row => row.ChangedUtc < cutoff);

        return scope.Database.Fetch<TicTacActivityEntity>(sql.OrderBy<TicTacActivityEntity>(row => row.Id)).Select(row => row.Id).ToList();
    });

    private T Run<T>(Func<IScope, T> work)
    {
        using var scope = scopeProvider.CreateScope();
        var result = work(scope);
        scope.Complete();
        return result;
    }

    // The columns hold UTC, but the database hands back DateTime with Kind=Unspecified, which JSON would serialise without a "Z".
    private static TicTacActivityEntity AsUtc(TicTacActivityEntity row)
    {
        row.CreatedUtc = DateTime.SpecifyKind(row.CreatedUtc, DateTimeKind.Utc);
        row.ChangedUtc = DateTime.SpecifyKind(row.ChangedUtc, DateTimeKind.Utc);
        return row;
    }
}
