namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>A Tic-Tac that lives in memory: projects and activities you set up, and a record of what was asked of it.</summary>
public sealed class FakeTicTacClient : ITicTacClient
{
    private int _nextId = 1000;

    public List<TicTacProject> Projects { get; } = [];

    /// <summary>The activities by project id.</summary>
    public Dictionary<string, List<TicTacActivity>> Activities { get; } = [];

    /// <summary>Every activity made: the code it was made with, the project and the name.</summary>
    public List<(string Code, string ProjectId, string Name)> Created { get; } = [];

    public int ProjectCalls { get; private set; }

    public string Greeting { get; set; } = "Hello from Tic-Tac";

    public Exception? HelloFails { get; set; }
    public Exception? ProjectsFail { get; set; }
    public Exception? ActivitiesFail { get; set; }
    public Exception? CreateFails { get; set; }

    /// <summary>Runs inside <see cref="CreateActivityAsync"/> before it looks at the cancellation token, so a test can cancel "during the call".</summary>
    public Action? BeforeCreate { get; set; }

    /// <summary>Runs inside <see cref="GetProjectsAsync"/>, so a test can change things "while Tic-Tac is answering".</summary>
    public Action? BeforeProjects { get; set; }

    /// <summary>When set, the id every created activity gets (instead of a counter).</summary>
    public string? ForcedActivityId { get; set; }

    public static TicTacException Refusal(int status) => new($"Tic-Tac answered {status} to the request", status, status >= 500);

    public Task<string> HelloAsync(string apiCode, CancellationToken ct) =>
        HelloFails is { } fail ? Task.FromException<string>(fail) : Task.FromResult(Greeting);

    public Task<IReadOnlyList<TicTacProject>> GetProjectsAsync(string apiCode, CancellationToken ct)
    {
        ProjectCalls++;
        BeforeProjects?.Invoke();
        return ProjectsFail is { } fail ? Task.FromException<IReadOnlyList<TicTacProject>>(fail) : Task.FromResult<IReadOnlyList<TicTacProject>>(Projects.ToList());
    }

    public Task<IReadOnlyList<TicTacActivity>> GetActivitiesAsync(string apiCode, string projectId, CancellationToken ct) =>
        ActivitiesFail is { } fail
            ? Task.FromException<IReadOnlyList<TicTacActivity>>(fail)
            : Task.FromResult<IReadOnlyList<TicTacActivity>>(Activities.GetValueOrDefault(projectId)?.ToList() ?? []);

    public Task<string> CreateActivityAsync(string apiCode, string projectId, string name, CancellationToken ct)
    {
        BeforeCreate?.Invoke();
        ct.ThrowIfCancellationRequested();
        if (CreateFails is { } fail) return Task.FromException<string>(fail);

        var id = ForcedActivityId ?? (_nextId++).ToString();
        Created.Add((apiCode, projectId, name));
        if (!Activities.TryGetValue(projectId, out var list)) Activities[projectId] = list = [];
        list.Add(new TicTacActivity(id, name, true));
        return Task.FromResult(id);
    }
}
