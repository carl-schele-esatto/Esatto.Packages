using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.Extensions.Time.Testing;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class DevOpsControllerTests
{
    private static readonly DateTimeOffset Start = new(2026, 12, 9, 12, 0, 0, TimeSpan.Zero);

    private readonly InMemoryDevOpsStore _store = new();
    private readonly FakeUsers _users = new();
    private readonly Guid _me = Guid.NewGuid();
    private readonly DevOpsController _controller;

    public DevOpsControllerTests()
    {
        _users.Add(_me, "Me");
        _users.CurrentKey = _me;
        var time = new FakeTimeProvider(Start);
        _controller = new DevOpsController(
            new BoardService(_store, _users),
            new TicketService(_store, _users, new HtmlRichTextSanitizer(), time),
            new CommentService(_store, _users, time),
            _users);
    }

    // ---- gates and routes ----

    [Fact]
    public void Controller_keeps_its_route_group_and_both_gates()
    {
        var type = typeof(DevOpsController);

        var route = type.GetCustomAttribute<VersionedApiBackOfficeRouteAttribute>()!;
        Assert.EndsWith("esatto/devops", route.Template);

        Assert.Equal("Esatto DevOps", type.GetCustomAttribute<ApiExplorerSettingsAttribute>()!.GroupName);
        Assert.Equal(typeof(DevOpsSectionAccessFilter), type.GetCustomAttribute<ServiceFilterAttribute>()!.ServiceType);
        // The Management API base class carries an Authorize attribute of its own, so look for ours among all of them.
        Assert.Contains(type.GetCustomAttributes<AuthorizeAttribute>(), authorize => authorize.Policy == AuthorizationPolicies.BackOfficeAccess);
        Assert.NotNull(type.GetCustomAttribute<ApiControllerAttribute>());
    }

    [Fact]
    public void No_endpoint_opts_out_of_the_gates()
    {
        var actions = Endpoints();

        Assert.NotEmpty(actions);
        Assert.All(actions, method =>
        {
            Assert.Null(method.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.Empty(method.GetCustomAttributes<AuthorizeAttribute>());
        });
    }

    [Fact]
    public void Endpoints_have_the_routes_the_client_calls()
    {
        var routes = Endpoints()
            .Select(method => method.GetCustomAttributes<HttpMethodAttribute>().Single())
            .Select(attribute => $"{attribute.HttpMethods.Single()} {attribute.Template}")
            .Order();

        Assert.Equal(
            new[]
            {
                "DELETE comments/{id:int}",
                "DELETE tickets/{id:int}",
                "GET board",
                "GET tickets/{id:int}",
                "GET users",
                "POST tickets",
                "POST tickets/{id:int}/comments",
                "POST tickets/{id:int}/move",
                "PUT board/columns",
                "PUT comments/{id:int}",
                "PUT tickets/{id:int}",
            }.Order(),
            routes);
    }

    // ---- error mapping ----

    [Fact]
    public void Maps_NotFound_errors_to_404()
    {
        var column = AddColumn("New", 0);
        var ticket = AddTicket(column, "t");

        AssertStatus(404, _controller.GetTicket(999), DevOpsError.TicketNotFound);
        AssertStatus(404, _controller.MoveTicket(ticket, new MoveTicketRequest(999, 0)), DevOpsError.ColumnNotFound);
        AssertStatus(404, _controller.DeleteComment(999), DevOpsError.CommentNotFound);
    }

    [Fact]
    public void Maps_Forbidden_to_403()
    {
        _users.CurrentKey = null;
        AddColumn("New", 0);

        AssertStatus(403, _controller.CreateTicket(new CreateTicketRequest("t")), DevOpsError.Forbidden);
    }

    [Fact]
    public void Maps_validation_errors_to_400_with_the_error_name_and_message()
    {
        var result = _controller.SaveColumns(new SaveColumnsRequest([new ColumnDraft(null, "Same"), new ColumnDraft(null, " same ")]));

        var bad = Assert.IsType<BadRequestObjectResult>(result);
        AssertProblem(bad.Value, 400, DevOpsError.NameNotUnique);
        using var body = JsonDocument.Parse(JsonSerializer.Serialize(bad.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        Assert.False(string.IsNullOrWhiteSpace(body.RootElement.GetProperty("message").GetString()));
    }

    [Fact]
    public void Every_error_has_a_status_that_is_404_403_or_400()
    {
        var notFound = new[]
        {
            DevOpsError.ColumnNotFound, DevOpsError.TicketNotFound, DevOpsError.CommentNotFound, DevOpsError.TicTacActivityNotFound,
            DevOpsError.NotificationEventNotFound, DevOpsError.NotificationMailNotFound,
        };

        foreach (var error in Enum.GetValues<DevOpsError>())
        {
            var result = DevOpsController.ToResult(new DevOpsException(error, "m"));
            var expected = notFound.Contains(error) ? 404 : error == DevOpsError.Forbidden ? 403 : 400;

            Assert.Equal(expected, Assert.IsAssignableFrom<ObjectResult>(result).StatusCode ?? 200);
        }
    }

    [Fact]
    public void An_unexpected_exception_is_not_swallowed()
    {
        var controller = new DevOpsController(new BoardService(new ThrowingStore(), _users), null!, null!, _users);

        Assert.Throws<InvalidOperationException>(() => controller.GetBoard());
    }

    // ---- happy paths ----

    [Fact]
    public void The_endpoints_do_what_their_names_say()
    {
        var board = Assert.IsType<BoardView>(Assert.IsType<OkObjectResult>(_controller.GetBoard()).Value);
        var first = board.Columns[0].Id;

        var created = Assert.IsType<TicketView>(Assert.IsType<OkObjectResult>(_controller.CreateTicket(new CreateTicketRequest("Fix it"))).Value);
        Assert.Equal((first, "Fix it"), (created.ColumnId, created.Title));

        var edited = Assert.IsType<TicketView>(Assert.IsType<OkObjectResult>(
            _controller.UpdateTicket(created.Id, new TicketEdit("Fixed", "<p>d</p>", null, _me, ["a"]))).Value);
        Assert.Equal(("Fixed", "Me"), (edited.Title, edited.AssigneeName));

        var moved = Assert.IsType<MoveResult>(Assert.IsType<OkObjectResult>(
            _controller.MoveTicket(created.Id, new MoveTicketRequest(board.Columns[1].Id, 0))).Value);
        Assert.Equal(2, moved.Columns.Count);

        var comment = Assert.IsType<CommentView>(Assert.IsType<OkObjectResult>(
            _controller.AddComment(created.Id, new CommentRequest("hello"))).Value);
        Assert.True(comment.CanModify);
        var changed = Assert.IsType<CommentView>(Assert.IsType<OkObjectResult>(
            _controller.EditComment(comment.Id, new CommentRequest("hello again"))).Value);
        Assert.Equal("hello again", changed.Text);

        Assert.IsType<NoContentResult>(_controller.DeleteComment(comment.Id));
        Assert.IsType<NoContentResult>(_controller.DeleteTicket(created.Id));
        AssertStatus(404, _controller.GetTicket(created.Id), DevOpsError.TicketNotFound);

        var users = Assert.IsAssignableFrom<IReadOnlyList<DevOpsUser>>(Assert.IsType<OkObjectResult>(_controller.GetUsers()).Value);
        Assert.Equal("Me", Assert.Single(users).Name);
    }

    [Fact]
    public void Board_view_serialises_in_camelCase()
    {
        var board = new BoardView([new ColumnView(1, "New", [new CardView(7, "t", Guid.Empty, "Ada", ["x"], "Blocked", 5, 2)])]);

        var json = JsonSerializer.Serialize(board, new JsonSerializerOptions(JsonSerializerDefaults.Web));

        Assert.Contains("\"columns\"", json);
        Assert.Contains("\"cards\"", json);
        Assert.Contains("\"assigneeName\":\"Ada\"", json);
        Assert.Contains("\"assigneeKey\"", json);
        Assert.Contains("\"status\":\"Blocked\"", json);
        Assert.DoesNotContain("\"Columns\"", json);
    }

    // ---- helpers ----

    private static IEnumerable<MethodInfo> Endpoints() =>
        typeof(DevOpsController).GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .Where(method => method.GetCustomAttributes<HttpMethodAttribute>().Any());

    private static void AssertStatus(int status, IActionResult result, DevOpsError error)
    {
        var objectResult = Assert.IsAssignableFrom<ObjectResult>(result);
        Assert.Equal(status, objectResult.StatusCode);

        AssertProblem(objectResult.Value, status, error);
    }

    /// <summary>
    /// The body of every refusal is a real ProblemDetails (type, title and status all set) with the error's name in <c>error</c> and
    /// a sentence in <c>message</c>. The backoffice's HTTP interceptor keeps an error body only when it has type, title and status;
    /// otherwise it swaps in a generic one and the client never learns which rule was broken.
    /// </summary>
    private static void AssertProblem(object? value, int status, DevOpsError error)
    {
        using var body = JsonDocument.Parse(JsonSerializer.Serialize(value, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        var root = body.RootElement;

        Assert.Equal(error.ToString(), root.GetProperty("error").GetString());
        Assert.Equal(status, root.GetProperty("status").GetInt32());
        Assert.StartsWith("urn:esatto:devops:problem:", root.GetProperty("type").GetString());
        Assert.EndsWith(error.ToString(), root.GetProperty("type").GetString());
        Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("title").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("message").GetString()));
    }

    private int AddColumn(string name, int position) =>
        _store.InTransaction(data => data.Insert(new DevOpsColumnEntity { Name = name, Position = position }));

    private int AddTicket(int columnId, string title) =>
        _store.InTransaction(data => data.Insert(new DevOpsTicketEntity
        {
            ColumnId = columnId, Title = title, CreatedByKey = _me, CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime,
        }));

    private sealed class ThrowingStore : IDevOpsStore
    {
        public T InTransaction<T>(Func<IDevOpsData, T> work) => throw new InvalidOperationException("database is down");
    }
}
