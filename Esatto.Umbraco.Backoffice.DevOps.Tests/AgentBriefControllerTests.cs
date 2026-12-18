using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class AgentBriefControllerTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 10, 0, 0, TimeSpan.Zero);

    private readonly InMemoryAgentStore _agents = new();
    private readonly InMemoryDevOpsStore _tickets = new();
    private readonly RunToken _tokens;
    private readonly AgentBriefController _controller;

    public AgentBriefControllerTests()
    {
        var time = new FakeTimeProvider(Now);
        _tokens = new RunToken(new EphemeralDataProtectionProvider(), time);
        _controller = new AgentBriefController(new AgentBrief(_agents, _tickets, new FakeUsers(), _tokens))
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };
    }

    private int AddRun(string state = AgentStates.Working)
    {
        var column = _tickets.InTransaction(data => data.Insert(new DevOpsColumnEntity { Name = "Todo", Position = 0 }));
        var ticket = _tickets.InTransaction(data => data.Insert(new DevOpsTicketEntity { ColumnId = column, Title = "Byt bild", CreatedUtc = Now.UtcDateTime, UpdatedUtc = Now.UtcDateTime }));
        return _agents.InTransaction(data => data.Insert(new AgentRunEntity { TicketId = ticket, State = state, Branch = "automate/ticket-" + ticket, CreatedUtc = Now.UtcDateTime, UpdatedUtc = Now.UtcDateTime }));
    }

    private IActionResult Get(int run, string? authorization)
    {
        if (authorization is not null) _controller.Request.Headers.Authorization = authorization;
        return _controller.Get(run);
    }

    private int StatusOf(IActionResult result) => result switch
    {
        StatusCodeResult plain => plain.StatusCode,
        ObjectResult objectResult => objectResult.StatusCode ?? 200,
        _ => throw new Xunit.Sdk.XunitException($"Unexpected result {result.GetType().Name}"),
    };

    // ---------- where it lives and who may call it

    [Fact]
    public void The_endpoint_is_anonymous_to_Umbraco_and_outside_the_Management_API_so_the_run_token_is_its_only_gate()
    {
        var type = typeof(AgentBriefController);

        Assert.NotNull(type.GetCustomAttribute<AllowAnonymousAttribute>());
        Assert.Null(type.GetCustomAttribute<AuthorizeAttribute>());
        Assert.Empty(type.GetCustomAttributes<ServiceFilterAttribute>());
        Assert.Equal("esatto-devops/agent/brief", type.GetCustomAttribute<RouteAttribute>()!.Template);
        Assert.False(type.GetCustomAttributes().Any(attribute => attribute.GetType().Name.Contains("BackOfficeRoute")), "it must not be a back-office route");
        Assert.False(type.BaseType!.FullName!.Contains("ManagementApi"), "it must not derive from the Management API's base controller");

        var action = type.GetMethod(nameof(AgentBriefController.Get))!;
        Assert.NotNull(action.GetCustomAttribute<HttpGetAttribute>());
    }

    // ---------- answers

    [Fact]
    public void Without_an_Authorization_header_or_with_another_scheme_the_answer_is_401()
    {
        var run = AddRun();

        Assert.Equal(401, StatusOf(Get(run, null)));
        Assert.Equal(401, StatusOf(Get(run, "Basic dXNlcjpwYXNz")));
        Assert.Equal(401, StatusOf(Get(run, "Bearer")));
        Assert.Equal(401, StatusOf(Get(run, "Bearer    ")));
    }

    [Fact]
    public void A_token_that_is_wrong_or_for_another_run_gets_403()
    {
        var run = AddRun();
        var other = AddRun();

        Assert.Equal(403, StatusOf(Get(run, "Bearer not-a-token")));
        Assert.Equal(403, StatusOf(Get(run, "Bearer " + _tokens.Create(other, "writer", TimeSpan.FromHours(1)))));
        Assert.Equal(403, StatusOf(Get(0, "Bearer " + _tokens.Create(run, "writer", TimeSpan.FromHours(1)))));
    }

    [Fact]
    public void A_run_that_has_ended_gets_410()
    {
        var run = AddRun(AgentStates.Live);

        Assert.Equal(410, StatusOf(Get(run, "Bearer " + _tokens.Create(run, "writer", TimeSpan.FromHours(1)))));
    }

    [Fact]
    public void A_valid_token_for_a_run_that_is_not_there_gets_404()
    {
        Assert.Equal(404, StatusOf(Get(55, "Bearer " + _tokens.Create(55, "writer", TimeSpan.FromHours(1)))));
    }

    [Fact]
    public void A_good_request_gets_200_with_the_brief()
    {
        var run = AddRun();

        var result = Get(run, "Bearer " + _tokens.Create(run, "reviewer", TimeSpan.FromHours(1)));

        var brief = Assert.IsType<Brief>(Assert.IsType<OkObjectResult>(result).Value);
        Assert.Equal(("reviewer", "Byt bild"), (brief.Role, brief.Title));
    }

    [Fact]
    public void The_scheme_is_matched_ignoring_case_and_the_token_is_trimmed()
    {
        var run = AddRun();

        Assert.Equal(200, StatusOf(Get(run, "bearer   " + _tokens.Create(run, "writer", TimeSpan.FromHours(1)) + "  ")));
    }

    [Theory]
    [InlineData(null, 401)]
    [InlineData("Bearer nope", 403)]
    public void Every_answer_says_not_to_cache_it_because_a_brief_can_hold_a_clients_text_and_pictures(string? authorization, int expected)
    {
        var run = AddRun();

        Assert.Equal(expected, StatusOf(Get(run, authorization)));
        Assert.Equal("no-store", _controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public void A_good_answer_says_not_to_cache_it_either()
    {
        var run = AddRun();

        Get(run, "Bearer " + _tokens.Create(run, "writer", TimeSpan.FromHours(1)));

        Assert.Equal("no-store", _controller.Response.Headers.CacheControl.ToString());
    }
}
