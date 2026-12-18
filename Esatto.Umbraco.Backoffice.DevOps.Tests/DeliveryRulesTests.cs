using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class DeliveryRulesTests
{
    private static readonly DateTime Now = new(2026, 12, 17, 10, 0, 0, DateTimeKind.Utc);
    private const string Head = "aaa111";

    private static AgentRunEntity Run(string state = AgentStates.Working) => new()
    {
        Id = 1, TicketId = 12, State = state, Branch = "automate/ticket-12", CreatedUtc = Now.AddHours(-1), UpdatedUtc = Now.AddHours(-1),
    };

    private static WriterFacts Done(string reason = "") => new("completed", "success", new WriterResult("done", null, "Sammanfattning", ["/"], 0.4));
    private static PullFacts OpenPr(bool? mergeable = true, bool? checkGreen = true, string head = Head) => new(5, head, "open", false, mergeable, checkGreen);
    private static ReviewFacts Review(string verdict, int round = 1, int important = 0, string head = Head) => new(verdict, round, important, head, 0.2);

    private static GitHubFacts Facts(
        WriterFacts? writer = null, PullFacts? pull = null, ReviewFacts? review = null, bool esattoApproved = false,
        DeployFacts? deploy = null, DateTime? writerFinished = null) =>
        new(writer ?? Done(), pull ?? OpenPr(), review, esattoApproved, deploy, writerFinished ?? Now.AddMinutes(-5));

    // ---------- Next: the state a run is in

    [Fact]
    public void A_written_change_with_an_open_pull_request_and_no_review_yet_is_in_review()
    {
        var next = DeliveryRules.Next(Run(), Facts(), Now);

        Assert.Equal((AgentStates.InReview, false), (next.State, next.ReadyForTest));
    }

    [Theory]
    [InlineData("completed", "failure")]
    [InlineData("completed", "cancelled")]
    [InlineData("completed", "timed_out")]
    public void A_writer_that_did_not_finish_well_fails_the_run(string status, string conclusion)
    {
        var next = DeliveryRules.Next(Run(), Facts(writer: new WriterFacts(status, conclusion, null)), Now);

        Assert.Equal(AgentStates.Failed, next.State);
        Assert.Contains(conclusion, next.Reason);
    }

    [Fact]
    public void A_writer_that_says_it_cannot_fails_the_run_with_its_own_reason()
    {
        var cannot = new WriterFacts("completed", "success", new WriterResult("cannot", "The change needs a database change.", "", [], 0.1));

        var next = DeliveryRules.Next(Run(), Facts(writer: cannot), Now);

        Assert.Equal((AgentStates.Failed, "The change needs a database change."), (next.State, next.Reason));
    }

    [Fact]
    public void A_writer_still_running_keeps_the_run_working()
    {
        var next = DeliveryRules.Next(Run(), Facts(writer: new WriterFacts("in_progress", null, null), pull: null), Now);

        Assert.Equal(AgentStates.Working, next.State);
    }

    [Fact]
    public void A_writer_that_finished_but_opened_no_pull_request_fails_the_run_once_it_has_had_time_to_open_one()
    {
        var none = (DateTime finished) => new GitHubFacts(Done(), null, null, false, null, finished);

        Assert.Equal(AgentStates.Working, DeliveryRules.Next(Run(), none(Now.AddMinutes(-5)), Now).State);

        var late = DeliveryRules.Next(Run(), none(Now - DeliveryRules.ReviewDeadline - TimeSpan.FromMinutes(1)), Now);
        Assert.Equal((AgentStates.Failed, DeliveryRules.NoPullRequest), (late.State, late.Reason));
    }

    [Fact]
    public void A_run_that_was_dispatched_but_never_shows_up_on_GitHub_fails_after_the_start_deadline()
    {
        var unseen = new GitHubFacts(new WriterFacts(WriterFacts.NotFound, null, null), null, null, false, null, null);
        var waiting = Run();
        waiting.UpdatedUtc = Now - DeliveryRules.StartDeadline + TimeSpan.FromMinutes(1);
        var overdue = Run();
        overdue.UpdatedUtc = Now - DeliveryRules.StartDeadline - TimeSpan.FromMinutes(1);

        Assert.Equal(AgentStates.Working, DeliveryRules.Next(waiting, unseen, Now).State);

        var next = DeliveryRules.Next(overdue, unseen, Now);
        Assert.Equal((AgentStates.Failed, DeliveryRules.NeverStarted), (next.State, next.Reason));
    }

    [Fact]
    public void An_approving_review_makes_the_change_ready_for_test()
    {
        var next = DeliveryRules.Next(Run(AgentStates.InReview), Facts(review: Review("approve")), Now);

        Assert.Equal((AgentStates.InReview, true), (next.State, next.ReadyForTest));
    }

    [Fact]
    public void Only_minor_findings_do_not_hold_a_change_back_even_when_the_verdict_says_changes()
    {
        var next = DeliveryRules.Next(Run(AgentStates.InReview), Facts(review: Review("changes", round: 1, important: 0)), Now);

        Assert.True(next.ReadyForTest);
    }

    [Fact]
    public void Changes_with_an_important_finding_in_round_one_means_the_workflow_is_fixing_so_the_run_is_working_again()
    {
        var next = DeliveryRules.Next(Run(AgentStates.InReview), Facts(review: Review("changes", round: 1, important: 2)), Now);

        Assert.Equal((AgentStates.Working, false), (next.State, next.ReadyForTest));
    }

    [Theory]
    [InlineData("changes", 2, 1)]
    [InlineData("escalate", 1, 0)]
    [InlineData("escalate", 2, 3)]
    public void A_change_the_review_could_not_clear_waits_for_an_Esatto_decision_and_is_never_ready(string verdict, int round, int important)
    {
        var next = DeliveryRules.Next(Run(AgentStates.InReview), Facts(review: Review(verdict, round, important)), Now);

        Assert.Equal((AgentStates.InReview, false), (next.State, next.ReadyForTest));
        Assert.Equal("Needs an Esatto decision.", next.Reason);
    }

    [Fact]
    public void A_review_that_is_missing_half_an_hour_after_the_writer_finished_is_late_and_never_approves()
    {
        var next = DeliveryRules.Next(Run(AgentStates.InReview), Facts(writerFinished: Now.AddMinutes(-31)), Now);

        Assert.Equal((AgentStates.InReview, false), (next.State, next.ReadyForTest));
        Assert.Equal("The review is late. Needs an Esatto decision.", next.Reason);
    }

    [Fact]
    public void A_review_that_is_missing_for_less_than_half_an_hour_is_still_awaited()
    {
        var next = DeliveryRules.Next(Run(AgentStates.InReview), Facts(writerFinished: Now.AddMinutes(-29)), Now);

        Assert.Equal((AgentStates.InReview, false, null), (next.State, next.ReadyForTest, next.Reason));
    }

    [Fact]
    public void A_review_of_an_older_commit_does_not_count()
    {
        var next = DeliveryRules.Next(Run(AgentStates.InReview), Facts(review: Review("approve", head: "old000")), Now);

        Assert.False(next.ReadyForTest);
    }

    [Fact]
    public void An_Esatto_person_can_let_a_change_onto_test_whatever_the_verdict()
    {
        var run = Run(AgentStates.InReview);
        run.EsattoAllowedTestUtc = Now.AddMinutes(-1);

        var next = DeliveryRules.Next(run, Facts(review: Review("escalate")), Now);

        Assert.True(next.ReadyForTest);
    }

    [Fact]
    public void A_pull_request_closed_without_merging_fails_the_run()
    {
        var closed = new PullFacts(5, Head, "closed", false, null, null);

        var next = DeliveryRules.Next(Run(AgentStates.OnTest), Facts(pull: closed, review: Review("approve")), Now);

        Assert.Equal((AgentStates.Failed, "The pull request was closed."), (next.State, next.Reason));
    }

    [Fact]
    public void A_merged_pull_request_is_live_once_the_deploy_succeeded()
    {
        var merged = new PullFacts(5, Head, "closed", true, null, null);

        var next = DeliveryRules.Next(Run(AgentStates.Deploying), Facts(pull: merged, deploy: new DeployFacts("completed", "success")), Now);

        Assert.Equal(AgentStates.Live, next.State);
    }

    [Fact]
    public void A_merged_pull_request_stays_deploying_while_the_deploy_runs_or_has_not_been_seen_yet()
    {
        var merged = new PullFacts(5, Head, "closed", true, null, null);

        Assert.Equal(AgentStates.Deploying, DeliveryRules.Next(Run(AgentStates.Deploying), Facts(pull: merged, deploy: new DeployFacts("in_progress", null)), Now).State);
        Assert.Equal(AgentStates.Deploying, DeliveryRules.Next(Run(AgentStates.Deploying), Facts(pull: merged, deploy: null), Now).State);
    }

    // A merged change is on main whatever the pipeline did, and the pipeline can be run again: the run keeps being followed (still deploying,
    // with the reason) instead of ending as failed, so that a rerun that works makes it live. Esatto can end it by handing the ticket over again.
    [Fact]
    public void A_merged_pull_request_whose_deploy_failed_stays_deploying_with_a_reason_that_says_so()
    {
        var merged = new PullFacts(5, Head, "closed", true, null, null);

        var next = DeliveryRules.Next(Run(AgentStates.Deploying), Facts(pull: merged, deploy: new DeployFacts("completed", "failure")), Now);

        Assert.Equal((AgentStates.Deploying, "The deploy failed."), (next.State, next.Reason));
    }

    [Fact]
    public void A_deploy_that_was_run_again_and_worked_makes_the_run_live_and_the_reason_goes()
    {
        var merged = new PullFacts(5, Head, "closed", true, null, null);
        var run = Run(AgentStates.Deploying);
        run.Reason = DeliveryRules.DeployFailed;

        var next = DeliveryRules.Next(run, Facts(pull: merged, deploy: new DeployFacts("completed", "success")), Now);

        Assert.Equal((AgentStates.Live, (string?)null), (next.State, next.Reason));
    }

    [Theory]
    [InlineData(59, false)]
    [InlineData(61, true)]
    public void A_deploy_that_has_not_finished_an_hour_after_the_merge_says_so_and_goes_on_being_followed(int minutes, bool late)
    {
        var merged = new PullFacts(5, Head, "closed", true, null, null);
        var run = Run(AgentStates.Deploying);
        run.UpdatedUtc = Now.AddMinutes(-minutes);

        foreach (var deploy in new DeployFacts?[] { null, new DeployFacts("queued", null), new DeployFacts("in_progress", null) })
        {
            var next = DeliveryRules.Next(run, Facts(pull: merged, deploy: deploy), Now);

            Assert.Equal((AgentStates.Deploying, late ? DeliveryRules.DeployLate : null), (next.State, next.Reason));
        }
    }

    [Fact]
    public void Facts_that_are_all_unknown_leave_the_state_as_it_is()
    {
        foreach (var state in new[] { AgentStates.Working, AgentStates.InReview, AgentStates.OnTest, AgentStates.Deploying })
        {
            var next = DeliveryRules.Next(Run(state), new GitHubFacts(null, null, null, false, null, null), Now);

            Assert.Equal((state, false, null), (next.State, next.ReadyForTest, next.Reason));
        }
    }

    // ---------- MayMerge: the merge condition

    private static AgentRunEntity Approved(string headSha = Head) => new()
    {
        Id = 1, TicketId = 12, State = AgentStates.OnTest, ClientOkUtc = Now.AddMinutes(-2), ClientOkHeadSha = headSha,
    };

    [Fact]
    public void In_mode_AlwaysAsk_a_merge_needs_the_clients_OK_a_green_check_and_an_Esatto_approval()
    {
        var facts = Facts(review: Review("approve"), esattoApproved: true);

        Assert.True(DeliveryRules.MayMerge(Approved(), facts, AgentReviewMode.AlwaysAsk));
        Assert.False(DeliveryRules.MayMerge(Approved(), Facts(review: Review("approve"), esattoApproved: false), AgentReviewMode.AlwaysAsk));
    }

    [Fact]
    public void A_clean_approving_review_stands_in_for_the_Esatto_approval_only_in_mode_RiskyOnly()
    {
        var facts = Facts(review: Review("approve", important: 0), esattoApproved: false);

        Assert.True(DeliveryRules.MayMerge(Approved(), facts, AgentReviewMode.RiskyOnly));
        Assert.False(DeliveryRules.MayMerge(Approved(), facts, AgentReviewMode.AlwaysAsk));
    }

    [Fact]
    public void RiskyOnly_does_not_trust_a_review_that_is_for_another_commit_or_has_important_findings_or_did_not_approve()
    {
        Assert.False(DeliveryRules.MayMerge(Approved(), Facts(review: Review("approve", head: "old000")), AgentReviewMode.RiskyOnly));
        Assert.False(DeliveryRules.MayMerge(Approved(), Facts(review: Review("approve", important: 1)), AgentReviewMode.RiskyOnly));
        Assert.False(DeliveryRules.MayMerge(Approved(), Facts(review: Review("escalate")), AgentReviewMode.RiskyOnly));
        Assert.False(DeliveryRules.MayMerge(Approved(), Facts(review: null), AgentReviewMode.RiskyOnly));
    }

    [Fact]
    public void An_Esatto_approval_is_enough_in_RiskyOnly_too()
    {
        Assert.True(DeliveryRules.MayMerge(Approved(), Facts(review: Review("escalate"), esattoApproved: true), AgentReviewMode.RiskyOnly));
    }

    [Fact]
    public void No_merge_without_the_clients_OK_or_with_an_OK_for_another_commit()
    {
        var facts = Facts(review: Review("approve"), esattoApproved: true);
        var noOk = Approved();
        noOk.ClientOkUtc = null;

        Assert.False(DeliveryRules.MayMerge(noOk, facts, AgentReviewMode.AlwaysAsk));
        Assert.False(DeliveryRules.MayMerge(Approved("old000"), facts, AgentReviewMode.AlwaysAsk));
    }

    [Theory]
    [InlineData(false, true)]
    [InlineData(null, true)]
    [InlineData(true, false)]
    [InlineData(true, null)]
    public void No_merge_when_the_pull_request_does_not_merge_cleanly_or_the_check_is_not_green(bool? mergeable, bool? checkGreen)
    {
        var facts = Facts(pull: OpenPr(mergeable, checkGreen), review: Review("approve"), esattoApproved: true);

        Assert.False(DeliveryRules.MayMerge(Approved(), facts, AgentReviewMode.AlwaysAsk));
    }

    [Fact]
    public void No_merge_when_there_is_no_pull_request_or_it_is_not_open()
    {
        var closed = new PullFacts(5, Head, "closed", false, null, null);

        Assert.False(DeliveryRules.MayMerge(Approved(), Facts(pull: closed, review: Review("approve"), esattoApproved: true), AgentReviewMode.AlwaysAsk));
        Assert.False(DeliveryRules.MayMerge(Approved(), new GitHubFacts(Done(), null, Review("approve"), true, null, null), AgentReviewMode.AlwaysAsk));
    }
}
