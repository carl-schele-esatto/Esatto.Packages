using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The real client against a stub HTTP handler: the exact requests it sends and how it reads what comes back.</summary>
public class TicTacClientTests
{
    private const string Code = "SECRET-TICTAC-CODE-123";
    private const string Base = "https://tictac.test/api/rest/";

    private sealed record Seen(HttpMethod Method, string Url, string? Authorization, string? Accept, string? Body);

    private sealed class StubHandler(Func<Seen, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public List<Seen> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var seen = new Seen(
                request.Method,
                request.RequestUri!.AbsoluteUri, // the address as sent (ToString() would show a space unescaped)
                request.Headers.Authorization?.ToString(),
                request.Headers.Accept.FirstOrDefault()?.MediaType,
                request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken));
            Requests.Add(seen);
            return respond(seen);
        }
    }

    private static HttpResponseMessage Answer(string body, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

    private static (TicTacClient Client, StubHandler Handler) Make(Func<Seen, HttpResponseMessage> respond, string baseUrl = Base)
    {
        var handler = new StubHandler(respond);
        var client = new TicTacClient(new HttpClient(handler), Options.Create(new TicTacOptions { BaseUrl = baseUrl }));
        return (client, handler);
    }

    private static JsonElement Json(string? body) => JsonDocument.Parse(body!).RootElement;

    [Fact]
    public async Task Hello_sends_the_code_as_a_bearer_token_and_reads_the_greeting()
    {
        var (client, handler) = Make(_ => Answer("""{"HelloFromTicTacAPI":"Hi there"}"""));

        Assert.Equal("Hi there", await client.HelloAsync(Code, default));

        var seen = Assert.Single(handler.Requests);
        Assert.Equal(HttpMethod.Get, seen.Method);
        Assert.Equal(Base + "v1/hello", seen.Url);
        Assert.Equal("Bearer " + Code, seen.Authorization);
        Assert.Equal("application/json", seen.Accept);
    }

    [Fact]
    public async Task A_base_address_without_a_closing_slash_still_works()
    {
        var (client, handler) = Make(_ => Answer("""{"HelloFromTicTacAPI":"x"}"""), "http://localhost:5199/api/rest");

        await client.HelloAsync(Code, default);

        Assert.Equal("http://localhost:5199/api/rest/v1/hello", handler.Requests.Single().Url);
    }

    [Fact]
    public async Task Projects_are_read_from_the_xml_answer()
    {
        const string xml = """
            <TicTacProjects>
              <TicTacProject><projid>101</projid><name>Alpha</name><isActive>true</isActive></TicTacProject>
              <TicTacProject><projid>102</projid><name>Old one</name><isActive>false</isActive></TicTacProject>
            </TicTacProjects>
            """;
        var (client, handler) = Make(_ => Answer(xml));

        var projects = await client.GetProjectsAsync(Code, default);

        Assert.Equal(new[] { ("101", "Alpha", true), ("102", "Old one", false) }, projects.Select(p => (p.Id, p.Name, p.IsActive)));
        Assert.Equal("application/xml", handler.Requests.Single().Accept);
        Assert.Equal(Base + "v1/projects", handler.Requests.Single().Url);
    }

    [Fact]
    public async Task Activities_are_asked_for_by_project_and_ids_and_flags_may_be_text_or_numbers()
    {
        var (client, handler) = Make(_ => Answer("""{"activities":[{"actid":"5","name":"12 - X","isActive":"true"},{"actid":6,"name":"Old","isActive":false}]}"""));

        var activities = await client.GetActivitiesAsync(Code, "a b&c", default);

        Assert.Equal(new[] { ("5", "12 - X", true), ("6", "Old", false) }, activities.Select(a => (a.Id, a.Name, a.IsActive)));
        Assert.Equal(Base + "v1/activities?projectId=a%20b%26c", handler.Requests.Single().Url);
    }

    [Fact]
    public async Task Creating_an_activity_sends_every_field_set_like_a_default_activity()
    {
        // Tic-Tac answers 500 to a body with only a project, a name and the active flag; Esatto.Maintenance found the full set works.
        var (client, handler) = Make(_ => Answer("""{"activityId":"77"}"""));

        var id = await client.CreateActivityAsync(Code, "101", "12 - Fix", default);

        Assert.Equal("77", id);
        var seen = Assert.Single(handler.Requests);
        Assert.Equal(HttpMethod.Post, seen.Method);
        Assert.Equal(Base + "v1/activities", seen.Url);
        var body = Json(seen.Body);
        Assert.Equal("101", body.GetProperty("projectId").GetString());
        Assert.Equal("12 - Fix", body.GetProperty("name").GetString());
        Assert.Equal("", body.GetProperty("description").GetString());
        Assert.Equal(0, body.GetProperty("hourRate").GetDouble());
        Assert.Equal(0, body.GetProperty("otherCurrHourRate").GetDouble());
        Assert.Equal("", body.GetProperty("accountNumber").GetString());
        Assert.True(body.GetProperty("isActive").GetBoolean());
        Assert.Equal("WORKHOURS", body.GetProperty("type").GetString());
        Assert.Equal("PRICE_IN_PROJECT", body.GetProperty("priceMode").GetString());
        Assert.Equal("", body.GetProperty("priceListId").GetString());
    }

    [Fact]
    public async Task An_answer_without_an_activity_id_is_a_clear_error_and_not_a_retry_candidate()
    {
        var (client, _) = Make(_ => Answer("""{"something":"else"}"""));

        var error = await Assert.ThrowsAsync<TicTacException>(() => client.CreateActivityAsync(Code, "101", "x", default));

        Assert.False(error.Transient);
        Assert.Null(error.StatusCode);
    }

    [Fact]
    public async Task A_refusal_names_the_request_and_never_holds_the_code()
    {
        var (client, _) = Make(_ => Answer($"bad token {Code} for the request", HttpStatusCode.BadRequest));

        var error = await Assert.ThrowsAsync<TicTacException>(() => client.CreateActivityAsync(Code, "101", "x", default));

        Assert.Equal(400, error.StatusCode);
        Assert.False(error.Transient);
        Assert.Contains("POST v1/activities", error.Message);
        Assert.DoesNotContain(Code, error.Message);
        Assert.Contains("***", error.Message);
    }

    [Theory]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.RequestTimeout)]
    public async Task A_busy_Tic_Tac_is_a_transient_error(HttpStatusCode status)
    {
        var (client, _) = Make(_ => Answer("busy", status));

        var error = await Assert.ThrowsAsync<TicTacException>(() => client.HelloAsync(Code, default));

        Assert.True(error.Transient);
        Assert.Equal((int)status, error.StatusCode);
    }

    [Fact]
    public async Task No_answer_at_all_is_a_transient_error_without_a_status()
    {
        var client = new TicTacClient(new HttpClient(new ThrowingHandler()), Options.Create(new TicTacOptions { BaseUrl = Base }));

        var error = await Assert.ThrowsAsync<TicTacException>(() => client.HelloAsync(Code, default));

        Assert.True(error.Transient);
        Assert.Null(error.StatusCode);
        Assert.DoesNotContain(Code, error.Message);
    }

    private sealed class ThrowingHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            throw new HttpRequestException($"connection refused for {Code}");
    }

    [Fact]
    public async Task The_greeting_never_holds_the_code()
    {
        var (client, _) = Make(_ => Answer("""{"HelloFromTicTacAPI":"Hello SECRET-TICTAC-CODE-123, welcome"}"""));

        var greeting = await client.HelloAsync(Code, default);

        Assert.DoesNotContain(Code, greeting);
        Assert.Contains("***", greeting);
    }

    [Fact]
    public async Task An_answer_that_echoes_the_code_in_another_spelling_is_blanked_too()
    {
        const string odd = "ab/c+d=e";
        var echo = $$"""{"message":"bad {{odd.Replace("/", "\\/")}} or {{Uri.EscapeDataString(odd)}} or {{WebUtility.HtmlEncode(odd)}}"}""";
        var (client, _) = Make(_ => Answer(echo, HttpStatusCode.BadRequest));

        var error = await Assert.ThrowsAsync<TicTacException>(() => client.HelloAsync(odd, default));

        Assert.DoesNotContain("ab/c", error.Message);
        Assert.DoesNotContain("ab\\/c", error.Message);
        Assert.DoesNotContain("ab%2Fc", error.Message);
    }

    [Fact]
    public async Task A_code_that_cannot_be_sent_is_a_clear_error_that_does_not_show_it()
    {
        var (client, handler) = Make(_ => Answer("""{"HelloFromTicTacAPI":"x"}"""));

        var error = await Assert.ThrowsAsync<TicTacException>(() => client.HelloAsync("bad\ncode-to-hide", default));

        Assert.DoesNotContain("code-to-hide", error.Message);
        Assert.False(error.Transient);
        Assert.Empty(handler.Requests);
    }

    [Theory]
    [InlineData("http://tictac.example/api/rest/")]
    [InlineData("ftp://tictac.example/api/rest/")]
    [InlineData("not a url")]
    public async Task The_code_is_only_sent_over_https_or_to_this_computer(string baseUrl)
    {
        var (client, handler) = Make(_ => Answer("""{"HelloFromTicTacAPI":"x"}"""), baseUrl);

        var error = await Assert.ThrowsAsync<TicTacException>(() => client.HelloAsync(Code, default));

        Assert.Contains("https", error.Message);
        Assert.False(error.Transient);
        Assert.Empty(handler.Requests);
    }

    [Theory]
    [InlineData("http://localhost:5199/api/rest/")]
    [InlineData("http://127.0.0.1:5199/api/rest/")]
    [InlineData("https://tictac.test/api/rest/")]
    public async Task Https_and_this_computer_are_allowed(string baseUrl)
    {
        var (client, _) = Make(_ => Answer("""{"HelloFromTicTacAPI":"x"}"""), baseUrl);

        Assert.Equal("x", await client.HelloAsync(Code, default));
    }

    [Fact]
    public async Task A_flag_sent_as_the_number_one_counts_as_on()
    {
        var (projectsClient, _) = Make(_ => Answer("<TicTacProjects><TicTacProject><projid>9</projid><name>One</name><isActive>1</isActive></TicTacProject><TicTacProject><projid>8</projid><name>Zero</name><isActive>0</isActive></TicTacProject></TicTacProjects>"));
        var (activitiesClient, _) = Make(_ => Answer("""{"activities":[{"actid":"1","name":"a","isActive":1},{"actid":"2","name":"b","isActive":0}]}"""));

        var projects = await projectsClient.GetProjectsAsync(Code, default);
        var activities = await activitiesClient.GetActivitiesAsync(Code, "9", default);

        Assert.Equal(new[] { true, false }, projects.Select(project => project.IsActive));
        Assert.Equal(new[] { true, false }, activities.Select(activity => activity.IsActive));
    }

    [Fact]
    public async Task An_empty_activity_id_in_the_answer_is_an_unreadable_answer()
    {
        var (client, _) = Make(_ => Answer("""{"activityId":""}"""));

        var error = await Assert.ThrowsAsync<TicTacException>(() => client.CreateActivityAsync(Code, "101", "12 - Fix", default));

        Assert.False(error.Transient);
    }
}
