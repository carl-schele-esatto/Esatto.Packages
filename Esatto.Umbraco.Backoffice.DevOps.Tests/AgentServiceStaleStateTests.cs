using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// Things that were true when the site looked and are not any more when it acts: the merge, a person's override, a workflow run from another
/// time, a result that names someone who is not there.
/// </summary>
public class AgentServiceStaleStateTests : AgentServiceTestBase
{
    // ---------- the merge acts on what is true right now

    [Fact]
    public async Task While_a_change_is_being_merged_it_says_so_and_cannot_be_sent_back_or_taken_off()
    {
        var (ticket, runId) = OnTestRun();
        string? reasonDuringMerge = null;
        Github.Failure = operation =>
        {
            if (operation == "Merge") reasonDuringMerge = Row(runId).Reason;
            return null;
        };

        await Service.MergeReadyAsync(default);

        Assert.Equal(AgentReasons.Merging, reasonDuringMerge);
        Assert.Equal((AgentStates.Deploying, (string?)null), (Row(runId).State, Row(runId).Reason));

        // and a request that comes in while the marker is set is refused (what the marker is for)
        Change(runId, run => (run.State, run.Reason) = (AgentStates.OnTest, AgentReasons.Merging));
        Assert.Equal(DevOpsError.AgentRunState, Assert.Throws<DevOpsException>(() => Service.NeedsChanges(ticket, "Fel färg")).Error);
        Assert.Equal(DevOpsError.AgentRunState, Assert.Throws<DevOpsException>(() => Service.TakeOffTest(ticket)).Error);
        Assert.Equal(AgentStates.OnTest, Row(runId).State);
        Assert.DoesNotContain(Board.InTransaction(data => data.Comments(ticket)), comment => comment.Text.StartsWith(AgentConstants.NeedsChangesPrefix));
    }

    [Fact]
    public async Task A_change_whose_ok_is_withdrawn_between_the_reads_and_the_merge_is_not_merged()
    {
        var (_, runId) = OnTestRun();
        Github.Failure = operation =>
        {
            if (operation == "AppLogin") Change(runId, run => (run.State, run.ClientOkUtc, run.ClientOkHeadSha) = (AgentStates.NeedsChanges, null, null)); // the client said "needs changes"
            return null;
        };

        await Service.MergeReadyAsync(default);

        Assert.Empty(Github.Merges);
        Assert.Equal(AgentStates.NeedsChanges, Row(runId).State);
    }

    [Fact]
    public async Task A_change_that_got_a_new_ok_for_another_commit_between_the_reads_and_the_merge_is_not_merged()
    {
        var (_, runId) = OnTestRun();
        Github.Failure = operation =>
        {
            if (operation == "AppLogin") Change(runId, run => run.ClientOkHeadSha = "other999");
            return null;
        };

        await Service.MergeReadyAsync(default);

        Assert.Empty(Github.Merges);
    }

    [Fact]
    public async Task A_marker_left_behind_by_a_process_that_died_is_cleared_when_nothing_is_to_be_merged()
    {
        var (_, runId) = OnTestRun(esattoApproved: false);
        Change(runId, run => run.Reason = AgentReasons.Merging);

        await Service.MergeReadyAsync(default);

        Assert.Empty(Github.Merges);
        Assert.NotEqual(AgentReasons.Merging, Row(runId).Reason);
    }

    [Fact]
    public async Task A_marker_left_behind_by_a_process_that_died_does_not_stop_the_merge()
    {
        var (_, runId) = OnTestRun();
        Change(runId, run => run.Reason = AgentReasons.Merging);

        await Service.MergeReadyAsync(default);

        Assert.Single(Github.Merges);
        Assert.Equal(AgentStates.Deploying, Row(runId).State);
    }

    [Fact]
    public async Task A_merge_that_could_not_be_asked_leaves_the_marker_for_the_next_poll_to_settle()
    {
        var (_, runId) = OnTestRun();
        Github.Failure = operation => operation == "Merge" ? new HttpRequestException("down") : null;

        await Service.MergeReadyAsync(default);

        Assert.Equal(AgentReasons.Merging, Row(runId).Reason); // the merge may have gone through: nobody may send the change back until the poll has looked
        Github.Failure = null;
        Pull(Row(runId).TicketId, Head, 5, state: "closed", merged: true, mergeSha: "mmm999");
        await Service.ReconcileAsync(default);
        Assert.Equal((AgentStates.Deploying, (string?)null), (Row(runId).State, Row(runId).Reason));
    }

