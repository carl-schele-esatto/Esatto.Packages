using NPoco;
using Umbraco.Cms.Infrastructure.Persistence;
using Umbraco.Cms.Infrastructure.Scoping;
using Umbraco.Extensions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The agent part's two tables, read and written in one transaction at a time.</summary>
public interface IAgentStore
{
    /// <summary>Runs <paramref name="work"/> in one transaction: it commits only if the work returns, and any exception rolls everything back.</summary>
    T InTransaction<T>(Func<IAgentData, T> work);
}

/// <summary>Reads return fresh objects; nothing is saved until <c>Insert</c>/<c>Update</c>/<c>Save</c> is called.</summary>
public interface IAgentData
{
    AgentRunEntity? Run(int id);

    /// <summary>The newest run of a ticket (the highest id), or null.</summary>
    AgentRunEntity? LatestForTicket(int ticketId);

    /// <summary>Every run in a state of <see cref="AgentStates.Active"/>, oldest first.</summary>
    IReadOnlyList<AgentRunEntity> Active();

    /// <summary>The newest run of each of the given tickets, one per ticket, by ticket id. Tickets without a run are left out.</summary>
    IReadOnlyList<AgentRunEntity> LatestForTickets(IEnumerable<int> ticketIds);

    /// <summary>Returns the new id and also sets it on <paramref name="run"/>.</summary>
    int Insert(AgentRunEntity run);

    /// <summary>A run that is not there is an error, not a no-op, so a service bug shows up instead of being quietly "saved".</summary>
    void Update(AgentRunEntity run);

    /// <summary>The one settings row, or null while nothing has been saved.</summary>
    AgentSettingsEntity? Settings();

    /// <summary>Inserts the row when <c>Id</c> is 0 (and sets it), otherwise updates it.</summary>
    void Save(AgentSettingsEntity settings);
}

/// <summary>
/// The tables through NPoco inside an Umbraco scope. One scope per <see cref="InTransaction{T}"/>: it is completed (committed) only when
/// the work returns, so an exception anywhere rolls the whole operation back.
/// </summary>
public sealed class AgentStore(IScopeProvider scopeProvider) : IAgentStore
{
    public T InTransaction<T>(Func<IAgentData, T> work)
    {
        using var scope = scopeProvider.CreateScope();
        var result = work(new Data(scope));
        scope.Complete();
        return result;
    }

    private sealed class Data(IScope scope) : IAgentData
    {
        private IUmbracoDatabase Db => scope.Database;

        public AgentRunEntity? Run(int id) =>
            Db.FirstOrDefault<AgentRunEntity>(RunSelect().Where<AgentRunEntity>(run => run.Id == id)) is { } found ? AsUtc(found) : null;

        public AgentRunEntity? LatestForTicket(int ticketId) =>
            Db.FirstOrDefault<AgentRunEntity>(
                RunSelect().Where<AgentRunEntity>(run => run.TicketId == ticketId).OrderByDescending<AgentRunEntity>(run => run.Id)) is { } found
                ? AsUtc(found)
                : null;

        public IReadOnlyList<AgentRunEntity> Active() =>
            Db.Fetch<AgentRunEntity>(
                    RunSelect().WhereIn<AgentRunEntity>(run => run.State, AgentStates.Active).OrderBy<AgentRunEntity>(run => run.Id))
                .Select(AsUtc).ToList();

        public IReadOnlyList<AgentRunEntity> LatestForTickets(IEnumerable<int> ticketIds)
        {
            var ids = ticketIds.Distinct().ToList();
            if (ids.Count == 0) return [];

            return Db.Fetch<AgentRunEntity>(RunSelect().WhereIn<AgentRunEntity>(run => run.TicketId, ids))
                .GroupBy(run => run.TicketId)
                .Select(group => AsUtc(group.OrderByDescending(run => run.Id).First()))
                .OrderBy(run => run.TicketId)
                .ToList();
        }

        public int Insert(AgentRunEntity run) => run.Id = Convert.ToInt32(Db.Insert(run));

        public void Update(AgentRunEntity run)
        {
            if (Db.Update(run) == 0)
                throw new InvalidOperationException($"{nameof(AgentRunEntity)} {run.Id} is not in the database.");
        }

        public AgentSettingsEntity? Settings() =>
            Db.FirstOrDefault<AgentSettingsEntity>(
                scope.SqlContext.Sql().Select<AgentSettingsEntity>().From<AgentSettingsEntity>().OrderBy<AgentSettingsEntity>(settings => settings.Id)) is { } found
                ? AsUtc(found)
                : null;

        public void Save(AgentSettingsEntity settings)
        {
            if (settings.Id == 0) settings.Id = Convert.ToInt32(Db.Insert(settings));
            else if (Db.Update(settings) == 0)
                throw new InvalidOperationException($"{nameof(AgentSettingsEntity)} {settings.Id} is not in the database.");
        }

        private Sql<ISqlContext> RunSelect() => scope.SqlContext.Sql().Select<AgentRunEntity>().From<AgentRunEntity>();

        // The columns hold UTC, but the database hands back DateTime with Kind=Unspecified, which JSON would serialise without a "Z".
        private static AgentRunEntity AsUtc(AgentRunEntity run)
        {
            run.CreatedUtc = DateTime.SpecifyKind(run.CreatedUtc, DateTimeKind.Utc);
            run.UpdatedUtc = DateTime.SpecifyKind(run.UpdatedUtc, DateTimeKind.Utc);
            run.ClientOkUtc = Utc(run.ClientOkUtc);
            run.EsattoAllowedTestUtc = Utc(run.EsattoAllowedTestUtc);
            run.JoinedTestUtc = Utc(run.JoinedTestUtc);
            run.FinishedUtc = Utc(run.FinishedUtc);
            return run;
        }

        private static AgentSettingsEntity AsUtc(AgentSettingsEntity settings)
        {
            settings.UpdatedUtc = DateTime.SpecifyKind(settings.UpdatedUtc, DateTimeKind.Utc);
            return settings;
        }

        private static DateTime? Utc(DateTime? value) => value is { } time ? DateTime.SpecifyKind(time, DateTimeKind.Utc) : null;
    }
}
