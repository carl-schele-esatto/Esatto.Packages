using Microsoft.Extensions.Logging;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class AgentServiceApprovalTests : AgentServiceTestBase
{
    private IReadOnlyList<DevOpsCommentEntity> Comments(int ticket) => Board.InTransaction(data => data.Comments(ticket));

    private static readonly string[] NotOnTest =
        [AgentStates.Queued, AgentStates.Working, AgentStates.InReview, AgentStates.NeedsChanges, AgentStates.Held, AgentStates.Deploying, AgentStates.Live, AgentStates.Failed];

    // ---------- the client's OK

    [Fact]
    public void Approving_a_change_on_Test_records_the_OK_for_the_commit_that_is_there_and_who_gave_it()
    {
        var (ticket, runId) = OnTestRun(clientOk: false);

        var view = Service.Approve(ticket);

        var row = Row(runId);
        Assert.Equal((Now, Head, Me), (row.ClientOkUtc, row.ClientOkHeadSha, row.ClientOkByKey));
        Assert.True(view.ClientOk);
        Assert.Equal(AgentStates.OnTest, row.State);
    }

    [Theory]
    [MemberData(nameof(NotOnTestStates))]
    public void A_change_that_is_not_on_Test_cannot_be_approved(string state)
    {
        var (ticket, runId) = Run(state);

        var exception = Assert.Throws<DevOpsException>(() => Service.Approve(ticket));

        Assert.Equal(DevOpsError.AgentRunState, exception.Error);
        Assert.Null(Row(runId).ClientOkUtc);
    }

    public static IEnumerable<object[]> NotOnTestStates() => NotOnTest.Select(state => new object[] { state });

    [Fact]
    public void A_ticket_without_a_run_cannot_be_approved()
    {
        Assert.Equal(DevOpsError.AgentRunState, Assert.Throws<DevOpsException>(() => Service.Approve(Ticket())).Error);
    }

    [Fact]
    public void Approving_again_changes_nothing_and_the_first_OK_stands()
    {
        var (ticket, runId) = OnTestRun(clientOk: false);
        Service.Approve(ticket);
        var first = Row(runId).ClientOkUtc;

        Time.Advance(TimeSpan.FromMinutes(5));
        Service.Approve(ticket);

        Assert.Equal(first, Row(runId).ClientOkUtc);
    }

    [Fact]
    public async Task Two_approvals_at_once_record_one_OK()
    {
        var (ticket, runId) = OnTestRun(clientOk: false);

        var views = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => OnItsOwnThread(() => Service.Approve(ticket))));

        Assert.All(views, view => Assert.True(view.ClientOk));
        Assert.Equal((Now, Head), (Row(runId).ClientOkUtc, Row(runId).ClientOkHeadSha));
    }

    [Fact]
    public void A_change_whose_commit_the_site_has_not_read_yet_cannot_be_approved()
    {
        var (ticket, runId) = OnTestRun(clientOk: false);
        Change(runId, run => run.HeadSha = null);

        Assert.Equal(DevOpsError.AgentRunState, Assert.Throws<DevOpsException>(() => Service.Approve(ticket)).Error);
    }

    // ---------- the commit moves after the OK (Review Focus 2)

    [Fact]
    public async Task After_the_head_moves_the_change_is_not_merged_even_when_everything_else_is_green_and_the_OK_is_void()
    {
        var (ticket, runId) = OnTestRun();
        Pull(ticket, head: "bbb222");
        ReviewResult("bbb222");
        PrCheck("bbb222");
        Reviewed(5, "carl-esatto", "bbb222");

        await Service.MergeReadyAsync(default); // before the poll has noticed the new commit
        Assert.Empty(Github.Merges);

        await Service.ReconcileAsync(default);
        Assert.Equal((AgentStates.InReview, null, null), (Row(runId).State, Row(runId).ClientOkUtc, Row(runId).ClientOkHeadSha)); // the OK is void; a new one is needed once it is on Test again

        await Service.MergeReadyAsync(default);
        Assert.Empty(Github.Merges);
    }

    [Fact]
    public async Task A_merge_that_GitHub_refuses_because_the_head_moved_voids_the_OK_in_the_same_way()
    {
        var (_, runId) = OnTestRun();
        Github.MergeOutcomes.Enqueue(MergeResult.HeadMoved);

        await Service.MergeReadyAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.InReview, AgentReasons.ChangeUpdatedApproveAgain, null, null), (row.State, row.Reason, row.ClientOkUtc, row.JoinedTestUtc));
    }

    // ---------- the client asks for changes

    [Fact]
    public void Asking_for_changes_adds_the_comment_to_the_ticket_takes_the_change_off_Test_and_tells_Esatto()
    {
        var (ticket, runId) = OnTestRun(clientOk: true, title: "Byt bild");

        var view = Service.NeedsChanges(ticket, "  Knappen ska vara grön.  ");

        var comment = Assert.Single(Comments(ticket));
        Assert.Equal((AgentConstants.NeedsChangesPrefix + "Knappen ska vara grön.", Me), (comment.Text, comment.AuthorKey));

        var row = Row(runId);
        Assert.Equal((AgentStates.NeedsChanges, null, null, null, Now), (row.State, row.ClientOkUtc, row.ClientOkHeadSha, row.JoinedTestUtc, row.FinishedUtc));
        Assert.Equal(AgentStates.NeedsChanges, view.State);

        var raised = Assert.Single(Events.Events);
        Assert.Equal((NotificationEvents.AgentNeedsChanges, ticket, "Byt bild", "Knappen ska vara grön."), (raised.Kind, raised.TicketId, raised.Title, raised.Reason));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   \n ")]
    public void Asking_for_changes_without_saying_what_is_refused_and_nothing_happens(string? comment)
    {
        var (ticket, runId) = OnTestRun();

        var exception = Assert.Throws<DevOpsException>(() => Service.NeedsChanges(ticket, comment!));

        Assert.Equal(DevOpsError.TextRequired, exception.Error);
        Assert.Empty(Comments(ticket));
        Assert.Equal(AgentStates.OnTest, Row(runId).State);
        Assert.Empty(Events.Events);
    }

    [Theory]
    [MemberData(nameof(NotOnTestStates))]
    public void Only_a_change_on_Test_can_be_sent_back_and_a_refused_request_leaves_no_comment(string state)
    {
        var (ticket, runId) = Run(state);

        var exception = Assert.Throws<DevOpsException>(() => Service.NeedsChanges(ticket, "Ändra"));

        Assert.Equal(DevOpsError.AgentRunState, exception.Error);
        Assert.Empty(Comments(ticket));
        Assert.Equal(state, Row(runId).State);
    }

    [Fact]
    public void A_comment_the_ticket_cannot_take_stops_the_request_before_the_run_changes()
    {
        var (ticket, runId) = OnTestRun();

        var exception = Assert.Throws<DevOpsException>(() => Service.NeedsChanges(ticket, new string('x', 100_000)));

        Assert.Equal(DevOpsError.TextTooLong, exception.Error);
        Assert.Equal(AgentStates.OnTest, Row(runId).State);
        Assert.Empty(Events.Events);
    }

    [Fact]
    public void The_next_run_of_the_ticket_is_told_what_the_client_asked_for()
    {
        var (ticket, _) = OnTestRun();
        Service.NeedsChanges(ticket, "Knappen ska vara grön.");

        var brief = new AgentBrief(Agents, Board, Users, Tokens);
        var rerun = Agents.InTransaction(data =>
        {
            var run = new AgentRunEntity { TicketId = ticket, State = AgentStates.Working, Branch = $"automate/ticket-{ticket}", CreatedUtc = Now, UpdatedUtc = Now };
            data.Insert(run);
            return run;
        });
        var result = brief.Build(rerun.Id, Tokens.Create(rerun.Id, RunToken.Writer, TimeSpan.FromHours(1)));

        Assert.Equal(["Knappen ska vara grön."], result.Brief!.Feedback);
    }

    // ---------- what only Esatto may do

    [Fact]
    public void Allowing_Test_and_taking_a_change_off_it_are_for_Esatto_only()
    {
        var (inReview, _) = Run(AgentStates.InReview);
        var (onTest, _) = OnTestRun();
        Roles.IsEsatto = false;

        Assert.Equal(DevOpsError.Forbidden, Assert.Throws<DevOpsException>(() => Service.AllowTest(inReview)).Error);
        Assert.Equal(DevOpsError.Forbidden, Assert.Throws<DevOpsException>(() => Service.TakeOffTest(onTest)).Error);
    }

    [Fact]
    public async Task Allowing_Test_lets_a_change_the_review_did_not_pass_join_the_test_set()
    {
        var (ticket, runId) = Run(AgentStates.InReview, also: run => run.Reason = DeliveryRules.NeedsDecision);
        ReviewResult(verdict: "changes", round: 2, important: true);
        await Service.ReconcileAsync(default);
        Assert.Null(Row(runId).JoinedTestUtc);

        Service.AllowTest(ticket);
        Assert.Equal(Now, Row(runId).EsattoAllowedTestUtc);
        await Service.ReconcileAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.InReview, null), (row.State, row.Reason));
        Assert.Equal(Now, row.JoinedTestUtc);
    }

    [Theory]
    [MemberData(nameof(NotInReviewStates))]
    public void Only_a_change_in_review_can_be_allowed_onto_Test(string state)
    {
        var (ticket, runId) = Run(state);

        Assert.Equal(DevOpsError.AgentRunState, Assert.Throws<DevOpsException>(() => Service.AllowTest(ticket)).Error);
        Assert.Null(Row(runId).EsattoAllowedTestUtc);
    }

    public static IEnumerable<object[]> NotInReviewStates() => NotOnTest.Where(state => state != AgentStates.InReview).Select(state => new object[] { state });

    [Theory]
    [InlineData(AgentStates.InReview)]
    [InlineData(AgentStates.OnTest)]
    public void Taking_a_change_off_Test_holds_it_and_clears_the_OK_and_its_place_in_the_test_set(string state)
    {
        var (ticket, runId) = state == AgentStates.OnTest ? OnTestRun() : Run(AgentStates.InReview, also: run => run.JoinedTestUtc = Start.UtcDateTime);

        var view = Service.TakeOffTest(ticket);

        var row = Row(runId);
        Assert.Equal(AgentStates.Held, view.State);
        Assert.Equal((AgentStates.Held, AgentReasons.TakenOffTest, null, null, null), (row.State, row.Reason, row.ClientOkUtc, row.ClientOkHeadSha, row.JoinedTestUtc));
    }

    [Theory]
    [InlineData(AgentStates.Queued)]
    [InlineData(AgentStates.Working)]
    [InlineData(AgentStates.Held)]
    [InlineData(AgentStates.Deploying)]
    [InlineData(AgentStates.Live)]
    [InlineData(AgentStates.NeedsChanges)]
    [InlineData(AgentStates.Failed)]
    public void Only_a_change_in_review_or_on_Test_can_be_taken_off_it(string state)
    {
        var (ticket, runId) = Run(state);

        Assert.Equal(DevOpsError.AgentRunState, Assert.Throws<DevOpsException>(() => Service.TakeOffTest(ticket)).Error);
        Assert.Equal(state, Row(runId).State);
    }

    [Fact]
    public async Task A_change_that_is_held_is_left_alone_by_the_poll_even_when_it_would_otherwise_be_ready()
    {
        var (ticket, runId) = OnTestRun();
        Service.TakeOffTest(ticket);
        ReviewResult();

        await Service.ReconcileAsync(default);
        await Service.MergeReadyAsync(default);

        Assert.Equal(AgentStates.Held, Row(runId).State);
        Assert.Empty(Github.Merges);
    }

    // ---------- merging: all of it has to be true

    [Fact]
    public async Task A_change_with_the_clients_OK_an_Esatto_approval_a_green_check_and_a_clean_merge_is_merged_with_the_head_that_was_approved()
    {
        var (ticket, runId) = OnTestRun();
        Github.Failure = operation =>
        {
            if (operation == "Merge") Pull(ticket, merged: true, state: "closed", mergeSha: "ccc333"); // what GitHub says right after
            return null;
        };

        await Service.MergeReadyAsync(default);

        Assert.Equal([(5, Head)], Github.Merges);
        var row = Row(runId);
        Assert.Equal((AgentStates.Deploying, "ccc333", null), (row.State, row.MergeSha, row.Reason));
    }

    [Fact]
    public async Task One_change_is_merged_per_call_in_the_order_the_clients_approved_and_the_next_waits_for_the_deploy()
    {
        var (_, later) = OnTestRun(okAt: Start.UtcDateTime.AddMinutes(2), head: "aaa111", pr: 5, title: "Senare");
        var (earlierTicket, earlier) = OnTestRun(okAt: Start.UtcDateTime.AddMinutes(1), head: "bbb222", pr: 6, title: "Tidigare");

        await Service.MergeReadyAsync(default);
        Assert.Equal([(6, "bbb222")], Github.Merges);
        Assert.Equal((AgentStates.OnTest, AgentStates.Deploying), (Row(later).State, Row(earlier).State));

        await Service.MergeReadyAsync(default); // the first is still deploying: deploys are one at a time
        Assert.Single(Github.Merges);

        Pull(earlierTicket, head: "bbb222", pr: 6, merged: true, state: "closed", mergeSha: "ccc333");
        Github.RunsByWorkflow["deploy-live.yml"] = [new WorkflowRun(77, "Deploy", "completed", "success", "ccc333", Start.UtcDateTime)];
        await Service.ReconcileAsync(default);
        Assert.Equal(AgentStates.Live, Row(earlier).State);

        await Service.MergeReadyAsync(default);
        Assert.Equal([(6, "bbb222"), (5, "aaa111")], Github.Merges);
    }

    [Fact]
    public async Task A_change_that_is_not_ready_does_not_stop_a_later_one_that_is()
    {
        var (_, blocked) = OnTestRun(okAt: Start.UtcDateTime.AddMinutes(1), head: "aaa111", pr: 5);
        PrCheck("aaa111", conclusion: null);
        var (_, ready) = OnTestRun(okAt: Start.UtcDateTime.AddMinutes(2), head: "bbb222", pr: 6);

        await Service.MergeReadyAsync(default);

        Assert.Equal([(6, "bbb222")], Github.Merges);
        Assert.Equal((AgentStates.OnTest, AgentStates.Deploying), (Row(blocked).State, Row(ready).State));
    }

    public static IEnumerable<object[]> NotReady() =>
    [
        ["no OK from the client"],
        ["no Esatto approval"],
        ["check still running"],
        ["check failed"],
        ["mergeable unknown"],
        ["conflicts"],
        ["OK was for another commit"],
        ["approval was for another commit"],
        ["approval by the App itself"],
        ["approval by another bot"],
        ["approval by the pull request's author"],
        ["approval was dismissed"],
        ["a person asked for changes"],
        ["the same person asked for changes after approving"],
        ["pull request closed"],
        ["checks only from another App"],
    ];

    [Theory]
    [MemberData(nameof(NotReady))]
    public async Task A_change_that_misses_any_one_condition_is_not_merged(string missing)
    {
        var (ticket, runId) = OnTestRun(clientOk: missing != "no OK from the client", esattoApproved: false);
        switch (missing)
        {
            case "no OK from the client": Reviewed(5, "carl-esatto"); break;
            case "no Esatto approval": break;
            case "check still running": Reviewed(5, "carl-esatto"); PrCheck(conclusion: null); break;
            case "check failed": Reviewed(5, "carl-esatto"); PrCheck(conclusion: "failure"); break;
            case "mergeable unknown": Reviewed(5, "carl-esatto"); Pull(ticket, mergeable: null); break;
            case "conflicts": Reviewed(5, "carl-esatto"); Pull(ticket, mergeable: false); break;
            case "OK was for another commit": Reviewed(5, "carl-esatto"); Change(runId, run => run.ClientOkHeadSha = "old000"); break;
            case "approval was for another commit": Reviewed(5, "carl-esatto", commit: "old000"); break;
            case "approval by the App itself": Reviewed(5, AppLogin); break;
            case "approval by another bot": Reviewed(5, "github-actions[bot]"); break;
            case "approval by the pull request's author": Pull(ticket, author: "carl-esatto"); Reviewed(5, "carl-esatto"); break;
            case "approval was dismissed": Reviewed(5, "carl-esatto"); Reviewed(5, "carl-esatto", state: "DISMISSED"); break;
            case "a person asked for changes": Reviewed(5, "carl-esatto"); Reviewed(5, "per-esatto", state: "CHANGES_REQUESTED"); break;
            case "the same person asked for changes after approving": Reviewed(5, "carl-esatto"); Reviewed(5, "carl-esatto", state: "CHANGES_REQUESTED"); break;
            case "pull request closed": Reviewed(5, "carl-esatto"); Pull(ticket, state: "closed"); break;
            case "checks only from another App":
                Reviewed(5, "carl-esatto");
                Github.ChecksBySha[Head].RemoveAll(check => check.Name == "pr-check");
                Check(Head, "pr-check", 999, "success", null);
                break;
            default: throw new InvalidOperationException(missing);
        }

        await Service.MergeReadyAsync(default);

        Assert.Empty(Github.Merges);
        Assert.DoesNotContain(Row(runId).State, new[] { AgentStates.Deploying, AgentStates.Live });
    }

    [Theory]
    [InlineData("a person approved, then only commented")]
    [InlineData("a person asked for changes, then approved")]
    [InlineData("a second person approved after the first asked for changes")]
    public async Task A_change_is_merged_when_the_latest_word_of_every_reviewer_is_not_against_it(string story)
    {
        var (_, runId) = OnTestRun(esattoApproved: false);
        switch (story)
        {
            case "a person approved, then only commented": Reviewed(5, "carl-esatto"); Reviewed(5, "carl-esatto", state: "COMMENTED"); break;
            case "a person asked for changes, then approved": Reviewed(5, "carl-esatto", state: "CHANGES_REQUESTED"); Reviewed(5, "carl-esatto"); break;
            default:
                Reviewed(5, "per-esatto", state: "CHANGES_REQUESTED");
                Reviewed(5, "per-esatto", state: "DISMISSED");
                Reviewed(5, "carl-esatto");
                break;
        }

        await Service.MergeReadyAsync(default);

        Assert.Equal([(5, Head)], Github.Merges);
        Assert.Equal(AgentStates.Deploying, Row(runId).State);
    }

    [Fact]
    public async Task In_the_risky_only_mode_a_clean_approving_review_of_the_exact_commit_stands_in_for_an_Esatto_approval()
    {
        Configure(reviewMode: "RiskyOnly");
        var (_, runId) = OnTestRun(esattoApproved: false);

        await Service.MergeReadyAsync(default);

        Assert.Equal([(5, Head)], Github.Merges);
        Assert.Equal(AgentStates.Deploying, Row(runId).State);
    }

    [Fact]
    public async Task In_the_risky_only_mode_a_review_that_lists_an_important_finding_does_not()
    {
        Configure(reviewMode: "RiskyOnly");
        OnTestRun(esattoApproved: false);
        ReviewResult(important: true);

        await Service.MergeReadyAsync(default);

        Assert.Empty(Github.Merges);
    }

    [Fact]
    public async Task Only_a_change_that_is_on_Test_is_ever_merged()
    {
        foreach (var state in new[] { AgentStates.InReview, AgentStates.Working, AgentStates.Held, AgentStates.NeedsChanges })
        {
            var (_, runId) = Run(state, also: run => (run.ClientOkUtc, run.ClientOkHeadSha) = (Start.UtcDateTime, Head));
            ReviewResult();
            PrCheck();
            Reviewed(5, "carl-esatto");
        }

        await Service.MergeReadyAsync(default);

        Assert.Empty(Github.Merges);
    }

    // ---------- what GitHub answers to the merge

    [Fact]
    public async Task A_merge_GitHub_will_not_do_leaves_the_change_on_Test_with_the_reason_and_is_tried_again_later()
    {
        var (_, runId) = OnTestRun();
        Github.MergeOutcomes.Enqueue(MergeResult.NotMergeable);

        await Service.MergeReadyAsync(default);
        Assert.Equal((AgentStates.OnTest, AgentReasons.MergeNotAllowed), (Row(runId).State, Row(runId).Reason));

        await Service.MergeReadyAsync(default);
        Assert.Equal(2, Github.Merges.Count);
        Assert.Equal((AgentStates.Deploying, null), (Row(runId).State, Row(runId).Reason));
    }

    [Fact]
    public async Task A_merge_GitHub_will_not_do_does_not_stop_the_next_approved_change_from_being_merged_in_the_same_call()
    {
        var (_, refused) = OnTestRun(okAt: Start.UtcDateTime.AddMinutes(1), head: "aaa111", pr: 5);
        var (_, accepted) = OnTestRun(okAt: Start.UtcDateTime.AddMinutes(2), head: "bbb222", pr: 6);
        Github.MergeOutcomes.Enqueue(MergeResult.NotMergeable);

        await Service.MergeReadyAsync(default);

        Assert.Equal([(5, "aaa111"), (6, "bbb222")], Github.Merges);
        Assert.Equal((AgentStates.OnTest, AgentStates.Deploying), (Row(refused).State, Row(accepted).State));
    }

    [Fact]
    public async Task A_merge_that_is_refused_for_good_fails_the_run_and_tells_Esatto()
    {
        var (ticket, runId) = OnTestRun();
        Github.MergeOutcomes.Enqueue(MergeResult.Error);

        await Service.MergeReadyAsync(default);

        Assert.Equal((AgentStates.Failed, AgentReasons.MergeRefused), (Row(runId).State, Row(runId).Reason));
        var raised = Assert.Single(Events.Events);
        Assert.Equal((NotificationEvents.AgentFailed, ticket), (raised.Kind, raised.TicketId));
    }

    [Theory]
    [InlineData("PullRequest")]
    [InlineData("Reviews")]
    [InlineData("CheckRuns")]
    public async Task When_GitHub_does_not_answer_nothing_is_merged_nothing_changes_and_nothing_is_thrown(string failing)
    {
        var (_, runId) = OnTestRun();
        var before = Row(runId);
        Github.Failure = operation => operation == failing ? new GitHubException("GitHub answered 503.", 503, transient: true) : null;

        await Service.MergeReadyAsync(default);

        var row = Row(runId);
        Assert.Equal((before.State, before.Reason, before.UpdatedUtc, before.MergeSha), (row.State, row.Reason, row.UpdatedUtc, row.MergeSha));
        Assert.Empty(Events.Events);
        Assert.Contains(Log.Entries, entry => entry.Level == LogLevel.Warning);
    }

    [Fact]
    public async Task When_GitHub_does_not_answer_the_merge_itself_nothing_is_thrown_no_one_is_told_and_the_change_stays_marked_as_being_merged_until_the_poll_has_looked()
    {
        var (_, runId) = OnTestRun();
        Github.Failure = operation => operation == "Merge" ? new GitHubException("GitHub answered 503.", 503, transient: true) : null;

        await Service.MergeReadyAsync(default);

        var row = Row(runId);
        Assert.Equal((AgentStates.OnTest, AgentReasons.Merging, null), (row.State, row.Reason, row.MergeSha));
        Assert.Empty(Events.Events);
        Assert.Contains(Log.Entries, entry => entry.Level == LogLevel.Warning);
    }

    [Fact]
    public async Task A_new_service_on_the_same_store_merges_what_was_approved_before_the_restart()
    {
        var (_, runId) = OnTestRun(clientOk: false);
        Service.Approve(Row(runId).TicketId);

        await NewService().MergeReadyAsync(default);

        Assert.Equal([(5, Head)], Github.Merges);
        Assert.Equal(AgentStates.Deploying, Row(runId).State);
    }

    [Fact]
    public async Task Without_saved_settings_the_merge_does_nothing()
    {
        OnTestRun();
        var service = new AgentService(
            Agents, Board, Github, new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new Microsoft.AspNetCore.DataProtection.EphemeralDataProtectionProvider()), Time),
            Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log);

        await service.MergeReadyAsync(default);

        Assert.Empty(Github.Calls);
    }
}
