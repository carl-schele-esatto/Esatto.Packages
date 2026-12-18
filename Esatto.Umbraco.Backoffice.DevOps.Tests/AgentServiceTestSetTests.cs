using System.Text.Json;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The service's part of Test: what it asks the rebuild workflow for, when, and what it does with the answer. A change is on Test only after a
/// rebuild that deployed and passed the smoke check. Everything is read back from GitHub, so a restart loses nothing.
/// </summary>
public class AgentServiceTestSetTests : AgentServiceTestBase
{
    private const string Rebuild = "test-rebuild.yml";
    private const string TestUrl = "https://lindahls-test.example.com";
    private const string RebuildSha = "mainsha1";

    private int _pr = 20;
    private int _rebuildRun = 7000;

    // A change the agent has finished and that is waiting to be put on Test (or is on it, as chosen).
    private (int TicketId, int RunId) Joined(string state = AgentStates.InReview, int joinedSecondsAgo = 600, string head = Head)
    {
        var made = Run(state, head, _pr++, run => run.JoinedTestUtc = Now.AddSeconds(-joinedSecondsAgo));
        return made;
    }

    private string DispatchedSetId() => Github.Dispatched.Last(call => call.Workflow == Rebuild).Inputs["set_id"];

    private int Rebuilds() => Github.Dispatched.Count(call => call.Workflow == Rebuild);

    private static string ResultJson(string setId, int[] included, bool deployed = true, bool smokeOk = true, string conflicts = "[]", string? failedUrl = null) =>
        $$"""
        { "setId": "{{setId}}", "included": [{{string.Join(",", included)}}], "conflicts": {{conflicts}},
          "deployed": {{(deployed ? "true" : "false")}},
          "smoke": { "ok": {{(smokeOk ? "true" : "false")}}, "failedUrl": {{(failedUrl is null ? "null" : $"\"{failedUrl}\"")}} } }
        """;

    // A rebuild of Test that GitHub shows: its run (titled by the set) and, if given, the check run the workflow posted on its commit.
    private void RebuildRan(string setId, string? resultJson, string status = "completed", string? conclusion = "success", string sha = RebuildSha, int ageSeconds = 60, long appId = AppId)
    {
        var runs = Github.RunsByWorkflow.TryGetValue(Rebuild, out var existing) ? existing : Github.RunsByWorkflow[Rebuild] = [];
        runs.Add(new WorkflowRun(_rebuildRun++, AgentConstants.TestRebuildTitle(setId), status, conclusion, sha, Now.AddSeconds(-ageSeconds), Now.AddSeconds(-ageSeconds + 30)));
        if (resultJson is null) return;
        if (!Github.ChecksBySha.TryGetValue(sha, out var checks)) Github.ChecksBySha[sha] = checks = [];
        checks.Add(new CheckRun(AgentConstants.TestRebuildCheckName, "success", appId, resultJson));
    }

    private Task Poll() => Service.RebuildTestAsync(CancellationToken.None);

    private async Task<string> Dispatch()
    {
        await Poll();
        return DispatchedSetId();
    }

    // ---------------------------------------------------------------- asking for a rebuild

    [Fact]
    public async Task A_change_that_has_just_joined_waits_for_the_batch_before_Test_is_rebuilt()
    {
        Joined(joinedSecondsAgo: 60);

        await Poll();
        Assert.Equal(0, Rebuilds());

        Time.Advance(TimeSpan.FromSeconds(120)); // 180 s since it joined (RebuildBatchSeconds)
        await Poll();
        Assert.Equal(1, Rebuilds());
    }

