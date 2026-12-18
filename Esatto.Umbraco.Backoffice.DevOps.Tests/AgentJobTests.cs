using Microsoft.Extensions.Logging;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The background job that moves the agent's runs along: what it asks GitHub, in what order, and that it never takes the site down.</summary>
public class AgentJobTests : AgentServiceTestBase
{
    private readonly CapturingLogger<AgentJob> _jobLog = new();

    private AgentJob NewJob(AgentService? service = null, IAgentStore? store = null) => new(service ?? Service, store ?? Agents, _jobLog);

    private int QueuedWaiting()
    {
        var ticket = Ticket();
        Agents.InTransaction(data => data.Insert(new AgentRunEntity
        {
            TicketId = ticket, State = AgentStates.Queued, Reason = AgentReasons.WaitingForAgent, Branch = AgentConstants.BranchOf(ticket),
            CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime,
        }));
        return ticket;
    }

    private sealed class ThrowingStore : IAgentStore
    {
        public T InTransaction<T>(Func<IAgentData, T> work) => throw new InvalidOperationException("The database is gone.");
    }

    [Fact]
    public void The_job_runs_every_thirty_seconds()
    {
        Assert.Equal(TimeSpan.FromSeconds(30), NewJob().Period);
        Assert.Equal(AgentConstants.JobPeriod, NewJob().Period);
    }

    [Fact]
    public async Task Without_an_active_run_GitHub_is_not_asked_anything()
    {
        Run(AgentStates.Live);
        Run(AgentStates.Failed);

        await NewJob().RunJobAsync(CancellationToken.None);

        Assert.Empty(Github.Calls);
        Assert.Empty(_jobLog.Entries);
    }

    [Fact]
    public async Task Without_agent_settings_nothing_happens_and_nothing_is_logged_as_wrong()
    {
        QueuedWaiting();
        var bare = new AgentService(Agents, Board, Github, new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new Microsoft.AspNetCore.DataProtection.EphemeralDataProtectionProvider()), Time),
            Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log);

        await NewJob(bare).RunJobAsync(CancellationToken.None);

        Assert.Empty(Github.Calls);
        Assert.DoesNotContain(_jobLog.Entries, entry => entry.Level >= LogLevel.Warning);
    }

    [Fact]
    public async Task One_tick_starts_the_queue_follows_the_runs_merges_what_is_approved_and_asks_for_Test()
    {
        var queued = QueuedWaiting();

        var (failedTicket, failedRun) = Run(AgentStates.Working, pr: 5);
        Workflow(failedRun, "completed", "failure"); // reading it moves it to Failed

        var (approvedTicket, approvedRun) = OnTestRun(pr: 6);

        var (joinedTicket, _) = Run(AgentStates.InReview, pr: 7, also: run => run.JoinedTestUtc = Now.AddSeconds(-600));

        await NewJob().RunJobAsync(CancellationToken.None);

        Assert.Contains(Github.Dispatched, call => call.Workflow == "agent.yml"); // the queue
        Assert.Equal(AgentStates.Failed, Agents.InTransaction(data => data.LatestForTicket(failedTicket))!.State); // the poll
        Assert.Contains(Github.Merges, merge => merge.Pr == 6); // the merge
        Assert.Equal(AgentStates.Deploying, Row(approvedRun).State);
        var rebuild = Assert.Single(Github.Dispatched, call => call.Workflow == "test-rebuild.yml"); // Test
        Assert.Contains($"automate/ticket-{joinedTicket}", rebuild.Inputs["branches"]);
        Assert.NotEqual(0, queued);
        Assert.NotEqual(0, approvedTicket);
        Assert.DoesNotContain(_jobLog.Entries, entry => entry.Level >= LogLevel.Warning);
    }

    [Fact]
    public async Task A_step_that_breaks_is_logged_and_the_others_still_run()
    {
        QueuedWaiting();
        var flaky = new FlakyAgentStore(Agents) { FailWhen = () => true }; // every write fails: the queue cannot claim anything
        var service = new AgentService(flaky, Board, Github, Settings, Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log);
        var (_, workingRun) = Run(AgentStates.Working, pr: 9);
        Workflow(workingRun, "in_progress", null);

        await NewJob(service, flaky).RunJobAsync(CancellationToken.None);

        Assert.Contains(_jobLog.Entries, entry => entry.Level == LogLevel.Error); // the queue step
        Assert.Contains(Github.Calls, call => call.StartsWith("PullRequest ")); // the poll step still ran
    }

    [Fact]
    public async Task A_store_that_is_gone_is_logged_never_thrown()
    {
        var exception = await Record.ExceptionAsync(() => NewJob(store: new ThrowingStore()).RunJobAsync(CancellationToken.None));

        Assert.Null(exception);
        Assert.Contains(_jobLog.Entries, entry => entry.Level == LogLevel.Error);
        Assert.Empty(Github.Calls);
    }

    [Fact]
    public async Task Shutting_down_is_not_swallowed()
    {
        QueuedWaiting();
        using var cancelled = new CancellationTokenSource();
        await cancelled.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => NewJob().RunJobAsync(cancelled.Token));
        Assert.DoesNotContain(_jobLog.Entries, entry => entry.Level >= LogLevel.Error);
    }
}
