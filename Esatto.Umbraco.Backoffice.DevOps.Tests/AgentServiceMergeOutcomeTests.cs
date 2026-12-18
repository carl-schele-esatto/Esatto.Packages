using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// What the board says when an approved change is not merged, and who is told. Nothing may sit silent: a change that cannot go live says why
/// on the ticket, and Esatto, who can do something about it, gets one mail.
/// </summary>
public class AgentServiceMergeOutcomeTests : AgentServiceTestBase
{
    // ---------- the client's OK tells Esatto

    [Fact]
    public void The_clients_OK_tells_Esatto_once_however_often_it_is_given()
    {
        var (ticket, _) = OnTestRun(clientOk: false);

        Service.Approve(ticket);
        Service.Approve(ticket);

        var approved = Assert.Single(Events.Events);
        Assert.Equal((NotificationEvents.AgentApproved, ticket), (approved.Kind, approved.TicketId));
    }

    // ---------- the merge does not happen: why, and who knows

    [Fact]
    public async Task An_approved_change_that_no_longer_merges_into_main_goes_back_to_the_queue_with_the_reason_and_Esatto_is_told()
    {
        var (ticket, runId) = OnTestRun();
        Pull(ticket, Head, 5, mergeable: false);

        await Service.MergeReadyAsync(default);

        var row = Row(runId);
        Assert.Empty(Github.Merges);
        Assert.Equal((AgentStates.Queued, AgentReasons.ConflictsWithMain), (row.State, row.Reason));
        Assert.Null(row.JoinedTestUtc);
        Assert.Null(row.ClientOkUtc);
        var failed = Assert.Single(Events.Events);
        Assert.Equal((NotificationEvents.AgentFailed, AgentReasons.ConflictsWithMain), (failed.Kind, failed.Reason));
    }

    [Fact]
    public async Task A_run_that_waits_out_a_clash_with_main_is_never_started_by_the_queue_it_waits_for_Esatto()
    {
        var (ticket, runId) = OnTestRun();
        Pull(ticket, Head, 5, mergeable: false);
        await Service.MergeReadyAsync(default);
        Github.Dispatched.Clear();

        await Service.DispatchQueuedAsync(default);

        Assert.Empty(Github.Dispatched);
        Assert.Equal(AgentStates.Queued, Row(runId).State);
    }

    [Fact]
    public async Task A_change_GitHub_has_not_yet_worked_out_the_mergeability_of_is_left_alone_and_says_it_is_waiting()
    {
        var (ticket, runId) = OnTestRun();
        Pull(ticket, Head, 5, mergeable: null);

        await Service.MergeReadyAsync(default);

        Assert.Empty(Github.Merges);
        Assert.Equal((AgentStates.OnTest, AgentReasons.WaitingForMergeable), (Row(runId).State, Row(runId).Reason));
        Assert.Empty(Events.Events);
    }

    [Fact]
    public async Task An_approved_change_says_what_it_is_waiting_for_and_the_note_goes_when_the_merge_is_made()
    {
        var (ticket, runId) = OnTestRun(esattoApproved: false);

        await Service.MergeReadyAsync(default);
        Assert.Equal(AgentReasons.WaitingForApproval, Row(runId).Reason);

        Reviewed(5, "carl-esatto", Head);
        PrCheck(Head, conclusion: null);
        await Service.MergeReadyAsync(default);
        Assert.Equal(AgentReasons.WaitingForCheck, Row(runId).Reason);

        PrCheck(Head, conclusion: "failure");
        await Service.MergeReadyAsync(default);
        Assert.Equal(AgentReasons.CheckFailed, Row(runId).Reason);
        Assert.Empty(Github.Merges);

        PrCheck(Head, conclusion: "success");
        await Service.MergeReadyAsync(default);
        Assert.Equal((AgentStates.Deploying, (string?)null), (Row(runId).State, Row(runId).Reason));
        Assert.Equal(ticket, Row(runId).TicketId);
    }

    [Fact]
    public async Task A_note_that_has_not_changed_is_not_written_again_so_the_run_is_not_touched_at_every_poll()
    {
        var (_, runId) = OnTestRun(esattoApproved: false);
        await Service.MergeReadyAsync(default);
        var updated = Row(runId).UpdatedUtc;

        Time.Advance(TimeSpan.FromSeconds(30));
        await Service.MergeReadyAsync(default);

        Assert.Equal(updated, Row(runId).UpdatedUtc);
    }