    [Fact]
    public async Task The_dispatch_carries_the_set_the_branches_with_their_commits_in_join_order_and_the_smoke_pages()
    {
        var (second, _) = Joined(joinedSecondsAgo: 300, head: "bbb222");
        var (first, _) = Joined(joinedSecondsAgo: 900, head: "ccc333");

        await Poll();

        var call = Assert.Single(Github.Dispatched, c => c.Workflow == Rebuild);
        Assert.Equal(new[] { "branches", "set_id", "smoke_pages" }, call.Inputs.Keys.Order().ToArray());
        Assert.Matches("^[0-9a-f]{12}$", call.Inputs["set_id"]);
        var branches = JsonDocument.Parse(call.Inputs["branches"]).RootElement.EnumerateArray()
            .Select(branch => (branch.GetProperty("ticketId").GetInt32(), branch.GetProperty("branch").GetString()!, branch.GetProperty("sha").GetString()!)).ToList();
        Assert.Equal(new[] { (first, $"automate/ticket-{first}", "ccc333"), (second, $"automate/ticket-{second}", "bbb222") }, branches.ToArray());
        Assert.Equal(new[] { "/" }, JsonSerializer.Deserialize<string[]>(call.Inputs["smoke_pages"]));
    }

    [Fact]
    public async Task One_rebuild_is_asked_for_not_one_per_poll_while_GitHub_has_not_shown_the_run_yet()
    {
        Joined();

        await Poll();
        Time.Advance(TimeSpan.FromSeconds(30));
        await Poll();
        Time.Advance(TimeSpan.FromSeconds(30));
        await Poll();

        Assert.Equal(1, Rebuilds());
    }

    [Fact]
    public async Task If_GitHub_never_shows_the_run_the_set_is_asked_for_again_after_a_while()
    {
        Joined();

        await Poll();
        Time.Advance(TimeSpan.FromMinutes(5));
        await Poll();

        Assert.Equal(2, Rebuilds());
    }

    [Theory]
    [InlineData("queued")]
    [InlineData("in_progress")]
    public async Task Nothing_is_asked_for_while_a_rebuild_is_running_even_if_the_set_has_changed(string status)
    {
        Joined();
        RebuildRan("0123456789ab", null, status, conclusion: null);

        await Poll();

        Assert.Equal(0, Rebuilds());
    }

