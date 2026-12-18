using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Time.Testing;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>A logger that keeps what it is told, so a test can say how often something was logged.</summary>
public sealed class CapturingLogger<T> : ILogger<T>
{
    public List<(LogLevel Level, string Message)> Entries { get; } = [];

    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

    public bool IsEnabled(LogLevel logLevel) => true;

    public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
        Entries.Add((logLevel, formatter(state, exception)));
}

/// <summary>
/// What the service tests have in common: the stores, the fake GitHub and clock, a saved configuration, and a few words for setting up a world
/// ("a run that is on Test and approved") instead of rows and check runs one by one.
/// </summary>
public abstract class AgentServiceTestBase
{
    protected const long AppId = 12345;
    protected const long GitHubActionsAppId = 15368;
    protected const string AppLogin = "esatto-devops[bot]";
    protected const string Head = "aaa111";
    protected static readonly DateTimeOffset Start = new(2026, 12, 17, 10, 0, 0, TimeSpan.Zero);
    protected static readonly Guid Me = Guid.NewGuid();

    protected readonly InMemoryAgentStore Agents = new();
    protected readonly InMemoryDevOpsStore Board = new();
    protected readonly FakeGitHubClient Github = new();
    protected readonly FakeTimeProvider Time = new(Start);
    protected readonly FakeRoles Roles = new();
    protected readonly FakeUsers Users = new();
    protected readonly RecordingEvents Events = new();
    protected readonly CapturingLogger<AgentService> Log = new();
    protected readonly RunToken Tokens;
    protected readonly AgentSettingsService Settings;
    protected AgentService Service;
    private int _column;

    protected AgentServiceTestBase()
    {
        Users.Add(Me, "Anna");
        Users.CurrentKey = Me;
        Tokens = new RunToken(new EphemeralDataProtectionProvider(), Time);
        Settings = new AgentSettingsService(Agents, new AgentKeyVault(new EphemeralDataProtectionProvider()), Time);
        Configure();
        Service = NewService();
    }

    protected AgentService NewService() => new(
        Agents, Board, Github, Settings, Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log);

    protected void Configure(int maxParallel = 2, string reviewMode = "AlwaysAsk") =>
        Settings.Save(new SaveAgentSettingsRequest(
            "esatto-ab/lindahls", AppId, 67890, TestKeys.Pkcs1Pem, "agent.yml", "test-rebuild.yml", "https://lindahls-test.example.com",
            "https://lindahls.example.com", reviewMode, maxParallel, 30, 5, 180, "/"));

    protected DateTime Now => Time.GetUtcNow().UtcDateTime;

    protected int Ticket(string title = "Byt bild") => Board.InTransaction(data =>
    {
        if (_column == 0) _column = data.Insert(new DevOpsColumnEntity { Name = "New", Position = 0 });
        return data.Insert(new DevOpsTicketEntity { ColumnId = _column, Title = title, CreatedByKey = Me, CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime });
    });

    protected AgentRunEntity Row(int runId) => Agents.InTransaction(data => data.Run(runId))!;

    protected void Change(int runId, Action<AgentRunEntity> change) => Agents.InTransaction(data =>
    {
        var run = data.Run(runId)!;
        change(run);
        data.Update(run);
        return 0;
    });

    protected int RowCount() => Agents.InTransaction(data => Enumerable.Range(1, 100).Count(id => data.Run(id) is not null));

    /// <summary>A run row in <paramref name="state"/> with a pull request on GitHub (open, mergeable, at <paramref name="head"/>) and a writer run that is finished.</summary>
    protected (int TicketId, int RunId) Run(string state, string head = Head, int pr = 5, Action<AgentRunEntity>? also = null, string title = "Byt bild")
    {
        var ticket = Ticket(title);
        var runId = Agents.InTransaction(data =>
        {
            var run = new AgentRunEntity
            {
                TicketId = ticket, State = state, Branch = $"automate/ticket-{ticket}", PrNumber = pr, HeadSha = head,
                WriterWorkflowRunId = UnsetWorkflow, CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime,
            };
            also?.Invoke(run);
            return data.Insert(run);
        });
        Pull(ticket, head, pr);
        Workflow(runId, "completed", "success");
        // A test that wants the site not to know the workflow run yet sets it to null itself; otherwise the site knows it.
        Change(runId, run => { if (run.WriterWorkflowRunId == UnsetWorkflow) run.WriterWorkflowRunId = WorkflowId(runId); });
        return (ticket, runId);
    }

    private const long UnsetWorkflow = long.MinValue;

    protected static long WorkflowId(int runId) => 9000 + runId;

