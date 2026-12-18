using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The agent's endpoints under the board's API. The services hold the rules; here a broken rule becomes the same kind of answer as everywhere
/// else on the board, the Esatto-only actions carry the Esatto gate, and nothing about the keys goes out.
/// </summary>
public class DevOpsAgentControllerTests : AgentServiceTestBase
{
    private readonly DevOpsAgentController _controller;

    public DevOpsAgentControllerTests()
    {
        _controller = new DevOpsAgentController(Service, Settings, Roles);
    }

    private static T Ok<T>(IActionResult result) => Assert.IsAssignableFrom<T>(Assert.IsType<OkObjectResult>(result).Value);

    private static void AssertProblem(IActionResult result, int status, DevOpsError error)
    {
        var objectResult = Assert.IsAssignableFrom<ObjectResult>(result);
        Assert.Equal(status, objectResult.StatusCode ?? 200);
        var body = JsonDocument.Parse(JsonSerializer.Serialize(objectResult.Value));
        Assert.Equal(error.ToString(), body.RootElement.GetProperty("error").GetString());
    }

    private static IEnumerable<MethodInfo> Actions() =>
        typeof(DevOpsAgentController).GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .Where(method => method.GetCustomAttributes().Any(attribute => attribute is Microsoft.AspNetCore.Mvc.Routing.HttpMethodAttribute));

    // ---------------------------------------------------------------- gates and routes

    [Fact]
    public void The_controller_is_under_the_board_s_route_with_a_sign_in_and_the_section_gate()
    {
        var type = typeof(DevOpsAgentController);

        Assert.EndsWith("esatto/devops/agent", type.GetCustomAttribute<VersionedApiBackOfficeRouteAttribute>()!.Template);
        Assert.Equal("Esatto DevOps", type.GetCustomAttribute<ApiExplorerSettingsAttribute>()!.GroupName);
        Assert.Contains(type.GetCustomAttributes<AuthorizeAttribute>(), authorize => authorize.Policy == AuthorizationPolicies.BackOfficeAccess);
        Assert.Contains(typeof(DevOpsSectionAccessFilter), type.GetCustomAttributes<ServiceFilterAttribute>().Select(attribute => attribute.ServiceType));
        Assert.NotNull(type.GetCustomAttribute<ApiControllerAttribute>());
    }

