using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// One run of a workflow, as the site needs it. <paramref name="DisplayTitle"/> is the workflow's <c>run-name</c>, which is how the site finds its
/// own run. <paramref name="UpdatedUtc"/> is GitHub's last-updated time, which for a finished run is when it finished.
/// </summary>
public sealed record WorkflowRun(long Id, string DisplayTitle, string Status, string? Conclusion, string HeadSha, DateTime CreatedUtc, DateTime? UpdatedUtc = null);

/// <summary>
/// <paramref name="Mergeable"/> is null while GitHub has not worked it out. <paramref name="MergeCommitSha"/> is the commit a merge made on main.
/// <paramref name="AuthorLogin"/> is the account that opened it (the App, normally).
/// </summary>
public sealed record PullRequest(int Number, string State, bool Merged, bool? Mergeable, string HeadSha, string? MergeCommitSha, string? AuthorLogin = null);

public sealed record PullReview(string ReviewerLogin, string State, string CommitSha);

/// <summary>Only what the site reads of a check run. <paramref name="AppId"/> is who created it: the site trusts the agent's results only from its own App.</summary>
/// <param name="Id">GitHub's number of the check run: the higher of two with the same name is the newer.</param>
public sealed record CheckRun(string Name, string? Conclusion, long AppId, string? OutputText, long Id = 0);

/// <summary>
/// What a merge did. A merge that GitHub could not be asked (an outage, a rate limit) is not one of these: it throws <see cref="GitHubException"/>
/// and is tried again, so a hiccup is never read as a refusal.
/// </summary>
public enum MergeResult
{
    Merged,

    /// <summary>The pull request's head is no longer the commit that was reviewed (409). Nothing was merged.</summary>
    HeadMoved,

    /// <summary>GitHub says it cannot be merged: a conflict, a failing required check, a rule (405).</summary>
    NotMergeable,

    /// <summary>Refused for another reason that retrying will not fix (a missing permission, a deleted pull request).</summary>
    Error,
}

/// <summary>
/// A call to GitHub that did not work. <see cref="Transient"/> says whether trying again later can help (an outage, a rate limit, a network
/// failure); the service then leaves its state alone. The message never holds a token or a key.
/// </summary>
public sealed class GitHubException(string message, int? statusCode, bool transient) : Exception(message)
{
    public int? StatusCode { get; } = statusCode;

    public bool Transient { get; } = transient;
}

/// <summary>
/// The part of GitHub the agent loop uses. The site only reads and asks: it dispatches a workflow, looks at runs, pull requests, reviews and
/// check runs, and merges. It never writes code to a repository; that is what the workflows do.
/// </summary>
public interface IGitHubClient
{
    Task DispatchAsync(string workflowFile, IReadOnlyDictionary<string, string> inputs, CancellationToken cancellationToken);

    /// <summary>The newest runs of a workflow (the latest 50).</summary>
    Task<IReadOnlyList<WorkflowRun>> WorkflowRunsAsync(string workflowFile, CancellationToken cancellationToken);

    /// <summary>
    /// The pull request of a branch (an open one in preference to a closed one), or null when there is none. Only one that really is from that
    /// branch of this repository and into main counts: GitHub's filter is a request, and a pull request that merely turns up is not the ticket's.
    /// </summary>
    Task<PullRequest?> PullRequestAsync(string branch, CancellationToken cancellationToken);

    /// <summary>Every review of a pull request, oldest first (up to five pages of 100).</summary>
    Task<IReadOnlyList<PullReview>> ReviewsAsync(int pr, CancellationToken cancellationToken);

    /// <summary>The check runs of a commit (up to five pages of 100), only the ones called <paramref name="name"/> when it is given.</summary>
    Task<IReadOnlyList<CheckRun>> CheckRunsAsync(string sha, CancellationToken cancellationToken, string? name = null);

    /// <summary>Merges (squashed) only if the pull request's head is still <paramref name="expectedHeadSha"/>.</summary>
    Task<MergeResult> MergeAsync(int pr, string expectedHeadSha, CancellationToken cancellationToken);

    /// <summary>The run of a workflow for a commit (a deploy that a push started), or null.</summary>
    Task<WorkflowRun?> RunForShaAsync(string workflowFile, string sha, CancellationToken cancellationToken);

    /// <summary>The App's own login (<c>name[bot]</c>), so a review or approval it made itself can be told from a person's.</summary>
    Task<string> AppLoginAsync(CancellationToken cancellationToken);
}

