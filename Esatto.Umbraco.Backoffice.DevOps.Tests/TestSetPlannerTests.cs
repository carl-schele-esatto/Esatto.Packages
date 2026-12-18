using System.Text.RegularExpressions;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class TestSetPlannerTests
{
    private static readonly DateTime Now = new(2026, 12, 17, 10, 0, 0, DateTimeKind.Utc);
    private static readonly TimeSpan Batch = TimeSpan.FromSeconds(180);

    private static AgentRunEntity Cand(int ticket, string state = AgentStates.InReview, int joinedSecondsAgo = 600, string? head = null) => new()
    {
        Id = ticket, TicketId = ticket, State = state, Branch = $"automate/ticket-{ticket}", HeadSha = head ?? $"head{ticket:D3}",
        JoinedTestUtc = Now.AddSeconds(-joinedSecondsAgo), CreatedUtc = Now.AddHours(-2), UpdatedUtc = Now.AddHours(-1),
    };

    private static TestSetResult Result(
        string setId, int[] included, bool deployed = true, bool smokeOk = true, (int, string)[]? conflicts = null, string? failedUrl = null) =>
        new(setId, included, conflicts ?? [], deployed, smokeOk, failedUrl);

    private static string IdOf(params AgentRunEntity[] runs) => TestSetPlanner.Plan(runs, null, false, Now, Batch).SetId;

    private static TestSetPlan Plan(IReadOnlyList<AgentRunEntity> candidates, TestSetResult? last = null, bool running = false) =>
        TestSetPlanner.Plan(candidates, last, running, Now, Batch);

    // ---------- what is in the set, and its id

    [Fact]
    public void The_set_is_in_the_order_the_changes_joined()
    {
        var plan = Plan([Cand(3, joinedSecondsAgo: 300), Cand(1, joinedSecondsAgo: 900), Cand(2, joinedSecondsAgo: 600)]);

        Assert.Equal([(1, "automate/ticket-1"), (2, "automate/ticket-2"), (3, "automate/ticket-3")], plan.Branches);
    }

    [Fact]
    public void Changes_that_joined_at_the_same_moment_keep_the_order_of_their_runs()
    {
        var plan = Plan([Cand(2, joinedSecondsAgo: 600), Cand(1, joinedSecondsAgo: 600)]);

        Assert.Equal([1, 2], plan.Branches.Select(branch => branch.TicketId));
    }

    [Fact]
    public void The_set_id_is_twelve_lowercase_hex_characters_and_stable_for_the_same_branches_in_the_same_order_at_the_same_commits()
    {
        var first = IdOf(Cand(1), Cand(2));
        var again = IdOf(Cand(1), Cand(2));

        Assert.Matches(new Regex("^[0-9a-f]{12}$"), first);
        Assert.Equal(first, again);
    }

    [Fact]
    public void A_different_order_a_different_branch_or_a_different_commit_is_a_different_set()
    {
        var baseline = IdOf(Cand(1, joinedSecondsAgo: 900), Cand(2, joinedSecondsAgo: 600));

        Assert.NotEqual(baseline, IdOf(Cand(1, joinedSecondsAgo: 600), Cand(2, joinedSecondsAgo: 900)));
        Assert.NotEqual(baseline, IdOf(Cand(1, joinedSecondsAgo: 900), Cand(3, joinedSecondsAgo: 600)));
        Assert.NotEqual(baseline, IdOf(Cand(1, joinedSecondsAgo: 900), Cand(2, joinedSecondsAgo: 600, head: "other00")));
        Assert.NotEqual(baseline, IdOf(Cand(1, joinedSecondsAgo: 900)));
    }

    [Fact]
    public void The_time_a_change_joined_is_not_part_of_the_id_only_its_place_in_line()
    {
        Assert.Equal(IdOf(Cand(1, joinedSecondsAgo: 900), Cand(2, joinedSecondsAgo: 600)), IdOf(Cand(1, joinedSecondsAgo: 800), Cand(2, joinedSecondsAgo: 100)));
    }

    [Theory]
    [InlineData(AgentStates.Queued)]
    [InlineData(AgentStates.Working)]
    [InlineData(AgentStates.Held)]
    [InlineData(AgentStates.NeedsChanges)]
    [InlineData(AgentStates.Deploying)]
    [InlineData(AgentStates.Live)]
    [InlineData(AgentStates.Failed)]
    public void Only_changes_in_review_or_on_Test_can_be_in_the_set(string state)
    {
        var plan = Plan([Cand(1), Cand(2, state)]);

        Assert.Equal([1], plan.Branches.Select(branch => branch.TicketId));
    }

    [Fact]
    public void A_change_that_has_not_joined_is_not_in_the_set()
    {
        var notJoined = Cand(2);
        notJoined.JoinedTestUtc = null;

        Assert.Equal([1], Plan([Cand(1), notJoined]).Branches.Select(branch => branch.TicketId));
    }

    // ---------- when a rebuild is due

    [Fact]
    public void A_rebuild_is_due_only_once_the_batch_has_passed_since_the_newest_join()
    {
        Assert.False(Plan([Cand(1), Cand(2, joinedSecondsAgo: 179)]).RebuildDue);
        Assert.True(Plan([Cand(1), Cand(2, joinedSecondsAgo: 180)]).RebuildDue);
    }

    [Fact]
    public void A_rebuild_is_never_due_while_one_is_running()
    {
        Assert.False(Plan([Cand(1)], running: true).RebuildDue);
    }

    [Fact]
    public void The_set_that_is_already_there_is_not_built_again()
    {
        var candidates = new[] { Cand(1, AgentStates.OnTest), Cand(2, AgentStates.OnTest) };
        var last = Result(IdOf(candidates), [1, 2]);

        Assert.False(Plan(candidates, last).RebuildDue);
    }

    [Fact]
    public void A_set_that_only_got_smaller_is_due_at_once_because_there_is_nobody_new_to_wait_for()
    {
        var before = new[] { Cand(1, AgentStates.OnTest), Cand(2, AgentStates.OnTest), Cand(3, AgentStates.OnTest) };
        var last = Result(IdOf(before), [1, 2, 3]);

        var plan = Plan([before[0], before[1]], last);

        Assert.True(plan.RebuildDue);
        Assert.Equal([1, 2], plan.Branches.Select(branch => branch.TicketId));
    }

    [Fact]
    public void A_set_that_only_got_smaller_is_due_at_once_even_when_what_is_left_joined_a_moment_ago()
    {
        var before = new[] { Cand(1, AgentStates.OnTest, joinedSecondsAgo: 10), Cand(2, AgentStates.OnTest, joinedSecondsAgo: 5) };
        var last = Result(IdOf(before), [1, 2]);

        Assert.True(Plan([before[0]], last).RebuildDue);
    }

    [Fact]
    public void A_new_change_still_waits_for_the_batch_however_long_the_others_have_been_on_Test()
    {
        var onTest = Cand(1, AgentStates.OnTest, joinedSecondsAgo: 5000);
        var last = Result(IdOf(onTest), [1]);

        Assert.False(Plan([onTest, Cand(2, joinedSecondsAgo: 10)], last).RebuildDue);
        Assert.True(Plan([onTest, Cand(2, joinedSecondsAgo: 180)], last).RebuildDue);
    }

    [Fact]
    public void A_set_whose_commit_changed_is_not_the_set_that_is_there()
    {
        var there = new[] { Cand(1, AgentStates.OnTest) };
        var last = Result(IdOf(there), [1]);

        Assert.True(Plan([Cand(1, AgentStates.OnTest, head: "moved00")], last).RebuildDue);
    }

    [Fact]
    public void An_empty_candidate_list_plans_an_empty_set_which_is_a_rebuild_when_something_is_on_Test()
    {
        var last = Result("abcdefabcdef", [1, 2]);

        var plan = Plan([], last);

        Assert.Empty(plan.Branches);
        Assert.Matches(new Regex("^[0-9a-f]{12}$"), plan.SetId);
        Assert.True(plan.RebuildDue);
    }

    [Fact]
    public void An_empty_candidate_list_is_nothing_to_do_when_Test_was_never_built_or_is_already_empty()
    {
        Assert.False(Plan([], null).RebuildDue);

        var empty = Plan([], null).SetId;
        Assert.False(Plan([], Result(empty, [])).RebuildDue);
    }

    // ---------- conflicts

    [Fact]
    public void A_change_that_conflicted_is_left_out_while_the_change_it_conflicts_with_is_in_the_set()
    {
        var last = Result("aaaaaaaaaaaa", [12, 14], conflicts: [(13, "conflicts with #12")]);

        var plan = Plan([Cand(12), Cand(13), Cand(14)], last);

        Assert.Equal([12, 14], plan.Branches.Select(branch => branch.TicketId));
        Assert.Equal([13], plan.Excluded);
    }

    [Fact]
    public void A_change_that_conflicted_comes_back_once_its_blocker_has_left()
    {
        var last = Result("aaaaaaaaaaaa", [12, 14], conflicts: [(13, "conflicts with #12")]);

        var plan = Plan([Cand(13), Cand(14)], last);

        Assert.Equal([13, 14], plan.Branches.Select(branch => branch.TicketId));
        Assert.Empty(plan.Excluded);
    }

    [Fact]
    public void A_conflict_that_names_no_other_change_keeps_the_change_out()
    {
        var last = Result("aaaaaaaaaaaa", [14], conflicts: [(13, "conflicts with main")]);

        var plan = Plan([Cand(13), Cand(14)], last);

        Assert.Equal([14], plan.Branches.Select(branch => branch.TicketId));
        Assert.Equal([13], plan.Excluded);
    }

    // ---------- a set that did not deploy or did not pass the smoke check

    [Theory]
    [InlineData(true, false)] // deployed, smoke failed
    [InlineData(false, false)] // did not deploy
    public void After_a_failure_with_several_new_changes_the_next_set_is_what_was_verified_plus_the_oldest_new_change(bool deployed, bool smokeOk)
    {
        var verified = Cand(1, AgentStates.OnTest, joinedSecondsAgo: 3000);
        var (b, c, d) = (Cand(2, joinedSecondsAgo: 900), Cand(3, joinedSecondsAgo: 800), Cand(4, joinedSecondsAgo: 700));
        var last = Result("aaaaaaaaaaaa", [1, 2, 3, 4], deployed, smokeOk);

        var plan = Plan([verified, c, d, b], last);

        Assert.Equal([1, 2], plan.Branches.Select(branch => branch.TicketId));
        Assert.Equal([3, 4], plan.Excluded);
        Assert.True(plan.RebuildDue);
    }

    [Fact]
    public void Once_that_one_is_verified_the_rest_are_tried_together_again_and_then_one_at_a_time_if_that_fails()
    {
        var (a, b) = (Cand(1, AgentStates.OnTest, joinedSecondsAgo: 3000), Cand(2, AgentStates.OnTest, joinedSecondsAgo: 900));
        var (c, d) = (Cand(3, joinedSecondsAgo: 800), Cand(4, joinedSecondsAgo: 700));

        var afterSuccess = Plan([a, b, c, d], Result(IdOf(a, b), [1, 2]));
        Assert.Equal([1, 2, 3, 4], afterSuccess.Branches.Select(branch => branch.TicketId));

        var afterSecondFailure = Plan([a, b, c, d], Result("aaaaaaaaaaaa", [1, 2, 3, 4], smokeOk: false));
        Assert.Equal([1, 2, 3], afterSecondFailure.Branches.Select(branch => branch.TicketId));
        Assert.Equal([4], afterSecondFailure.Excluded);
    }

    [Fact]
    public void A_failure_with_a_single_new_change_does_not_narrow_further_and_does_not_loop()
    {
        var verified = Cand(1, AgentStates.OnTest);
        var single = Cand(2);
        var set = new[] { verified, single };
        var last = Result(IdOf(set), [1, 2], smokeOk: false);

        var plan = Plan(set, last);

        Assert.Equal([1, 2], plan.Branches.Select(branch => branch.TicketId));
        Assert.False(plan.RebuildDue); // the same set that just failed; the service deals with the one new change
    }

    [Fact]
    public void A_failure_does_not_stop_a_smaller_set_from_being_built()
    {
        var a = Cand(1, AgentStates.OnTest);
        var last = Result("aaaaaaaaaaaa", [1, 2], smokeOk: false);

        var plan = Plan([a], last);

        Assert.True(plan.RebuildDue);
        Assert.Equal([1], plan.Branches.Select(branch => branch.TicketId));
    }

    // ---------- asking again on purpose (a person pressed "rebuild Test")

    [Fact]
    public void A_rebuild_asked_for_on_purpose_is_due_even_for_the_set_that_is_already_there_or_has_just_failed()
    {
        var run = Cand(1, joinedSecondsAgo: 600);
        var id = IdOf(run);
        var failed = Result(id, [1], deployed: false, smokeOk: false);

        Assert.False(TestSetPlanner.Plan([run], failed, false, Now, Batch).RebuildDue);
        Assert.True(TestSetPlanner.Plan([run], failed, false, Now, Batch, force: true).RebuildDue);
        Assert.True(TestSetPlanner.Plan([run], Result(id, [1]), false, Now, Batch, force: true).RebuildDue);
    }

    [Fact]
    public void A_rebuild_asked_for_on_purpose_still_waits_for_the_one_that_runs_and_never_builds_an_empty_set()
    {
        Assert.False(TestSetPlanner.Plan([Cand(1)], null, true, Now, Batch, force: true).RebuildDue);
        Assert.False(TestSetPlanner.Plan([], null, false, Now, Batch, force: true).RebuildDue);
    }
}