    [Fact]
    public void Only_the_actions_that_are_for_Esatto_carry_the_Esatto_gate_and_none_opts_out_of_a_sign_in()
    {
        var esattoOnly = new[] { nameof(DevOpsAgentController.Hand), nameof(DevOpsAgentController.AllowTest), nameof(DevOpsAgentController.TakeOff), nameof(DevOpsAgentController.GetSettings), nameof(DevOpsAgentController.SaveSettings), nameof(DevOpsAgentController.GetStatus), nameof(DevOpsAgentController.RebuildTest) };
        var actions = Actions().ToList();

        Assert.Equal(12, actions.Count);
        Assert.All(actions, method =>
        {
            Assert.Null(method.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.Empty(method.GetCustomAttributes<AuthorizeAttribute>());
            var gated = method.GetCustomAttributes<ServiceFilterAttribute>().Any(attribute => attribute.ServiceType == typeof(EsattoAccessFilter));
            Assert.True(gated == esattoOnly.Contains(method.Name), $"{method.Name}: Esatto gate should be {esattoOnly.Contains(method.Name)}");
        });
    }

    [Fact]
    public void Every_route_is_where_the_client_will_look_for_it()
    {
        var routes = Actions().ToDictionary(
            method => method.Name,
            method => $"{method.GetCustomAttributes().OfType<Microsoft.AspNetCore.Mvc.Routing.HttpMethodAttribute>().Single().HttpMethods.Single()} {method.GetCustomAttributes().OfType<Microsoft.AspNetCore.Mvc.Routing.HttpMethodAttribute>().Single().Template}");

        Assert.Equal("GET me", routes[nameof(DevOpsAgentController.GetMe)]);
        Assert.Equal("GET run/{ticketId:int}", routes[nameof(DevOpsAgentController.GetRun)]);
        Assert.Equal("GET runs", routes[nameof(DevOpsAgentController.GetRuns)]);
        Assert.Equal("GET status", routes[nameof(DevOpsAgentController.GetStatus)]);
        Assert.Equal("POST test/rebuild", routes[nameof(DevOpsAgentController.RebuildTest)]);
        Assert.Equal("POST run/{ticketId:int}/hand", routes[nameof(DevOpsAgentController.Hand)]);
        Assert.Equal("POST run/{ticketId:int}/approve", routes[nameof(DevOpsAgentController.Approve)]);
        Assert.Equal("POST run/{ticketId:int}/needs-changes", routes[nameof(DevOpsAgentController.NeedsChanges)]);
        Assert.Equal("POST run/{ticketId:int}/allow-test", routes[nameof(DevOpsAgentController.AllowTest)]);
        Assert.Equal("POST run/{ticketId:int}/take-off", routes[nameof(DevOpsAgentController.TakeOff)]);
        Assert.Equal("GET settings", routes[nameof(DevOpsAgentController.GetSettings)]);
        Assert.Equal("PUT settings", routes[nameof(DevOpsAgentController.SaveSettings)]);
    }

    // ---------------------------------------------------------------- me and the run

    [Fact]
    public void Me_says_whether_the_signed_in_user_is_Esatto()
    {
        Roles.IsEsatto = true;
        Assert.True(Ok<AgentMe>(_controller.GetMe()).IsEsatto);

        Roles.IsEsatto = false;
        Assert.False(Ok<AgentMe>(_controller.GetMe()).IsEsatto);
    }

    [Fact]
    public void A_ticket_that_never_had_a_run_is_204_and_one_that_has_gets_its_view()
    {
        var empty = Ticket();
        Assert.IsType<NoContentResult>(_controller.GetRun(empty));

        var (ticket, runId) = OnTestRun();
        var view = Ok<AgentRunView>(_controller.GetRun(ticket));

        Assert.Equal((runId, AgentStates.OnTest), (view.RunId, view.State));
    }

    [Fact]
    public void The_board_asks_for_every_card_s_run_in_one_call_and_tickets_without_a_run_are_left_out()
    {
        var (first, firstRun) = OnTestRun();
        var (second, secondRun) = Run(AgentStates.InReview);
        var never = Ticket();

        var views = Ok<IReadOnlyList<AgentRunView>>(_controller.GetRuns([first, never, second]));

        Assert.Equal(new[] { firstRun, secondRun }.Order(), views.Select(view => view.RunId).Order());
    }

    [Fact]
    public void Asking_for_no_tickets_is_an_empty_answer_not_an_error()
    {
        Assert.Empty(Ok<IReadOnlyList<AgentRunView>>(_controller.GetRuns([])));
        Assert.Empty(Ok<IReadOnlyList<AgentRunView>>(_controller.GetRuns(null!)));
    }

    [Fact]
    public void A_client_sees_the_batch_with_the_reason_in_plain_words_and_no_pull_request()
    {
        var (ticket, _) = Run(AgentStates.OnTest, also: run => { run.PrNumber = 7; run.Reason = AgentReasons.WaitingForApproval; });
        Roles.IsEsatto = false;

        var view = Assert.Single(Ok<IReadOnlyList<AgentRunView>>(_controller.GetRuns([ticket])));

        Assert.Null(view.PrNumber);
        Assert.NotEqual(AgentReasons.WaitingForApproval, view.Reason);
    }

    // ---------------------------------------------------------------- the status and Test

    [Fact]
    public void Esatto_can_read_the_status_and_nobody_else_can()
    {
        Assert.True(Ok<AgentStatus>(_controller.GetStatus()).Configured);

        Roles.IsEsatto = false;
        AssertProblem(_controller.GetStatus(), 403, DevOpsError.Forbidden);
    }

    [Fact]
    public async Task Esatto_can_ask_for_Test_to_be_rebuilt_and_nobody_else_can()
    {
        Assert.IsType<NoContentResult>(_controller.RebuildTest());
        Assert.False(Github.Dispatched.Any(call => call.Workflow == "test-rebuild.yml")); // it happens at the next poll, not in the request

        Roles.IsEsatto = false;
        AssertProblem(_controller.RebuildTest(), 403, DevOpsError.Forbidden);
    }

    // ---------------------------------------------------------------- the actions

    [Fact]
    public async Task Handing_a_ticket_over_starts_a_run()
    {
        var ticket = Ticket();

        var view = Ok<AgentRunView>(await _controller.Hand(ticket, CancellationToken.None));

        Assert.Equal(ticket, view.TicketId);
        Assert.Single(Github.Dispatched, call => call.Workflow == "agent.yml");
    }

    [Fact]
    public void The_client_s_OK_and_a_needs_changes_answer_go_through()
    {
        var (okTicket, _) = OnTestRun(clientOk: false);
        Assert.True(Ok<AgentRunView>(_controller.Approve(okTicket)).ClientOk);

        var (changeTicket, _) = OnTestRun(clientOk: false);
        var view = Ok<AgentRunView>(_controller.NeedsChanges(changeTicket, new NeedsChangesRequest("Knappen ska vara blå")));

        Assert.Equal(AgentStates.NeedsChanges, view.State);
        Assert.Contains(Board.InTransaction(data => data.Comments(changeTicket)), comment => comment.Text.Contains("Knappen ska vara blå"));
    }

    [Fact]
    public void Esatto_can_allow_a_change_onto_Test_and_take_it_off_again()
    {
        var (ticket, _) = Run(AgentStates.InReview, also: run => run.Reason = DeliveryRules.NeedsDecision);
        Assert.NotNull(Ok<AgentRunView>(_controller.AllowTest(ticket)));

        Assert.Equal(AgentStates.Held, Ok<AgentRunView>(_controller.TakeOff(ticket)).State);
    }

    // ---------------------------------------------------------------- a broken rule

    [Fact]
    public async Task A_broken_rule_is_a_400_with_the_error_s_name_a_missing_ticket_a_404_and_someone_else_s_action_a_403()
    {
        var ticket = Ticket();
        AssertProblem(_controller.Approve(ticket), 400, DevOpsError.AgentRunState); // nothing on Test
        AssertProblem(_controller.NeedsChanges(ticket, new NeedsChangesRequest("x")), 400, DevOpsError.AgentRunState);
        AssertProblem(_controller.AllowTest(ticket), 400, DevOpsError.AgentRunState);
        AssertProblem(await _controller.Hand(9999, CancellationToken.None), 404, DevOpsError.TicketNotFound);

        Roles.IsEsatto = false;
        AssertProblem(await _controller.Hand(ticket, CancellationToken.None), 403, DevOpsError.Forbidden);
        AssertProblem(_controller.AllowTest(ticket), 403, DevOpsError.Forbidden);
        AssertProblem(_controller.TakeOff(ticket), 403, DevOpsError.Forbidden);
    }

    [Fact]
    public async Task Handing_over_before_the_agent_is_set_up_is_a_400_that_says_so()
    {
        var bare = new DevOpsAgentController(
            new AgentService(new InMemoryAgentStore(), Board, Github, new AgentSettingsService(new InMemoryAgentStore(), new AgentKeyVault(new Microsoft.AspNetCore.DataProtection.EphemeralDataProtectionProvider()), Time),
                Tokens, Roles, Users, new CommentService(Board, Users, Time), [Events], Time, Log),
            Settings, Roles);

        AssertProblem(await bare.Hand(Ticket(), CancellationToken.None), 400, DevOpsError.AgentNotConfigured);
    }

    // ---------------------------------------------------------------- settings

    [Fact]
    public void Settings_are_read_and_saved_and_the_key_never_comes_back()
    {
        var read = Ok<AgentSettingsView>(_controller.GetSettings());
        Assert.True(read.Saved);
        Assert.True(read.HasKey);

        var saved = Ok<AgentSettingsView>(_controller.SaveSettings(new SaveAgentSettingsRequest(
            "esatto-ab/lindahls", AppId, 67890, null, "agent.yml", "test-rebuild.yml", "https://lindahls-test.example.com",
            "https://lindahls.example.com", "RiskyOnly", 3, 30, 5, 180, "/")));
        Assert.Equal(3, saved.MaxParallel);

        var json = JsonSerializer.Serialize(saved);
        Assert.DoesNotContain("PRIVATE KEY", json);
        Assert.DoesNotContain("privateKey", json, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Settings_that_are_not_valid_are_a_400_and_save_nothing()
    {
        var before = Ok<AgentSettingsView>(_controller.GetSettings());

        AssertProblem(
            _controller.SaveSettings(new SaveAgentSettingsRequest("not a repository", AppId, 1, null, "agent.yml", "test-rebuild.yml", "https://t.example.com", "https://s.example.com", "AlwaysAsk", 2, 30, 5, 180, "/")),
            400, DevOpsError.AgentSettingsInvalid);

        Assert.Equal(before, Ok<AgentSettingsView>(_controller.GetSettings()));
    }
}