    // ---------- an Esatto override is for one commit

    [Fact]
    public async Task An_Esatto_override_of_the_review_does_not_carry_over_to_a_new_commit()
    {
        var (ticket, runId) = Run(AgentStates.InReview, Head, 5, run => (run.EsattoAllowedTestUtc, run.JoinedTestUtc) = (Start.UtcDateTime, Start.UtcDateTime));
        Pull(ticket, "bbb222", 5);
        WriterResult("bbb222", runId: runId);
        ReviewResult("bbb222", verdict: "escalate", round: 2, runId: runId);

        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Null(row.EsattoAllowedTestUtc);
        Assert.Null(row.JoinedTestUtc);
        Assert.Equal((AgentStates.InReview, DeliveryRules.NeedsDecision), (row.State, row.Reason));
    }

    [Fact]
    public async Task An_Esatto_override_still_stands_while_the_commit_is_the_one_it_was_given_for()
    {
        var (_, runId) = Run(AgentStates.InReview, Head, 5, run => run.EsattoAllowedTestUtc = Start.UtcDateTime);
        ReviewResult(verdict: "escalate", round: 2, runId: runId);

        await Service.ReconcileAsync(default);

        Assert.NotNull(Row(runId).EsattoAllowedTestUtc);
        Assert.NotNull(Row(runId).JoinedTestUtc);
    }

    // ---------- a workflow run from another time is not this run's

    [Fact]
    public async Task A_workflow_run_with_the_same_title_from_long_before_the_run_is_not_adopted_and_the_agent_is_started()
    {
        var ticket = Ticket();
        // another site, or this one before its database was reset: its run 1 is still among the latest runs on GitHub
        Github.RunsByWorkflow["agent.yml"] = [new WorkflowRun(5, AgentConstants.RunTitle(1), "completed", "success", Head, Start.UtcDateTime.AddDays(-30), Start.UtcDateTime.AddDays(-30))];
        Roles.IsEsatto = true;

        var view = await Service.HandToClaudeAsync(ticket, default);

        Assert.Single(Github.Dispatched, call => call.Workflow == "agent.yml");
        Assert.Equal(AgentStates.Working, view.State);
        Assert.NotEqual(5, Row(view.RunId).WriterWorkflowRunId);
    }

    [Fact]
    public async Task A_workflow_run_with_the_same_title_from_long_before_the_run_is_not_what_the_poll_follows()
    {
        var (_, runId) = Run(AgentStates.Working, also: run => { run.PrNumber = null; run.HeadSha = null; run.WriterWorkflowRunId = null; });
        NoPull(Row(runId).TicketId);
        Github.RunsByWorkflow["agent.yml"] = [new WorkflowRun(5, AgentConstants.RunTitle(runId), "completed", "success", Head, Start.UtcDateTime.AddDays(-30), Start.UtcDateTime.AddDays(-30))];

        await Service.ReconcileAsync(default);

        Assert.Null(Row(runId).WriterWorkflowRunId);
    }

    [Fact]
    public async Task A_workflow_run_that_GitHub_dates_a_little_before_the_run_is_still_adopted_clocks_differ()
    {
        var ticket = Ticket();
        Github.RunsByWorkflow["agent.yml"] = [new WorkflowRun(5, AgentConstants.RunTitle(1), "in_progress", null, Head, Start.UtcDateTime.AddMinutes(-2))];
        Roles.IsEsatto = true;

        var view = await Service.HandToClaudeAsync(ticket, default);

        Assert.DoesNotContain(Github.Dispatched, call => call.Workflow == "agent.yml");
        Assert.Equal(5, Row(view.RunId).WriterWorkflowRunId);
    }

    // ---------- two check runs of one name on one commit: the newer one stands