/// <summary>
/// GitHub's REST API as a GitHub App. It signs a short-lived JWT with the App's private key, trades it for an installation token (kept until
/// a minute before it expires) and calls the API with that. One <see cref="HttpClient"/> for the whole site. A list asks for as many as it can
/// use: 10 pull requests, 50 workflow runs, and for reviews and check runs up to five pages of 100.
/// </summary>
public sealed partial class GitHubClient(HttpClient http, AgentSettingsService settings, TimeProvider time) : IGitHubClient
{
    private const string Api = "https://api.github.com";
    private static readonly TimeSpan TokenMargin = TimeSpan.FromMinutes(1);

    [GeneratedRegex(AgentConstants.WorkflowFilePattern)]
    private static partial Regex WorkflowPattern();

    [GeneratedRegex(@"^[0-9a-fA-F]{4,64}\z")]
    private static partial Regex ShaPattern();

    [GeneratedRegex(@"^[A-Za-z0-9._/-]{1,100}\z")]
    private static partial Regex BranchPattern();

    [GeneratedRegex(@"^[A-Za-z0-9._-]{1,100}\z")]
    private static partial Regex CheckNamePattern();

    [GeneratedRegex(@"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)")]
    private static partial Regex PemPattern();

    [GeneratedRegex(@"\bgh[pousr]_[A-Za-z0-9_]{8,}|eyJ[\w-]+\.[\w-]+\.[\w-]+")]
    private static partial Regex TokenPattern();

    private sealed record InstallationToken(string Value, DateTimeOffset ExpiresUtc, long AppId, long InstallationId);

    private readonly SemaphoreSlim _tokenLock = new(1, 1);
    private volatile InstallationToken? _token;
    private volatile string? _lastJwt;
    private volatile string? _appLogin;

    // ---------- the interface

    public async Task DispatchAsync(string workflowFile, IReadOnlyDictionary<string, string> inputs, CancellationToken cancellationToken)
    {
        RequireWorkflow(workflowFile);
        var config = Config();
        var body = JsonSerializer.Serialize(new { @ref = AgentConstants.MainBranch, inputs });

        await InstallationAsync(config, HttpMethod.Post, $"{RepoPath(config)}/actions/workflows/{workflowFile}/dispatches", body, cancellationToken);
    }

    public async Task<IReadOnlyList<WorkflowRun>> WorkflowRunsAsync(string workflowFile, CancellationToken cancellationToken)
    {
        RequireWorkflow(workflowFile);
        var config = Config();

        var reply = await InstallationAsync(config, HttpMethod.Get, $"{RepoPath(config)}/actions/workflows/{workflowFile}/runs?per_page=50", null, cancellationToken);
        return Items(reply, "workflow_runs").Select(ToRun).ToList();
    }

    public async Task<WorkflowRun?> RunForShaAsync(string workflowFile, string sha, CancellationToken cancellationToken)
    {
        RequireWorkflow(workflowFile);
        RequireSha(sha);
        var config = Config();

        var reply = await InstallationAsync(config, HttpMethod.Get, $"{RepoPath(config)}/actions/workflows/{workflowFile}/runs?head_sha={sha}&per_page=5", null, cancellationToken);
        return Items(reply, "workflow_runs").Select(ToRun).FirstOrDefault();
    }

    public async Task<PullRequest?> PullRequestAsync(string branch, CancellationToken cancellationToken)
    {
        if (!BranchPattern().IsMatch(branch)) throw new ArgumentException("That is not a branch name.", nameof(branch));
        var config = Config();
        var owner = config.Repository[..config.Repository.IndexOf('/')];
        var head = Uri.EscapeDataString($"{owner}:{branch}");

        var list = await InstallationAsync(
            config, HttpMethod.Get, $"{RepoPath(config)}/pulls?head={head}&state=all&sort=created&direction=desc&per_page=10", null, cancellationToken, HttpStatusCode.NotFound);
        if (list.Status == HttpStatusCode.NotFound) return null;

        var candidates = Items(list, null).Where(pull => Belongs(pull, branch, config)).ToList();
        var open = candidates.Where(pull => Text(pull, "state") == "open").ToList();
        var chosen = open.Count > 0 ? open[0] : candidates.Count > 0 ? candidates[0] : default;
        if (chosen.ValueKind != JsonValueKind.Object || !chosen.TryGetProperty("number", out var number) || !number.TryGetInt32(out var pr)) return null;

        var detail = await InstallationAsync(config, HttpMethod.Get, $"{RepoPath(config)}/pulls/{pr}", null, cancellationToken, HttpStatusCode.NotFound);
        if (detail.Status == HttpStatusCode.NotFound) return null;

        var pull = Parse(detail).RootElement;
        if (!Belongs(pull, branch, config)) return null; // changed since the list was made (retargeted)
        return new PullRequest(
            pr,
            Text(pull, "state") ?? "open",
            pull.TryGetProperty("merged", out var merged) && merged.ValueKind == JsonValueKind.True,
            pull.TryGetProperty("mergeable", out var mergeable) && mergeable.ValueKind is JsonValueKind.True or JsonValueKind.False ? mergeable.GetBoolean() : null,
            pull.TryGetProperty("head", out var headElement) ? Text(headElement, "sha") ?? string.Empty : string.Empty,
            Text(pull, "merge_commit_sha"),
            pull.TryGetProperty("user", out var author) && author.ValueKind == JsonValueKind.Object ? Text(author, "login") : null);
    }

