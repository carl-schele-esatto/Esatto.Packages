using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class TicTacControllerTests
{
    private readonly InMemoryTicTacStore _store = new();
    private readonly FakeTicTacClient _client = new();
    private readonly TicTacController _controller;

    public TicTacControllerTests()
    {
        var time = new FakeTimeProvider(new DateTimeOffset(2026, 12, 9, 12, 0, 0, TimeSpan.Zero));
        _controller = new TicTacController(new TicTacService(_store, _client, new TicTacCodeVault(new EphemeralDataProtectionProvider()), time, NullLogger<TicTacService>.Instance));
        _client.Projects.Add(new TicTacProject("P1", "Alpha", true));
    }

    private static T Ok<T>(IActionResult result) => Assert.IsAssignableFrom<T>(Assert.IsType<OkObjectResult>(result).Value);

    private static void AssertProblem(IActionResult result, int status, DevOpsError error)
    {
        var objectResult = Assert.IsAssignableFrom<ObjectResult>(result);
        Assert.Equal(status, objectResult.StatusCode ?? 200);
        var body = JsonDocument.Parse(JsonSerializer.Serialize(objectResult.Value));
        Assert.Equal(error.ToString(), body.RootElement.GetProperty("error").GetString());
    }

    // ---- gates and routes ----

    [Fact]
    public void The_controller_has_its_own_route_under_the_board_s_and_all_its_gates()
    {
        var type = typeof(TicTacController);

        Assert.EndsWith("esatto/devops/tictac", type.GetCustomAttribute<VersionedApiBackOfficeRouteAttribute>()!.Template);
        Assert.Equal("Esatto DevOps", type.GetCustomAttribute<ApiExplorerSettingsAttribute>()!.GroupName);

        // The section, and Esatto only: a client sees the board but never the Tic-Tac code or the mail setup.
        var filters = type.GetCustomAttributes<ServiceFilterAttribute>().Select(attribute => attribute.ServiceType).ToList();
        Assert.Contains(typeof(DevOpsSectionAccessFilter), filters);
        Assert.Contains(typeof(EsattoAccessFilter), filters);
        Assert.Contains(type.GetCustomAttributes<AuthorizeAttribute>(), authorize => authorize.Policy == AuthorizationPolicies.BackOfficeAccess);
        Assert.NotNull(type.GetCustomAttribute<ApiControllerAttribute>());
    }

    [Fact]
    public void No_endpoint_opts_out_of_the_gates()
    {
        var actions = typeof(TicTacController).GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .Where(method => method.GetCustomAttributes().Any(attribute => attribute is Microsoft.AspNetCore.Mvc.Routing.HttpMethodAttribute))
            .ToList();

        Assert.Equal(7, actions.Count);
        Assert.All(actions, method =>
        {
            Assert.Null(method.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.Empty(method.GetCustomAttributes<AuthorizeAttribute>());
        });
    }

    // ---- endpoints ----

    [Fact]
    public void The_overview_starts_empty()
    {
        var overview = Ok<TicTacOverview>(_controller.GetOverview());

        Assert.False(overview.CodeIsSet);
        Assert.Empty(overview.Activities);
    }

    [Fact]
    public async Task The_code_options_projects_and_test_work_through_the_endpoints()
    {
        Assert.True(Ok<TicTacOverview>(_controller.SaveCode(new SaveTicTacCodeRequest("the-code"))).CodeIsSet);

        var projects = Ok<IReadOnlyList<TicTacProjectOption>>(await _controller.GetProjects(default));
        Assert.Equal("P1", Assert.Single(projects).Id);

        var saved = Ok<TicTacOverview>(await _controller.SaveOptions(new SaveTicTacOptionsRequest(true, "P1"), default));
        Assert.True(saved.Enabled);
        Assert.Equal("Alpha", saved.ProjectName);

        Assert.True(Ok<TicTacTestResult>(await _controller.Test(default)).Ok);

        Assert.False(Ok<TicTacOverview>(_controller.RemoveCode()).CodeIsSet);
    }

    [Fact]
    public async Task A_broken_rule_is_a_400_with_the_error_s_name_and_an_unknown_row_a_404()
    {
        AssertProblem(_controller.SaveCode(new SaveTicTacCodeRequest("")), 400, DevOpsError.TicTacCodeInvalid);
        AssertProblem(await _controller.SaveOptions(new SaveTicTacOptionsRequest(true, "P1"), default), 400, DevOpsError.TicTacNotConfigured);
        AssertProblem(_controller.RetryActivity(99), 404, DevOpsError.TicTacActivityNotFound);
    }

    [Fact]
    public async Task Tic_Tac_refusing_is_a_400_that_carries_its_message()
    {
        _controller.SaveCode(new SaveTicTacCodeRequest("the-code"));
        _client.ProjectsFail = FakeTicTacClient.Refusal(401);

        var result = await _controller.GetProjects(default);

        AssertProblem(result, 400, DevOpsError.TicTacFailed);
        Assert.Contains("401", JsonSerializer.Serialize(((ObjectResult)result).Value));
    }

    [Fact]
    public async Task Retrying_returns_the_new_overview()
    {
        _controller.SaveCode(new SaveTicTacCodeRequest("the-code"));
        await _controller.SaveOptions(new SaveTicTacOptionsRequest(true, "P1"), default);
        _store.Insert(new TicTacActivityEntity { TicketId = 1, TicketTitle = "t", ProjectId = "P1", ProjectName = "Alpha", Name = "1 - t", State = TicTacStates.Failed });

        Assert.Equal(TicTacStates.Pending, Ok<TicTacOverview>(_controller.RetryActivity(1)).Activities.Single().State);
    }
}
