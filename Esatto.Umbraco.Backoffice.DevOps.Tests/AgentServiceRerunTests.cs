using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// A ticket can be handed over again (after "needs changes", a failure, a merge, a hold). The branch and so the pull request are the ticket's, not
/// the run's, so a second run finds what the first left: the tests here make sure it takes nothing of it for its own.
/// </summary>
public class AgentServiceRerunTests : AgentServiceTestBase
{
    private async Task<int> HandOverAgain(int ticketId)
    {
        Roles.IsEsatto = true;
        await Service.HandToClaudeAsync(ticketId, default);
        var runId = LatestRunId();
        Workflow(runId, "in_progress", null);
        return runId;
    }

    [Fact]
    public async Task A_new_run_is_not_made_live_by_the_merged_pull_request_and_the_deploy_of_an_earlier_run_of_the_ticket()
    {
        var (ticket, first) = Run(AgentStates.Live, "ddd444", 5, run => (run.MergeSha, run.FinishedUtc) = ("mmm999", Start.UtcDateTime));
        Pull(ticket, "ddd444", 5, state: "closed", merged: true, mergeSha: "mmm999");
        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "success", "mmm999", Start.UtcDateTime)];

        var second = await HandOverAgain(ticket);
        Events.Events.Clear();
        await Service.ReconcileAsync(default);

        Assert.NotEqual(first, second);
        Assert.Equal(AgentStates.Working, Row(second).State);
        Assert.DoesNotContain(Events.Events, e => e.Kind == NotificationEvents.AgentLive);
        Assert.Null(Row(second).PrNumber);
    }

    [Fact]
    public async Task A_new_run_is_not_failed_by_the_closed_pull_request_of_an_earlier_run_of_the_ticket()
    {
        var (ticket, _) = Run(AgentStates.Failed, "ddd444", 5, run => (run.Reason, run.FinishedUtc) = (DeliveryRules.PullRequestClosed, Start.UtcDateTime));
        Pull(ticket, "ddd444", 5, state: "closed", merged: false);

        var second = await HandOverAgain(ticket);
        await Service.ReconcileAsync(default);

        Assert.Equal(AgentStates.Working, Row(second).State);
        Assert.DoesNotContain(Events.Events, e => e.Kind == NotificationEvents.AgentFailed);
    }

    [Fact]
    public async Task A_new_run_that_reuses_the_open_pull_request_does_not_take_the_earlier_runs_approved_review_summary_and_cost()
    {
        var (ticket, first) = Run(AgentStates.NeedsChanges, Head, 5, run => (run.JoinedTestUtc, run.FinishedUtc) = (null, Start.UtcDateTime));
        WriterResult(Head, runId: first);
        ReviewResult(Head, runId: first);
        PrCheck(Head);

        var second = await HandOverAgain(ticket);
        await Service.ReconcileAsync(default);

        var row = Row(second);
        Assert.Equal(AgentStates.Working, row.State);
        Assert.Null(row.JoinedTestUtc);
        Assert.Equal(0, row.CostWriterUsd);
        Assert.Equal(0, row.CostReviewerUsd);
        Assert.Null(Service.Run(ticket)!.SummarySv);
        Assert.Equal(5, row.PrNumber); // the pull request itself is reused: the branch is the ticket's
    }

    [Fact]
    public async Task A_new_run_follows_the_reused_pull_request_to_its_own_review_once_the_writer_has_posted_for_it()
    {
        var (ticket, first) = Run(AgentStates.NeedsChanges, Head, 5, run => run.FinishedUtc = Start.UtcDateTime);
        WriterResult(Head, runId: first);
        ReviewResult(Head, runId: first);

        var second = await HandOverAgain(ticket);
        Pull(ticket, "bbb222", 5);
        WriterResult("bbb222", runId: second);
        ReviewResult("bbb222", runId: second);
        Workflow(second, "completed", "success");
        await Service.ReconcileAsync(default);

        var row = Row(second);
        Assert.Equal((AgentStates.InReview, "bbb222"), (row.State, row.HeadSha));
        Assert.NotNull(row.JoinedTestUtc);
    }

    [Fact]
    public async Task A_run_that_has_seen_its_pull_request_open_still_fails_when_that_pull_request_is_closed()
    {
        var (ticket, runId) = Run(AgentStates.InReview);
        Pull(ticket, Head, 5, state: "closed", merged: false);

        await Service.ReconcileAsync(default);

        Assert.Equal((AgentStates.Failed, DeliveryRules.PullRequestClosed), (Row(runId).State, Row(runId).Reason));
    }

    [Fact]
    public async Task A_run_that_has_seen_its_pull_request_open_still_goes_live_when_that_pull_request_is_merged_and_deployed()
    {
        var (ticket, runId) = Run(AgentStates.Deploying, Head, 5, run => run.MergeSha = "mmm999");
        Pull(ticket, Head, 5, state: "closed", merged: true, mergeSha: "mmm999");
        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "success", "mmm999", Start.UtcDateTime)];

        await Service.ReconcileAsync(default);

        Assert.Equal(AgentStates.Live, Row(runId).State);
    }
}