    public async Task<IReadOnlyList<PullReview>> ReviewsAsync(int pr, CancellationToken cancellationToken)
    {
        var config = Config();

        var reviews = await AllPagesAsync(config, $"{RepoPath(config)}/pulls/{pr.ToString(CultureInfo.InvariantCulture)}/reviews?per_page=100&page={{0}}", null, cancellationToken);
        return reviews
            .Select(review => new PullReview(
                review.TryGetProperty("user", out var user) && user.ValueKind == JsonValueKind.Object ? Text(user, "login") ?? string.Empty : string.Empty,
                Text(review, "state") ?? string.Empty,
                Text(review, "commit_id") ?? string.Empty))
            .ToList();
    }

    public async Task<IReadOnlyList<CheckRun>> CheckRunsAsync(string sha, CancellationToken cancellationToken, string? name = null)
    {
        RequireSha(sha);
        if (name is not null && !CheckNamePattern().IsMatch(name)) throw new ArgumentException("That is not a check name.", nameof(name));
        var config = Config();

        var filter = name is null ? string.Empty : "&check_name=" + Uri.EscapeDataString(name);
        var checks = await AllPagesAsync(config, $"{RepoPath(config)}/commits/{sha}/check-runs?per_page=100&page={{0}}{filter}", "check_runs", cancellationToken);
        return checks
            .Select(check => new CheckRun(
                Text(check, "name") ?? string.Empty,
                Text(check, "conclusion"),
                check.TryGetProperty("app", out var app) && app.ValueKind == JsonValueKind.Object && app.TryGetProperty("id", out var id) && id.TryGetInt64(out var appId) ? appId : 0,
                check.TryGetProperty("output", out var output) && output.ValueKind == JsonValueKind.Object ? Text(output, "text") : null,
                check.TryGetProperty("id", out var checkId) && checkId.TryGetInt64(out var number) ? number : 0))
            .ToList();
    }

    private const int PageSize = 100;
    private const int MaxPages = 5;

    // A list that can be longer than one page: a busy commit has many check runs, a pull request that was reused has many reviews. The path has
    // {0} for the page number. The newest are at the end of a list of reviews, so stopping early would lose exactly what matters.
    private async Task<List<JsonElement>> AllPagesAsync(AgentConfig config, string pathWithPage, string? property, CancellationToken cancellationToken)
    {
        var all = new List<JsonElement>();
        for (var page = 1; page <= MaxPages; page++)
        {
            var reply = await InstallationAsync(config, HttpMethod.Get, string.Format(CultureInfo.InvariantCulture, pathWithPage, page), null, cancellationToken);
            var items = Items(reply, property).ToList();
            all.AddRange(items);
            if (items.Count < PageSize) break;
        }

        return all;
    }

    // The branch it comes from, the repository that branch is in, and the branch it goes into: all three, or it is not the ticket's.
    private static bool Belongs(JsonElement pull, string branch, AgentConfig config) =>
        pull.ValueKind == JsonValueKind.Object
        && pull.TryGetProperty("head", out var head) && head.ValueKind == JsonValueKind.Object && Text(head, "ref") == branch
        && head.TryGetProperty("repo", out var repo) && repo.ValueKind == JsonValueKind.Object
        && string.Equals(Text(repo, "full_name"), config.Repository, StringComparison.OrdinalIgnoreCase)
        && pull.TryGetProperty("base", out var target) && target.ValueKind == JsonValueKind.Object && Text(target, "ref") == AgentConstants.MainBranch;

