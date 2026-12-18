namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>Who has to approve before a change is merged to Live. Stored as text in the settings (<c>ReviewMode</c>).</summary>
public enum AgentReviewMode
{
    /// <summary>An Esatto person always approves the pull request. The default: the client cannot judge code.</summary>
    AlwaysAsk,

    /// <summary>A clean, approving review of the exact commit stands in for the Esatto approval.</summary>
    RiskyOnly,
}

/// <summary>
/// The writer side. <paramref name="Status"/> is <c>queued</c>, <c>in_progress</c> or <c>completed</c>; <paramref name="Conclusion"/> is
/// GitHub's (<c>success</c>, <c>failure</c>, <c>cancelled</c>, <c>timed_out</c>…) once completed; <paramref name="Result"/> is the parsed
/// <c>agent-writer</c> check run, null until the writer has posted one (or when it was unusable).
/// </summary>
public sealed record WriterFacts(string Status, string? Conclusion, WriterResult? Result)
{
    /// <summary>
    /// GitHub was asked and has no workflow run for this run (yet). Not the same as a null <see cref="GitHubFacts.Writer"/>, which means GitHub
    /// could not be asked: only this one can ever fail a run for never starting.
    /// </summary>
    public const string NotFound = "not_found";
}

/// <summary>The pull request as GitHub reports it. <c>Mergeable</c> and <c>CheckGreen</c> are null while GitHub has not decided.</summary>
public sealed record PullFacts(int Number, string HeadSha, string State, bool Merged, bool? Mergeable, bool? CheckGreen);

/// <summary>
/// The parsed <c>agent-review</c> check run for <paramref name="HeadSha"/> (see <see cref="AgentResults.ParseReview"/>). <paramref name="CostUsd"/>
/// is the reviewer's cost so far, so the run can show what the review cost.
/// </summary>
public sealed record ReviewFacts(string Verdict, int Round, int ImportantFindings, string HeadSha, double CostUsd = 0);

/// <summary>The deploy to Live that follows a merge (null: not found yet).</summary>
public sealed record DeployFacts(string Status, string? Conclusion);

/// <summary>
/// Everything one look at GitHub tells about a run. A part that is null is "not known", never "does not exist": the rules leave the state
/// alone for it, so a GitHub outage or a rate limit cannot flip a run.
/// </summary>
public sealed record GitHubFacts(
    WriterFacts? Writer, PullFacts? Pull, ReviewFacts? Review, bool EsattoApproved, DeployFacts? LiveDeploy, DateTime? WriterFinishedUtc);

/// <summary>What the rules say about a run. <paramref name="ReadyForTest"/>: the change may join Test (the service then rebuilds Test).</summary>
public sealed record Transition(string State, string? Reason, bool ReadyForTest = false);

/// <summary>
/// The delivery rules as pure functions of the run row and what GitHub says. No I/O and no clock but <c>now</c>, so every row of the table is a
/// plain test. The site calls these from the poll and before a merge; nothing else decides a state.
/// </summary>
public static class DeliveryRules
{
    /// <summary>How long after the writer finished a review may be missing before it counts as late.</summary>
    public static readonly TimeSpan ReviewDeadline = TimeSpan.FromMinutes(30);

    /// <summary>How long after a dispatch the writer's workflow run may stay unseen on GitHub before the run is taken as never started.</summary>
    public static readonly TimeSpan StartDeadline = TimeSpan.FromMinutes(10);

    public const string NeverStarted = "The agent never started on GitHub.";
    public const string NoPullRequest = "The agent finished without opening a pull request.";
    public const string NeedsDecision = "Needs an Esatto decision.";
    public const string ReviewLate = "The review is late. Needs an Esatto decision.";
    public const string PullRequestClosed = "The pull request was closed.";
    public const string DeployFailed = "The deploy failed.";
    public const string DeployLate = "The deploy to Live has not finished. Esatto has been told.";

    /// <summary>How long after the merge the deploy to Live may take before the run says so (it goes on being followed).</summary>
    public static readonly TimeSpan DeployDeadline = TimeSpan.FromMinutes(60);

