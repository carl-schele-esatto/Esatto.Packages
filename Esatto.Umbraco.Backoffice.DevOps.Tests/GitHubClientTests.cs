using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class GitHubClientTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 10, 0, 0, TimeSpan.Zero);
    private const string Repo = "/repos/esatto-ab/lindahls";
    private const string TokenRoute = "/app/installations/67890/access_tokens";
    private const string Head = "aaa111";

    private readonly FakeTimeProvider _time = new(Now);
    private readonly ScriptedGitHubHandler _http = new();
    private readonly AgentSettingsService _settings;
    private readonly GitHubClient _client;

    public GitHubClientTests()
    {
        _settings = new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new EphemeralDataProtectionProvider()), _time);
        _settings.Save(new SaveAgentSettingsRequest(
            "esatto-ab/lindahls", 12345, 67890, TestKeys.Pkcs1Pem, "agent.yml", "test-rebuild.yml", "https://lindahls-test.example.com",
            "https://lindahls.example.com", "AlwaysAsk", 2, 30, 5, 180, "/"));

        ScriptToken("ghs_tok1");
        _client = new GitHubClient(new HttpClient(_http), _settings, _time);
    }

    /// <summary>The installation token answers, one per request, each valid for an hour from when it is asked for.</summary>
    private void ScriptToken(params string[] tokens)
    {
        foreach (var token in tokens)
            _http.On(HttpMethod.Post, TokenRoute, _ =>
            {
                var expires = _time.GetUtcNow().AddHours(1).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
                return Json(HttpStatusCode.Created, $$"""{ "token": "{{token}}", "expires_at": "{{expires}}" }""");
            });
    }

    private static HttpResponseMessage Json(HttpStatusCode status, string json) =>
        new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    private static GitHubException AssertFailed(Func<Task> call, bool transient, int? status)
    {
        var exception = Assert.ThrowsAsync<GitHubException>(call).GetAwaiter().GetResult();
        Assert.Equal((transient, status), (exception.Transient, exception.StatusCode));
        return exception;
    }

    // A pull request as GitHub lists it and as it gives it in full: the branch it comes from (and the repository), and the branch it goes into.
    private static string Item(int number, string state, string branch = "automate/ticket-12", string repo = "esatto-ab/lindahls", string baseRef = "main") =>
        $$"""{ "number": {{number}}, "state": "{{state}}", "head": { "ref": "{{branch}}", "repo": { "full_name": "{{repo}}" } }, "base": { "ref": "{{baseRef}}" } }""";

    private static string Full(int number, string state, bool merged, string mergeable, string sha, string? mergeSha, string branch = "automate/ticket-12", string repo = "esatto-ab/lindahls", string baseRef = "main") =>
        $$"""{ "number": {{number}}, "state": "{{state}}", "merged": {{(merged ? "true" : "false")}}, "mergeable": {{mergeable}}, "head": { "sha": "{{sha}}", "ref": "{{branch}}", "repo": { "full_name": "{{repo}}" } }, "base": { "ref": "{{baseRef}}" }, "merge_commit_sha": {{(mergeSha is null ? "null" : $"\"{mergeSha}\"")}} }""";

    private static byte[] Base64Url(string text) => Convert.FromBase64String(text.Replace('-', '+').Replace('_', '/').PadRight((text.Length + 3) / 4 * 4, '='));

    // ---------- authentication

    [Fact]
    public async Task The_app_JWT_has_iss_iat_and_exp_within_ten_minutes_and_verifies_with_the_public_key()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.OK, """{ "check_runs": [] }""");

        await _client.CheckRunsAsync(Head, default);

        var authorization = Assert.Single(_http.To(HttpMethod.Post, TokenRoute)).Authorization!;
        Assert.StartsWith("Bearer ", authorization);
        var parts = authorization["Bearer ".Length..].Split('.');
        Assert.Equal(3, parts.Length);

        var header = JsonDocument.Parse(Base64Url(parts[0])).RootElement;
        var payload = JsonDocument.Parse(Base64Url(parts[1])).RootElement;
        Assert.Equal(("RS256", "JWT"), (header.GetProperty("alg").GetString(), header.GetProperty("typ").GetString()));
        Assert.Equal("12345", payload.GetProperty("iss").ToString());
        var (iat, exp) = (payload.GetProperty("iat").GetInt64(), payload.GetProperty("exp").GetInt64());
        Assert.InRange(iat, Now.ToUnixTimeSeconds() - 120, Now.ToUnixTimeSeconds());
        Assert.InRange(exp, Now.ToUnixTimeSeconds() + 60, Now.ToUnixTimeSeconds() + 600);

        using var rsa = RSA.Create();
        rsa.ImportFromPem(TestKeys.Pkcs1Pem);
        Assert.True(rsa.VerifyData(Encoding.ASCII.GetBytes(parts[0] + "." + parts[1]), Base64Url(parts[2]), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1));
    }

    [Fact]
    public async Task The_installation_token_is_asked_for_once_and_used_on_every_call()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.OK, """{ "check_runs": [] }""");
        _http.On(HttpMethod.Get, Repo + "/pulls/7/reviews", HttpStatusCode.OK, "[]");

        await _client.CheckRunsAsync(Head, default);
        await _client.CheckRunsAsync(Head, default);
        await _client.ReviewsAsync(7, default);

        Assert.Single(_http.To(HttpMethod.Post, TokenRoute));
        Assert.All(_http.Requests.Where(request => !request.PathAndQuery.StartsWith("/app")), request => Assert.Equal("Bearer ghs_tok1", request.Authorization));
    }

    [Fact]
    public async Task The_token_is_asked_for_again_one_minute_before_it_runs_out()
    {
        ScriptToken("ghs_tok2");
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.OK, """{ "check_runs": [] }""");

        await _client.CheckRunsAsync(Head, default);
        _time.Advance(TimeSpan.FromMinutes(58));
        await _client.CheckRunsAsync(Head, default);
        Assert.Single(_http.To(HttpMethod.Post, TokenRoute));

        _time.Advance(TimeSpan.FromMinutes(1.5));
        await _client.CheckRunsAsync(Head, default);

        Assert.Equal(2, _http.To(HttpMethod.Post, TokenRoute).Count());
        Assert.Equal("Bearer ghs_tok2", _http.To(HttpMethod.Get, Repo + "/commits/").Last().Authorization);
    }

    [Fact]
    public async Task A_401_makes_the_client_forget_the_token_so_the_next_call_starts_over()
    {
        ScriptToken("ghs_tok2");
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.Unauthorized, """{ "message": "Bad credentials" }""");
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.OK, """{ "check_runs": [] }""");

        AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: false, status: 401);
        await _client.CheckRunsAsync(Head, default);

        Assert.Equal(2, _http.To(HttpMethod.Post, TokenRoute).Count());
        Assert.Equal("Bearer ghs_tok2", _http.To(HttpMethod.Get, Repo + "/commits/").Last().Authorization);
    }

    [Fact]
    public async Task Every_call_says_who_it_is_and_which_API_version_it_wants()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.OK, """{ "check_runs": [] }""");

        await _client.CheckRunsAsync(Head, default);

        var request = _http.To(HttpMethod.Get, Repo + "/commits/").Single();
        Assert.Contains("application/vnd.github+json", request.Headers["Accept"]);
        Assert.Equal("2022-11-28", request.Headers["X-GitHub-Api-Version"]);
        Assert.Contains("Esatto", request.Headers["User-Agent"]);
    }

    [Fact]
    public void Nothing_set_up_is_a_clear_error_that_is_not_worth_retrying()
    {
        var empty = new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new EphemeralDataProtectionProvider()), _time);
        var client = new GitHubClient(new HttpClient(_http), empty, _time);

        var exception = AssertFailed(() => client.CheckRunsAsync(Head, default), transient: false, status: null);

        Assert.Contains("not set up", exception.Message);
        Assert.Empty(_http.Requests);
    }

    // ---------- the calls

    [Fact]
    public async Task Dispatch_posts_the_branch_and_the_inputs_to_the_workflow_and_204_is_success()
    {
        _http.On(HttpMethod.Post, Repo + "/actions/workflows/agent.yml/dispatches", HttpStatusCode.NoContent);

        await _client.DispatchAsync("agent.yml", new Dictionary<string, string> { ["run_id"] = "7", ["ticket_id"] = "12" }, default);

        var body = JsonDocument.Parse(Assert.Single(_http.To(HttpMethod.Post, Repo + "/actions/workflows/")).Body).RootElement;
        Assert.Equal("main", body.GetProperty("ref").GetString());
        Assert.Equal("7", body.GetProperty("inputs").GetProperty("run_id").GetString());
        Assert.Equal("12", body.GetProperty("inputs").GetProperty("ticket_id").GetString());
    }

    [Fact]
    public void A_refused_dispatch_says_why_and_is_not_worth_retrying()
    {
        _http.On(HttpMethod.Post, Repo + "/actions/workflows/agent.yml/dispatches", HttpStatusCode.UnprocessableEntity,
            """{ "message": "Workflow does not have 'workflow_dispatch' trigger" }""");

        var exception = AssertFailed(() => _client.DispatchAsync("agent.yml", new Dictionary<string, string>(), default), transient: false, status: 422);

        Assert.Contains("workflow_dispatch", exception.Message);
    }

    [Fact]
    public async Task Workflow_runs_are_read_with_their_title_status_conclusion_commit_and_time()
    {
        _http.On(HttpMethod.Get, Repo + "/actions/workflows/agent.yml/runs?", HttpStatusCode.OK, """
            { "total_count": 2, "workflow_runs": [
              { "id": 99, "name": "Agent", "display_title": "agent run-7", "status": "completed", "conclusion": "success", "head_sha": "aaa111", "created_at": "2026-12-17T09:30:00Z" },
              { "id": 98, "name": "Agent", "display_title": "agent run-6", "status": "in_progress", "conclusion": null, "head_sha": "bbb222", "created_at": "2026-12-17T09:00:00Z" } ] }
            """);

        var runs = await _client.WorkflowRunsAsync("agent.yml", default);

        Assert.Equal(
            new[]
            {
                new WorkflowRun(99, "agent run-7", "completed", "success", "aaa111", new DateTime(2026, 12, 17, 9, 30, 0, DateTimeKind.Utc)),
                new WorkflowRun(98, "agent run-6", "in_progress", null, "bbb222", new DateTime(2026, 12, 17, 9, 0, 0, DateTimeKind.Utc)),
            },
            runs);
        Assert.All(runs, run => Assert.Equal(DateTimeKind.Utc, run.CreatedUtc.Kind));
    }

    [Fact]
    public async Task A_workflow_run_says_when_it_was_last_updated_which_for_a_finished_run_is_when_it_finished()
    {
        _http.On(HttpMethod.Get, Repo + "/actions/workflows/agent.yml/runs", HttpStatusCode.OK, """
            { "workflow_runs": [
              { "id": 99, "display_title": "agent run-7", "status": "completed", "conclusion": "success", "head_sha": "aaa111", "created_at": "2026-12-17T09:30:00Z", "updated_at": "2026-12-17T09:41:05Z" },
              { "id": 98, "display_title": "agent run-6", "status": "queued", "conclusion": null, "head_sha": "bbb222", "created_at": "2026-12-17T09:00:00Z", "updated_at": "not a time" } ] }
            """);

        var runs = await _client.WorkflowRunsAsync("agent.yml", default);

        Assert.Equal(new DateTime(2026, 12, 17, 9, 41, 5, DateTimeKind.Utc), runs[0].UpdatedUtc);
        Assert.Equal(DateTimeKind.Utc, runs[0].UpdatedUtc!.Value.Kind);
        Assert.Null(runs[1].UpdatedUtc);
    }

    [Fact]
    public async Task A_pull_request_names_the_account_that_opened_it()
    {
        _http.On(HttpMethod.Get, Repo + "/pulls?head=", HttpStatusCode.OK, $"[ {Item(5, "open")} ]");
        _http.On(HttpMethod.Get, Repo + "/pulls/5", HttpStatusCode.OK, Full(5, "open", false, "true", "aaa111", null).Replace("\"merge_commit_sha\"", "\"user\": { \"login\": \"esatto-devops[bot]\" }, \"merge_commit_sha\""));

        Assert.Equal("esatto-devops[bot]", (await _client.PullRequestAsync("automate/ticket-12", default))!.AuthorLogin);
    }

    [Fact]
    public async Task The_run_for_a_commit_is_asked_for_by_that_commit_and_is_null_when_there_is_none()
    {
        _http.On(HttpMethod.Get, Repo + "/actions/workflows/deploy-live.yml/runs?head_sha=aaa111", HttpStatusCode.OK, """
            { "workflow_runs": [ { "id": 5, "display_title": "Deploy", "status": "completed", "conclusion": "success", "head_sha": "aaa111", "created_at": "2026-12-17T09:30:00Z" } ] }
            """);
        _http.On(HttpMethod.Get, Repo + "/actions/workflows/deploy-live.yml/runs?head_sha=ccc333", HttpStatusCode.OK, """{ "workflow_runs": [] }""");

        Assert.Equal(5, (await _client.RunForShaAsync("deploy-live.yml", "aaa111", default))!.Id);
        Assert.Null(await _client.RunForShaAsync("deploy-live.yml", "ccc333", default));
    }

    [Fact]
    public async Task A_pull_request_is_found_by_its_branch_and_read_in_full()
    {
        _http.On(HttpMethod.Get, Repo + "/pulls?head=", HttpStatusCode.OK, $"[ {Item(5, "open")} ]");
        _http.On(HttpMethod.Get, Repo + "/pulls/5", HttpStatusCode.OK, Full(5, "open", false, "true", "aaa111", "bbb222"));

        var pull = await _client.PullRequestAsync("automate/ticket-12", default);

        Assert.Equal(new PullRequest(5, "open", false, true, "aaa111", "bbb222"), pull);
        Assert.Equal("?head=" + Uri.EscapeDataString("esatto-ab:automate/ticket-12") + "&state=all&sort=created&direction=desc&per_page=10",
            _http.To(HttpMethod.Get, Repo + "/pulls?head=").Single().PathAndQuery[(Repo.Length + "/pulls".Length)..]);
    }

    [Fact]
    public async Task An_open_pull_request_is_preferred_over_a_newer_closed_one_and_mergeable_stays_unknown_while_GitHub_works_it_out()
    {
        _http.On(HttpMethod.Get, Repo + "/pulls?head=", HttpStatusCode.OK, $"[ {Item(6, "closed")}, {Item(5, "open")} ]");
        _http.On(HttpMethod.Get, Repo + "/pulls/5", HttpStatusCode.OK, Full(5, "open", false, "null", "aaa111", null));

        var pull = await _client.PullRequestAsync("automate/ticket-12", default);

        Assert.Equal(new PullRequest(5, "open", false, null, "aaa111", null), pull);
    }

    [Fact]
    public async Task A_merged_pull_request_says_so_and_names_the_commit_it_made()
    {
        _http.On(HttpMethod.Get, Repo + "/pulls?head=", HttpStatusCode.OK, $"[ {Item(5, "closed")} ]");
        _http.On(HttpMethod.Get, Repo + "/pulls/5", HttpStatusCode.OK, Full(5, "closed", true, "null", "aaa111", "ddd444"));

        Assert.Equal(new PullRequest(5, "closed", true, null, "aaa111", "ddd444"), await _client.PullRequestAsync("automate/ticket-12", default));
    }

    [Fact]
    public async Task No_pull_request_for_the_branch_is_null_whether_GitHub_says_empty_or_not_found()
    {
        _http.On(HttpMethod.Get, Repo + "/pulls?head=" + Uri.EscapeDataString("esatto-ab:automate/ticket-1"), HttpStatusCode.OK, "[]");
        _http.On(HttpMethod.Get, Repo + "/pulls?head=" + Uri.EscapeDataString("esatto-ab:automate/ticket-2"), HttpStatusCode.NotFound, """{ "message": "Not Found" }""");
        _http.On(HttpMethod.Get, Repo + "/pulls?head=" + Uri.EscapeDataString("esatto-ab:automate/ticket-3"), HttpStatusCode.OK, $"[ {Item(9, "open", "automate/ticket-3")} ]");
        _http.On(HttpMethod.Get, Repo + "/pulls/9", HttpStatusCode.NotFound, """{ "message": "Not Found" }""");

        Assert.Null(await _client.PullRequestAsync("automate/ticket-1", default));
        Assert.Null(await _client.PullRequestAsync("automate/ticket-2", default));
        Assert.Null(await _client.PullRequestAsync("automate/ticket-3", default));
    }

    // The head= filter is a request, not a promise: a pull request counts for the branch only if it really comes from that branch of this
    // repository and goes into main. Anything else read as the ticket's would be merged, reviewed and shown as the ticket's.
    [Theory]
    [InlineData("other-branch", "esatto-ab/lindahls", "main")] // the filter was ignored or malformed
    [InlineData("automate/ticket-12", "someone-else/lindahls", "main")] // from a fork with a branch of the same name
    [InlineData("automate/ticket-12", "esatto-ab/lindahls", "release")] // into another branch
    public async Task A_pull_request_that_is_not_from_this_branch_of_this_repository_into_main_is_not_the_tickets(string branch, string repo, string baseRef)
    {
        _http.On(HttpMethod.Get, Repo + "/pulls?head=", HttpStatusCode.OK, $"[ {Item(5, "open", branch, repo, baseRef)} ]");
        _http.On(HttpMethod.Get, Repo + "/pulls/5", HttpStatusCode.OK, Full(5, "open", false, "true", "aaa111", null, branch, repo, baseRef));

        Assert.Null(await _client.PullRequestAsync("automate/ticket-12", default));
        Assert.Empty(_http.To(HttpMethod.Get, Repo + "/pulls/5")); // not even read in full
    }

    [Fact]
    public async Task A_pull_request_that_does_not_belong_is_skipped_for_one_that_does_even_if_it_is_newer_or_open()
    {
        _http.On(HttpMethod.Get, Repo + "/pulls?head=", HttpStatusCode.OK,
            $"[ {Item(7, "open", "automate/ticket-12", "esatto-ab/lindahls", "release")}, {Item(6, "open", "automate/ticket-13")}, {Item(5, "closed")} ]");
        _http.On(HttpMethod.Get, Repo + "/pulls/5", HttpStatusCode.OK, Full(5, "closed", true, "null", "aaa111", "ddd444"));

        var pull = await _client.PullRequestAsync("automate/ticket-12", default);

        Assert.Equal(5, pull!.Number);
    }

    [Fact]
    public async Task A_pull_request_whose_full_record_says_it_goes_elsewhere_is_not_the_tickets_even_if_the_list_said_so()
    {
        _http.On(HttpMethod.Get, Repo + "/pulls?head=", HttpStatusCode.OK, $"[ {Item(5, "open")} ]");
        _http.On(HttpMethod.Get, Repo + "/pulls/5", HttpStatusCode.OK, Full(5, "open", false, "true", "aaa111", null, baseRef: "release")); // retargeted since the list

        Assert.Null(await _client.PullRequestAsync("automate/ticket-12", default));
    }

    [Fact]
    public async Task Reviews_give_who_what_and_for_which_commit()
    {
        _http.On(HttpMethod.Get, Repo + "/pulls/5/reviews", HttpStatusCode.OK, """
            [ { "user": { "login": "carl" }, "state": "APPROVED", "commit_id": "aaa111" },
              { "user": null, "state": "COMMENTED", "commit_id": "bbb222" } ]
            """);

        var reviews = await _client.ReviewsAsync(5, default);

        Assert.Equal(new[] { new PullReview("carl", "APPROVED", "aaa111"), new PullReview("", "COMMENTED", "bbb222") }, reviews);
    }

    [Fact]
    public async Task Check_runs_give_only_name_conclusion_app_and_output_text()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/aaa111/check-runs", HttpStatusCode.OK, """
            { "total_count": 2, "check_runs": [
              { "id": 1, "name": "agent-review", "status": "completed", "conclusion": "success", "app": { "id": 12345, "slug": "x" }, "output": { "title": "t", "summary": "s", "text": "{\"verdict\":\"approve\"}" } },
              { "id": 2, "name": "build", "status": "in_progress", "conclusion": null, "app": { "id": 15368 }, "output": { "title": null, "summary": null, "text": null } } ] }
            """);

        var checks = await _client.CheckRunsAsync("aaa111", default);

        Assert.Equal(new[] { new CheckRun("agent-review", "success", 12345, """{"verdict":"approve"}""", 1), new CheckRun("build", null, 15368, null, 2) }, checks);
    }

    private static string ChecksPage(int from, int count, int total) =>
        $$"""{ "total_count": {{total}}, "check_runs": [ {{string.Join(",", Enumerable.Range(from, count).Select(id => $$"""{ "id": {{id}}, "name": "n{{id}}", "conclusion": "success", "app": { "id": 1 }, "output": { "text": null } }"""))}} ] }""";

    [Fact]
    public async Task Check_runs_are_read_from_every_page_a_busy_commit_has()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/aaa111/check-runs?per_page=100&page=1", HttpStatusCode.OK, ChecksPage(1, 100, 120));
        _http.On(HttpMethod.Get, Repo + "/commits/aaa111/check-runs?per_page=100&page=2", HttpStatusCode.OK, ChecksPage(101, 20, 120));

        var checks = await _client.CheckRunsAsync("aaa111", default);

        Assert.Equal(120, checks.Count);
        Assert.Equal(120, checks.Select(check => check.Id).Distinct().Count());
    }

    [Fact]
    public async Task Check_runs_can_be_asked_for_by_name_so_a_result_is_not_lost_among_the_rest()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/aaa111/check-runs?per_page=100&page=1&check_name=agent-test-rebuild", HttpStatusCode.OK, ChecksPage(1, 1, 1));

        await _client.CheckRunsAsync("aaa111", default, "agent-test-rebuild");

        Assert.Single(_http.To(HttpMethod.Get, Repo + "/commits/aaa111/check-runs?per_page=100&page=1&check_name=agent-test-rebuild"));
    }

    [Fact]
    public async Task A_name_that_is_not_a_plain_check_name_is_refused_before_it_can_become_part_of_a_URL()
    {
        await Assert.ThrowsAsync<ArgumentException>(() => _client.CheckRunsAsync("aaa111", default, "a&b=c"));
    }

    [Fact]
    public async Task Reviews_are_read_from_every_page_oldest_first_so_a_late_word_is_not_lost()
    {
        string Page(int from, int count) => "[" + string.Join(",", Enumerable.Range(from, count).Select(i => $$"""{ "user": { "login": "u{{i}}" }, "state": "COMMENTED", "commit_id": "aaa111" }""")) + "]";
        _http.On(HttpMethod.Get, Repo + "/pulls/5/reviews?per_page=100&page=1", HttpStatusCode.OK, Page(1, 100));
        _http.On(HttpMethod.Get, Repo + "/pulls/5/reviews?per_page=100&page=2", HttpStatusCode.OK, Page(101, 3));

        var reviews = await _client.ReviewsAsync(5, default);

        Assert.Equal(103, reviews.Count);
        Assert.Equal("u103", reviews[^1].ReviewerLogin);
    }

    [Fact]
    public async Task The_app_s_own_login_is_its_slug_plus_bot_asked_for_with_the_JWT_and_remembered()
    {
        _http.On(HttpMethod.Get, "/app", HttpStatusCode.OK, """{ "id": 12345, "slug": "esatto-devops" }""");

        Assert.Equal("esatto-devops[bot]", await _client.AppLoginAsync(default));
        Assert.Equal("esatto-devops[bot]", await _client.AppLoginAsync(default));

        var request = Assert.Single(_http.To(HttpMethod.Get, "/app"));
        Assert.Matches(@"^Bearer [\w-]+\.[\w-]+\.[\w-]+$", request.Authorization);
        Assert.Empty(_http.To(HttpMethod.Post, TokenRoute));
    }

    // ---------- merging

    [Fact]
    public async Task A_merge_carries_the_commit_that_was_reviewed_and_200_is_merged()
    {
        _http.On(HttpMethod.Put, Repo + "/pulls/5/merge", HttpStatusCode.OK, """{ "merged": true, "sha": "ddd444", "message": "Pull Request successfully merged" }""");

        var result = await _client.MergeAsync(5, "aaa111", default);

        Assert.Equal(MergeResult.Merged, result);
        var body = JsonDocument.Parse(Assert.Single(_http.To(HttpMethod.Put, Repo + "/pulls/5/merge")).Body).RootElement;
        Assert.Equal(("aaa111", "squash"), (body.GetProperty("sha").GetString(), body.GetProperty("merge_method").GetString()));
    }

    [Theory]
    [InlineData(HttpStatusCode.Conflict, MergeResult.HeadMoved)]
    [InlineData(HttpStatusCode.MethodNotAllowed, MergeResult.NotMergeable)]
    [InlineData(HttpStatusCode.NotFound, MergeResult.Error)]
    [InlineData(HttpStatusCode.UnprocessableEntity, MergeResult.Error)]
    [InlineData(HttpStatusCode.Forbidden, MergeResult.Error)]
    public async Task A_merge_that_did_not_happen_says_why_in_one_of_four_words(HttpStatusCode status, MergeResult expected)
    {
        _http.On(HttpMethod.Put, Repo + "/pulls/5/merge", status, """{ "message": "no" }""");

        Assert.Equal(expected, await _client.MergeAsync(5, "aaa111", default));
    }

    [Fact]
    public async Task A_merge_that_hit_a_GitHub_outage_throws_so_it_is_tried_again_and_never_counted_as_refused()
    {
        _http.On(HttpMethod.Put, Repo + "/pulls/5/merge", HttpStatusCode.BadGateway, "<html>Bad gateway</html>");

        await Assert.ThrowsAsync<GitHubException>(() => _client.MergeAsync(5, "aaa111", default));
    }

    // ---------- failures

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.BadGateway)]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    public void A_server_error_or_429_is_transient(HttpStatusCode status)
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", status, "{}");

        AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: true, status: (int)status);
    }

    [Fact]
    public void A_403_with_a_retry_after_is_transient()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.Forbidden, """{ "message": "secondary rate limit" }""", ("Retry-After", "30"));

        AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: true, status: 403);
    }

    [Fact]
    public void A_403_with_no_rate_limit_left_is_transient()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.Forbidden, """{ "message": "API rate limit exceeded" }""", ("x-ratelimit-remaining", "0"));

        AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: true, status: 403);
    }

    [Fact]
    public void A_plain_403_is_a_permission_problem_and_not_transient()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.Forbidden, """{ "message": "Resource not accessible by integration" }""", ("x-ratelimit-remaining", "4000"));

        var exception = AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: false, status: 403);

        Assert.Contains("Resource not accessible", exception.Message);
    }

    [Fact]
    public void A_404_on_anything_but_a_pull_request_search_is_an_error()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.NotFound, """{ "message": "Not Found" }""");

        AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: false, status: 404);
    }

    [Fact]
    public void A_network_failure_or_a_timeout_is_transient()
    {
        _http.Throw = new HttpRequestException("connection reset");
        AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: true, status: null);

        _http.Throw = new TaskCanceledException("The request was canceled due to the configured HttpClient.Timeout");
        AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: true, status: null);
    }

    [Fact]
    public async Task A_caller_that_cancels_gets_the_cancellation_and_not_a_GitHub_error()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.OK, """{ "check_runs": [] }""");
        using var cancel = new CancellationTokenSource();
        cancel.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => _client.CheckRunsAsync(Head, cancel.Token));
    }

    [Fact]
    public void An_answer_that_is_not_the_expected_JSON_is_a_transient_error_rather_than_a_crash()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.OK, "<html>captive portal</html>");

        AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: true, status: 200);
    }

    [Fact]
    public void Neither_the_token_nor_the_JWT_nor_the_key_ever_appears_in_an_error_or_in_ToString_even_when_GitHub_echoes_it()
    {
        _http.On(HttpMethod.Get, Repo + "/commits/", HttpStatusCode.InternalServerError, """{ "message": "boom ghs_tok1 -----BEGIN RSA PRIVATE KEY----- abc -----END RSA PRIVATE KEY-----" }""");

        var exception = AssertFailed(() => _client.CheckRunsAsync(Head, default), transient: true, status: 500);

        var jwt = Assert.Single(_http.To(HttpMethod.Post, TokenRoute)).Authorization!["Bearer ".Length..];
        var body = TestKeys.Pkcs1Pem.Split('\n')[1];
        foreach (var text in new[] { exception.Message, exception.ToString(), _client.ToString()! })
        {
            Assert.DoesNotContain("ghs_tok1", text);
            Assert.DoesNotContain(jwt, text);
            Assert.DoesNotContain("PRIVATE KEY", text);
            Assert.DoesNotContain(body, text);
        }
    }

    // ---------- what goes into a URL

    [Theory]
    [InlineData("../../x")]
    [InlineData("aaa111/../x")]
    [InlineData("not-hex")]
    [InlineData("")]
    [InlineData("aaa111?x=1")]
    [InlineData("aaa111\n")]
    public async Task A_commit_that_is_not_hex_is_refused_before_it_can_become_part_of_a_URL(string sha)
    {
        await Assert.ThrowsAsync<ArgumentException>(() => _client.CheckRunsAsync(sha, default));
        await Assert.ThrowsAsync<ArgumentException>(() => _client.RunForShaAsync("agent.yml", sha, default));
        await Assert.ThrowsAsync<ArgumentException>(() => _client.MergeAsync(5, sha, default));
        Assert.Empty(_http.Requests);
    }

    [Theory]
    [InlineData("../agent.yml")]
    [InlineData("a/agent.yml")]
    [InlineData("agent")]
    [InlineData("..")]
    [InlineData("agent.yml?ref=x")]
    [InlineData("agent.yml\n")]
    public async Task A_workflow_that_is_not_a_bare_yml_file_is_refused_before_it_can_become_part_of_a_URL(string workflow)
    {
        await Assert.ThrowsAsync<ArgumentException>(() => _client.DispatchAsync(workflow, new Dictionary<string, string>(), default));
        await Assert.ThrowsAsync<ArgumentException>(() => _client.WorkflowRunsAsync(workflow, default));
        await Assert.ThrowsAsync<ArgumentException>(() => _client.RunForShaAsync(workflow, Head, default));
        Assert.Empty(_http.Requests);
    }

    [Theory]
    [InlineData("")]
    [InlineData("a b")]
    [InlineData("a&state=open")]
    [InlineData("x\n")]
    public async Task A_branch_with_odd_characters_is_refused(string branch)
    {
        await Assert.ThrowsAsync<ArgumentException>(() => _client.PullRequestAsync(branch, default));
        Assert.Empty(_http.Requests);
    }
}
