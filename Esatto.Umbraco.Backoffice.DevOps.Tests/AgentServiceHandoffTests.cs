using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class AgentServiceHandoffTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Me = Guid.NewGuid();

    private readonly InMemoryAgentStore _agents = new();
    private readonly InMemoryDevOpsStore _board = new();
    private readonly FakeGitHubClient _github = new();
    private readonly FakeTimeProvider _time = new(Now);
    private readonly FakeRoles _roles = new();
    private readonly FakeUsers _users = new();
    private readonly RecordingEvents _events = new();
    private readonly RunToken _tokens;
    private readonly AgentSettingsService _settings;
    private readonly FlakyAgentStore _flaky;
    private readonly AgentService _service;
    private int _column;

    public AgentServiceHandoffTests()
    {
        _tokens = new RunToken(new EphemeralDataProtectionProvider(), _time);
        _settings = new AgentSettingsService(_agents, new AgentKeyVault(new EphemeralDataProtectionProvider()), _time);
        _flaky = new FlakyAgentStore(_agents);
        _service = new AgentService(_flaky, _board, _github, _settings, _tokens, _roles, _users, new CommentService(_board, _users, _time), [_events], _time, NullLogger<AgentService>.Instance);
        Configure();
    }

    private void Configure(int maxParallel = 2, string writerWorkflow = "agent.yml", int maxMinutes = 30, double maxUsd = 5) =>
        _settings.Save(new SaveAgentSettingsRequest(
            "esatto-ab/lindahls", 12345, 67890, TestKeys.Pkcs1Pem, writerWorkflow, "test-rebuild.yml", "https://lindahls-test.example.com",
            "https://lindahls.example.com", "AlwaysAsk", maxParallel, maxMinutes, maxUsd, 180, "/"));

    private int Ticket(string title = "Byt bild") => _board.InTransaction(data =>
    {
        if (_column == 0) _column = data.Insert(new DevOpsColumnEntity { Name = "New", Position = 0 });
        return data.Insert(new DevOpsTicketEntity { ColumnId = _column, Title = title, CreatedByKey = Me, CreatedUtc = Now.UtcDateTime, UpdatedUtc = Now.UtcDateTime });
    });

    private int Seed(int ticketId, string state, string? reason = null, Action<AgentRunEntity>? also = null) => _agents.InTransaction(data =>
    {
        var run = new AgentRunEntity
        {
            TicketId = ticketId, State = state, Reason = reason, Branch = $"automate/ticket-{ticketId}", CreatedUtc = Now.UtcDateTime, UpdatedUtc = Now.UtcDateTime,
        };
        also?.Invoke(run);
        return data.Insert(run);
    });

    private void Change(int runId, Action<AgentRunEntity> change) => _agents.InTransaction(data =>
    {
        var run = data.Run(runId)!;
        change(run);
        data.Update(run);
        return 0;
    });

    // A thread of its own for each caller, so that they overlap for real even when the thread pool is busy with other tests.
    private static Task<T> OnItsOwnThread<T>(Func<Task<T>> work) =>
        Task.Factory.StartNew(work, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default).Unwrap();

    private AgentRunEntity Row(int runId) => _agents.InTransaction(data => data.Run(runId))!;

    private int RowCount() => _agents.InTransaction(data => Enumerable.Range(1, 50).Count(id => data.Run(id) is not null));

    // ---------- who may, and what must exist

    [Fact]
    public async Task Someone_who_is_not_Esatto_is_refused_and_nothing_is_stored_or_sent()
    {
        var ticket = Ticket();
        _roles.IsEsatto = false;

        var exception = await Assert.ThrowsAsync<DevOpsException>(() => _service.HandToClaudeAsync(ticket, default));

        Assert.Equal(DevOpsError.Forbidden, exception.Error);
        Assert.Equal(0, RowCount());
        Assert.Empty(_github.Calls);
    }

    [Fact]
    public async Task Before_the_agent_is_set_up_handing_over_is_refused_with_its_own_error()
    {
        var service = new AgentService(
            new InMemoryAgentStore(), _board, _github, new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new EphemeralDataProtectionProvider()), _time),
            _tokens, _roles, _users, new CommentService(_board, _users, _time), [_events], _time, NullLogger<AgentService>.Instance);

        var exception = await Assert.ThrowsAsync<DevOpsException>(() => service.HandToClaudeAsync(Ticket(), default));

        Assert.Equal(DevOpsError.AgentNotConfigured, exception.Error);
        Assert.Empty(_github.Calls);
    }

    [Fact]
    public async Task A_ticket_that_does_not_exist_is_refused()
    {
        var exception = await Assert.ThrowsAsync<DevOpsException>(() => _service.HandToClaudeAsync(999, default));

        Assert.Equal(DevOpsError.TicketNotFound, exception.Error);
        Assert.Equal(0, RowCount());
        Assert.Empty(_github.Dispatched);
    }

    // ---------- the dispatch

    [Fact]
    public async Task Handing_a_ticket_over_starts_a_run_and_dispatches_it_with_the_inputs_of_the_contract()
    {
        var ticket = Ticket();

        var view = await _service.HandToClaudeAsync(ticket, default);

        var (workflow, inputs) = Assert.Single(_github.Dispatched);
        Assert.Equal("agent.yml", workflow);
        Assert.Equal(
            ["max_minutes", "max_usd", "reviewer_token", "run_id", "site_url", "ticket_id", "token"],
            inputs.Keys.Order(StringComparer.Ordinal).ToArray());
        Assert.Equal(view.RunId.ToString(), inputs["run_id"]);
        Assert.Equal(ticket.ToString(), inputs["ticket_id"]);
        Assert.Equal("https://lindahls.example.com", inputs["site_url"]);
        Assert.Equal("30", inputs["max_minutes"]);
        Assert.Equal("5", inputs["max_usd"]);
        Assert.Equal(new RunTokenClaims(view.RunId, RunToken.Writer), _tokens.Validate(inputs["token"]));
        Assert.Equal(new RunTokenClaims(view.RunId, RunToken.Reviewer), _tokens.Validate(inputs["reviewer_token"]));

        Assert.Equal((AgentStates.Working, null, ticket), (view.State, view.Reason, view.TicketId));
        var row = Row(view.RunId);
        Assert.Equal((ticket, AgentStates.Working, $"automate/ticket-{ticket}", Now.UtcDateTime, Now.UtcDateTime), (row.TicketId, row.State, row.Branch, row.CreatedUtc, row.UpdatedUtc));
        Assert.Null(row.Reason);
        Assert.False(view.ClientOk);
        Assert.Empty(_events.Events);
    }

    [Fact]
    public async Task The_caps_from_the_settings_go_with_the_dispatch_as_plain_numbers()
    {
        Configure(maxMinutes: 45, maxUsd: 7.5);

        await _service.HandToClaudeAsync(Ticket(), default);

        var inputs = Assert.Single(_github.Dispatched).Inputs;
        Assert.Equal("45", inputs["max_minutes"]);
        Assert.Equal("7.5", inputs["max_usd"]);
    }

    [Fact]
    public async Task The_workflow_named_in_the_settings_is_the_one_that_is_dispatched()
    {
        Configure(writerWorkflow: "claude-writer.yml");

        await _service.HandToClaudeAsync(Ticket(), default);

        Assert.Equal("claude-writer.yml", Assert.Single(_github.Dispatched).Workflow);
    }

    [Fact]
    public async Task The_tokens_are_for_this_run_only_and_stop_working_after_the_time_the_run_may_take()
    {
        var first = await _service.HandToClaudeAsync(Ticket(), default);
        var second = await _service.HandToClaudeAsync(Ticket("Annat"), default);
        var inputs = _github.Dispatched[0].Inputs;

        Assert.Equal(first.RunId, _tokens.Validate(inputs["token"])!.RunId);
        Assert.NotEqual(second.RunId, _tokens.Validate(inputs["token"])!.RunId);

        // The time cap is 30 minutes; the token must outlive a run that uses it all (write, review and two fix rounds), but not by days.
        _time.Advance(TimeSpan.FromMinutes(2 * 60));
        Assert.NotNull(_tokens.Validate(inputs["token"]));
        _time.Advance(TimeSpan.FromHours(10));
        Assert.Null(_tokens.Validate(inputs["token"]));
    }

    // ---------- one run per ticket

    [Theory]
    [InlineData(AgentStates.Queued)]
    [InlineData(AgentStates.Working)]
    [InlineData(AgentStates.InReview)]
    [InlineData(AgentStates.OnTest)]
    [InlineData(AgentStates.Deploying)]
    public async Task A_ticket_that_already_has_a_run_going_gets_that_run_back_and_nothing_is_started(string state)
    {
        var ticket = Ticket();
        var existing = Seed(ticket, state, reason: "keep me");

        var view = await _service.HandToClaudeAsync(ticket, default);

        Assert.Equal((existing, state, "keep me"), (view.RunId, view.State, view.Reason));
        Assert.Equal(1, RowCount());
        Assert.Empty(_github.Calls);
    }

    [Theory]
    [InlineData(AgentStates.Live)]
    [InlineData(AgentStates.Failed)]
    [InlineData(AgentStates.NeedsChanges)]
    public async Task A_ticket_whose_last_run_has_ended_gets_a_new_run_and_the_old_one_is_left_alone(string state)
    {
        var ticket = Ticket();
        var old = Seed(ticket, state);

        var view = await _service.HandToClaudeAsync(ticket, default);

        Assert.NotEqual(old, view.RunId);
        Assert.Equal(AgentStates.Working, view.State);
        Assert.Equal(state, Row(old).State);
        Assert.Single(_github.Dispatched);
    }

    [Fact]
    public async Task Several_calls_at_once_for_one_ticket_make_one_run_even_when_they_read_before_any_of_them_writes()
    {
        var ticket = Ticket();
        _flaky.OnActiveRead = () => Thread.Sleep(150); // every caller has looked for a run by now, and none has made one

        var views = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => OnItsOwnThread(() => _service.HandToClaudeAsync(ticket, default))));

        Assert.Single(views.Select(view => view.RunId).Distinct());
        Assert.Equal(1, RowCount());
        Assert.Single(_github.Dispatched);
    }

    [Fact]
    public async Task Several_calls_at_once_for_one_ticket_make_one_dispatch_when_they_arrive_while_the_first_is_dispatching()
    {
        var ticket = Ticket();
        _github.Failure = operation =>
        {
            if (operation == "Dispatch") Thread.Sleep(150); // long enough for the others to arrive while the first is still dispatching
            return null;
        };

        var views = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => OnItsOwnThread(() => _service.HandToClaudeAsync(ticket, default))));

        Assert.Single(views.Select(view => view.RunId).Distinct());
        Assert.Equal(1, RowCount());
        Assert.Single(_github.Dispatched);
    }

    // ---------- the cap and the queue

    [Fact]
    public async Task At_the_cap_a_new_run_waits_with_a_reason_and_is_not_dispatched()
    {
        await _service.HandToClaudeAsync(Ticket("a"), default);
        await _service.HandToClaudeAsync(Ticket("b"), default);

        var third = await _service.HandToClaudeAsync(Ticket("c"), default);

        Assert.Equal((AgentStates.Queued, "waiting for a free agent"), (third.State, third.Reason));
        Assert.Equal(2, _github.Dispatched.Count);
    }

    [Fact]
    public async Task When_a_slot_frees_the_oldest_waiting_run_is_dispatched_first_and_only_as_many_as_there_are_slots()
    {
        var first = await _service.HandToClaudeAsync(Ticket("a"), default);
        await _service.HandToClaudeAsync(Ticket("b"), default);
        var waitingOld = await _service.HandToClaudeAsync(Ticket("c"), default);
        var waitingNew = await _service.HandToClaudeAsync(Ticket("d"), default);
        Change(first.RunId, run => run.State = AgentStates.OnTest);

        await _service.DispatchQueuedAsync(default);

        Assert.Equal(AgentStates.Working, Row(waitingOld.RunId).State);
        Assert.Null(Row(waitingOld.RunId).Reason);
        Assert.Equal((AgentStates.Queued, "waiting for a free agent"), (Row(waitingNew.RunId).State, Row(waitingNew.RunId).Reason));
        Assert.Equal(3, _github.Dispatched.Count);
        Assert.Equal(waitingOld.RunId.ToString(), _github.Dispatched[2].Inputs["run_id"]);

        await _service.DispatchQueuedAsync(default);
        Assert.Equal(3, _github.Dispatched.Count);
    }

    [Fact]
    public async Task A_new_hand_over_does_not_jump_the_queue_when_a_slot_has_freed_but_older_runs_wait()
    {
        Configure(maxParallel: 1);
        var running = await _service.HandToClaudeAsync(Ticket("a"), default);
        var waiting = await _service.HandToClaudeAsync(Ticket("b"), default);
        Change(running.RunId, run => run.State = AgentStates.OnTest);

        var newcomer = await _service.HandToClaudeAsync(Ticket("c"), default);

        Assert.Equal(AgentStates.Queued, newcomer.State);
        Assert.Single(_github.Dispatched);

        await _service.DispatchQueuedAsync(default);

        Assert.Equal(AgentStates.Working, Row(waiting.RunId).State);
        Assert.Equal(AgentStates.Queued, Row(newcomer.RunId).State);
        Assert.Equal(2, _github.Dispatched.Count);
    }

    [Fact]
    public async Task Runs_that_are_written_and_wait_for_review_or_the_client_do_not_hold_an_agent()
    {
        Configure(maxParallel: 1);
        Seed(Ticket("a"), AgentStates.InReview);
        Seed(Ticket("b"), AgentStates.OnTest);
        Seed(Ticket("c"), AgentStates.Held);
        Seed(Ticket("d"), AgentStates.Deploying);

        var view = await _service.HandToClaudeAsync(Ticket("e"), default);

        Assert.Equal(AgentStates.Working, view.State);
    }

    [Fact]
    public async Task A_queued_run_that_waits_for_something_else_is_not_dispatched_by_the_poll()
    {
        Seed(Ticket(), AgentStates.Queued, reason: "conflicts with #3");

        await _service.DispatchQueuedAsync(default);

        Assert.Empty(_github.Calls);
    }

    [Fact]
    public async Task Without_saved_settings_the_poll_does_nothing_and_does_not_throw()
    {
        var service = new AgentService(
            _agents, _board, _github, new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new EphemeralDataProtectionProvider()), _time),
            _tokens, _roles, _users, new CommentService(_board, _users, _time), [_events], _time, NullLogger<AgentService>.Instance);
        Seed(Ticket(), AgentStates.Queued, reason: "waiting for a free agent");

        await service.DispatchQueuedAsync(default);

        Assert.Empty(_github.Calls);
    }

    // ---------- failures and crashes

    [Fact]
    public async Task A_crash_after_the_dispatch_but_before_the_row_was_updated_adopts_the_run_on_GitHub_instead_of_dispatching_again()
    {
        var ticket = Ticket();
        _flaky.FailWhen = () => _github.Dispatched.Count > 0;

        var view = await _service.HandToClaudeAsync(ticket, default);

        Assert.Equal(AgentStates.Queued, view.State); // the dispatch went through, the row could not be told
        Assert.Single(_github.Dispatched);

        _flaky.FailWhen = null;
        _github.RunsByWorkflow["agent.yml"] = [new WorkflowRun(555, $"agent run-{view.RunId}", "in_progress", null, "abc123", Now.UtcDateTime)];

        await _service.DispatchQueuedAsync(default);

        var row = Row(view.RunId);
        Assert.Equal((AgentStates.Working, 555L), (row.State, row.WriterWorkflowRunId));
        Assert.Null(row.Reason);
        Assert.Single(_github.Dispatched);
    }

    [Fact]
    public async Task Only_a_run_with_exactly_the_title_of_this_run_is_adopted()
    {
        var ticket = Ticket();
        var runId = Seed(ticket, AgentStates.Queued, reason: "dispatching"); // a claim left behind by a crashed process
        _github.RunsByWorkflow["agent.yml"] =
        [
            new WorkflowRun(1, $"agent run-{runId}0", "in_progress", null, "a", Now.UtcDateTime),
            new WorkflowRun(2, $"Agent run-{runId}", "in_progress", null, "b", Now.UtcDateTime),
            new WorkflowRun(3, $"agent run-{runId} ", "in_progress", null, "c", Now.UtcDateTime),
        ];

        await _service.DispatchQueuedAsync(default);

        Assert.Single(_github.Dispatched);
        Assert.Null(Row(runId).WriterWorkflowRunId);
        Assert.Equal(AgentStates.Working, Row(runId).State);
    }

    [Fact]
    public async Task A_claim_left_behind_is_taken_up_before_newer_runs_and_keeps_its_place_under_the_cap()
    {
        Configure(maxParallel: 1);
        var leftover = Seed(Ticket("a"), AgentStates.Queued, reason: "dispatching");
        var newer = Seed(Ticket("b"), AgentStates.Queued, reason: "waiting for a free agent");

        await _service.DispatchQueuedAsync(default);

        Assert.Equal(AgentStates.Working, Row(leftover).State);
        Assert.Equal(AgentStates.Queued, Row(newer).State);
        Assert.Equal(leftover.ToString(), Assert.Single(_github.Dispatched).Inputs["run_id"]);
    }

    [Fact]
    public async Task A_dispatch_that_fails_for_now_leaves_the_run_queued_and_the_next_poll_tries_again()
    {
        var ticket = Ticket();
        var fails = true;
        _github.Failure = operation => operation == "Dispatch" && fails ? new GitHubException("GitHub is not answering.", 503, transient: true) : null;

        var view = await _service.HandToClaudeAsync(ticket, default);

        Assert.Equal(AgentStates.Queued, view.State);
        Assert.Empty(_github.Dispatched);
        Assert.Empty(_events.Events);

        fails = false;
        await _service.DispatchQueuedAsync(default);

        Assert.Equal(AgentStates.Working, Row(view.RunId).State);
        Assert.Single(_github.Dispatched);
        Assert.Empty(_events.Events);
    }

    [Fact]
    public async Task A_dispatch_that_can_never_work_fails_the_run_with_the_reason_and_tells_Esatto_once()
    {
        var ticket = Ticket("Byt bild");
        _github.Failure = operation => operation == "Dispatch" ? new GitHubException("GitHub did not find the workflow agent.yml.", 404, transient: false) : null;

        var view = await _service.HandToClaudeAsync(ticket, default);

        Assert.Equal(AgentStates.Failed, view.State);
        Assert.Equal("The agent could not be started: GitHub did not find the workflow agent.yml.", view.Reason);
        var row = Row(view.RunId);
        Assert.Equal((AgentStates.Failed, Now.UtcDateTime), (row.State, row.FinishedUtc));

        var raised = Assert.Single(_events.Events);
        Assert.Equal((NotificationEvents.AgentFailed, ticket, "Byt bild", view.Reason), (raised.Kind, raised.TicketId, raised.Title, raised.Reason));

        await _service.DispatchQueuedAsync(default);
        Assert.Single(_events.Events);
        Assert.Empty(_github.Dispatched);
    }

    [Fact]
    public async Task A_failing_event_handler_does_not_undo_or_hide_the_failure()
    {
        _events.Throw = true;
        _github.Failure = operation => operation == "Dispatch" ? new GitHubException("No.", 422, transient: false) : null;

        var view = await _service.HandToClaudeAsync(Ticket(), default);

        Assert.Equal(AgentStates.Failed, view.State);
        Assert.Single(_events.Events);
    }

    [Fact]
    public async Task An_unexpected_error_in_the_poll_is_not_thrown_and_leaves_the_run_for_the_next_poll()
    {
        var runId = Seed(Ticket(), AgentStates.Queued, reason: "waiting for a free agent");
        _github.Failure = operation => operation == "WorkflowRuns" ? new InvalidOperationException("boom") : null;

        await _service.DispatchQueuedAsync(default);

        Assert.Equal(AgentStates.Queued, Row(runId).State);
        Assert.Empty(_github.Dispatched);
        Assert.Empty(_events.Events);

        _github.Failure = null;
        await _service.DispatchQueuedAsync(default);

        Assert.Equal(AgentStates.Working, Row(runId).State);
    }

    // ---------- what is shown

    [Fact]
    public void The_cost_is_shown_to_Esatto_and_never_to_anyone_else()
    {
        var ticket = Ticket();
        Seed(ticket, AgentStates.OnTest, also: run => (run.CostWriterUsd, run.CostReviewerUsd) = (0.4, 0.1));

        _roles.IsEsatto = true;
        Assert.Equal(0.5, _service.Run(ticket)!.CostUsd!.Value, 6);

        _roles.IsEsatto = false;
        Assert.Null(_service.Run(ticket)!.CostUsd);
    }

    [Fact]
    public void The_pull_request_and_the_repository_it_is_in_are_shown_to_Esatto_and_never_to_anyone_else()
    {
        var ticket = Ticket();
        Seed(ticket, AgentStates.OnTest, also: run => run.PrNumber = 7);

        _roles.IsEsatto = true;
        var esatto = _service.Run(ticket)!;
        Assert.Equal((7, "https://github.com/esatto-ab/lindahls/pull/7"), (esatto.PrNumber, esatto.PrUrl));

        _roles.IsEsatto = false;
        var client = _service.Run(ticket)!;
        Assert.Null(client.PrNumber);
        Assert.Null(client.PrUrl);
    }

    [Fact]
    public void A_ticket_without_a_run_has_no_view_and_the_newest_run_is_the_one_shown()
    {
        var ticket = Ticket();
        Assert.Null(_service.Run(ticket));

        Seed(ticket, AgentStates.Failed, reason: "old");
        var newest = Seed(ticket, AgentStates.OnTest, also: run => (run.PrNumber, run.ClientOkUtc) = (7, Now.UtcDateTime));

        var view = _service.Run(ticket)!;

        Assert.Equal((newest, AgentStates.OnTest, 7, "https://github.com/esatto-ab/lindahls/pull/7", true), (view.RunId, view.State, view.PrNumber, view.PrUrl, view.ClientOk));
        Assert.Equal(["https://lindahls-test.example.com"], view.TestLinks); // on Test, and nothing has said which pages
        Assert.Null(view.SummarySv);
    }
}
