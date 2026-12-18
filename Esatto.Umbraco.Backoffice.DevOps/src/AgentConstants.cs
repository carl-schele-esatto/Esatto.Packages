namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Where a ticket is in the agent loop. Stored as text and sent over the API, so a name is never renamed. The client has the labels
/// (<c>Client/src/agent.ts</c>), and a test compares the two lists.
/// </summary>
public static class AgentStates
{
    /// <summary>Handed to the agent but not started: waiting for a free agent, or for a conflict to clear.</summary>
    public const string Queued = "Queued";

    /// <summary>The agent is writing (or fixing) the change.</summary>
    public const string Working = "Working";

    /// <summary>The change is written and is being reviewed, or waits for an Esatto decision.</summary>
    public const string InReview = "InReview";

    /// <summary>Deployed to Test with the other pending changes, waiting for the client's OK.</summary>
    public const string OnTest = "OnTest";

    /// <summary>The client asked for changes. Off Test until Esatto reruns it.</summary>
    public const string NeedsChanges = "NeedsChanges";

    /// <summary>Taken off Test by Esatto; nothing is running.</summary>
    public const string Held = "Held";

    /// <summary>Merged into main; the deploy to Live is running.</summary>
    public const string Deploying = "Deploying";

    public const string Live = "Live";

    public const string Failed = "Failed";

    /// <summary>The runs that are still going or waiting, which count against the cap and are looked at by the poll.</summary>
    public static readonly IReadOnlyList<string> Active = [Queued, Working, InReview, OnTest, Held, Deploying];

    public static readonly IReadOnlyList<string> All = [Queued, Working, InReview, OnTest, NeedsChanges, Held, Deploying, Live, Failed];

    public static bool IsKnown(string? value) => value is not null && All.Contains(value);

    /// <summary>A run that has ended for good: nothing more happens to it (a new handing over makes a new run).</summary>
    public static bool IsFinished(string? value) => value is Live or Failed or NeedsChanges;
}

/// <summary>The sizes and names of the agent part of the board, in one place.</summary>
public static class AgentConstants
{
    public const int StateMaxLength = 20;
    public const int ReasonMaxLength = 500;
    public const int BranchMaxLength = 100;

    /// <summary>A git object name: 40 hex characters (SHA-1), or 64 (SHA-256).</summary>
    public const int ShaMaxLength = 64;

    public const int RepositoryMaxLength = 200;
    public const int WorkflowMaxLength = 100;
    public const int UrlMaxLength = 500;
    public const int ReviewModeMaxLength = 20;

    /// <summary>Data Protection purpose of <c>AgentKeyVault</c>. Pinned by a test: a change makes the saved key unreadable.</summary>
    public const string KeyPurpose = "Esatto.DevOps.AgentKey.v1";

    /// <summary>A 4096-bit PKCS#1 key is about 3.3 KB as PEM; more than this is not a key.</summary>
    public const int KeyMaxLength = 8000;

    public const int MaxParallelMin = 1, MaxParallelMax = 10;
    public const int RebuildBatchSecondsMin = 30, RebuildBatchSecondsMax = 1800;

    /// <summary>The caps are never "0 = no limit": a run that cannot be stopped is the one thing the budget exists to prevent.</summary>
    public const int MaxMinutesMin = 5, MaxMinutesMax = 240, DefaultMaxMinutes = 30;

    public const double MaxUsdMin = 0.5, MaxUsdMax = 100, DefaultMaxUsd = 5;

    /// <summary>A workflow is a bare file name: it goes into an API URL path, so no slash, dot-dot, query or space can pass.</summary>
    public const string WorkflowFilePattern = @"^[A-Za-z0-9_-][A-Za-z0-9._-]{0,90}\.yml\z";

    /// <summary>The default branch the workflows are dispatched on and the pull requests merge into.</summary>
    public const string MainBranch = "main";