    [Fact]
    public async Task A_merge_GitHub_refuses_is_told_to_Esatto_once_not_at_every_poll()
    {
        var (_, runId) = OnTestRun();
        Github.MergeOutcomes.Enqueue(MergeResult.NotMergeable);
        Github.MergeOutcomes.Enqueue(MergeResult.NotMergeable);

        await Service.MergeReadyAsync(default);
        await Service.MergeReadyAsync(default);

        Assert.Equal((AgentStates.OnTest, AgentReasons.MergeNotAllowed), (Row(runId).State, Row(runId).Reason));
        var told = Assert.Single(Events.Events);
        Assert.Equal((NotificationEvents.AgentFailed, AgentReasons.MergeNotAllowed), (told.Kind, told.Reason));
    }

    [Fact]
    public async Task A_conflict_on_Test_is_told_to_Esatto()
    {
        // two changes whose rebuild says the second does not merge with the first
        var first = Run(AgentStates.InReview, "aaa111", 21, run => run.JoinedTestUtc = Now.AddSeconds(-900));
        var second = Run(AgentStates.InReview, "bbb222", 22, run => run.JoinedTestUtc = Now.AddSeconds(-800));
        await Service.RebuildTestAsync(default);
        var setId = Github.Dispatched.Last(call => call.Workflow == "test-rebuild.yml").Inputs["set_id"];
        Github.RunsByWorkflow["test-rebuild.yml"] = [new WorkflowRun(70, AgentConstants.TestRebuildTitle(setId), "completed", "success", "main111", Now.AddSeconds(-60))];
        Check("main111", "agent-test-rebuild", AppId, "success", $$"""
            { "setId": "{{setId}}", "included": [{{first.TicketId}}], "conflicts": [ { "ticketId": {{second.TicketId}}, "reason": "conflicts with #{{first.TicketId}}" } ],
              "deployed": true, "smoke": { "ok": true, "failedUrl": null } }
            """);

        await Service.RebuildTestAsync(default);

        Assert.Equal(AgentStates.Queued, Row(second.RunId).State);
        var told = Assert.Single(Events.Events, e => e.Kind == NotificationEvents.AgentFailed);
        Assert.Equal((second.TicketId, AgentReasons.ConflictsWith(first.TicketId)), (told.TicketId, told.Reason));
    }

    // ---------- a failed deploy of Live is still followed, and Esatto's way out is to hand the ticket over again

    [Fact]
    public async Task A_change_held_or_waiting_out_a_conflict_or_with_a_failed_deploy_ends_when_the_ticket_is_handed_over_again_and_nobody_is_mailed_for_it()
    {
        foreach (var (state, reason) in new[]
                 {
                     (AgentStates.Held, AgentReasons.TakenOffTest),
                     (AgentStates.Queued, AgentReasons.ConflictsWithMain),
                     (AgentStates.Queued, AgentReasons.ConflictsWith(99)),
                     (AgentStates.Deploying, DeliveryRules.DeployFailed),
                 })
        {
            var (ticket, oldId) = Run(state, Head, 5, run => run.Reason = reason);
            Events.Events.Clear();
            Roles.IsEsatto = true;

            var view = await Service.HandToClaudeAsync(ticket, default);

            Assert.NotEqual(oldId, view.RunId);
            var old = Row(oldId);
            Assert.Equal((AgentStates.Failed, AgentReasons.ReplacedByNewRun), (old.State, old.Reason));
            Assert.NotNull(old.FinishedUtc);
            Assert.Null(old.JoinedTestUtc);
            Assert.Empty(Events.Events);
        }
    }

    [Theory]
    [InlineData(AgentStates.Working, null)]
    [InlineData(AgentStates.InReview, null)]
    [InlineData(AgentStates.OnTest, null)]
    [InlineData(AgentStates.Deploying, null)]
    [InlineData(AgentStates.Queued, "waiting for a free agent")]
    [InlineData(AgentStates.Queued, "dispatching")]
    public async Task A_change_that_is_going_on_is_not_replaced_when_the_ticket_is_handed_over_again(string state, string? reason)
    {
        var (ticket, oldId) = Run(state, Head, 5, run => run.Reason = reason);
        Roles.IsEsatto = true;

        var view = await Service.HandToClaudeAsync(ticket, default);

        Assert.Equal(oldId, view.RunId);
        Assert.Equal(state, Row(oldId).State);
    }
}
