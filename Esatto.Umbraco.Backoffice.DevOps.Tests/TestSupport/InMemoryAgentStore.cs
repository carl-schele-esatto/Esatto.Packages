namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The store the agent service tests run on. It keeps the promises the real one makes: ids only go up, a transaction that throws changes
/// nothing, and what you read is a copy, so a change counts only once you <c>Update</c> it. Stricter than the database in one way:
/// updating a run that is not there throws, to surface service bugs.
/// </summary>
public sealed class InMemoryAgentStore : IAgentStore
{
    private List<AgentRunEntity> _runs = [];
    private AgentSettingsEntity? _settings;
    private int _lastRunId;
    private int _lastSettingsId;

    public T InTransaction<T>(Func<IAgentData, T> work)
    {
        var runs = _runs.Select(Copy).ToList();
        var settings = _settings is null ? null : Copy(_settings);
        var (lastRunId, lastSettingsId) = (_lastRunId, _lastSettingsId);

        try
        {
            return work(new Data(this));
        }
        catch
        {
            (_runs, _settings) = (runs, settings);
            (_lastRunId, _lastSettingsId) = (lastRunId, lastSettingsId);
            throw;
        }
    }

    private sealed class Data(InMemoryAgentStore store) : IAgentData
    {
        public AgentRunEntity? Run(int id) => store._runs.Where(run => run.Id == id).Select(Copy).SingleOrDefault();

        public AgentRunEntity? LatestForTicket(int ticketId) =>
            store._runs.Where(run => run.TicketId == ticketId).OrderByDescending(run => run.Id).Select(Copy).FirstOrDefault();

        public IReadOnlyList<AgentRunEntity> Active() =>
            store._runs.Where(run => AgentStates.Active.Contains(run.State)).OrderBy(run => run.Id).Select(Copy).ToList();

        public IReadOnlyList<AgentRunEntity> LatestForTickets(IEnumerable<int> ticketIds)
        {
            var wanted = ticketIds.ToHashSet();
            return store._runs.Where(run => wanted.Contains(run.TicketId))
                .GroupBy(run => run.TicketId)
                .Select(group => Copy(group.OrderByDescending(run => run.Id).First()))
                .OrderBy(run => run.TicketId)
                .ToList();
        }

        public int Insert(AgentRunEntity run)
        {
            run.Id = ++store._lastRunId;
            store._runs.Add(Copy(run));
            return run.Id;
        }

        public void Update(AgentRunEntity run)
        {
            var index = store._runs.FindIndex(existing => existing.Id == run.Id);
            if (index < 0) throw new InvalidOperationException($"{nameof(AgentRunEntity)} {run.Id} is not in the store.");
            store._runs[index] = Copy(run);
        }

        public AgentSettingsEntity? Settings() => store._settings is null ? null : Copy(store._settings);

        public void Save(AgentSettingsEntity settings)
        {
            if (settings.Id == 0) settings.Id = ++store._lastSettingsId;
            else if (store._settings is null || store._settings.Id != settings.Id)
                throw new InvalidOperationException($"{nameof(AgentSettingsEntity)} {settings.Id} is not in the store.");
            store._settings = Copy(settings);
        }
    }

    private static AgentRunEntity Copy(AgentRunEntity run) => new()
    {
        Id = run.Id, TicketId = run.TicketId, State = run.State, Reason = run.Reason, Branch = run.Branch, PrNumber = run.PrNumber,
        HeadSha = run.HeadSha, WriterWorkflowRunId = run.WriterWorkflowRunId, ClientOkUtc = run.ClientOkUtc,
        ClientOkHeadSha = run.ClientOkHeadSha, ClientOkByKey = run.ClientOkByKey, EsattoAllowedTestUtc = run.EsattoAllowedTestUtc,
        JoinedTestUtc = run.JoinedTestUtc, MergeSha = run.MergeSha, CostWriterUsd = run.CostWriterUsd, CostReviewerUsd = run.CostReviewerUsd,
        Round = run.Round, CreatedUtc = run.CreatedUtc, UpdatedUtc = run.UpdatedUtc, FinishedUtc = run.FinishedUtc,
    };

    private static AgentSettingsEntity Copy(AgentSettingsEntity settings) => new()
    {
        Id = settings.Id, Repository = settings.Repository, AppId = settings.AppId, InstallationId = settings.InstallationId,
        PrivateKey = settings.PrivateKey, WriterWorkflow = settings.WriterWorkflow, TestRebuildWorkflow = settings.TestRebuildWorkflow,
        TestUrl = settings.TestUrl, SiteUrl = settings.SiteUrl, ReviewMode = settings.ReviewMode, MaxParallel = settings.MaxParallel, MaxMinutes = settings.MaxMinutes,
        MaxUsd = settings.MaxUsd, RebuildBatchSeconds = settings.RebuildBatchSeconds, SmokePagesJson = settings.SmokePagesJson,
        UpdatedUtc = settings.UpdatedUtc,
    };
}