    /// <summary>Data Protection purpose of <c>RunToken</c>. Pinned by a test: a change ends every run in flight.</summary>
    public const string RunTokenPurpose = "Esatto.DevOps.RunToken.v1";

    /// <summary>
    /// What the ticket comment starts with when the client asks for changes (the text after it is the client's own). The brief reads it back as
    /// the feedback for the next run. Swedish because the client sees it in the ticket thread.
    /// </summary>
    public const string NeedsChangesPrefix = "Behöver ändras: ";

    /// <summary>The writer branch of a ticket is <c>automate/ticket-&lt;id&gt;</c>. A rerun reuses it (the workflow resets it to main).</summary>
    public const string BranchPrefix = "automate/ticket-";

    /// <summary>
    /// What the writer workflow's <c>run-name</c> is, so the site can find its own run (a dispatch answers with no run id). Contract C1: the
    /// kit's <c>agent.yml</c> says <c>run-name: agent run-${{ inputs.run_id }}</c>. Compared whole, never by prefix: run 1 is not run 12.
    /// </summary>
    public static string RunTitle(int runId) => $"agent run-{runId}";

    /// <summary>How often the agent's poll runs.</summary>
    public static readonly TimeSpan JobPeriod = TimeSpan.FromSeconds(30);

    /// <summary>Length of a test set's id (lowercase hex). Mirrored by the rebuild workflow's input.</summary>
    public const int SetIdLength = 12;

    /// <summary>The title of a rebuild's workflow run; the site finds its rebuild by it (the workflow's <c>run-name</c>).</summary>
    public static string TestRebuildTitle(string setId) => $"test-rebuild {setId}";

    public static string BranchOf(int ticketId) => BranchPrefix + ticketId;

    /// <summary>Contract C5: the workflow that runs on a push to main. The site finds its run by the merge commit.</summary>
    public const string LiveDeployWorkflow = "deploy-live.yml";

    // Contract C3: the check runs the agent posts (trusted only from the configured App) and the build check of the pull request. The
    // build check is made by GitHub Actions itself, so it is trusted only from there; Phase 3's pr-check.yml names its job "pr-check".
    public const string WriterCheckName = "agent-writer";
    public const string ReviewCheckName = "agent-review";
    public const string TestRebuildCheckName = "agent-test-rebuild";
    public const string PrCheckName = "pr-check";

    /// <summary>The id of GitHub's own Actions app, which makes the check runs of workflows.</summary>
    public const long GitHubActionsAppId = 15368;

    /// <summary>How many pages of a change are linked from the board and from the mail.</summary>
    public const int TestLinksMax = 10;

    public const int SmokePagesMax = 20;
    public const int SmokePageMaxLength = 200;
}

/// <summary>Why a queued run is queued, where the poll needs to tell the cases apart. Shown to people as it is.</summary>
public static class AgentReasons
{
    /// <summary>The run holds a place under the cap and its dispatch is under way (or was, if the process died).</summary>
    public const string Dispatching = "dispatching";

    public const string WaitingForAgent = "waiting for a free agent";

    /// <summary>The head moved after the client had said OK: the OK is void.</summary>
    public const string ChangeUpdatedApproveAgain = "the change was updated; approve again";

    /// <summary>The head moved on a change that was on Test or in the test set: it is reviewed again before it can join.</summary>
    public const string ChangeUpdated = "the change was updated and is being reviewed again";

    public const string TakenOffTest = "Taken off Test by Esatto.";
    /// <summary>
    /// Set while the merge is being asked for, so that nobody can send the change back or take it off Test in that moment (it would be live and
    /// still be shown as sent back). Cleared by the poll when it finds nothing to merge, so a process that died leaves nothing stuck.
    /// </summary>
    public const string Merging = "Merging into Live.";

    public const string MergeNotAllowed = "GitHub did not allow the merge yet.";
    public const string MergeRefused = "GitHub refused the merge.";

    /// <summary>The pull request no longer merges into main (something else changed it): nothing the set does can clear it, Esatto reruns it.</summary>
    public const string ConflictsWithMain = "conflicts with main";