    /// <summary>
    /// The state a run should be in. Only runs the poll still follows (Working, InReview, OnTest, Deploying) move; the rest are left as they are.
    /// A merged or closed pull request settles any of those four first, because it is the one fact that beats everything else.
    /// </summary>
    public static Transition Next(AgentRunEntity run, GitHubFacts facts, DateTime now)
    {
        if (run.State is not (AgentStates.Working or AgentStates.InReview or AgentStates.OnTest or AgentStates.Deploying))
            return Same(run);

        if (facts.Pull is { } pull)
        {
            if (pull.Merged) return AfterMerge(run, facts.LiveDeploy, now);
            if (pull.State == "closed") return new Transition(AgentStates.Failed, PullRequestClosed);
        }

        // Past review the poll only watches for a merge or a closed pull request, which are handled above.
        if (run.State is AgentStates.OnTest or AgentStates.Deploying) return Same(run);

        if (facts.Writer is not { } writer) return Same(run);

        if (writer.Result is { Status: "cannot" } cannot)
            return new Transition(AgentStates.Failed, string.IsNullOrWhiteSpace(cannot.Reason) ? "The agent could not make the change." : cannot.Reason);

        if (writer.Status == "completed" && writer.Conclusion != "success")
            return new Transition(AgentStates.Failed, $"The writer run ended with {writer.Conclusion ?? "no result"}.");

        // Dispatched, and GitHub has had the whole start deadline to show a run for it.
        if (writer.Status == WriterFacts.NotFound && facts.Pull is null && now - run.UpdatedUtc >= StartDeadline)
            return new Transition(AgentStates.Failed, NeverStarted);

        // The workflow is over and, given the time the pull request needs to show up, there is none: nothing will ever come of this run.
        if (facts.Pull is null && writer.Status == "completed" && facts.WriterFinishedUtc is { } ended && now - ended >= ReviewDeadline)
            return new Transition(AgentStates.Failed, NoPullRequest);

        // A review only counts for the commit it read; a fix or a rerun moves the head and makes the old one stale.
        var review = facts.Review is { } found && facts.Pull is { } current && found.HeadSha == current.HeadSha ? found : null;

        // The workflow is still writing (or fixing) and nothing current says otherwise.
        if (writer.Status != "completed" && review is null) return new Transition(AgentStates.Working, null);

        // Written, but the pull request is not seen yet: the writer opens it a moment after it posts its result.
        if (facts.Pull is not { State: "open" }) return new Transition(AgentStates.Working, null);

        // An Esatto person let it onto Test: that settles the review, whatever it said (or did not say).
        if (run.EsattoAllowedTestUtc is not null) return new Transition(AgentStates.InReview, null, ReadyForTest: true);

        if (review is null)
        {
            var late = facts.WriterFinishedUtc is { } finished && now - finished >= ReviewDeadline;
            return new Transition(AgentStates.InReview, late ? ReviewLate : null);
        }

        return review.Verdict switch
        {
            "approve" when review.ImportantFindings == 0 => new Transition(AgentStates.InReview, null, ReadyForTest: true),

            // Only an important finding blocks. Minor ones are shown to Esatto and do not hold the change back.
            "changes" when review.ImportantFindings == 0 => new Transition(AgentStates.InReview, null, ReadyForTest: true),

            // The workflow fixes at most two rounds by itself; until then "changes" means it is working on it.
            "changes" when review.Round < 2 => new Transition(AgentStates.Working, null),

            // Round two without a pass, an escalation, an approval that lists an important finding, or a verdict we do not know.
            _ => new Transition(AgentStates.InReview, NeedsDecision),
        };
    }

    /// <summary>
    /// May the pull request be merged now? All of: still open, the client's OK is for exactly this head commit, GitHub says it merges cleanly,
    /// the PR's check is green, and the approval the review mode asks for. The service asks again immediately before the merge call and passes
    /// this head SHA to GitHub, so a push in between fails the merge instead of merging unreviewed code.
    /// </summary>
    public static bool MayMerge(AgentRunEntity run, GitHubFacts facts, AgentReviewMode mode)
    {
        if (facts.Pull is not { State: "open", Merged: false } pull) return false;
        if (run.ClientOkUtc is null || run.ClientOkHeadSha is null || run.ClientOkHeadSha != pull.HeadSha) return false;
        if (pull.CheckGreen != true || pull.Mergeable != true) return false;

        if (facts.EsattoApproved) return true;

        return mode == AgentReviewMode.RiskyOnly
               && facts.Review is { Verdict: "approve", ImportantFindings: 0 } review
               && review.HeadSha == pull.HeadSha;
    }

    private static Transition Same(AgentRunEntity run) => new(run.State, run.Reason);

    // A merged change is on main whatever the pipeline does, and a pipeline can be run again: so a deploy that failed or never finishes does not
    // end the run (Failed is final), it stays deploying with the reason and keeps being followed, and goes live when the deploy does. Esatto
    // ends it by handing the ticket over again. The deadline counts from when the run entered Deploying (a run that someone merged by hand
    // on GitHub is only now found, so it has no start to count from). Writing the reason moves the run's update time, which the deadline counts
    // from: so a run that already says it is late stays late until its deploy has an outcome.
    private static Transition AfterMerge(AgentRunEntity run, DeployFacts? deploy, DateTime now) => deploy switch
    {
        { Status: "completed", Conclusion: "success" } => new Transition(AgentStates.Live, null),
        { Status: "completed" } => new Transition(AgentStates.Deploying, DeployFailed),
        _ => new Transition(AgentStates.Deploying, run.State == AgentStates.Deploying && (run.Reason == DeployLate || now - run.UpdatedUtc >= DeployDeadline) ? DeployLate : null),
    };
}