    public async Task<MergeResult> MergeAsync(int pr, string expectedHeadSha, CancellationToken cancellationToken)
    {
        RequireSha(expectedHeadSha);
        var config = Config();
        var body = JsonSerializer.Serialize(new { sha = expectedHeadSha, merge_method = "squash" });

        try
        {
            var reply = await InstallationAsync(config, HttpMethod.Put, $"{RepoPath(config)}/pulls/{pr.ToString(CultureInfo.InvariantCulture)}/merge", body, cancellationToken);
            var merged = Parse(reply).RootElement;
            return merged.ValueKind == JsonValueKind.Object && merged.TryGetProperty("merged", out var flag) && flag.ValueKind == JsonValueKind.False
                ? MergeResult.Error
                : MergeResult.Merged;
        }
        catch (GitHubException exception) when (!exception.Transient && exception.StatusCode is >= 400 and < 500 and not 401)
        {
            return exception.StatusCode switch
            {
                409 => MergeResult.HeadMoved,
                405 => MergeResult.NotMergeable,
                _ => MergeResult.Error,
            };
        }
    }

    public async Task<string> AppLoginAsync(CancellationToken cancellationToken)
    {
        if (_appLogin is { } known) return known;

        var config = Config();
        var reply = await SendAsync(HttpMethod.Get, "/app", null, CreateJwt(config), cancellationToken);
        var slug = Text(Parse(reply).RootElement, "slug");
        if (string.IsNullOrEmpty(slug)) throw new GitHubException("GitHub's answer did not name the App.", (int)reply.Status, transient: true);

        return _appLogin = slug + "[bot]";
    }

    // ---------- authentication

    private AgentConfig Config() =>
        settings.Current() ?? throw new GitHubException("GitHub is not set up: save the repository, the App id, the installation id and the key in the agent settings first.", null, transient: false);

    /// <summary>A call as the installation (the App acting on the repository), with its token fetched or reused.</summary>
    private async Task<Reply> InstallationAsync(
        AgentConfig config, HttpMethod method, string path, string? json, CancellationToken cancellationToken, params HttpStatusCode[] accept)
    {
        var token = await InstallationTokenAsync(config, cancellationToken);
        return await SendAsync(method, path, json, token, cancellationToken, accept);
    }

