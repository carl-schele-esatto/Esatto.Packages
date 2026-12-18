using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>What every <see cref="IAgentStore"/> promises. Run here against the in-memory store the service tests use.</summary>
public class AgentStoreContractTests
{
    private static readonly DateTime Now = new(2026, 12, 17, 8, 0, 0, DateTimeKind.Utc);

    private static IAgentStore NewStore() => new InMemoryAgentStore();

    private static AgentRunEntity Run(int ticketId, string state = AgentStates.Queued) => new()
    {
        TicketId = ticketId, State = state, Branch = $"automate/ticket-{ticketId}", CreatedUtc = Now, UpdatedUtc = Now,
    };

    [Fact]
    public void Insert_returns_the_new_id_and_sets_it_on_the_run_and_ids_only_go_up()
    {
        var store = NewStore();
        var first = Run(1);
        var second = Run(2);

        var (firstId, secondId) = store.InTransaction(data => (data.Insert(first), data.Insert(second)));

        Assert.Equal(firstId, first.Id);
        Assert.Equal(secondId, second.Id);
        Assert.True(secondId > firstId);
    }

    [Fact]
    public void LatestForTicket_is_the_newest_of_a_tickets_runs_and_null_when_there_is_none()
    {
        var store = NewStore();
        var (older, newer) = store.InTransaction(data => (data.Insert(Run(7, AgentStates.Failed)), data.Insert(Run(7, AgentStates.Working))));
        store.InTransaction(data => data.Insert(Run(8)));

        var latest = store.InTransaction(data => data.LatestForTicket(7));

        Assert.Equal(newer, latest!.Id);
        Assert.NotEqual(older, latest.Id);
        Assert.Null(store.InTransaction(data => data.LatestForTicket(99)));
    }

    [Fact]
    public void Active_holds_runs_that_are_still_going_and_leaves_out_Live_Failed_and_NeedsChanges()
    {
        var store = NewStore();
        string[] states =
        [
            AgentStates.Queued, AgentStates.Working, AgentStates.InReview, AgentStates.OnTest, AgentStates.Held, AgentStates.Deploying,
            AgentStates.Live, AgentStates.Failed, AgentStates.NeedsChanges,
        ];
        store.InTransaction(data =>
        {
            for (var ticket = 0; ticket < states.Length; ticket++) data.Insert(Run(ticket + 1, states[ticket]));
            return 0;
        });

        var active = store.InTransaction(data => data.Active()).Select(run => run.State).ToList();

        Assert.Equal(
            [AgentStates.Queued, AgentStates.Working, AgentStates.InReview, AgentStates.OnTest, AgentStates.Held, AgentStates.Deploying],
            active);
    }

    [Fact]
    public void LatestForTickets_gives_one_row_per_ticket_the_latest_and_nothing_for_no_ids()
    {
        var store = NewStore();
        store.InTransaction(data =>
        {
            data.Insert(Run(1, AgentStates.Failed));
            data.Insert(Run(1, AgentStates.Working));
            data.Insert(Run(2, AgentStates.Live));
            data.Insert(Run(3, AgentStates.Queued));
            return 0;
        });

        var rows = store.InTransaction(data => data.LatestForTickets([1, 2]));

        Assert.Equal([1, 2], rows.Select(run => run.TicketId));
        Assert.Equal(AgentStates.Working, rows.Single(run => run.TicketId == 1).State);
        Assert.Empty(store.InTransaction(data => data.LatestForTickets([])));
    }

    [Fact]
    public void Reads_are_copies_so_a_change_counts_only_after_Update()
    {
        var store = NewStore();
        var id = store.InTransaction(data => data.Insert(Run(1)));

        store.InTransaction(data => data.Run(id)!.State = AgentStates.Failed);
        Assert.Equal(AgentStates.Queued, store.InTransaction(data => data.Run(id)!.State));

        store.InTransaction(data =>
        {
            var run = data.Run(id)!;
            run.State = AgentStates.Working;
            run.Reason = "started";
            data.Update(run);
            return 0;
        });
        var saved = store.InTransaction(data => data.Run(id)!);
        Assert.Equal((AgentStates.Working, "started"), (saved.State, saved.Reason));
    }

    [Fact]
    public void Updating_a_run_that_is_not_there_is_an_error_not_a_no_op()
    {
        var store = NewStore();
        var missing = Run(1);
        missing.Id = 42;

        Assert.Throws<InvalidOperationException>(() => store.InTransaction(data => { data.Update(missing); return 0; }));
    }

    [Fact]
    public void A_transaction_that_throws_changes_nothing()
    {
        var store = NewStore();
        store.InTransaction(data => data.Insert(Run(1)));

        Assert.Throws<InvalidOperationException>(() => store.InTransaction<int>(data =>
        {
            data.Insert(Run(2));
            data.Save(new AgentSettingsEntity { Repository = "esatto/lindahls", UpdatedUtc = Now });
            throw new InvalidOperationException("boom");
        }));

        Assert.Equal([1], store.InTransaction(data => data.LatestForTickets([1, 2])).Select(run => run.TicketId));
        Assert.Null(store.InTransaction(data => data.Settings()));
    }

    [Fact]
    public void Settings_are_one_row_that_is_null_until_saved_and_saving_again_updates_it()
    {
        var store = NewStore();
        Assert.Null(store.InTransaction(data => data.Settings()));

        var settings = new AgentSettingsEntity { Repository = "esatto/lindahls", AppId = 12, InstallationId = 34, UpdatedUtc = Now };
        store.InTransaction(data => { data.Save(settings); return 0; });
        Assert.NotEqual(0, settings.Id);

        var changed = store.InTransaction(data => data.Settings()!);
        changed.MaxParallel = 3;
        store.InTransaction(data => { data.Save(changed); return 0; });

        var read = store.InTransaction(data => data.Settings()!);
        Assert.Equal((settings.Id, "esatto/lindahls", 12L, 34L, 3), (read.Id, read.Repository, read.AppId, read.InstallationId, read.MaxParallel));
    }

    [Fact]
    public void A_new_settings_row_has_the_documented_defaults()
    {
        var settings = new AgentSettingsEntity();

        Assert.Equal(("agent.yml", "test-rebuild.yml", 2, 180), (settings.WriterWorkflow, settings.TestRebuildWorkflow, settings.MaxParallel, settings.RebuildBatchSeconds));
        Assert.Equal("AlwaysAsk", settings.ReviewMode);
    }
}
