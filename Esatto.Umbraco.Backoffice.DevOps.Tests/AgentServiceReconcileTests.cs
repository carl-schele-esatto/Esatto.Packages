using Microsoft.Extensions.Logging;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class AgentServiceReconcileTests : AgentServiceTestBase
{
    // ---------- a run's life, read from GitHub

    [Fact]
    public async Task A_run_whose_writer_is_still_going_stays_working_and_the_site_remembers_which_workflow_run_it_is()
    {
        var (_, runId) = Run(AgentStates.Working, also: run => { run.PrNumber = null; run.HeadSha = null; run.WriterWorkflowRunId = null; });
        Workflow(runId, "in_progress", null);
        NoPull(Row(runId).TicketId);

        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.Working, WorkflowId(runId)), (row.State, row.WriterWorkflowRunId));
        Assert.Empty(Events.Events);
    }

    [Fact]
    public async Task A_written_and_approved_change_goes_from_working_to_in_review_and_joins_the_test_set_with_the_facts_stored()
    {
        var (_, runId) = Run(AgentStates.Working, also: run => { run.PrNumber = null; run.HeadSha = null; });
        WriterResult(cost: 0.4);
        ReviewResult(cost: 0.2, round: 1);

        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.InReview, null, 5, Head, 1), (row.State, row.Reason, row.PrNumber, row.HeadSha, row.Round));
        Assert.Equal(Now, row.JoinedTestUtc);
        Assert.Equal(0.4, row.CostWriterUsd, 6);
        Assert.Equal(0.2, row.CostReviewerUsd, 6);
    }

    [Fact]
    public async Task The_time_a_change_joined_the_test_set_is_the_first_time_it_was_ready_and_never_moves()
    {
        var (_, runId) = Run(AgentStates.InReview);
        ReviewResult();
        await Service.ReconcileAsync(default);
        var joined = Row(runId).JoinedTestUtc;

        Time.Advance(TimeSpan.FromMinutes(7));
        await Service.ReconcileAsync(default);

        Assert.Equal(Start.UtcDateTime, joined);
        Assert.Equal(joined, Row(runId).JoinedTestUtc);
    }

    [Fact]
    public async Task A_poll_that_finds_nothing_new_changes_nothing_not_even_the_updated_time_which_the_start_deadline_depends_on()
    {
        var (_, runId) = Run(AgentStates.InReview);
        await Service.ReconcileAsync(default);
        var before = Row(runId);

        Time.Advance(TimeSpan.FromMinutes(5));
        await Service.ReconcileAsync(default);

        Assert.Equal(before.UpdatedUtc, Row(runId).UpdatedUtc);
    }

    [Fact]
    public async Task A_review_with_important_findings_in_round_one_keeps_the_run_working_while_the_workflow_fixes_it()
    {
        var (_, runId) = Run(AgentStates.Working);
        Workflow(runId, "in_progress", null);
        ReviewResult(verdict: "changes", round: 1, important: true);

        await Service.ReconcileAsync(default);

        Assert.Equal(AgentStates.Working, Row(runId).State);
        Assert.Null(Row(runId).JoinedTestUtc);
    }

    [Fact]
    public async Task Round_two_with_an_important_finding_waits_for_an_Esatto_decision_and_Esatto_is_told_once()
    {
        var (ticket, runId) = Run(AgentStates.Working, title: "Byt bild");
        ReviewResult(verdict: "changes", round: 2, important: true);

        await Service.ReconcileAsync(default);
        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.InReview, DeliveryRules.NeedsDecision), (row.State, row.Reason));
        Assert.Null(row.JoinedTestUtc);
        var raised = Assert.Single(Events.Events);
        Assert.Equal((NotificationEvents.AgentFailed, ticket, "Byt bild", DeliveryRules.NeedsDecision), (raised.Kind, raised.TicketId, raised.Title, raised.Reason));
    }

    [Fact]
    public async Task A_review_that_does_not_come_within_half_an_hour_of_the_writer_finishing_is_late_and_needs_a_decision()
    {
        var (_, runId) = Run(AgentStates.InReview);
        Workflow(runId, "completed", "success", updated: Start.UtcDateTime);
        await Service.ReconcileAsync(default);
        Assert.Null(Row(runId).Reason);

        Time.Advance(DeliveryRules.ReviewDeadline + TimeSpan.FromMinutes(1));
        await Service.ReconcileAsync(default);

        Assert.Equal(DeliveryRules.ReviewLate, Row(runId).Reason);
        Assert.Single(Events.Events);
    }

    [Fact]
    public async Task Only_check_runs_made_by_the_configured_App_are_believed()
    {
        var (_, runId) = Run(AgentStates.InReview);
        ReviewResult(appId: 999);                                  // somebody else's "approve"
        WriterResult(status: "cannot", reason: "forged", appId: 999); // somebody else's "cannot"

        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Equal(AgentStates.InReview, row.State);
        Assert.Null(row.JoinedTestUtc);
        Assert.Equal(0, row.CostReviewerUsd);
        Assert.Equal(0, row.CostWriterUsd);
        Assert.Empty(Events.Events);
    }

    [Fact]
    public async Task A_writer_that_says_it_cannot_fails_the_run_with_its_reason_and_Esatto_is_told()
    {
        var (ticket, runId) = Run(AgentStates.Working);
        WriterResult(status: "cannot", reason: "It needs a database change.");

        await Service.ReconcileAsync(default);

        Assert.Equal((AgentStates.Failed, "It needs a database change.", Now), (Row(runId).State, Row(runId).Reason, Row(runId).FinishedUtc));
        Assert.Equal((NotificationEvents.AgentFailed, ticket, "It needs a database change."), (Events.Events[0].Kind, Events.Events[0].TicketId, Events.Events[0].Reason));
    }

    [Theory]
    [InlineData("failure")]
    [InlineData("cancelled")]
    [InlineData("timed_out")]
    public async Task A_workflow_that_died_fails_the_run_instead_of_leaving_it_working_forever(string conclusion)
    {
        var (_, runId) = Run(AgentStates.Working);
        Workflow(runId, "completed", conclusion);

        await Service.ReconcileAsync(default);

        Assert.Equal(AgentStates.Failed, Row(runId).State);
        Assert.Contains(conclusion, Row(runId).Reason);
        Assert.Single(Events.Events);
    }

    [Fact]
    public async Task A_run_that_never_shows_up_on_GitHub_fails_after_the_start_deadline_and_not_before()
    {
        var (_, runId) = Run(AgentStates.Working, also: run => { run.PrNumber = null; run.HeadSha = null; run.WriterWorkflowRunId = null; });
        NoWorkflow();
        NoPull(Row(runId).TicketId);

        Time.Advance(DeliveryRules.StartDeadline - TimeSpan.FromMinutes(1));
        await Service.ReconcileAsync(default);
        Assert.Equal(AgentStates.Working, Row(runId).State);

        Time.Advance(TimeSpan.FromMinutes(2));
        await Service.ReconcileAsync(default);
        Assert.Equal((AgentStates.Failed, DeliveryRules.NeverStarted), (Row(runId).State, Row(runId).Reason));
    }

    [Fact]
    public async Task A_pull_request_that_is_closed_without_a_merge_fails_the_run_wherever_it_was()
    {
        foreach (var state in new[] { AgentStates.Working, AgentStates.InReview, AgentStates.OnTest })
        {
            var (ticket, runId) = Run(state);
            Pull(ticket, state: "closed");

            await Service.ReconcileAsync(default);

            Assert.Equal((AgentStates.Failed, DeliveryRules.PullRequestClosed), (Row(runId).State, Row(runId).Reason));
        }

        Assert.Equal(3, Events.Events.Count);
    }

    // ---------- the merge and the deploy to Live

    [Fact]
    public async Task A_merged_change_is_deploying_until_the_deploy_for_its_commit_succeeds_and_then_it_is_live_and_the_client_is_told()
    {
        var (ticket, runId) = OnTestRun();
        Pull(ticket, merged: true, state: "closed", mergeSha: "ccc333");

        await Service.ReconcileAsync(default);
        Assert.Equal((AgentStates.Deploying, "ccc333"), (Row(runId).State, Row(runId).MergeSha));
        Assert.Empty(Events.Events);

        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "in_progress", null, "ccc333", Start.UtcDateTime)];
        await Service.ReconcileAsync(default);
        Assert.Equal(AgentStates.Deploying, Row(runId).State);

        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "success", "ccc333", Start.UtcDateTime)];
        await Service.ReconcileAsync(default);

        Assert.Equal((AgentStates.Live, Now), (Row(runId).State, Row(runId).FinishedUtc));
        var raised = Assert.Single(Events.Events);
        Assert.Equal((NotificationEvents.AgentLive, ticket), (raised.Kind, raised.TicketId));
    }

    [Fact]
    public async Task A_deploy_that_failed_fails_the_run_and_a_deploy_for_another_commit_is_not_taken_for_it()
    {
        var (ticket, runId) = Run(AgentStates.Deploying, also: run => run.MergeSha = "ccc333");
        Pull(ticket, merged: true, state: "closed", mergeSha: "ccc333");
        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(70, "Deploy", "completed", "success", "other00", Start.UtcDateTime)];

        await Service.ReconcileAsync(default);
        Assert.Equal(AgentStates.Deploying, Row(runId).State);

        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "failure", "ccc333", Start.UtcDateTime)];
        await Service.ReconcileAsync(default);

        Assert.Equal((AgentStates.Deploying, DeliveryRules.DeployFailed), (Row(runId).State, Row(runId).Reason));
        Assert.Equal(NotificationEvents.AgentFailed, Assert.Single(Events.Events).Kind);

        // told once, not at every poll
        await Service.ReconcileAsync(default);
        Assert.Single(Events.Events);

        // the pipeline is run again and works: the change is live, and the client is told
        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "success", "ccc333", Start.UtcDateTime)];
        await Service.ReconcileAsync(default);
        Assert.Equal((AgentStates.Live, (string?)null), (Row(runId).State, Row(runId).Reason));
        Assert.Contains(Events.Events, e => e.Kind == NotificationEvents.AgentLive);
    }

    [Fact]
    public async Task A_deploy_that_never_shows_up_is_told_to_Esatto_once_after_the_deadline_and_the_run_is_still_followed()
    {
        var (ticket, runId) = Run(AgentStates.Deploying, also: run => run.MergeSha = "ccc333");
        Pull(ticket, merged: true, state: "closed", mergeSha: "ccc333");
        Github.RunsByWorkflow["deploy-live.yml"] = [];

        Time.Advance(TimeSpan.FromMinutes(59));
        await Service.ReconcileAsync(default);
        Assert.Null(Row(runId).Reason);
        Assert.Empty(Events.Events);

        Time.Advance(TimeSpan.FromMinutes(2));
        await Service.ReconcileAsync(default);
        await Service.ReconcileAsync(default);

        Assert.Equal((AgentStates.Deploying, DeliveryRules.DeployLate), (Row(runId).State, Row(runId).Reason));
        Assert.Equal(NotificationEvents.AgentFailed, Assert.Single(Events.Events).Kind);

        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "success", "ccc333", Start.UtcDateTime)];
        await Service.ReconcileAsync(default);
        Assert.Equal(AgentStates.Live, Row(runId).State);
    }

    [Fact]
    public async Task A_change_that_somebody_merged_on_GitHub_by_hand_is_followed_to_live_all_the_same()
    {
        var (ticket, runId) = Run(AgentStates.InReview);
        Pull(ticket, merged: true, state: "closed", mergeSha: "ccc333");
        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "success", "ccc333", Start.UtcDateTime)];

        await Service.ReconcileAsync(default);

        Assert.Equal(AgentStates.Live, Row(runId).State);
    }

    // ---------- the pull request's head moves

    [Fact]
    public async Task When_the_head_moves_on_a_change_that_is_on_Test_it_is_reviewed_again_and_leaves_the_test_set_until_then()
    {
        var (ticket, runId) = OnTestRun(clientOk: false);
        Pull(ticket, head: "bbb222");

        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.InReview, AgentReasons.ChangeUpdated, "bbb222"), (row.State, row.Reason, row.HeadSha));
        Assert.Null(row.JoinedTestUtc);
    }

    [Fact]
    public async Task When_the_head_moves_after_the_clients_OK_the_OK_is_void_and_the_client_is_asked_again()
    {
        var (ticket, runId) = OnTestRun(clientOk: true);
        Pull(ticket, head: "bbb222");

        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.InReview, AgentReasons.ChangeUpdatedApproveAgain), (row.State, row.Reason));
        Assert.Equal((null, null, null), (row.ClientOkUtc, row.ClientOkHeadSha, row.ClientOkByKey));
        Assert.Null(row.JoinedTestUtc);
    }

    [Fact]
    public async Task A_moved_head_that_is_reviewed_and_approved_at_once_joins_the_test_set_again_with_a_new_time()
    {
        var (ticket, runId) = OnTestRun(clientOk: false);
        Pull(ticket, head: "bbb222");
        ReviewResult("bbb222");
        Time.Advance(TimeSpan.FromMinutes(3));

        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.InReview, null), (row.State, row.Reason));
        Assert.Equal(Now, row.JoinedTestUtc);
    }

    // ---------- GitHub does not answer (Review Focus 4)

    [Theory]
    [InlineData("WorkflowRuns", true, false)] // the writing run needs the workflow runs, the deploying one does not
    [InlineData("PullRequest", true, true)]
    [InlineData("CheckRuns", true, false)]
    [InlineData("RunForSha", false, true)]
    public async Task When_any_read_from_GitHub_fails_no_run_that_needs_it_changes_and_the_error_is_logged_once_per_run_and_kind(
        string failing, bool writingNeedsIt, bool deployingNeedsIt)
    {
        // A run that would move on to in review, and one that would move on to live: between them they use every kind of read.
        var (writingTicket, writing) = Run(AgentStates.Working);
        ReviewResult();
        var (deployingTicket, deploying) = Run(AgentStates.Deploying, head: "ddd444", pr: 6, also: run => run.MergeSha = "ccc333");
        Pull(deployingTicket, head: "ddd444", pr: 6, merged: true, state: "closed", mergeSha: "ccc333");
        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "success", "ccc333", Start.UtcDateTime)];
        var (writingBefore, deployingBefore) = (Row(writing), Row(deploying));
        Github.Failure = operation => operation == failing ? new GitHubException("GitHub answered 503.", 503, transient: true) : null;

        await Service.ReconcileAsync(default);
        Time.Advance(TimeSpan.FromSeconds(30));
        await Service.ReconcileAsync(default);

        var untouched = new List<int>();
        if (writingNeedsIt)
        {
            Assert.Equal((writingBefore.State, writingBefore.UpdatedUtc, writingBefore.JoinedTestUtc), (Row(writing).State, Row(writing).UpdatedUtc, Row(writing).JoinedTestUtc));
            untouched.Add(writingTicket);
        }

        if (deployingNeedsIt)
        {
            Assert.Equal((deployingBefore.State, deployingBefore.UpdatedUtc), (Row(deploying).State, Row(deploying).UpdatedUtc));
            untouched.Add(deployingTicket);
        }

        Assert.DoesNotContain(Events.Events, raised => untouched.Contains(raised.TicketId));

        // Polled twice, failing twice, logged once for each run that was affected.
        var warnings = Log.Entries.Where(entry => entry.Level == LogLevel.Warning).ToList();
        Assert.Equal(untouched.Count, warnings.Count);
        Assert.Equal(warnings.Count, warnings.Select(entry => entry.Message).Distinct().Count());
    }

    [Fact]
    public async Task After_GitHub_has_answered_again_a_new_failure_is_logged_again()
    {
        var (_, runId) = Run(AgentStates.InReview);
        Github.Failure = operation => operation == "PullRequest" ? new GitHubException("down", 503, transient: true) : null;
        await Service.ReconcileAsync(default);
        var first = Log.Entries.Count(entry => entry.Level == LogLevel.Warning);

        Github.Failure = null;
        await Service.ReconcileAsync(default);
        Github.Failure = operation => operation == "PullRequest" ? new GitHubException("down again", 503, transient: true) : null;
        await Service.ReconcileAsync(default);

        Assert.Equal(1, first);
        Assert.Equal(2, Log.Entries.Count(entry => entry.Level == LogLevel.Warning));
        Assert.Equal(AgentStates.InReview, Row(runId).State);
    }

    [Fact]
    public async Task A_run_that_somebody_else_changed_while_GitHub_was_being_read_is_not_overwritten()
    {
        var (_, runId) = Run(AgentStates.InReview);
        ReviewResult();
        Github.Failure = operation =>
        {
            if (operation == "CheckRuns") Change(runId, run => run.State = AgentStates.Held); // Esatto takes it off Test during the poll
            return null;
        };

        await Service.ReconcileAsync(default);

        Assert.Equal(AgentStates.Held, Row(runId).State);
        Assert.Null(Row(runId).JoinedTestUtc);
    }

    [Fact]
    public async Task What_was_read_is_not_applied_to_a_run_that_has_moved_to_another_state_since()
    {
        var (_, runId) = Run(AgentStates.InReview);
        ReviewResult();
        Github.Failure = operation =>
        {
            if (operation == "CheckRuns") Change(runId, run => run.State = AgentStates.Working); // sent back to the writer while the poll was reading
            return null;
        };

        await Service.ReconcileAsync(default);

        Assert.Equal(AgentStates.Working, Row(runId).State); // the read said "ready for Test", about a run that is no longer in review
        Assert.Null(Row(runId).JoinedTestUtc);
    }

    // ---------- who the poll looks at, and restarts

    [Fact]
    public async Task Runs_the_poll_does_not_follow_cause_no_GitHub_call()
    {
        foreach (var state in new[] { AgentStates.Queued, AgentStates.Held, AgentStates.NeedsChanges, AgentStates.Live, AgentStates.Failed })
            Run(state);

        await Service.ReconcileAsync(default);

        Assert.Empty(Github.Calls);
    }

    [Fact]
    public async Task Without_saved_settings_the_poll_does_nothing()
    {
        Run(AgentStates.Working);
        var service = new AgentService(
            Agents, Board, Github, new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new Microsoft.AspNetCore.DataProtection.EphemeralDataProtectionProvider()), Time),
            Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log);

        await service.ReconcileAsync(default);

        Assert.Empty(Github.Calls);
    }

    [Fact]
    public async Task A_new_service_on_the_same_store_carries_on_from_the_stored_state_losing_nothing()
    {
        var (_, runId) = Run(AgentStates.Working, also: run => { run.PrNumber = null; run.HeadSha = null; });
        Workflow(runId, "in_progress", null);
        WriterResult();
        await Service.ReconcileAsync(default);
        Assert.Equal(AgentStates.Working, Row(runId).State);

        Workflow(runId, "completed", "success");
        ReviewResult();
        var afterRestart = NewService();
        await afterRestart.ReconcileAsync(default);

        Assert.Equal((AgentStates.InReview, WorkflowId(runId)), (Row(runId).State, Row(runId).WriterWorkflowRunId));
        Assert.NotNull(Row(runId).JoinedTestUtc);
    }

    // ---------- what the board shows

    [Fact]
    public async Task The_summary_and_the_pages_the_writer_named_are_shown_and_a_change_on_Test_links_to_each_of_them()
    {
        var (ticket, runId) = OnTestRun();
        await Service.ReconcileAsync(default);

        var view = Service.Run(ticket)!;

        Assert.Equal("Ny knapp i sidfoten", view.SummarySv);
        Assert.Equal(["https://lindahls-test.example.com/", "https://lindahls-test.example.com/om-oss"], view.TestLinks);
    }

    [Fact]
    public async Task A_change_on_Test_that_names_no_page_links_to_the_Test_site_itself()
    {
        var (ticket, _) = OnTestRun();
        WriterResult(pages: "[]");
        await Service.ReconcileAsync(default);

        Assert.Equal(["https://lindahls-test.example.com"], Service.Run(ticket)!.TestLinks);
    }

    [Fact]
    public async Task A_page_that_is_not_a_path_on_the_site_is_never_made_into_a_link()
    {
        var (ticket, _) = OnTestRun();
        WriterResult(pages: """["/ok", "https://evil.example.com/", "//evil.example.com/", "javascript:alert(1)", "/has space", "/back\\slash", "no-slash", ""]""");
        await Service.ReconcileAsync(default);

        Assert.Equal(["https://lindahls-test.example.com/ok"], Service.Run(ticket)!.TestLinks);
    }

    [Fact]
    public async Task Test_links_only_show_while_the_change_is_on_Test()
    {
        var (ticket, _) = Run(AgentStates.InReview);
        WriterResult();
        ReviewResult();
        await Service.ReconcileAsync(default);

        Assert.Empty(Service.Run(ticket)!.TestLinks);
    }

    [Fact]
    public async Task The_writers_summary_survives_a_fix_that_moves_the_head_and_has_no_writer_result_of_its_own()
    {
        var (ticket, _) = OnTestRun(clientOk: false);
        await Service.ReconcileAsync(default);
        Pull(ticket, head: "bbb222");
        ReviewResult("bbb222");

        await Service.ReconcileAsync(default);

        Assert.Equal("Ny knapp i sidfoten", Service.Run(ticket)!.SummarySv);
    }

    [Fact]
    public async Task What_the_agent_cost_is_shown_to_Esatto_only()
    {
        var (ticket, _) = Run(AgentStates.InReview);
        WriterResult(cost: 0.4);
        ReviewResult(cost: 0.2);
        await Service.ReconcileAsync(default);

        Roles.IsEsatto = true;
        Assert.Equal(0.6, Service.Run(ticket)!.CostUsd!.Value, 6);
        Roles.IsEsatto = false;
        Assert.Null(Service.Run(ticket)!.CostUsd);
    }
}