    private async Task<string> InstallationTokenAsync(AgentConfig config, CancellationToken cancellationToken)
    {
        if (Usable(_token, config) is { } cached) return cached;

        await _tokenLock.WaitAsync(cancellationToken);
        try
        {
            if (Usable(_token, config) is { } another) return another;

            var reply = await SendAsync(HttpMethod.Post, $"/app/installations/{config.InstallationId.ToString(CultureInfo.InvariantCulture)}/access_tokens", null, CreateJwt(config), cancellationToken);
            var answer = Parse(reply).RootElement;
            var value = Text(answer, "token");
            if (string.IsNullOrEmpty(value) || !DateTimeOffset.TryParse(Text(answer, "expires_at"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var expires))
                throw new GitHubException("GitHub's answer did not hold an installation token.", (int)reply.Status, transient: true);

            _token = new InstallationToken(value, expires.ToUniversalTime(), config.AppId, config.InstallationId);
            return value;
        }
        finally
        {
            _tokenLock.Release();
        }
    }

    private string? Usable(InstallationToken? token, AgentConfig config) =>
        token is not null && token.AppId == config.AppId && token.InstallationId == config.InstallationId && time.GetUtcNow() < token.ExpiresUtc - TokenMargin
            ? token.Value
            : null;

    /// <summary>The App's JWT: RS256, issued a minute ago (for clocks that differ) and good for nine more, under GitHub's ten-minute limit.</summary>
    private string CreateJwt(AgentConfig config)
    {
        var now = time.GetUtcNow().ToUnixTimeSeconds();
        var header = Base64Url(JsonSerializer.SerializeToUtf8Bytes(new { alg = "RS256", typ = "JWT" }));
        var payload = Base64Url(JsonSerializer.SerializeToUtf8Bytes(new { iat = now - 60, exp = now + 540, iss = config.AppId.ToString(CultureInfo.InvariantCulture) }));

        using var rsa = RSA.Create();
        rsa.ImportFromPem(config.PrivateKeyPem);
        var signature = rsa.SignData(Encoding.ASCII.GetBytes($"{header}.{payload}"), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);

        return _lastJwt = $"{header}.{payload}.{Base64Url(signature)}";
    }

    private static string Base64Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    // ---------- the wire

    private sealed record Reply(HttpStatusCode Status, string Body);

    private async Task<Reply> SendAsync(
        HttpMethod method, string path, string? json, string bearer, CancellationToken cancellationToken, params HttpStatusCode[] accept)
    {
        using var request = new HttpRequestMessage(method, Api + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        request.Headers.TryAddWithoutValidation("X-GitHub-Api-Version", "2022-11-28");
        request.Headers.UserAgent.Add(new ProductInfoHeaderValue("Esatto-DevOps", "1.0"));
        if (json is not null) request.Content = new StringContent(json, Encoding.UTF8, "application/json");

        try
        {
            using var response = await http.SendAsync(request, cancellationToken);
            var body = await response.Content.ReadAsStringAsync(cancellationToken);

            if (response.IsSuccessStatusCode || accept.Contains(response.StatusCode)) return new Reply(response.StatusCode, body);

            // A token GitHub no longer accepts (revoked, or the App was changed) must not be kept and tried again.
            if (response.StatusCode == HttpStatusCode.Unauthorized && bearer == _token?.Value) _token = null;

            throw Failure(response, body, bearer);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (OperationCanceledException)
        {
            throw new GitHubException("GitHub did not answer in time.", null, transient: true);
        }
        catch (HttpRequestException exception)
        {
            throw new GitHubException($"GitHub could not be reached: {Scrub(exception.Message, bearer)}", null, transient: true);
        }
    }

    private GitHubException Failure(HttpResponseMessage response, string body, string bearer)
    {
        var status = (int)response.StatusCode;
        var rateLimited = response.StatusCode == HttpStatusCode.Forbidden
                          && (response.Headers.Contains("Retry-After")
                              || response.Headers.TryGetValues("x-ratelimit-remaining", out var remaining) && remaining.FirstOrDefault() == "0");
        var transient = status >= 500 || response.StatusCode == HttpStatusCode.TooManyRequests || rateLimited;

        string? message = null;
        try
        {
            message = Text(JsonDocument.Parse(body).RootElement, "message");
        }
        catch (JsonException)
        {
            // Not JSON (an HTML error page): the status says enough.
        }

        var text = $"GitHub answered {status} {response.ReasonPhrase}";
        if (!string.IsNullOrWhiteSpace(message))
        {
            var clean = Scrub(message, bearer);
            text += ": " + (clean.Length > 200 ? clean[..200] : clean);
        }

        return new GitHubException(text, status, transient);
    }

    /// <summary>Takes anything that looks like a token, a JWT or a key out of text that is going to an error message or a log.</summary>
    private string Scrub(string text, string bearer)
    {
        foreach (var secret in new[] { bearer, _token?.Value, _lastJwt })
            if (!string.IsNullOrEmpty(secret)) text = text.Replace(secret, "[removed]", StringComparison.Ordinal);

        return TokenPattern().Replace(PemPattern().Replace(text, "[removed]"), "[removed]");
    }

    private JsonDocument Parse(Reply reply)
    {
        try
        {
            return JsonDocument.Parse(reply.Body);
        }
        catch (JsonException)
        {
            throw new GitHubException("GitHub's answer was not what was expected.", (int)reply.Status, transient: true);
        }
    }

    // The elements of an array answer, or of the named array inside an object answer.
    private IEnumerable<JsonElement> Items(Reply reply, string? property)
    {
        var root = Parse(reply).RootElement;
        var array = property is null ? root : root.ValueKind == JsonValueKind.Object && root.TryGetProperty(property, out var inner) ? inner : default;
        return array.ValueKind == JsonValueKind.Array ? array.EnumerateArray().ToList() : [];
    }

    private static string? Text(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static WorkflowRun ToRun(JsonElement run) =>
        new(
            run.TryGetProperty("id", out var id) && id.TryGetInt64(out var number) ? number : 0,
            Text(run, "display_title") ?? string.Empty,
            Text(run, "status") ?? string.Empty,
            Text(run, "conclusion"),
            Text(run, "head_sha") ?? string.Empty,
            DateTimeOffset.TryParse(Text(run, "created_at"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var created) ? created.UtcDateTime : default,
            DateTimeOffset.TryParse(Text(run, "updated_at"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var updated) ? updated.UtcDateTime : null);

    // What goes into a URL is checked here, whatever the caller checked, because a path like "../x" would be collapsed by the URL parser.
    private static string RepoPath(AgentConfig config) =>
        "/repos/" + string.Join('/', config.Repository.Split('/').Select(Uri.EscapeDataString));

    private static void RequireWorkflow(string workflowFile)
    {
        if (!WorkflowPattern().IsMatch(workflowFile)) throw new ArgumentException("A workflow is a bare .yml file name.", nameof(workflowFile));
    }

    private static void RequireSha(string sha)
    {
        if (!ShaPattern().IsMatch(sha)) throw new ArgumentException("That is not a commit id.", nameof(sha));
    }
}
