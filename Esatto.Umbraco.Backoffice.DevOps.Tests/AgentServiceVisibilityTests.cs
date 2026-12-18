using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// What a person is shown of a run, and what Esatto is shown of the machinery: the reason of a run is Esatto's (English, it can hold GitHub's
/// words or a model's), a client gets a plain Swedish note for the few reasons that are theirs; whether GitHub can be reached; the runs of a
/// whole board in one call.
/// </summary>
public class AgentServiceVisibilityTests : AgentServiceTestBase
{
    // ---------- the reason, for the one it is meant for

    [Theory]
    [InlineData(AgentStates.Failed, "GitHub answered 502 for /repos/esatto-ab/lindahls/pulls/5: Bad Gateway")]
    [InlineData(AgentStates.Failed, "The writer run ended with failure.")]
    [InlineData(AgentStates.Failed, "Needs a schema change in Views/Start.cshtml and a new NuGet package.")]
    [InlineData(AgentStates.InReview, DeliveryRules.NeedsDecision)]
    [InlineData(AgentStates.OnTest, AgentReasons.CheckFailed)]
    [InlineData(AgentStates.Deploying, DeliveryRules.DeployFailed)]
    public void A_client_is_shown_no_reason_that_is_about_the_machinery_Esatto_is_shown_it_as_it_is(string state, string reason)
    {
        var (ticket, _) = Run(state, Head, 5, run => run.Reason = reason);

        Roles.IsEsatto = false;
        Assert.Null(Service.Run(ticket)!.Reason);

        Roles.IsEsatto = true;
        Assert.Equal(reason, Service.Run(ticket)!.Reason);
    }

    [Theory]
    [InlineData(AgentStates.Queued, "waiting for a free agent")]
    [InlineData(AgentStates.InReview, AgentReasons.ChangeUpdatedApproveAgain)]
    [InlineData(AgentStates.InReview, AgentReasons.ChangeUpdated)]
    [InlineData(AgentStates.Held, AgentReasons.TakenOffTest)]
    [InlineData(AgentStates.Queued, "conflicts with #12")]
    [InlineData(AgentStates.Queued, AgentReasons.ConflictsWithMain)]
    [InlineData(AgentStates.OnTest, AgentReasons.WaitingForApproval)]
    [InlineData(AgentStates.OnTest, AgentReasons.WaitingForCheck)]
    [InlineData(AgentStates.OnTest, AgentReasons.WaitingForMergeable)]
    [InlineData(AgentStates.OnTest, AgentReasons.Merging)]
    public void A_client_is_told_what_is_theirs_in_plain_Swedish_and_nothing_of_the_English_words(string state, string reason)
    {
        var (ticket, _) = Run(state, Head, 5, run => run.Reason = reason);
        Roles.IsEsatto = false;

        var note = Service.Run(ticket)!.Reason;

        Assert.False(string.IsNullOrWhiteSpace(note));
        Assert.NotEqual(reason, note);
        Assert.DoesNotContain("GitHub", note);
        Assert.DoesNotContain("Esatto approval", note);
    }

    // ---------- the runs of a board in one call

    // A client's reason is a Swedish note, so "being merged right now" (when the client may no longer send the change back) is a flag of its own.
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Whether_the_change_is_being_merged_is_told_to_everyone_in_a_flag_of_its_own(bool esatto)
    {
        var (merging, _) = Run(AgentStates.OnTest, Head, 5, run => run.Reason = AgentReasons.Merging);
        var (waiting, _) = Run(AgentStates.OnTest, Head, 6, run => run.Reason = AgentReasons.WaitingForCheck);
        var (plain, _) = Run(AgentStates.OnTest, Head, 7);
        Roles.IsEsatto = esatto;

        Assert.True(Service.Run(merging)!.Merging);
        Assert.False(Service.Run(waiting)!.Merging);
        Assert.False(Service.Run(plain)!.Merging);
        Assert.Equal([true], Service.Runs([merging, waiting, plain]).Where(view => view.Merging).Select(view => view.Merging));
    }

