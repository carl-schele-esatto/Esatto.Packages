using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// A run as the board shows it. <paramref name="CostUsd"/> is for Esatto only (null for anyone else); <paramref name="Reason"/> is why the run
/// is in this state where that is more than the state says. <paramref name="TestLinks"/> are the addresses on Test to look at while the change
/// is there. <paramref name="SummarySv"/> is what the writer said it did, in Swedish. <paramref name="Merging"/> is true while the merge is being
/// asked for (the change can no longer be sent back or taken off Test); it is a flag because a client is not shown the reason it comes from.
/// </summary>
public sealed record AgentRunView(
    int RunId, int TicketId, string State, string? Reason, int? PrNumber, string? PrUrl, string? SummarySv,
    IReadOnlyList<string> TestLinks, bool ClientOk, double? CostUsd, bool Merging);

/// <summary>
/// Whether the loop can work, for Esatto. <paramref name="Problem"/> is what is wrong with reaching GitHub (or with the saved key), null when
/// nothing is; <paramref name="LastReadUtc"/> is the last time GitHub was read successfully; <paramref name="TestProblem"/> says when Test is stuck.
/// </summary>
public sealed record AgentStatus(bool Configured, string? Problem, DateTime? LastReadUtc, string? TestProblem);

/// <summary>
/// The agent loop on the site's side: it hands a ticket to the writer workflow, keeps the queue, follows the run on GitHub, takes the client's
/// OK and merges. It owns the run rows; GitHub is read, never written to except to dispatch and to merge.
/// </summary>
/// <remarks>
/// One process is the only writer of a run row at a time: every read-then-write of a run goes through <see cref="_gate"/>, which is held for the
/// short transaction only, never across a call to GitHub. A run that is being dispatched is remembered in <see cref="_inFlight"/> so that a poll
/// and a button press cannot dispatch it twice. What the poll reads from GitHub is applied to the row only if the row is still in the state it
/// was read in. The site is not meant to run as several instances (the poll would act twice as well).
/// </remarks>
public sealed class AgentService(
    IAgentStore store,
    IDevOpsStore tickets,
    IGitHubClient github,
    AgentSettingsService settings,
    RunToken tokens,
    IDevOpsRoles roles,
    IDevOpsUsers users,
    CommentService comments,
    IEnumerable<ITicketEventHandler> eventHandlers,
    TimeProvider time,
    ILogger<AgentService> log)
{
    // A run lives from the dispatch to a deploy and a client's answer; the token has to outlast the longest the writer and its reviews can take
    // (the time cap per step, four steps) with some margin, and no more: a leaked token should not stay good for days.
    private static readonly TimeSpan TokenMargin = TimeSpan.FromMinutes(30);
    private const int TokenSteps = 4;

    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly SemaphoreSlim _pollGate = new(1, 1);
    private readonly HashSet<int> _inFlight = [];

    // What the writer said, kept in memory because the board asks for it constantly and GitHub is only asked by the poll. Lost on a restart
    // and read again by the next poll; until then a change on Test links to the Test site itself.
    private readonly ConcurrentDictionary<int, WriterResult> _writerResults = new();

    // A read that keeps failing is logged once, not on every poll: (run, kind of read) until the run has been read successfully again.
    private readonly HashSet<(int RunId, string Operation)> _failuresLogged = [];
    private readonly object _failureLock = new();

    // The rebuild of Test the site has just asked for: GitHub shows a dispatched run only after a few seconds, and the poll must not ask twice.
    private static readonly TimeSpan RebuildShowsUpWithin = TimeSpan.FromMinutes(2);
    private (string SetId, DateTime AskedUtc)? _rebuildAsked;

    // ---------------------------------------------------------------- hand over

    /// <summary>
    /// Hands a ticket to the agent (Esatto only). A ticket that already has a run going gets that run back and nothing starts. Otherwise a new run
    /// is made; it is dispatched at once if a place under the cap is free and nobody older is waiting, and queued if not.
    /// </summary>
    public async Task<AgentRunView> HandToClaudeAsync(int ticketId, CancellationToken ct)
    {
        RequireEsatto();
        var config = settings.Current() ?? throw new DevOpsException(DevOpsError.AgentNotConfigured, "The agent is not set up yet. Fill in the Agent settings first.");
        var title = TicketTitle(ticketId) ?? throw new DevOpsException(DevOpsError.TicketNotFound, "That ticket no longer exists.");

        AgentRunEntity run;
        bool claimed;
        await _gate.WaitAsync(ct);
        try
        {
            (run, claimed) = store.InTransaction(data =>
            {
                var now = Now();
                if (data.LatestForTicket(ticketId) is { } latest && AgentStates.Active.Contains(latest.State))
                {
                    if (!IsReplaceable(latest)) return (latest, false);

                    // Held, waiting out a clash, or merged with a deploy that failed: nothing is going on and nothing will until a person decides.
                    // Handing the ticket over again is that decision: the old run ends, quietly (nobody is mailed), and a new one starts from main.
                    latest.State = AgentStates.Failed;
                    latest.Reason = AgentReasons.ReplacedByNewRun;
                    ClearClientOk(latest);
                    latest.JoinedTestUtc = null;
                    latest.FinishedUtc = now;
                    latest.UpdatedUtc = now;
                    data.Update(latest);
                }

                var active = data.Active();
                var holding = active.Count(Holds);
                var someoneWaits = active.Any(IsWaiting);
                var free = holding < config.MaxParallel && !someoneWaits;

                var created = new AgentRunEntity
                {
                    TicketId = ticketId,
                    State = AgentStates.Queued,
                    Reason = free ? AgentReasons.Dispatching : AgentReasons.WaitingForAgent,
                    Branch = AgentConstants.BranchOf(ticketId),
                    CreatedUtc = now,
                    UpdatedUtc = now,
                };
                data.Insert(created);
                return (created, free);
            });

            if (claimed) _inFlight.Add(run.Id);
        }
        finally
        {
            _gate.Release();
        }

        if (claimed) await DispatchClaimedAsync(run, title, config, ct);

        return View(store.InTransaction(data => data.Run(run.Id))!, config);
    }

    /// <summary>The newest run of a ticket, or null when it never had one.</summary>
    public AgentRunView? Run(int ticketId) =>
        store.InTransaction(data => data.LatestForTicket(ticketId)) is { } run ? View(run, settings.Current()) : null;

    /// <summary>The most tickets one call to <see cref="Runs"/> answers for.</summary>
    public const int RunsMax = 500;

    /// <summary>
    /// The newest run of each of the tickets (at most <see cref="RunsMax"/>), for a board that shows every card's state. Tickets without a run
    /// are left out. Reads the site's own table only, never GitHub.
    /// </summary>
    public IReadOnlyList<AgentRunView> Runs(IEnumerable<int> ticketIds)
    {
        var ids = ticketIds.Where(id => id > 0).Distinct().Take(RunsMax).ToList();
        var config = settings.Current();
        return store.InTransaction(data => data.LatestForTickets(ids)).Select(run => View(run, config)).ToList();
    }

    /// <summary>
    /// Whether the loop can do its work, for Esatto: whether it is set up and its key can be read, when GitHub was last read and what was wrong
    /// at the last try, and whether Test is stuck. Kept in memory: a restart starts it empty until the next poll.
    /// </summary>
    public AgentStatus Status()
    {
        RequireEsatto();

        (string? Problem, DateTime? Last) seen;
        lock (_failureLock) seen = (_githubProblem, _lastReadOkUtc);

        if (settings.Current() is not null) return new AgentStatus(true, seen.Problem, seen.Last, _testProblem);

        var saved = settings.Get();
        var keyLost = saved is { Saved: true, HasKey: false };
        return new AgentStatus(false, keyLost ? "The saved private key cannot be read any more. Enter it again in the Agent settings." : null, seen.Last, null);
    }

    // ---------------------------------------------------------------- the queue

    /// <summary>
    /// Starts queued runs while there is a place under the cap, oldest first. A claim left behind by a process that died after calling GitHub is
    /// taken up first (it already holds its place) and is adopted, not dispatched again, when GitHub has the run. Never throws for a run: what
    /// cannot be done now is left for the next poll.
    /// </summary>
    public async Task DispatchQueuedAsync(CancellationToken ct)
    {
        if (settings.Current() is not { } config) return;

        var attempted = new HashSet<int>();
        while (await ClaimNextAsync(config, attempted, ct) is { } run)
        {
            attempted.Add(run.Id);
            await DispatchClaimedAsync(run, TicketTitle(run.TicketId) ?? $"#{run.TicketId}", config, ct);
        }
    }

    // Takes the oldest run that may start: a leftover claim (it holds its place already), or a waiting run if the cap allows. Strictly oldest
    // first: if the oldest waiting run has no place, nobody younger gets one.
    private async Task<AgentRunEntity?> ClaimNextAsync(AgentConfig config, HashSet<int> attempted, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            var claimed = store.InTransaction(data =>
            {
                var active = data.Active();
                var holding = active.Count(Holds);

                foreach (var run in active.Where(candidate => IsDispatchable(candidate) && !_inFlight.Contains(candidate.Id) && !attempted.Contains(candidate.Id)))
                {
                    if (run.Reason == AgentReasons.Dispatching) return run;
                    if (holding >= config.MaxParallel) return null;

                    run.Reason = AgentReasons.Dispatching;
                    run.UpdatedUtc = Now();
                    data.Update(run);
                    return run;
                }

                return null;
            });

            if (claimed is not null) _inFlight.Add(claimed.Id);
            return claimed;
        }
        finally
        {
            _gate.Release();
        }
    }

    // Does the one call to GitHub for a claimed run, outside any transaction, and records the outcome. It owns the run's place in _inFlight.
    private async Task DispatchClaimedAsync(AgentRunEntity run, string ticketTitle, AgentConfig config, CancellationToken ct)
    {
        try
        {
            long? adopted;
            try
            {
                // A dispatch answers with no run id, and one that timed out may have gone through: so look for the run first.
                var title = AgentConstants.RunTitle(run.Id);
                var existing = (await github.WorkflowRunsAsync(config.WriterWorkflow, ct)).FirstOrDefault(found => IsThisRunsWorkflow(found, title, run));
                adopted = existing?.Id;
                if (existing is null) await github.DispatchAsync(config.WriterWorkflow, DispatchInputs(run, config), ct);
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (GitHubException exception) when (exception.Transient)
            {
                log.LogWarning("GitHub could not be reached to start the agent for the ticket {TicketId} (run {RunId}): {Message} It is tried again.", run.TicketId, run.Id, exception.Message);
                return;
            }
            catch (GitHubException exception)
            {
                Fail(run.Id, run.TicketId, ticketTitle, $"The agent could not be started: {exception.Message}");
                return;
            }
            catch (Exception exception)
            {
                log.LogError(exception, "Starting the agent for the ticket {TicketId} (run {RunId}) failed unexpectedly. It is tried again.", run.TicketId, run.Id);
                return;
            }

            MarkWorking(run, adopted);
        }
        finally
        {
            await ReleaseAsync(run.Id);
        }
    }

    private IReadOnlyDictionary<string, string> DispatchInputs(AgentRunEntity run, AgentConfig config)
    {
        var lifetime = TimeSpan.FromMinutes(config.MaxMinutes * TokenSteps) + TokenMargin;
        return new Dictionary<string, string>
        {
            ["run_id"] = run.Id.ToString(CultureInfo.InvariantCulture),
            ["ticket_id"] = run.TicketId.ToString(CultureInfo.InvariantCulture),
            ["site_url"] = config.SiteUrl,
            ["token"] = tokens.Create(run.Id, RunToken.Writer, lifetime),
            ["reviewer_token"] = tokens.Create(run.Id, RunToken.Reviewer, lifetime),
            ["max_minutes"] = config.MaxMinutes.ToString(CultureInfo.InvariantCulture),
            ["max_usd"] = config.MaxUsd.ToString("0.##", CultureInfo.InvariantCulture),
        };
    }

    // The dispatch went through (or the run was found on GitHub). If the row cannot be told, the claim stays and the next poll adopts the run.
    private void MarkWorking(AgentRunEntity run, long? workflowRunId)
    {
        try
        {
            Locked(() => store.InTransaction(data =>
            {
                if (data.Run(run.Id) is not { State: AgentStates.Queued } current) return 0;

                current.State = AgentStates.Working;
                current.Reason = null;
                current.WriterWorkflowRunId = workflowRunId;
                current.UpdatedUtc = Now();
                data.Update(current);
                return 0;
            }));
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            log.LogError(exception, "The agent was started for the ticket {TicketId} (run {RunId}) but the run could not be saved as working. The next poll adopts it.", run.TicketId, run.Id);
        }
    }

    // A run that can never start. It ends here, and Esatto is told; the client is not (it never saw anything go wrong).
    private void Fail(int runId, int ticketId, string ticketTitle, string reason)
    {
        var text = CleanReason(reason);
        try
        {
            Locked(() => store.InTransaction(data =>
            {
                if (data.Run(runId) is not { } current || AgentStates.IsFinished(current.State)) return 0;

                var now = Now();
                current.State = AgentStates.Failed;
                current.Reason = text;
                current.FinishedUtc = now;
                current.UpdatedUtc = now;
                data.Update(current);
                return 0;
            }));
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            log.LogError(exception, "The run {RunId} of the ticket {TicketId} failed ({Reason}) but could not be saved as failed. The next poll tries again.", runId, ticketId, text);
            return;
        }

        Raise(new TicketEvent(NotificationEvents.AgentFailed, ticketId, ticketTitle, ActorName: null, Reason: text));
    }

    // ---------------------------------------------------------------- following a run on GitHub

    /// <summary>
    /// The poll: reads what GitHub says about every run it follows and moves the run as <see cref="DeliveryRules"/> says. All of a run's reads
    /// must work before anything about it changes (a GitHub outage must not flip a run), and what was read is applied only if the run is
    /// still as it was when the reading began. Never throws for a run.
    /// </summary>
    public async Task ReconcileAsync(CancellationToken ct)
    {
        if (settings.Current() is not { } config) return;

        await _pollGate.WaitAsync(ct);
        try
        {
            var followed = store.InTransaction(data => data.Active())
                .Where(run => run.State is AgentStates.Working or AgentStates.InReview or AgentStates.OnTest or AgentStates.Deploying)
                .ToList();
            if (followed.Count == 0) return;

            var pass = new Pass(github, config, ct);
            foreach (var run in followed)
            {
                ct.ThrowIfCancellationRequested();
                await ReconcileRunAsync(run, config, pass, ct);
            }
        }
        finally
        {
            _pollGate.Release();
        }
    }

    private async Task ReconcileRunAsync(AgentRunEntity run, AgentConfig config, Pass pass, CancellationToken ct)
    {
        Observation seen;
        try
        {
            seen = await ObserveAsync(run, config, pass, ct);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (ReadFailed failure)
        {
            LogReadFailure(run.Id, failure);
            NoteReadFailed(failure);
            return;
        }

        ClearReadFailures(run.Id);
        NoteReadWorked();

        try
        {
            Apply(run, seen);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            log.LogError(exception, "What GitHub says about the run {RunId} of the ticket {TicketId} could not be saved. The next poll tries again.", run.Id, run.TicketId);
        }
    }

    // Everything one look at GitHub tells about a run. Any read that fails fails the whole look (ReadFailed).
    private async Task<Observation> ObserveAsync(AgentRunEntity run, AgentConfig config, Pass pass, CancellationToken ct)
    {
        var pull = ThisRunsPull(run, await Read("pull request", () => github.PullRequestAsync(run.Branch, ct)));

        // A change on Test is past the writer, until a new commit lands on it: then it goes back to review and the writer is looked at again.
        var headMoved = pull is { HeadSha.Length: > 0 } && run.HeadSha is not null && run.HeadSha != pull.HeadSha;
        var followsWriter = run.State is AgentStates.Working or AgentStates.InReview || (run.State == AgentStates.OnTest && headMoved);

        WorkflowRun? workflow = null;
        if (followsWriter)
        {
            var runs = await Read("workflow runs", pass.WorkflowRunsAsync);
            var title = AgentConstants.RunTitle(run.Id);
            workflow = run.WriterWorkflowRunId is { } known
                ? runs.FirstOrDefault(found => found.Id == known)
                : runs.FirstOrDefault(found => IsThisRunsWorkflow(found, title, run));
        }

        // The agent's results live on the head commit of an open pull request. A change that is already on Test is only looked at again when
        // the site has lost what the writer said (after a restart), so that its summary and pages can be shown.
        WriterResult? writerResult = null;
        ReviewFacts? review = null;
        bool? checkGreen = null;
        if (pull is { State: "open", HeadSha.Length: > 0 } && (followsWriter || !_writerResults.ContainsKey(run.Id)))
        {
            var checks = await Read("check runs", () => github.CheckRunsAsync(pull.HeadSha, ct));
            var ours = checks.Where(check => check.AppId == config.AppId).ToList();
            writerResult = AgentResults.ParseWriter(Newest(ours, AgentConstants.WriterCheckName)?.OutputText, run.Id);
            review = AgentResults.ParseReview(Newest(ours, AgentConstants.ReviewCheckName)?.OutputText, pull.HeadSha, run.Id);
            checkGreen = CheckGreenOf(checks);
        }

        WriterFacts? writer = null;
        if (followsWriter)
        {
            var known = writerResult ?? (_writerResults.TryGetValue(run.Id, out var cached) ? cached : null);
            writer = workflow is not null
                ? new WriterFacts(workflow.Status, workflow.Conclusion, known)
                : known is not null
                    ? new WriterFacts("completed", "success", known) // the run is older than the list GitHub gives, and its result is there
                    : new WriterFacts(WriterFacts.NotFound, null, null);
        }

        DeployFacts? deploy = null;
        if (pull is { Merged: true } && (run.MergeSha ?? pull.MergeCommitSha) is { Length: > 0 } mergeSha)
        {
            var found = await Read("deploy run", () => github.RunForShaAsync(AgentConstants.LiveDeployWorkflow, mergeSha, ct));
            deploy = found is null ? null : new DeployFacts(found.Status, found.Conclusion);
        }

        var pullFacts = pull is null ? null : new PullFacts(pull.Number, pull.HeadSha, pull.State, pull.Merged, pull.Mergeable, checkGreen);
        var finished = workflow is { Status: "completed" } ? workflow.UpdatedUtc : null;
        var facts = new GitHubFacts(writer, pullFacts, review, EsattoApproved: false, deploy, finished);
        return new Observation(facts, workflow, pull, writerResult, review);
    }

    // Applies what was read, under the gate, to the run as it is now. A run that has moved on in the meantime (Esatto took it off Test, the
    // client approved) is left for the next poll rather than overwritten.
    private void Apply(AgentRunEntity seen, Observation observation)
    {
        if (observation.Writer is { } result) _writerResults[seen.Id] = result;

        var outcome = Locked(() => store.InTransaction(data =>
        {
            if (data.Run(seen.Id) is not { } current || current.State != seen.State) return default((string Kind, string? Reason)?);

            var before = Snapshot(current);
            var now = Now();
            var moved = false;

            if (observation.Pull is { } pull)
            {
                current.PrNumber = pull.Number;
                if (pull.HeadSha.Length > 0)
                {
                    moved = current.HeadSha is not null && current.HeadSha != pull.HeadSha;
                    current.HeadSha = pull.HeadSha;
                }

                if (pull.Merged && current.MergeSha is null && !string.IsNullOrEmpty(pull.MergeCommitSha)) current.MergeSha = pull.MergeCommitSha;
            }

            current.WriterWorkflowRunId ??= observation.Workflow?.Id;
            if (observation.Writer is { } writer) current.CostWriterUsd = writer.CostUsd;
            if (observation.Review is { } review) (current.Round, current.CostReviewerUsd) = (Math.Max(current.Round, review.Round), review.CostUsd);

            // A commit nobody has reviewed is not what was reviewed, approved or put on Test: all of that starts again.
            if (moved)
            {
                var hadOk = current.ClientOkUtc is not null;
                ClearClientOk(current);
                current.JoinedTestUtc = null;
                current.EsattoAllowedTestUtc = null; // an Esatto person let one commit onto Test, not the ones that follow
                if (current.State == AgentStates.OnTest)
                {
                    current.State = AgentStates.InReview;
                    current.Reason = hadOk ? AgentReasons.ChangeUpdatedApproveAgain : AgentReasons.ChangeUpdated;
                }
            }

            var next = DeliveryRules.Next(current, observation.Facts, now);
            var reason = next.Reason;
            if (reason is null && !next.ReadyForTest && next.State == AgentStates.InReview && current.Reason is AgentReasons.ChangeUpdated or AgentReasons.ChangeUpdatedApproveAgain)
                reason = current.Reason; // the note stays until the change is ready again

            current.State = next.State;
            current.Reason = reason is null ? null : CleanReason(reason);
            if (next.ReadyForTest) current.JoinedTestUtc ??= now;
            if (current.State is AgentStates.Failed or AgentStates.Live) current.FinishedUtc ??= now;

            if (Snapshot(current) != before)
            {
                current.UpdatedUtc = now;
                data.Update(current);
            }

            return EventFor(before.State, before.Reason, current.State, current.Reason);
        }));

        if (outcome is { } raised)
            Raise(new TicketEvent(raised.Kind, seen.TicketId, TicketTitle(seen.TicketId) ?? $"#{seen.TicketId}", ActorName: null, Reason: raised.Reason));
    }

    // Who is told about a change of state: Esatto when a run fails or needs a decision, the client when the change is live.
    private static (string Kind, string? Reason)? EventFor(string fromState, string? fromReason, string toState, string? toReason)
    {
        if (toState == AgentStates.Failed && fromState != AgentStates.Failed) return (NotificationEvents.AgentFailed, toReason);
        if (toState == AgentStates.Live && fromState != AgentStates.Live) return (NotificationEvents.AgentLive, null);
        if (toState == AgentStates.InReview && toReason is DeliveryRules.NeedsDecision or DeliveryRules.ReviewLate && toReason != fromReason)
            return (NotificationEvents.AgentFailed, toReason);
        if (toState == AgentStates.Deploying && toReason is DeliveryRules.DeployFailed or DeliveryRules.DeployLate && toReason != fromReason)
            return (NotificationEvents.AgentFailed, toReason);
        return null;
    }

    // The columns the poll may change, for telling whether it changed anything: a poll that learns nothing new writes nothing, so UpdatedUtc,
    // which the start deadline counts from, is not pushed forward by it.
    private static Snap Snapshot(AgentRunEntity run) => new(
        run.State, run.Reason, run.PrNumber, run.HeadSha, run.WriterWorkflowRunId, run.ClientOkUtc, run.ClientOkHeadSha, run.ClientOkByKey,
        run.JoinedTestUtc, run.MergeSha, run.Round, run.CostWriterUsd, run.CostReviewerUsd, run.FinishedUtc, run.EsattoAllowedTestUtc);

    private sealed record Snap(
        string State, string? Reason, int? PrNumber, string? HeadSha, long? WriterWorkflowRunId, DateTime? ClientOkUtc, string? ClientOkHeadSha,
        Guid? ClientOkByKey, DateTime? JoinedTestUtc, string? MergeSha, int Round, double CostWriterUsd, double CostReviewerUsd, DateTime? FinishedUtc,
        DateTime? EsattoAllowedTestUtc);

    private static void ClearClientOk(AgentRunEntity run) => (run.ClientOkUtc, run.ClientOkHeadSha, run.ClientOkByKey) = (null, null, null);

    // A title is only a number: another site on the same repository, or this one after its database was reset, has had a "run 1" too. A workflow
    // run counts for a run only if it was made no earlier than the run was (a few minutes' grace for the two clocks).
    private static readonly TimeSpan ClockGrace = TimeSpan.FromMinutes(5);

    private static bool IsThisRunsWorkflow(WorkflowRun found, string title, AgentRunEntity run) =>
        found.DisplayTitle == title && found.CreatedUtc >= run.CreatedUtc - ClockGrace;

    // A branch belongs to the ticket and outlives a run: a pull request that is closed or merged is only this run's if the run saw it open (it
    // has its number). One it never saw is an earlier run's, and must not end this one (made Live by an old merge, failed by an old close).
    private static PullRequest? ThisRunsPull(AgentRunEntity run, PullRequest? pull) =>
        pull is { State: "open" } || (pull is not null && run.PrNumber == pull.Number) ? pull : null;

    // The build check of the pull request is made by GitHub Actions, not by the agent's App; it is believed from there only.
    private static bool? CheckGreenOf(IReadOnlyList<CheckRun> checks) =>
        Newest(checks.Where(check => check.AppId == AgentConstants.GitHubActionsAppId), AgentConstants.PrCheckName) switch
        {
            null => null,
            { Conclusion: null } => null,
            { Conclusion: "success" } => true,
            _ => false,
        };

    // A commit can have two check runs of one name (a check run again, a pull request closed and opened on the same commit): the newer one is
    // the word that stands, so a red one that follows a green one is not read as green. Ties (no numbers) keep GitHub's order.
    private static CheckRun? Newest(IEnumerable<CheckRun> checks, string name) =>
        checks.Where(check => check.Name == name).OrderByDescending(check => check.Id).FirstOrDefault();

    private sealed record Observation(GitHubFacts Facts, WorkflowRun? Workflow, PullRequest? Pull, WriterResult? Writer, ReviewFacts? Review);

    // One poll's reads that are shared between runs: the writer's workflow runs are asked for once, not once per run.
    private sealed class Pass(IGitHubClient github, AgentConfig config, CancellationToken ct)
    {
        private Task<IReadOnlyList<WorkflowRun>>? _runs;

        public Task<IReadOnlyList<WorkflowRun>> WorkflowRunsAsync() => _runs ??= github.WorkflowRunsAsync(config.WriterWorkflow, ct);
    }

    private sealed class ReadFailed(string operation, Exception inner) : Exception(inner.Message, inner)
    {
        public string Operation { get; } = operation;
    }

    private static async Task<T> Read<T>(string operation, Func<Task<T>> call)
    {
        try
        {
            return await call();
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception exception)
        {
            throw new ReadFailed(operation, exception);
        }
    }

    private void LogReadFailure(int runId, ReadFailed failure)
    {
        bool first;
        lock (_failureLock) first = _failuresLogged.Add((runId, failure.Operation));
        if (first) log.LogWarning(failure.InnerException, "GitHub could not be read ({Operation}) for the run {RunId}; its state is left as it is until it can. This is logged once.", failure.Operation, runId);
    }

    // What the status shows Esatto: when GitHub was last read, and what was wrong at the last try. A message from GitHubException never holds a token.
    private DateTime? _lastReadOkUtc;
    private string? _githubProblem;
    private string? _testProblem;
    private string? _testProblemTold;
    private volatile bool _rebuildForced;

    private void NoteReadWorked()
    {
        lock (_failureLock) (_githubProblem, _lastReadOkUtc) = (null, Now());
    }

    private void NoteReadFailed(ReadFailed failure)
    {
        lock (_failureLock) _githubProblem = NotificationMail.OneLine(failure.Message, 300);
    }

    private void ClearReadFailures(int runId)
    {
        lock (_failureLock) _failuresLogged.RemoveWhere(key => key.RunId == runId);
    }

    // ---------------------------------------------------------------- Test

    /// <summary>
    /// Keeps Test as <c>main</c> plus the changes that have joined. Reads the newest finished rebuild back from GitHub (so a restart loses
    /// nothing), moves changes onto Test or out of the way according to it, and asks for the next rebuild when <see cref="TestSetPlanner"/> says
    /// one is due. A change is on Test only after a rebuild that deployed and passed the smoke check, and only if it is still exactly what the
    /// rebuild was asked to build. Asks GitHub nothing when no run is active. Never throws for GitHub trouble: the next poll tries again.
    /// </summary>
    public async Task RebuildTestAsync(CancellationToken ct)
    {
        if (settings.Current() is not { } config) return;

        await _pollGate.WaitAsync(ct);
        try
        {
            if (store.InTransaction(data => data.Active()).Count == 0) return;

            (TestSetResult? Last, bool Running) seen;
            try
            {
                seen = await ReadTestSetAsync(config, ct);
            }
            catch (ReadFailed failure)
            {
                LogReadFailure(0, failure);
                NoteReadFailed(failure);
                return;
            }

            ClearReadFailures(0);
            NoteReadWorked();

            var raised = Locked(() => store.InTransaction(data => ApplyTestSet(data, seen.Last, config)));
            foreach (var ticketEvent in raised) Raise(ticketEvent);

            var candidates = store.InTransaction(data => data.Active()).Where(IsTestCandidate).ToList();
            var force = _rebuildForced;
            _rebuildForced = false; // a person's ask is for one look: it is not kept for a later one
            var plan = TestSetPlanner.Plan(candidates, seen.Last, seen.Running, Now(), TimeSpan.FromSeconds(config.RebuildBatchSeconds), force);
            if (plan.RebuildDue) await DispatchRebuildAsync(plan, candidates, config, ct);
            else NoteTestStuck(plan, candidates, seen);
        }
        finally
        {
            _pollGate.Release();
        }
    }

    // A rebuild of exactly the set that is wanted has failed and nothing new can be tried: no change is left to blame (all were on Test already,
    // or the rebuild left no result). Nothing will move until the set changes, so say so: in the status, and once in a mail about the first
    // change that waits for Test. A person asks for the rebuild again (RebuildTestNow).
    private void NoteTestStuck(TestSetPlan plan, IReadOnlyList<AgentRunEntity> candidates, (TestSetResult? Last, bool Running) seen)
    {
        var stuck = !seen.Running && plan.Branches.Count > 0 && seen.Last is { Verified: false } last && last.SetId == plan.SetId;
        if (!stuck)
        {
            _testProblem = _testProblemTold = null;
            return;
        }

        _testProblem = $"Test could not be rebuilt for the changes waiting for it ({plan.SetId}): the last rebuild failed or left no result, and no single change is to blame. Rebuild Test tries again.";
        if (_testProblemTold == plan.SetId) return;

        _testProblemTold = plan.SetId;
        if (candidates.Where(run => run.State == AgentStates.InReview).OrderBy(run => run.JoinedTestUtc).ThenBy(run => run.Id).FirstOrDefault() is { } waiting)
            Raise(new TicketEvent(NotificationEvents.AgentFailed, waiting.TicketId, TicketTitle(waiting.TicketId) ?? $"#{waiting.TicketId}", ActorName: null, Reason: _testProblem));
    }

    /// <summary>Esatto asks for Test to be rebuilt at the next poll, even if the set is the one that is there or has just failed.</summary>
    public void RebuildTestNow()
    {
        RequireEsatto();
        _rebuildForced = true;
    }

    private static bool IsTestCandidate(AgentRunEntity run) =>
        run.JoinedTestUtc is not null && run.State is AgentStates.InReview or AgentStates.OnTest;

    // What GitHub says about Test: whether a rebuild is under way, and what the newest finished one did. A finished rebuild whose result is
    // missing or not believable is a failed rebuild of that set (no change is named, none is blamed), so that the same set is not built again
    // and again; it is built again when the set changes.
    private async Task<(TestSetResult? Last, bool Running)> ReadTestSetAsync(AgentConfig config, CancellationToken ct)
    {
        var all = await Read("test rebuild runs", () => github.WorkflowRunsAsync(config.TestRebuildWorkflow, ct));
        var rebuilds = all
            .Select(run => (Run: run, SetId: SetIdOfTitle(run.DisplayTitle)))
            .Where(rebuild => rebuild.SetId is not null)
            .OrderByDescending(rebuild => rebuild.Run.CreatedUtc)
            .ToList();

        var running = rebuilds.Any(rebuild => rebuild.Run.Status != "completed");
        if (_rebuildAsked is { } asked)
        {
            if (rebuilds.Any(rebuild => rebuild.SetId == asked.SetId)) _rebuildAsked = null;
            else if (Now() - asked.AskedUtc < RebuildShowsUpWithin) running = true;
            else _rebuildAsked = null;
        }

        var newest = rebuilds.FirstOrDefault(rebuild => rebuild.Run.Status == "completed");
        if (newest.SetId is null) return (null, running);

        // Asked for by name: the commit is main's, and everything that runs on main adds check runs to it.
        var checks = await Read("test rebuild result", () => github.CheckRunsAsync(newest.Run.HeadSha, ct, AgentConstants.TestRebuildCheckName));
        var result = checks
            .Where(check => check.AppId == config.AppId && check.Name == AgentConstants.TestRebuildCheckName)
            .OrderByDescending(check => check.Id)
            .Select(check => AgentResults.ParseTestRebuild(check.OutputText))
            .FirstOrDefault(parsed => parsed is not null && parsed.SetId == newest.SetId);
        if (result is not null) return (result, running);

        bool first;
        lock (_failureLock) first = _failuresLogged.Add((-1, "unusable test rebuild result " + newest.SetId));
        if (first) log.LogWarning("The rebuild of Test for the set {SetId} ended without a result the site can believe. It counts as failed and is not asked for again until the set changes.", newest.SetId);
        return (new TestSetResult(newest.SetId, [], [], Deployed: false, SmokeOk: false, FailedUrl: null), running);
    }

    private static string? SetIdOfTitle(string title)
    {
        var prefix = AgentConstants.TestRebuildTitle(string.Empty);
        if (!title.StartsWith(prefix, StringComparison.Ordinal)) return null;
        var id = title[prefix.Length..];
        return id.Length == AgentConstants.SetIdLength && id.All(c => c is (>= '0' and <= '9') or (>= 'a' and <= 'f')) ? id : null;
    }

    // What a result does, in one transaction: conflicting changes are put out of the way, a verified set goes onto Test, a failed set with exactly
    // one new change in it blames that change. Only if the changes the rebuild was asked to build are still exactly those (same commits, same
    // order). Then the changes that waited for a conflict to clear are let back in.
    private List<TicketEvent> ApplyTestSet(IAgentData data, TestSetResult? result, AgentConfig config)
    {
        var events = new List<TicketEvent>();
        var active = data.Active();
        var now = Now();

        if (result is not null && !(result.Included.Count == 0 && result.Conflicts.Count == 0 && !result.Deployed && !result.SmokeOk))
        {
            var asked = result.Included.Concat(result.Conflicts.Select(conflict => conflict.TicketId)).ToHashSet();
            var intact = active
                .Where(run => IsTestCandidate(run) && asked.Contains(run.TicketId))
                .OrderBy(run => run.JoinedTestUtc)
                .ThenBy(run => run.Id)
                .ToList();

            if (TestSetPlanner.IdOf(intact) == result.SetId)
            {
                foreach (var (ticketId, reason) in result.Conflicts)
                {
                    if (intact.FirstOrDefault(candidate => candidate.TicketId == ticketId) is not { } run) continue; // a result may name a change that is not in the set
                    run.State = AgentStates.Queued;
                    run.Reason = CleanReason(AgentReasons.IsConflict(reason) ? reason : AgentReasons.DidNotMerge + reason);
                    run.JoinedTestUtc = null;
                    ClearClientOk(run);
                    run.UpdatedUtc = now;
                    data.Update(run);
                    events.Add(new TicketEvent(NotificationEvents.AgentFailed, run.TicketId, TicketTitle(run.TicketId) ?? $"#{run.TicketId}", ActorName: null, Reason: run.Reason));
                }

                var staying = intact.Where(run => result.Conflicts.All(conflict => conflict.TicketId != run.TicketId)).ToList();
                if (result.Verified)
                {
                    foreach (var run in staying.Where(run => run.State == AgentStates.InReview && result.Included.Contains(run.TicketId)))
                    {
                        run.State = AgentStates.OnTest;
                        run.Reason = null;
                        run.UpdatedUtc = now;
                        data.Update(run);
                        events.Add(new TicketEvent(NotificationEvents.AgentReadyOnTest, run.TicketId, TicketTitle(run.TicketId) ?? $"#{run.TicketId}", ActorName: null, Links: TestLinks(run, config)));
                    }
                }
                else if (staying.Where(run => run.State == AgentStates.InReview && result.Included.Contains(run.TicketId)).ToList() is [var culprit])
                {
                    var where = result.FailedUrl is null ? "the deploy to Test failed" : $"the smoke check failed at {result.FailedUrl}";
                    culprit.State = AgentStates.Failed;
                    culprit.Reason = CleanReason($"It broke Test: {where}.");
                    culprit.FinishedUtc = now;
                    culprit.UpdatedUtc = now;
                    data.Update(culprit);
                    events.Add(new TicketEvent(NotificationEvents.AgentFailed, culprit.TicketId, TicketTitle(culprit.TicketId) ?? $"#{culprit.TicketId}", ActorName: null, Reason: culprit.Reason));
                }
            }
        }

        // A change that waited for another one to leave Test tries again once that one has left. If the clash is with main it stays: nothing the
        // set does can clear it, and an Esatto person reruns it.
        var onTest = data.Active().Where(IsTestCandidate).Select(run => run.TicketId).ToHashSet();
        foreach (var run in data.Active().Where(run => run.State == AgentStates.Queued && AgentReasons.BlockerOf(run.Reason) is { } blocker && !onTest.Contains(blocker)))
        {
            run.State = AgentStates.InReview;
            run.Reason = null;
            run.JoinedTestUtc = now;
            run.UpdatedUtc = now;
            data.Update(run);
        }

        return events;
    }

    private async Task DispatchRebuildAsync(TestSetPlan plan, IReadOnlyList<AgentRunEntity> candidates, AgentConfig config, CancellationToken ct)
    {
        var branches = plan.Branches.Select(branch => new
        {
            ticketId = branch.TicketId,
            branch = branch.Branch,
            sha = candidates.First(run => run.TicketId == branch.TicketId).HeadSha ?? string.Empty,
        });
        var inputs = new Dictionary<string, string>
        {
            ["set_id"] = plan.SetId,
            ["branches"] = JsonSerializer.Serialize(branches),
            ["smoke_pages"] = JsonSerializer.Serialize(config.SmokePages),
        };

        try
        {
            await github.DispatchAsync(config.TestRebuildWorkflow, inputs, ct);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            bool first;
            lock (_failureLock) first = _failuresLogged.Add((-2, "test rebuild dispatch"));
            if (first) log.LogWarning(exception, "The rebuild of Test could not be asked for ({SetId}). The next poll tries again. This is logged once.", plan.SetId);
            return;
        }

        lock (_failureLock) _failuresLogged.Remove((-2, "test rebuild dispatch"));
        _rebuildAsked = (plan.SetId, Now());
        _testProblem = _testProblemTold = null;
    }

    // ---------------------------------------------------------------- what people do

    /// <summary>
    /// The client's OK of the change as it stands on Test. It is for the commit the site last read, so a later commit is not covered by it.
    /// Approving again changes nothing: the first OK stands.
    /// </summary>
    public AgentRunView Approve(int ticketId)
    {
        var (run, first) = Locked(() => store.InTransaction(data =>
        {
            var latest = data.LatestForTicket(ticketId);
            if (latest is not { State: AgentStates.OnTest }) throw Refused("That change is not on Test, so there is nothing to approve.");
            if (string.IsNullOrEmpty(latest.HeadSha)) throw Refused("The change has not been read from GitHub yet. Try again in a moment.");
            if (latest.ClientOkUtc is not null && latest.ClientOkHeadSha == latest.HeadSha) return (latest, false);

            var now = Now();
            latest.ClientOkUtc = now;
            latest.ClientOkHeadSha = latest.HeadSha;
            latest.ClientOkByKey = users.CurrentKey;
            latest.UpdatedUtc = now;
            data.Update(latest);
            return (latest, true);
        }));

        // Esatto is told: in the default mode the merge waits for an approval of theirs on GitHub, and nothing else tells them.
        if (first) Raise(new TicketEvent(NotificationEvents.AgentApproved, ticketId, TicketTitle(ticketId) ?? $"#{ticketId}", ActorName: null));

        return View(run, settings.Current());
    }

    /// <summary>
    /// The client says the change on Test is not right and says why. The words become a comment on the ticket (which the next run is told), the
    /// change leaves Test, and Esatto is told.
    /// </summary>
    public AgentRunView NeedsChanges(int ticketId, string comment)
    {
        var text = comment?.Trim() ?? string.Empty;
        if (text.Length == 0) throw new DevOpsException(DevOpsError.TextRequired, "Say what should be changed.");

        var seen = store.InTransaction(data => data.LatestForTicket(ticketId));
        if (seen is not { State: AgentStates.OnTest }) throw Refused("That change is not on Test, so there is nothing to send back.");
        if (seen.Reason == AgentReasons.Merging) throw Refused(BeingMerged);

        // The comment first: if the ticket cannot take it nothing has changed, and a comment without a state change is the lesser harm.
        comments.Add(ticketId, AgentConstants.NeedsChangesPrefix + text);

        var run = Locked(() => store.InTransaction(data =>
        {
            var current = data.Run(seen.Id)!;
            if (current.State != AgentStates.OnTest) throw Refused("That change is no longer on Test.");
            if (current.Reason == AgentReasons.Merging) throw Refused(BeingMerged);

            var now = Now();
            current.State = AgentStates.NeedsChanges;
            current.Reason = null;
            ClearClientOk(current);
            current.JoinedTestUtc = null;
            current.FinishedUtc = now;
            current.UpdatedUtc = now;
            data.Update(current);
            return current;
        }));

        Raise(new TicketEvent(NotificationEvents.AgentNeedsChanges, ticketId, TicketTitle(ticketId) ?? $"#{ticketId}", ActorName: null, Reason: CleanReason(text)));
        return View(run, settings.Current());
    }

    /// <summary>Esatto lets a change the review did not pass onto Test. The next poll then treats the review as settled.</summary>
    public AgentRunView AllowTest(int ticketId)
    {
        RequireEsatto();
        var run = Locked(() => store.InTransaction(data =>
        {
            var latest = data.LatestForTicket(ticketId);
            if (latest is not { State: AgentStates.InReview }) throw Refused("Only a change that is in review can be let onto Test.");
            if (latest.EsattoAllowedTestUtc is not null) return latest;

            var now = Now();
            latest.EsattoAllowedTestUtc = now;
            latest.UpdatedUtc = now;
            data.Update(latest);
            return latest;
        }));

        return View(run, settings.Current());
    }

    /// <summary>Esatto takes a change off Test (or out of the queue for it) and holds it: nothing runs and the client's OK, if any, is void.</summary>
    public AgentRunView TakeOffTest(int ticketId)
    {
        RequireEsatto();
        var run = Locked(() => store.InTransaction(data =>
        {
            var latest = data.LatestForTicket(ticketId);
            if (latest is not { State: AgentStates.InReview or AgentStates.OnTest }) throw Refused("Only a change that is in review or on Test can be taken off it.");
            if (latest.Reason == AgentReasons.Merging) throw Refused(BeingMerged);

            latest.State = AgentStates.Held;
            latest.Reason = AgentReasons.TakenOffTest;
            ClearClientOk(latest);
            latest.JoinedTestUtc = null;
            latest.UpdatedUtc = Now();
            data.Update(latest);
            return latest;
        }));

        return View(run, settings.Current());
    }

    // ---------------------------------------------------------------- merging

    /// <summary>
    /// Merges at most one run per call, the one the client approved first among those that may be merged now. A run may be merged only if
    /// <see cref="DeliveryRules.MayMerge"/> says so on facts read just now, and GitHub is told the commit that was approved, so a push in
    /// between fails the merge instead of merging unreviewed code. Nothing is merged while another change is deploying: deploys go one at a time.
    /// </summary>
    public async Task MergeReadyAsync(CancellationToken ct)
    {
        if (settings.Current() is not { } config) return;

        await _pollGate.WaitAsync(ct);
        try
        {
            var active = store.InTransaction(data => data.Active());
            if (active.Any(run => run.State == AgentStates.Deploying)) return;

            var candidates = active
                .Where(run => run is { State: AgentStates.OnTest, ClientOkUtc: not null, ClientOkHeadSha: not null })
                .OrderBy(run => run.ClientOkUtc)
                .ThenBy(run => run.Id);
            foreach (var run in candidates)
            {
                ct.ThrowIfCancellationRequested();
                if (await TryMergeAsync(run, config, ct)) return;
            }
        }
        finally
        {
            _pollGate.Release();
        }
    }

    // True when the merge was asked for and this call is done (merged, or GitHub is not answering); false to go on to the next candidate.
    private async Task<bool> TryMergeAsync(AgentRunEntity run, AgentConfig config, CancellationToken ct)
    {
        // A marker from an earlier poll is stale: this one holds the poll gate, so no merge of this process is under way. (If that merge did go
        // through, the poll has already seen the merged pull request and moved the run on.)
        if (run.Reason == AgentReasons.Merging) ClearMergingMarker(run.Id);

        GitHubFacts facts;
        PullRequest? pull;
        try
        {
            pull = ThisRunsPull(run, await Read("pull request", () => github.PullRequestAsync(run.Branch, ct)));
            if (pull is not { State: "open", Merged: false, HeadSha.Length: > 0 }) return false;

            var reviews = await Read("reviews", () => github.ReviewsAsync(pull.Number, ct));
            var checks = await Read("check runs", () => github.CheckRunsAsync(pull.HeadSha, ct));
            var appLogin = await Read("app login", () => github.AppLoginAsync(ct));

            var review = AgentResults.ParseReview(
                Newest(checks.Where(check => check.AppId == config.AppId), AgentConstants.ReviewCheckName)?.OutputText, pull.HeadSha, run.Id);
            facts = new GitHubFacts(
                null,
                new PullFacts(pull.Number, pull.HeadSha, pull.State, pull.Merged, pull.Mergeable, CheckGreenOf(checks)),
                review,
                EsattoApproved: HasEsattoApproval(reviews, pull, appLogin),
                null,
                null);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (ReadFailed failure)
        {
            LogReadFailure(run.Id, failure);
            NoteReadFailed(failure);
            return false;
        }

        ClearReadFailures(run.Id);
        NoteReadWorked();

        // The client said yes to this commit, and GitHub says it no longer merges into main (something else changed main): it cannot go live as
        // it is, and nothing the board does clears it. It waits for Esatto, who reruns it from the new main; they are told.
        if (pull.Mergeable == false && run.ClientOkHeadSha == pull.HeadSha)
        {
            SendBackForConflict(run);
            return false;
        }

        if (!DeliveryRules.MayMerge(run, facts, config.ReviewMode))
        {
            NoteWaiting(run, WaitingFor(run, facts, config.ReviewMode));
            return false;
        }

        // What was read may be seconds old: the client may have said "needs changes" or Esatto taken the change off Test since. Look again, and
        // mark the run as being merged in the same breath, so that from here on nobody can send it back (and it is not shown as sent back while it
        // goes live).
        var marked = Locked(() => store.InTransaction(data =>
        {
            if (data.Run(run.Id) is not { State: AgentStates.OnTest, ClientOkUtc: not null } current || current.ClientOkHeadSha != run.ClientOkHeadSha) return false;

            current.Reason = AgentReasons.Merging;
            current.UpdatedUtc = Now();
            data.Update(current);
            return true;
        }));
        if (!marked) return false;

        MergeResult result;
        try
        {
            result = await Read("merge", () => github.MergeAsync(pull.Number, run.ClientOkHeadSha!, ct));
        }
        catch (ReadFailed failure)
        {
            LogReadFailure(run.Id, failure);
            return true; // GitHub is struggling: not a good moment to try the next one either
        }

        // Right after a merge GitHub names the commit it made; if that cannot be read now, the poll reads it from the merged pull request.
        string? mergeSha = null;
        if (result == MergeResult.Merged)
        {
            try
            {
                mergeSha = (await github.PullRequestAsync(run.Branch, ct)) is { } merged && merged.Number == pull.Number ? merged.MergeCommitSha : null;
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                log.LogWarning(exception, "The merge commit of the run {RunId} could not be read right after the merge; the poll reads it.", run.Id);
            }
        }

        var refusedFirstTime = false;
        var raised = Locked(() => store.InTransaction(data =>
        {
            if (data.Run(run.Id) is not { State: AgentStates.OnTest } current) return default((string Kind, string? Reason)?);

            var now = Now();
            switch (result)
            {
                case MergeResult.Merged:
                    current.State = AgentStates.Deploying;
                    current.Reason = null;
                    current.MergeSha = mergeSha ?? current.MergeSha;
                    break;
                case MergeResult.HeadMoved:
                    current.State = AgentStates.InReview;
                    current.Reason = AgentReasons.ChangeUpdatedApproveAgain;
                    ClearClientOk(current);
                    current.JoinedTestUtc = null;
                    break;
                case MergeResult.NotMergeable:
                    current.Reason = AgentReasons.MergeNotAllowed;
                    refusedFirstTime = run.Reason != AgentReasons.MergeNotAllowed;
                    break;
                default:
                    current.State = AgentStates.Failed;
                    current.Reason = AgentReasons.MergeRefused;
                    current.FinishedUtc = now;
                    break;
            }

            current.UpdatedUtc = now;
            data.Update(current);
            // Esatto is told once of a refusal, not at every poll that meets it again.
            return current.State == AgentStates.Failed || refusedFirstTime ? (NotificationEvents.AgentFailed, current.Reason) : default((string Kind, string? Reason)?);
        }));

        if (raised is { } event_)
            Raise(new TicketEvent(event_.Kind, run.TicketId, TicketTitle(run.TicketId) ?? $"#{run.TicketId}", ActorName: null, Reason: event_.Reason));

        return result == MergeResult.Merged;
    }

    private void SendBackForConflict(AgentRunEntity run)
    {
        var sent = Locked(() => store.InTransaction(data =>
        {
            if (data.Run(run.Id) is not { State: AgentStates.OnTest, ClientOkUtc: not null } current || current.ClientOkHeadSha != run.ClientOkHeadSha) return false;

            current.State = AgentStates.Queued;
            current.Reason = AgentReasons.ConflictsWithMain;
            current.JoinedTestUtc = null;
            ClearClientOk(current);
            current.UpdatedUtc = Now();
            data.Update(current);
            return true;
        }));

        if (sent) Raise(new TicketEvent(NotificationEvents.AgentFailed, run.TicketId, TicketTitle(run.TicketId) ?? $"#{run.TicketId}", ActorName: null, Reason: AgentReasons.ConflictsWithMain));
    }

    // What an approved change is waiting for before it can be merged, the first of: Esatto's approval, the build check, GitHub's own look.
    private static string? WaitingFor(AgentRunEntity run, GitHubFacts facts, AgentReviewMode mode)
    {
        if (facts.Pull is not { } pull || run.ClientOkHeadSha != pull.HeadSha) return null; // the OK is for another commit: the poll deals with that

        var approved = facts.EsattoApproved
                       || (mode == AgentReviewMode.RiskyOnly && facts.Review is { Verdict: "approve", ImportantFindings: 0 } review && review.HeadSha == pull.HeadSha);
        if (!approved) return AgentReasons.WaitingForApproval;
        if (pull.CheckGreen == false) return AgentReasons.CheckFailed;
        if (pull.CheckGreen is null) return AgentReasons.WaitingForCheck;
        return pull.Mergeable is null ? AgentReasons.WaitingForMergeable : null;
    }

    // Writes the note only when it changed (the poll must not touch a run it learns nothing new about), and only over a note of its own kind.
    private void NoteWaiting(AgentRunEntity run, string? reason) => Locked(() => store.InTransaction(data =>
    {
        if (data.Run(run.Id) is not { State: AgentStates.OnTest } current || current.Reason == reason) return 0;
        if (current.Reason is not null && current.Reason != AgentReasons.MergeNotAllowed && !AgentReasons.IsWaitingForMerge(current.Reason)) return 0;

        current.Reason = reason;
        current.UpdatedUtc = Now();
        data.Update(current);
        return 0;
    }));

    private void ClearMergingMarker(int runId) => Locked(() => store.InTransaction(data =>
    {
        if (data.Run(runId) is not { State: AgentStates.OnTest, Reason: AgentReasons.Merging } current) return 0;

        current.Reason = null;
        current.UpdatedUtc = Now();
        data.Update(current);
        return 0;
    }));

    // An Esatto approval: a person's approving review of the commit that is the head now. Each reviewer's latest decisive word counts (a later
    // request for changes or a dismissal undoes an approval, a comment does not), and a person asking for changes blocks the merge. The App,
    // any other bot (a workflow can approve with its own token) and whoever opened the pull request are not people who can approve it.
    private static bool HasEsattoApproval(IReadOnlyList<PullReview> reviews, PullRequest pull, string appLogin)
    {
        var latest = new Dictionary<string, PullReview>(StringComparer.OrdinalIgnoreCase);
        foreach (var review in reviews)
            if (review.State is "APPROVED" or "CHANGES_REQUESTED" or "DISMISSED")
                latest[review.ReviewerLogin] = review;

        var people = latest.Values.Where(review => IsPerson(review.ReviewerLogin, appLogin, pull.AuthorLogin)).ToList();
        if (people.Any(review => review.State == "CHANGES_REQUESTED")) return false;
        return people.Any(review => review.State == "APPROVED" && review.CommitSha == pull.HeadSha);
    }

    private static bool IsPerson(string login, string appLogin, string? author) =>
        login.Length > 0
        && !login.EndsWith("[bot]", StringComparison.OrdinalIgnoreCase)
        && !string.Equals(login, appLogin, StringComparison.OrdinalIgnoreCase)
        && !string.Equals(login, author, StringComparison.OrdinalIgnoreCase);

    // ---------------------------------------------------------------- shared

    private void RequireEsatto()
    {
        if (!roles.IsEsatto) throw new DevOpsException(DevOpsError.Forbidden, "Only Esatto can do that.");
    }

    private static DevOpsException Refused(string message) => new(DevOpsError.AgentRunState, message);

    private const string BeingMerged = "The change is being put live right now, so it can no longer be sent back or taken off Test.";

    private string? TicketTitle(int ticketId) => tickets.InTransaction(data => data.TicketCard(ticketId))?.Title;

    private DateTime Now() => time.GetUtcNow().UtcDateTime;

    private T Locked<T>(Func<T> work)
    {
        _gate.Wait();
        try
        {
            return work();
        }
        finally
        {
            _gate.Release();
        }
    }

    // A run that occupies an agent: writing now, or claimed and being started.
    private static bool Holds(AgentRunEntity run) => run.State == AgentStates.Working || IsClaim(run);

    private static bool IsClaim(AgentRunEntity run) => run.State == AgentStates.Queued && run.Reason == AgentReasons.Dispatching;

    // A run that nothing will move: held by Esatto, queued behind a clash, or merged with a failed deploy. A new hand-over replaces it.
    private static bool IsReplaceable(AgentRunEntity run) =>
        run.State == AgentStates.Held
        || (run.State == AgentStates.Queued && AgentReasons.IsConflict(run.Reason))
        || (run.State == AgentStates.Deploying && run.Reason == DeliveryRules.DeployFailed);

    private static bool IsWaiting(AgentRunEntity run) => run.State == AgentStates.Queued && run.Reason == AgentReasons.WaitingForAgent;

    // What the poll may start. A queued run that waits for something else (a conflict on Test) is not its to start.
    private static bool IsDispatchable(AgentRunEntity run) => IsClaim(run) || IsWaiting(run) || (run.State == AgentStates.Queued && string.IsNullOrEmpty(run.Reason));

    private async Task ReleaseAsync(int runId)
    {
        await _gate.WaitAsync(CancellationToken.None);
        try
        {
            _inFlight.Remove(runId);
        }
        finally
        {
            _gate.Release();
        }
    }

    // The pull request, the repository it is in and what the agent cost are Esatto's: a client is shown where their change is, not where it is kept.
    private AgentRunView View(AgentRunEntity run, AgentConfig? config) => new(
        run.Id,
        run.TicketId,
        run.State,
        roles.IsEsatto ? run.Reason : AgentTexts.ClientNote(run.Reason),
        roles.IsEsatto ? run.PrNumber : null,
        roles.IsEsatto && config is not null && run.PrNumber is { } number ? $"https://github.com/{config.Repository}/pull/{number}" : null,
        _writerResults.TryGetValue(run.Id, out var written) ? written.SummarySv : null,
        TestLinks(run, config),
        run.ClientOkUtc is not null,
        roles.IsEsatto ? run.CostWriterUsd + run.CostReviewerUsd : null,
        run.Reason == AgentReasons.Merging);

    // Where to look at a change on Test: each page the writer named (a path on the site; anything else it wrote is dropped), or else the Test
    // site itself. Only while the change is there.
    private IReadOnlyList<string> TestLinks(AgentRunEntity run, AgentConfig? config)
    {
        if (config is null || run.State != AgentStates.OnTest) return [];

        var root = config.TestUrl.TrimEnd('/');
        var links = _writerResults.TryGetValue(run.Id, out var written)
            ? written.Pages.Where(IsPagePath).Select(page => root + page).Distinct(StringComparer.Ordinal).Take(AgentConstants.TestLinksMax).ToList()
            : [];
        return links.Count > 0 ? links : [config.TestUrl];
    }

    private static bool IsPagePath(string page) =>
        page.StartsWith('/') && !page.StartsWith("//") && !page.Contains('\\') && page.Length <= AgentConstants.SmokePageMaxLength
        && !page.Any(c => char.IsWhiteSpace(c) || char.IsControl(c));

    /// <summary>Tells every event handler, after the commit. A handler that fails is logged and ignored: what happened has happened.</summary>
    private void Raise(TicketEvent ticketEvent)
    {
        foreach (var handler in eventHandlers)
        {
            try
            {
                handler.Handle(ticketEvent);
            }
            catch (Exception exception)
            {
                log.LogError(exception, "{Handler} failed for the event {Kind} on the ticket {TicketId}.", handler.GetType().Name, ticketEvent.Kind, ticketEvent.TicketId);
            }
        }
    }

    // A reason is shown to people and mailed, and part of it can come from a model: one line, and no longer than the column.
    private static string CleanReason(string text) => NotificationMail.OneLine(text, AgentConstants.ReasonMaxLength);
}