    // GitHub's list order is not something to rely on: every test here runs with the newer check run listed first and listed last, so that
    // "the first one" and "the last one" are each wrong in one of the two.
    private void TwoChecks(string name, long appId, (long Id, string? Conclusion, string? Json) older, (long Id, string? Conclusion, string? Json) newer, bool newestFirst)
    {
        Github.ChecksBySha[Head].RemoveAll(check => check.Name == name && check.AppId == appId);
        var first = newestFirst ? newer : older;
        var second = newestFirst ? older : newer;
        Github.ChecksBySha[Head].Add(new CheckRun(name, first.Conclusion, appId, first.Json, first.Id));
        Github.ChecksBySha[Head].Add(new CheckRun(name, second.Conclusion, appId, second.Json, second.Id));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Of_two_build_checks_on_a_commit_the_newer_one_counts_so_a_red_after_a_green_is_not_merged(bool newestFirst)
    {
        var (_, runId) = OnTestRun();
        TwoChecks("pr-check", GitHubActionsAppId, (1, "success", null), (2, "failure", null), newestFirst);

        await Service.MergeReadyAsync(default);

        Assert.Empty(Github.Merges);
        Assert.Equal(AgentReasons.CheckFailed, Row(runId).Reason);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Of_two_build_checks_on_a_commit_the_newer_one_counts_so_a_green_after_a_red_is_merged(bool newestFirst)
    {
        var (_, runId) = OnTestRun();
        TwoChecks("pr-check", GitHubActionsAppId, (1, "failure", null), (2, "success", null), newestFirst);

        await Service.MergeReadyAsync(default);

        Assert.Single(Github.Merges);
        Assert.Equal(AgentStates.Deploying, Row(runId).State);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Of_two_reviews_of_a_commit_the_newer_one_counts(bool newestFirst)
    {
        var (_, runId) = Run(AgentStates.InReview);
        WriterResult(runId: runId);
        ReviewResult(runId: runId);
        var approve = Github.ChecksBySha[Head].Single(check => check.Name == "agent-review").OutputText;
        ReviewResult(verdict: "escalate", round: 2, runId: runId);
        var escalate = Github.ChecksBySha[Head].Single(check => check.Name == "agent-review").OutputText;
        TwoChecks("agent-review", AppId, (3, "success", approve), (4, "success", escalate), newestFirst);

        await Service.ReconcileAsync(default);

        Assert.Equal((AgentStates.InReview, DeliveryRules.NeedsDecision), (Row(runId).State, Row(runId).Reason));
        Assert.Null(Row(runId).JoinedTestUtc);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Of_two_results_of_one_rebuild_set_the_newer_one_counts(bool newestFirst)
    {
        var (ticket, runId) = Run(AgentStates.InReview, Head, 5, run => run.JoinedTestUtc = Now.AddSeconds(-600));
        Time.Advance(TimeSpan.FromSeconds(200));
        await Service.RebuildTestAsync(default);
        var setId = Github.Dispatched.Last(call => call.Workflow == "test-rebuild.yml").Inputs["set_id"];
        Github.RunsByWorkflow["test-rebuild.yml"] = [new WorkflowRun(70, AgentConstants.TestRebuildTitle(setId), "completed", "success", "main111", Now.AddSeconds(-60))];
        string Result(bool smoke) => $$"""{ "setId": "{{setId}}", "included": [{{ticket}}], "conflicts": [], "deployed": true, "smoke": { "ok": {{(smoke ? "true" : "false")}}, "failedUrl": null } }""";
        var newer = new CheckRun("agent-test-rebuild", "success", AppId, Result(false), 9); // the smoke check failed
        var older = new CheckRun("agent-test-rebuild", "success", AppId, Result(true), 8);
        Github.ChecksBySha["main111"] = newestFirst ? [newer, older] : [older, newer];

        await Service.RebuildTestAsync(default);

        Assert.NotEqual(AgentStates.OnTest, Row(runId).State);
    }

    // ---------- a result that names someone who is not there

    [Fact]
    public async Task A_rebuild_result_that_names_a_conflict_outside_the_set_does_not_stop_Test_being_looked_after()
    {
        var (ticket, runId) = Run(AgentStates.InReview, Head, 5, run => run.JoinedTestUtc = Now.AddSeconds(-600));
        Roles.IsEsatto = true;
        Time.Advance(TimeSpan.FromSeconds(200));
        await Service.RebuildTestAsync(default);
        var setId = Github.Dispatched.Last(call => call.Workflow == "test-rebuild.yml").Inputs["set_id"];

        Github.RunsByWorkflow["test-rebuild.yml"] = [new WorkflowRun(70, AgentConstants.TestRebuildTitle(setId), "completed", "success", "main111", Now)];
        Check("main111", "agent-test-rebuild", AppId, "success", $$"""
            { "setId": "{{setId}}", "included": [{{ticket}}], "conflicts": [ { "ticketId": 999, "reason": "conflicts with #998" } ],
              "deployed": true, "smoke": { "ok": true, "failedUrl": null } }
            """);

        await Service.RebuildTestAsync(default);

        Assert.Equal(AgentStates.OnTest, Row(runId).State);
    }
}
