namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// GitHub for the service tests: scriptable state, a record of every call, and a way to make any operation fail. What the tests set is what
/// the service reads next, so a test says "the writer run is completed and the review approved" and then calls the service.
/// </summary>
public sealed class FakeGitHubClient : IGitHubClient
{
    public List<string> Calls { get; } = [];

    /// <summary>Every dispatch that went through, in order.</summary>
    public List<(string Workflow, IReadOnlyDictionary<string, string> Inputs)> Dispatched { get; } = [];

    public Dictionary<string, List<WorkflowRun>> RunsByWorkflow { get; } = [];
    public Dictionary<string, PullRequest> PullsByBranch { get; } = [];
    public Dictionary<int, List<PullReview>> ReviewsByPr { get; } = [];
    public Dictionary<string, List<CheckRun>> ChecksBySha { get; } = [];

    /// <summary>The next merge answers, in order; when empty a merge succeeds.</summary>
    public Queue<MergeResult> MergeOutcomes { get; } = new();

    /// <summary>Every merge asked for: the pull request and the head commit the caller said it had reviewed.</summary>
    public List<(int Pr, string ExpectedHeadSha)> Merges { get; } = [];

    public string AppLogin { get; set; } = "esatto-devops[bot]";

    /// <summary>
    /// Called with the operation's name (<c>Dispatch</c>, <c>WorkflowRuns</c>, <c>PullRequest</c>, <c>Reviews</c>, <c>CheckRuns</c>, <c>Merge</c>,
    /// <c>RunForSha</c>, <c>AppLogin</c>) before it does anything; an exception it returns is thrown instead.
    /// </summary>
    public Func<string, Exception?>? Failure { get; set; }

    private void Enter(string operation, string detail)
    {
        Calls.Add(detail.Length == 0 ? operation : $"{operation} {detail}");
        if (Failure?.Invoke(operation) is { } exception) throw exception;
    }

    public Task DispatchAsync(string workflowFile, IReadOnlyDictionary<string, string> inputs, CancellationToken cancellationToken)
    {
        Enter("Dispatch", workflowFile);
        Dispatched.Add((workflowFile, new Dictionary<string, string>(inputs)));
        return Task.CompletedTask;
    }

    public Task<IReadOnlyList<WorkflowRun>> WorkflowRunsAsync(string workflowFile, CancellationToken cancellationToken)
    {
        Enter("WorkflowRuns", workflowFile);
        return Task.FromResult<IReadOnlyList<WorkflowRun>>(RunsByWorkflow.TryGetValue(workflowFile, out var runs) ? runs.ToList() : []);
    }

    public Task<PullRequest?> PullRequestAsync(string branch, CancellationToken cancellationToken)
    {
        Enter("PullRequest", branch);
        return Task.FromResult(PullsByBranch.TryGetValue(branch, out var pull) ? pull : null);
    }

    public Task<IReadOnlyList<PullReview>> ReviewsAsync(int pr, CancellationToken cancellationToken)
    {
        Enter("Reviews", pr.ToString());
        return Task.FromResult<IReadOnlyList<PullReview>>(ReviewsByPr.TryGetValue(pr, out var reviews) ? reviews.ToList() : []);
    }

    public Task<IReadOnlyList<CheckRun>> CheckRunsAsync(string sha, CancellationToken cancellationToken, string? name = null)
    {
        Enter("CheckRuns", sha);
        return Task.FromResult<IReadOnlyList<CheckRun>>(ChecksBySha.TryGetValue(sha, out var checks) ? checks.Where(check => name is null || check.Name == name).ToList() : []);
    }

    public Task<MergeResult> MergeAsync(int pr, string expectedHeadSha, CancellationToken cancellationToken)
    {
        Enter("Merge", $"{pr} {expectedHeadSha}");
        Merges.Add((pr, expectedHeadSha));
        return Task.FromResult(MergeOutcomes.Count > 0 ? MergeOutcomes.Dequeue() : MergeResult.Merged);
    }

    public Task<WorkflowRun?> RunForShaAsync(string workflowFile, string sha, CancellationToken cancellationToken)
    {
        Enter("RunForSha", $"{workflowFile} {sha}");
        return Task.FromResult(RunsByWorkflow.TryGetValue(workflowFile, out var runs) ? runs.FirstOrDefault(run => run.HeadSha == sha) : null);
    }

    public Task<string> AppLoginAsync(CancellationToken cancellationToken)
    {
        Enter("AppLogin", string.Empty);
        return Task.FromResult(AppLogin);
    }
}