    [Fact]
    public void The_runs_of_many_tickets_come_in_one_call_newest_of_each_and_tickets_without_a_run_are_left_out()
    {
        var (a, oldA) = Run(AgentStates.Failed);
        var (b, runB) = Run(AgentStates.InReview);
        var withoutRun = Ticket();
        var newA = Agents.InTransaction(data => data.Insert(new AgentRunEntity { TicketId = a, State = AgentStates.Working, Branch = $"automate/ticket-{a}", CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime }));
        Github.Calls.Clear();

        var views = Service.Runs([b, a, withoutRun, a, 9999]);

        Assert.Equal([a, b], views.Select(view => view.TicketId).Order());
        Assert.Equal(newA, views.Single(view => view.TicketId == a).RunId);
        Assert.Equal(runB, views.Single(view => view.TicketId == b).RunId);
        Assert.NotEqual(oldA, newA);
        Assert.Empty(Github.Calls); // the board asks for this all the time: it never goes to GitHub
    }

    [Fact]
    public void The_runs_of_a_client_carry_no_pull_request_and_no_cost_like_the_single_run()
    {
        var (ticket, _) = Run(AgentStates.InReview, Head, 5, run => run.CostWriterUsd = 1.5);
        Roles.IsEsatto = false;

        var view = Assert.Single(Service.Runs([ticket]));

        Assert.Null(view.PrNumber);
        Assert.Null(view.PrUrl);
        Assert.Null(view.CostUsd);
    }

    // ---------- can the site reach GitHub?

    [Fact]
    public async Task The_status_says_when_GitHub_was_last_read_and_what_is_wrong_when_it_cannot_be()
    {
        Run(AgentStates.InReview);
        var before = Service.Status();
        Assert.True(before.Configured);
        Assert.Null(before.Problem);
        Assert.Null(before.LastReadUtc);

        await Service.ReconcileAsync(default);
        Assert.Equal(Start.UtcDateTime, Service.Status().LastReadUtc);
        Assert.Null(Service.Status().Problem);

        Time.Advance(TimeSpan.FromMinutes(2));
        Github.Failure = operation => operation == "PullRequest" ? new GitHubException("GitHub answered 401: Bad credentials.", 401, transient: false) : null;
        await Service.ReconcileAsync(default);
        var failing = Service.Status();
        Assert.Equal(Start.UtcDateTime, failing.LastReadUtc); // the last time it worked
        Assert.Contains("Bad credentials", failing.Problem);

        Github.Failure = null;
        Time.Advance(TimeSpan.FromMinutes(2));
        await Service.ReconcileAsync(default);
        var recovered = Service.Status();
        Assert.Null(recovered.Problem);
        Assert.Equal(Now, recovered.LastReadUtc);
    }

    [Fact]
    public void The_status_is_Esattos_alone_and_says_when_nothing_is_set_up()
    {
        Roles.IsEsatto = false;
        Assert.Equal(DevOpsError.Forbidden, Assert.Throws<DevOpsException>(() => Service.Status()).Error);

        Roles.IsEsatto = true;
        var fresh = new AgentService(new InMemoryAgentStore(), Board, Github,
            new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new Microsoft.AspNetCore.DataProtection.EphemeralDataProtectionProvider()), Time),
            Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log);
        Assert.False(fresh.Status().Configured);
    }

    [Fact]
    public void The_status_says_when_the_saved_key_cannot_be_read_any_more()
    {
        Run(AgentStates.InReview);
        var other = new AgentSettingsService(Agents, new AgentKeyVault(new Microsoft.AspNetCore.DataProtection.EphemeralDataProtectionProvider()), Time); // other keys
        var service = new AgentService(Agents, Board, Github, other, Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log);

        var status = service.Status();

        Assert.False(status.Configured);
        Assert.Contains("key", status.Problem, StringComparison.OrdinalIgnoreCase);
    }

}