    // A thread of its own for each caller, so that they overlap for real even when the thread pool is busy with other tests.
    protected static Task<T> OnItsOwnThread<T>(Func<T> work) => Task.Factory.StartNew(work, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);

    /// <summary>Sets what GitHub says about the writer's workflow run (replacing an earlier one for the same run).</summary>
    protected void Workflow(int runId, string status, string? conclusion, DateTime? updated = null, string workflow = "agent.yml")
    {
        var runs = Github.RunsByWorkflow.TryGetValue(workflow, out var existing) ? existing : Github.RunsByWorkflow[workflow] = [];
        runs.RemoveAll(run => run.DisplayTitle == AgentConstants.RunTitle(runId));
        runs.Add(new WorkflowRun(WorkflowId(runId), AgentConstants.RunTitle(runId), status, conclusion, Head, Start.UtcDateTime, updated ?? Start.UtcDateTime));
    }

    protected void NoWorkflow(string workflow = "agent.yml") => Github.RunsByWorkflow[workflow] = [];

    protected void Pull(
        int ticketId, string head = Head, int pr = 5, string state = "open", bool merged = false, bool? mergeable = true, string? mergeSha = null, string author = AppLogin) =>
        Github.PullsByBranch[$"automate/ticket-{ticketId}"] = new PullRequest(pr, state, merged, mergeable, head, mergeSha, author);

    protected void NoPull(int ticketId) => Github.PullsByBranch.Remove($"automate/ticket-{ticketId}");

    protected void Check(string sha, string name, long appId, string? conclusion, string? json)
    {
        var checks = Github.ChecksBySha.TryGetValue(sha, out var existing) ? existing : Github.ChecksBySha[sha] = [];
        checks.RemoveAll(check => check.Name == name && check.AppId == appId);
        checks.Add(new CheckRun(name, conclusion, appId, json));
    }

    // The agent's results say which run they are for (contract C3), so a rerun of a ticket is not taken in by the results of an earlier run.
    // By default a result is the newest run's.
    protected int LatestRunId() => Agents.InTransaction(data => Enumerable.Range(1, 200).Last(id => data.Run(id) is not null));

    protected void WriterResult(string sha = Head, string status = "done", string? reason = null, string summary = "Ny knapp i sidfoten", string pages = "[\"/\", \"/om-oss\"]", double cost = 0.4, long appId = AppId, int? runId = null) =>
        Check(sha, "agent-writer", appId, "success",
            $$"""{ "runId": {{runId ?? LatestRunId()}}, "status": "{{status}}", "reason": {{(reason is null ? "null" : $"\"{reason}\"")}}, "summarySv": "{{summary}}", "pages": {{pages}}, "costUsd": {{cost.ToString(System.Globalization.CultureInfo.InvariantCulture)}} }""");

    protected void ReviewResult(string sha = Head, string verdict = "approve", int round = 1, bool important = false, double cost = 0.2, long appId = AppId, int? runId = null) =>
        Check(sha, "agent-review", appId, "success",
            $$"""{ "runId": {{runId ?? LatestRunId()}}, "verdict": "{{verdict}}", "round": {{round}}, "findings": [ {{(important ? """{ "severity": "important", "file": "a.cshtml", "line": 1, "problem": "p", "scenario": "s" }""" : "")}} ], "summary": "", "costUsd": {{cost.ToString(System.Globalization.CultureInfo.InvariantCulture)}} }""");

    protected void PrCheck(string sha = Head, string? conclusion = "success") => Check(sha, "pr-check", GitHubActionsAppId, conclusion, null);

    protected void Reviewed(int pr, string login, string commit = Head, string state = "APPROVED")
    {
        var reviews = Github.ReviewsByPr.TryGetValue(pr, out var existing) ? existing : Github.ReviewsByPr[pr] = [];
        reviews.Add(new PullReview(login, state, commit));
    }

    /// <summary>A run that is on Test and has everything a merge asks for except, as chosen, the client's OK and an Esatto approval.</summary>
    protected (int TicketId, int RunId) OnTestRun(bool clientOk = true, bool esattoApproved = true, string head = Head, int pr = 5, DateTime? okAt = null, string title = "Byt bild")
    {
        var (ticket, runId) = Run(AgentStates.OnTest, head, pr, run =>
        {
            run.JoinedTestUtc = Start.UtcDateTime;
            if (clientOk) (run.ClientOkUtc, run.ClientOkHeadSha, run.ClientOkByKey) = (okAt ?? Start.UtcDateTime, head, Me);
        }, title);
        ReviewResult(head);
        WriterResult(head);
        PrCheck(head);
        if (esattoApproved) Reviewed(pr, "carl-esatto", head);
        return (ticket, runId);
    }
}