    [Fact]
    public async Task The_set_that_is_already_on_Test_is_not_built_again()
    {
        var (ticket, _) = Joined();
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [ticket]));

        await Poll();
        await Poll();

        Assert.Equal(1, Rebuilds());
    }

    [Fact]
    public async Task Nobody_is_asked_anything_when_there_are_no_runs_at_all()
    {
        await Poll();

        Assert.Empty(Github.Calls);
    }

    [Fact]
    public async Task Without_agent_settings_nothing_happens()
    {
        var bare = new AgentService(new InMemoryAgentStore(), Board, Github, new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new Microsoft.AspNetCore.DataProtection.EphemeralDataProtectionProvider()), Time),
            Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log);

        await bare.RebuildTestAsync(CancellationToken.None);

        Assert.Empty(Github.Calls);
    }

    // ---------------------------------------------------------------- what the result does

    [Fact]
    public async Task A_change_is_on_Test_and_the_client_is_told_only_after_a_rebuild_that_deployed_and_passed_the_smoke_check()
    {
        var (ticket, runId) = Joined();
        WriterResult(pages: "[\"/om-oss\"]");
        ReviewResult();
        PrCheck();
        await Service.ReconcileAsync(CancellationToken.None); // the site has read what the writer said
        var setId = await Dispatch();
        Assert.Equal(AgentStates.InReview, Row(runId).State);
        Assert.DoesNotContain(Events.Events, e => e.Kind == NotificationEvents.AgentReadyOnTest);

        RebuildRan(setId, ResultJson(setId, [ticket]));
        await Poll();

        Assert.Equal((AgentStates.OnTest, null), (Row(runId).State, Row(runId).Reason));
        var told = Assert.Single(Events.Events, e => e.Kind == NotificationEvents.AgentReadyOnTest);
        Assert.Equal(ticket, told.TicketId);
        Assert.Equal([$"{TestUrl}/om-oss"], told.Links);
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    public async Task A_rebuild_that_did_not_deploy_or_did_not_pass_the_smoke_check_puts_nothing_on_Test(bool deployed, bool smokeOk)
    {
        var (ticket, runId) = Joined();
        var setId = await Dispatch();

        RebuildRan(setId, ResultJson(setId, [ticket], deployed, smokeOk, failedUrl: "https://lindahls-test.example.com/"));
        await Poll();

        Assert.NotEqual(AgentStates.OnTest, Row(runId).State); // (a lone new change in a failed set is the one that broke Test: see below)
        Assert.DoesNotContain(Events.Events, e => e.Kind == NotificationEvents.AgentReadyOnTest);
    }

    [Fact]
    public async Task A_result_from_anyone_but_the_agents_app_is_not_believed()
    {
        var (ticket, runId) = Joined();
        var setId = await Dispatch();

        RebuildRan(setId, ResultJson(setId, [ticket]), appId: AppId + 1);
        await Poll();

        Assert.Equal(AgentStates.InReview, Row(runId).State);
    }

    [Fact]
    public async Task A_result_for_another_set_than_the_run_it_came_from_is_not_believed()
    {
        var (ticket, runId) = Joined();
        var setId = await Dispatch();

        RebuildRan(setId, ResultJson("ffffffffffff", [ticket]));
        await Poll();

        Assert.Equal(AgentStates.InReview, Row(runId).State);
    }

    [Fact]
    public async Task When_several_rebuilds_ran_on_the_same_commit_each_is_read_by_its_own_set()
    {
        var (ticket, runId) = Joined();
        var setId = await Dispatch();
        RebuildRan("aaaaaaaaaaaa", ResultJson("aaaaaaaaaaaa", [ticket], deployed: false, smokeOk: false), ageSeconds: 3000);
        RebuildRan(setId, ResultJson(setId, [ticket]), ageSeconds: 60);

        await Poll();

        Assert.Equal(AgentStates.OnTest, Row(runId).State);
    }

    [Fact]
    public async Task A_change_that_got_a_new_commit_while_the_set_was_built_is_not_put_on_Test_by_that_result()
    {
        var (ticket, runId) = Joined();
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [ticket]));
        Change(runId, run => run.HeadSha = "newcommit"); // it left the set and came back at another commit

        await Poll();

        Assert.Equal(AgentStates.InReview, Row(runId).State);
    }

    [Fact]
    public async Task A_change_that_joined_after_the_rebuild_began_waits_for_the_next_one()
    {
        var (first, firstRun) = Joined(joinedSecondsAgo: 900);
        var setId = await Dispatch();
        var (_, lateRun) = Joined(joinedSecondsAgo: 10);
        RebuildRan(setId, ResultJson(setId, [first]));

        await Poll();

        Assert.Equal((AgentStates.OnTest, AgentStates.InReview), (Row(firstRun).State, Row(lateRun).State));
        Assert.Equal(1, Rebuilds()); // the late one has not waited out the batch yet
    }

    [Fact]
    public async Task A_rebuild_that_ended_without_a_usable_result_counts_as_failed_and_the_same_set_is_not_asked_for_again()
    {
        var (_, runId) = Joined();
        var setId = await Dispatch();
        RebuildRan(setId, resultJson: null, conclusion: "failure");

        await Poll();
        await Poll();

        Assert.Equal(AgentStates.InReview, Row(runId).State);
        Assert.Equal(1, Rebuilds());
    }

    // ---------------------------------------------------------------- conflicts

    [Fact]
    public async Task A_change_that_did_not_merge_into_Test_is_queued_with_the_reason_and_left_out_of_the_next_set()
    {
        var (first, firstRun) = Joined(joinedSecondsAgo: 900);
        var (second, secondRun) = Joined(joinedSecondsAgo: 800);
        Change(secondRun, run => (run.ClientOkUtc, run.ClientOkHeadSha, run.ClientOkByKey) = (Now, Head, Me));
        var setId = await Dispatch();

        RebuildRan(setId, ResultJson(setId, [first], conflicts: $$"""[ { "ticketId": {{second}}, "reason": "conflicts with #{{first}}" } ]"""));
        await Poll();

        var conflicted = Row(secondRun);
        Assert.Equal((AgentStates.Queued, $"conflicts with #{first}", null), (conflicted.State, conflicted.Reason, conflicted.JoinedTestUtc));
        Assert.Null(conflicted.ClientOkUtc);
        Assert.Equal(AgentStates.OnTest, Row(firstRun).State);
        Assert.DoesNotContain(Events.Events, e => e.Kind == NotificationEvents.AgentReadyOnTest && e.TicketId == second);
    }

    [Fact]
    public async Task A_change_waiting_out_a_conflict_is_never_handed_to_the_writer_again_by_the_queue()
    {
        var (first, _) = Joined(joinedSecondsAgo: 900);
        var (second, secondRun) = Joined(joinedSecondsAgo: 800);
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [first], conflicts: $$"""[ { "ticketId": {{second}}, "reason": "conflicts with #{{first}}" } ]"""));
        await Poll();
        Github.Dispatched.Clear();

        await Service.DispatchQueuedAsync(CancellationToken.None);

        Assert.Empty(Github.Dispatched);
        Assert.Equal(AgentStates.Queued, Row(secondRun).State);
    }

    [Fact]
    public async Task A_reason_that_is_not_a_conflict_sentence_cannot_make_the_change_dispatchable()
    {
        var (first, _) = Joined(joinedSecondsAgo: 900);
        var (second, secondRun) = Joined(joinedSecondsAgo: 800);
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [first], conflicts: $$"""[ { "ticketId": {{second}}, "reason": "waiting for a free agent" } ]"""));

        await Poll();
        Github.Dispatched.Clear();
        await Service.DispatchQueuedAsync(CancellationToken.None);

        Assert.Equal(AgentStates.Queued, Row(secondRun).State);
        Assert.NotEqual(AgentReasons.WaitingForAgent, Row(secondRun).Reason);
        Assert.Empty(Github.Dispatched);
    }

    [Fact]
    public async Task When_the_change_it_conflicted_with_has_left_Test_the_conflicting_change_joins_again()
    {
        var (first, firstRun) = Joined(joinedSecondsAgo: 900);
        var (_, secondRun) = Joined(joinedSecondsAgo: 800);
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [first], conflicts: $$"""[ { "ticketId": {{Row(secondRun).TicketId}}, "reason": "conflicts with #{{first}}" } ]"""));
        await Poll();
        Assert.Equal(AgentStates.Queued, Row(secondRun).State); // still behind the first one

        Change(firstRun, run => (run.State, run.FinishedUtc) = (AgentStates.Live, Now));
        Time.Advance(TimeSpan.FromSeconds(30));
        await Poll();

        var back = Row(secondRun);
        Assert.Equal((AgentStates.InReview, Now), (back.State, back.JoinedTestUtc));
    }

    [Fact]
    public async Task A_change_that_clashed_with_main_stays_queued_until_an_Esatto_person_reruns_it()
    {
        var (first, _) = Joined(joinedSecondsAgo: 900);
        var (second, secondRun) = Joined(joinedSecondsAgo: 800);
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [first], conflicts: $$"""[ { "ticketId": {{second}}, "reason": "conflicts with main" } ]"""));

        await Poll();
        Time.Advance(TimeSpan.FromMinutes(10));
        await Poll();

        Assert.Equal((AgentStates.Queued, "conflicts with main"), (Row(secondRun).State, Row(secondRun).Reason));
    }

    // ---------------------------------------------------------------- failures

    [Fact]
    public async Task A_single_new_change_that_fails_the_smoke_check_is_failed_with_the_address_and_what_was_verified_stays_on_Test()
    {
        var (verified, verifiedRun) = Joined(AgentStates.OnTest, joinedSecondsAgo: 3000);
        var (culprit, culpritRun) = Joined(joinedSecondsAgo: 600);
        var setId = await Dispatch();

        RebuildRan(setId, ResultJson(setId, [verified, culprit], smokeOk: false, failedUrl: "https://lindahls-test.example.com/om-oss"));
        await Poll();

        var failed = Row(culpritRun);
        Assert.Equal(AgentStates.Failed, failed.State);
        Assert.Contains("broke Test", failed.Reason);
        Assert.Contains("https://lindahls-test.example.com/om-oss", failed.Reason);
        var told = Assert.Single(Events.Events, e => e.Kind == NotificationEvents.AgentFailed);
        Assert.Equal(culprit, told.TicketId);
        Assert.Equal(AgentStates.OnTest, Row(verifiedRun).State);
    }

    [Fact]
    public async Task After_the_culprit_is_failed_the_rest_are_built_again_without_it()
    {
        var (verified, _) = Joined(AgentStates.OnTest, joinedSecondsAgo: 3000);
        var (culprit, _) = Joined(joinedSecondsAgo: 600);
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [verified, culprit], smokeOk: false), ageSeconds: 60);

        await Poll();

        Assert.Equal(2, Rebuilds());
        var branches = JsonDocument.Parse(Github.Dispatched.Last(c => c.Workflow == Rebuild).Inputs["branches"]).RootElement.EnumerateArray().Select(b => b.GetProperty("ticketId").GetInt32());
        Assert.Equal([verified], branches);
    }

    [Fact]
    public async Task Several_new_changes_that_fail_together_are_tried_one_at_a_time_and_nobody_is_failed_yet()
    {
        var (verified, _) = Joined(AgentStates.OnTest, joinedSecondsAgo: 3000);
        var (older, olderRun) = Joined(joinedSecondsAgo: 900);
        var (newer, newerRun) = Joined(joinedSecondsAgo: 700);
        var setId = await Dispatch();

        RebuildRan(setId, ResultJson(setId, [verified, older, newer], smokeOk: false));
        await Poll();

        Assert.Equal((AgentStates.InReview, AgentStates.InReview), (Row(olderRun).State, Row(newerRun).State));
        Assert.DoesNotContain(Events.Events, e => e.Kind == NotificationEvents.AgentFailed);
        Assert.Equal(2, Rebuilds());
        var branches = JsonDocument.Parse(Github.Dispatched.Last(c => c.Workflow == Rebuild).Inputs["branches"]).RootElement.EnumerateArray().Select(b => b.GetProperty("ticketId").GetInt32());
        Assert.Equal([verified, older], branches);
    }

    [Fact]
    public async Task A_failure_with_nobody_new_in_the_set_fails_nobody_and_is_not_built_again_until_the_set_changes()
    {
        var (verified, verifiedRun) = Joined(AgentStates.OnTest, joinedSecondsAgo: 3000);
        var setId = await Dispatch(); // a rebuild nobody needed to wait for: the set got different from what is there
        RebuildRan(setId, ResultJson(setId, [verified], deployed: false, smokeOk: false));

        await Poll();
        await Poll();

        Assert.Equal(AgentStates.OnTest, Row(verifiedRun).State);
        Assert.Equal(1, Rebuilds());
        Assert.DoesNotContain(Events.Events, e => e.Kind == NotificationEvents.AgentFailed);
    }

    // ---------------------------------------------------------------- leaving Test

    [Fact]
    public async Task When_the_last_change_leaves_Test_the_set_is_empty_and_that_is_built()
    {
        var (ticket, runId) = Joined(AgentStates.OnTest);
        Run(AgentStates.Working); // keeps the poll going: something else is active
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [ticket]));
        Github.Dispatched.Clear();

        Change(runId, run => (run.State, run.FinishedUtc) = (AgentStates.Live, Now)); // merged and deployed

        await Poll();

        var call = Assert.Single(Github.Dispatched, c => c.Workflow == Rebuild);
        Assert.Equal("[]", call.Inputs["branches"]);
    }

    [Fact]
    public async Task A_change_whose_pull_request_was_closed_drops_out_and_the_next_set_is_planned_without_it()
    {
        var (first, firstRun) = Joined(AgentStates.OnTest, joinedSecondsAgo: 3000);
        var (second, _) = Joined(AgentStates.OnTest, joinedSecondsAgo: 2900);
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [first, second]));
        Github.Dispatched.Clear();
        Pull(first, pr: Row(firstRun).PrNumber!.Value, state: "closed", merged: false);
        await Service.ReconcileAsync(CancellationToken.None); // the poll sees the closed pull request

        await Poll();

        Assert.NotEqual(AgentStates.OnTest, Row(firstRun).State);
        var branches = JsonDocument.Parse(Assert.Single(Github.Dispatched, c => c.Workflow == Rebuild).Inputs["branches"]).RootElement.EnumerateArray().Select(b => b.GetProperty("ticketId").GetInt32());
        Assert.Equal([second], branches);
    }

    // ---------------------------------------------------------------- Test is stuck

    [Fact]
    public async Task A_rebuild_that_failed_with_nobody_new_to_blame_is_shown_to_Esatto_mailed_once_and_can_be_asked_for_again()
    {
        var (ticket, _) = Joined();
        var setId = await Dispatch();
        RebuildRan(setId, null); // it ended without a result anybody can believe: counted as failed, nobody named

        await Poll();
        await Poll();

        Assert.Equal(1, Rebuilds());
        Assert.NotNull(Service.Status().TestProblem);
        var told = Assert.Single(Events.Events, e => e.Kind == NotificationEvents.AgentFailed);
        Assert.Equal(ticket, told.TicketId);

        Service.RebuildTestNow();
        await Poll();

        Assert.Equal(2, Rebuilds());
        Assert.Equal(setId, DispatchedSetId());
        Assert.Null(Service.Status().TestProblem);
    }

    [Fact]
    public async Task A_failed_rebuild_of_changes_that_are_all_on_Test_already_is_shown_in_the_status_and_mails_nobody()
    {
        var (first, _) = Joined(AgentStates.OnTest, joinedSecondsAgo: 3000);
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [first], deployed: false, smokeOk: false));

        await Poll();

        Assert.NotNull(Service.Status().TestProblem);
        Assert.Empty(Events.Events);
    }

    [Fact]
    public async Task A_rebuild_that_is_asked_for_again_with_nothing_to_build_asks_for_nothing_and_the_ask_is_Esattos_alone()
    {
        Roles.IsEsatto = false;
        Assert.Equal(DevOpsError.Forbidden, Assert.Throws<DevOpsException>(() => Service.RebuildTestNow()).Error);

        Roles.IsEsatto = true;
        Run(AgentStates.Held);
        Service.RebuildTestNow();
        await Poll();

        Assert.Equal(0, Rebuilds());
    }

    [Fact]
    public async Task Test_is_not_shown_as_stuck_while_a_change_is_being_tried_alone_after_a_failure()
    {
        var (first, _) = Joined(joinedSecondsAgo: 900);
        var (second, _) = Joined(joinedSecondsAgo: 800);
        var setId = await Dispatch();
        RebuildRan(setId, ResultJson(setId, [first, second], deployed: true, smokeOk: false, failedUrl: "https://lindahls-test.example.com/"));

        await Poll();

        Assert.Null(Service.Status().TestProblem);
        Assert.Equal(2, Rebuilds()); // the oldest, alone
    }

    // ---------------------------------------------------------------- GitHub trouble

    [Fact]
    public async Task When_GitHub_cannot_be_read_nothing_changes_and_it_is_logged_once()
    {
        var (_, runId) = Joined();
        Github.Failure = operation => operation == "WorkflowRuns" ? new HttpRequestException("down") : null;

        await Poll();
        await Poll();

        Assert.Equal(AgentStates.InReview, Row(runId).State);
        Assert.Equal(0, Rebuilds());
        Assert.Equal(1, Log.Entries.Count(entry => entry.Level == Microsoft.Extensions.Logging.LogLevel.Warning));
    }

    [Fact]
    public async Task When_the_dispatch_fails_it_is_tried_again_at_the_next_poll()
    {
        Joined();
        var fail = true;
        Github.Failure = operation => operation == "Dispatch" && fail ? new HttpRequestException("down") : null;

        await Poll();
        Assert.Equal(0, Rebuilds());

        fail = false;
        await Poll();
        Assert.Equal(1, Rebuilds());
    }
}