    // What an approved change on Test is waiting for before it can be merged.
    public const string WaitingForApproval = "Waiting for an Esatto approval on GitHub.";
    public const string WaitingForCheck = "Waiting for the build check on GitHub.";
    public const string CheckFailed = "The build check on GitHub failed.";
    public const string WaitingForMergeable = "Waiting for GitHub to say the change merges cleanly.";

    /// <summary>A held or stuck run that a new hand-over ended.</summary>
    public const string ReplacedByNewRun = "Replaced by a new run.";

    /// <summary>The notes of a change that is approved and waits for the merge; the poll rewrites them as the picture changes.</summary>
    public static bool IsWaitingForMerge(string? reason) => reason is WaitingForApproval or WaitingForCheck or CheckFailed or WaitingForMergeable;

    /// <summary>In front of a reason the rebuild gave that is not "conflicts with …", so that it can never be one of the reasons the poll acts on.</summary>
    public const string DidNotMerge = "did not merge into Test: ";

    private const string ConflictPrefix = "conflicts with #";

    /// <summary>The reason of a change that did not merge into Test because of another change on it.</summary>
    public static string ConflictsWith(int ticketId) => ConflictPrefix + ticketId;

    /// <summary>The ticket a conflict reason names ("conflicts with #12"), or null when it names none (a clash with main) or is not that sentence.</summary>
    public static int? BlockerOf(string? reason)
    {
        if (reason is null || !reason.StartsWith(ConflictPrefix, StringComparison.Ordinal)) return null;
        var digits = reason[ConflictPrefix.Length..];
        return digits.Length is > 0 and <= 9 && digits.All(char.IsAsciiDigit) && int.Parse(digits) > 0 ? int.Parse(digits) : null;
    }

    /// <summary>A queued run that is waiting out a conflict (not for a free agent): the poll never dispatches it.</summary>
    public static bool IsConflict(string? reason) => reason is not null && reason.StartsWith("conflicts with ", StringComparison.Ordinal);
}

/// <summary>
/// The hard rules the agent is told and the scripts enforce (the kit's <c>hard-rules.mjs</c> holds the same lists; a test in the kit compares them).
/// Proposed by the builder from the design; Carl approves them. Globs are against repository paths with forward slashes, and a deny match beats
/// an allow match. Nothing that runs on the server is allowed: a <c>.cs</c> file is denied whatever folder it is in (the SDK compiles it from
/// anywhere under the project), and so is whatever MSBuild reads, whatever runs in the backoffice and whatever makes git read a file differently.
/// Views are checked by the kit for what they call (the disk, the network, the services of the site); that is a list of known things, not a proof.
/// </summary>
public static class AgentRules
{
    public static readonly IReadOnlyList<string> Allow = ["**/Views/**", "**/wwwroot/**"];

    /// <summary>The design's list, plus the Cloud secret file and the files that can add a package.</summary>
    public static readonly IReadOnlyList<string> Deny =
    [
        "**/*.uda", "**/umbraco/Deploy/**", "**/appsettings*", "**/*.csproj", "**/Directory.*", "**/NuGet.config", "**/.umbraco",
        "**/cloud.*ignore", ".github/**", "devops/**", "**/Program.cs", "**/umbraco-cloud.json", "**/*.props", "**/*.targets",
        // Added after the review of the kit: nothing that runs on the server, nothing MSBuild reads, nothing that runs in the backoffice, nothing that
        // makes git read a file differently.
        "**/*.cs", "**/*.razor", "**/*.*proj", "**/*.rsp", "**/*.sln", "**/*.slnx", "**/.editorconfig", "**/*.globalconfig", "**/global.json", "**/web.config",
        "**/App_Plugins/**", "**/umbraco-package.json", "**/wwwroot/umbraco/**", "**/.gitattributes",
    ];

    public const int MaxChangedLines = 400;
}
