using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Api.Management.Routing;
using Umbraco.Cms.Web.Common.Authorization;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class DevOpsNotificationsControllerTests
{
    private readonly InMemoryNotificationStore _store = new();
    private readonly FakeMailer _mailer = new();
    private readonly NotificationService _service;
    private readonly MailSettingsService _mailSettings;
    private readonly DevOpsNotificationsController _controller;

    public DevOpsNotificationsControllerTests()
    {
        var time = new FakeTimeProvider(new DateTimeOffset(2026, 12, 10, 12, 0, 0, TimeSpan.Zero));
        _service = new NotificationService(_store, _mailer, new FakeLinks(), time, NullLogger<NotificationService>.Instance);
        _mailSettings = new MailSettingsService(new InMemoryMailSettingsStore(), new MailPasswordVault(new EphemeralDataProtectionProvider()), time);
        _controller = new DevOpsNotificationsController(_service, _mailSettings);
    }

    private static SaveMailSettingsRequest OneCom { get; } = new(
        "send.one.com", 587, MailSecurity.StartTls, "devops@example.com", "pw-unique-789", "devops@example.com", "Esatto DevOps");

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
        var type = typeof(DevOpsNotificationsController);

        Assert.EndsWith("esatto/devops/notifications", type.GetCustomAttribute<VersionedApiBackOfficeRouteAttribute>()!.Template);
        Assert.Equal("Esatto DevOps", type.GetCustomAttribute<ApiExplorerSettingsAttribute>()!.GroupName);

        // The section, and Esatto only: every action here (events, mail settings, retries) changes how the site sends mail.
        var filters = type.GetCustomAttributes<ServiceFilterAttribute>().Select(attribute => attribute.ServiceType).ToList();
        Assert.Contains(typeof(DevOpsSectionAccessFilter), filters);
        Assert.Contains(typeof(EsattoAccessFilter), filters);
        Assert.Contains(type.GetCustomAttributes<AuthorizeAttribute>(), authorize => authorize.Policy == AuthorizationPolicies.BackOfficeAccess);
        Assert.NotNull(type.GetCustomAttribute<ApiControllerAttribute>());
    }

    [Fact]
    public void No_endpoint_opts_out_of_the_gates()
    {
        var actions = typeof(DevOpsNotificationsController).GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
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
    public void The_overview_lists_the_events_and_says_whether_mail_is_set_up()
    {
        var overview = Ok<NotificationsOverview>(_controller.GetOverview());

        Assert.Equal(NotificationEvents.All, overview.Events.Select(view => view.Key));
        Assert.True(overview.EmailConfigured);
        Assert.Empty(overview.Mails);
    }

    [Fact]
    public void Saving_an_event_gives_the_new_overview()
    {
        var overview = Ok<NotificationsOverview>(_controller.SaveEvent(NotificationEvents.TicketCreated, new SaveNotificationEventRequest(true, ["a@example.com"])));

        var view = overview.Events.Single(e => e.Key == NotificationEvents.TicketCreated);
        Assert.True(view.Enabled);
        Assert.Equal(["a@example.com"], view.Recipients);
    }

    [Fact]
    public void A_refused_save_is_a_400_or_404_with_the_error_code()
    {
        AssertProblem(_controller.SaveEvent(NotificationEvents.TicketCreated, new SaveNotificationEventRequest(true, ["nope"])), 400, DevOpsError.InvalidRecipient);
        AssertProblem(_controller.SaveEvent(NotificationEvents.TicketCreated, new SaveNotificationEventRequest(true, [])), 400, DevOpsError.NoRecipients);
        AssertProblem(_controller.SaveEvent(NotificationEvents.TicketCreated, new SaveNotificationEventRequest(true, Enumerable.Range(1, 11).Select(i => $"u{i}@example.com").ToList())), 400, DevOpsError.TooManyRecipients);
        AssertProblem(_controller.SaveEvent("Nope", new SaveNotificationEventRequest(true, ["a@example.com"])), 404, DevOpsError.NotificationEventNotFound);
    }

    [Fact]
    public async Task A_test_email_gives_the_result()
    {
        var result = Ok<TestMailResult>(await _controller.SendTest(new SendTestMailRequest("anna@example.com"), default));

        Assert.True(result.Sent);
        Assert.Equal("anna@example.com", Assert.Single(_mailer.Sent).To);
    }

    [Fact]
    public async Task A_test_email_to_a_bad_address_is_a_400()
    {
        AssertProblem(await _controller.SendTest(new SendTestMailRequest("nope"), default), 400, DevOpsError.InvalidRecipient);
        AssertProblem(await _controller.SendTest(new SendTestMailRequest(null), default), 400, DevOpsError.InvalidRecipient);
    }

    [Fact]
    public void Trying_a_failed_email_again_gives_the_new_overview_and_the_rules_are_the_services()
    {
        var id = _store.Insert(new NotificationMailEntity { State = NotificationStates.Failed, Error = "x", EventKey = NotificationEvents.TicketCreated, Recipient = "a@example.com" });

        var overview = Ok<NotificationsOverview>(_controller.RetryMail(id));

        Assert.Equal(NotificationStates.Pending, Assert.Single(overview.Mails).State);
        AssertProblem(_controller.RetryMail(id), 400, DevOpsError.NotificationMailState);
        AssertProblem(_controller.RetryMail(999), 404, DevOpsError.NotificationMailNotFound);
    }

    // ---- the mail server ----

    [Fact]
    public void The_mail_server_form_starts_empty_with_the_site_s_own_settings_in_use()
    {
        var view = Ok<MailSettingsView>(_controller.GetMailSettings());

        Assert.False(view.Saved);
        Assert.Equal("", view.Host);
    }

    [Fact]
    public void Saving_the_mail_server_gives_the_form_back_without_the_password()
    {
        var result = _controller.SaveMailSettings(OneCom);

        var view = Ok<MailSettingsView>(result);
        Assert.True(view.Saved);
        Assert.True(view.HasPassword);
        Assert.Equal("send.one.com", Ok<MailSettingsView>(_controller.GetMailSettings()).Host);
        Assert.DoesNotContain("pw-unique-789", JsonSerializer.Serialize(Assert.IsType<OkObjectResult>(result).Value));
        Assert.DoesNotContain("pw-unique-789", JsonSerializer.Serialize(Assert.IsType<OkObjectResult>(_controller.GetMailSettings()).Value));
    }

    [Fact]
    public void A_refused_mail_server_is_a_400_with_the_error_code_and_saves_nothing()
    {
        AssertProblem(_controller.SaveMailSettings(OneCom with { Host = "smtp://send.one.com" }), 400, DevOpsError.MailSettingsInvalid);

        Assert.False(Ok<MailSettingsView>(_controller.GetMailSettings()).Saved);
    }

    [Fact]
    public void Removing_the_mail_server_goes_back_to_the_site_s_own()
    {
        _controller.SaveMailSettings(OneCom);

        var view = Ok<MailSettingsView>(_controller.RemoveMailSettings());

        Assert.False(view.Saved);
        Assert.False(Ok<MailSettingsView>(_controller.GetMailSettings()).Saved);
    }

    [Fact]
    public void The_mail_server_endpoints_are_on_their_own_route_below_the_controller_s()
    {
        string RouteOf(string method) => typeof(DevOpsNotificationsController).GetMethod(method)!.GetCustomAttributes<Microsoft.AspNetCore.Mvc.Routing.HttpMethodAttribute>().Single().Template!;

        Assert.Equal("mail-settings", RouteOf(nameof(DevOpsNotificationsController.GetMailSettings)));
        Assert.Equal("mail-settings", RouteOf(nameof(DevOpsNotificationsController.SaveMailSettings)));
        Assert.Equal("mail-settings", RouteOf(nameof(DevOpsNotificationsController.RemoveMailSettings)));
    }
}

/// <summary>
/// Umbraco refuses to start (the backoffice says "Boot Failed") when two management API controllers anywhere in the site have the same
/// class name, and Umbraco itself has a <c>NotificationsController</c>. Every controller of this package therefore carries a name of its own.
/// </summary>
public class ControllerNamesTests
{
    [Fact]
    public void Every_controller_name_starts_with_the_package_s_own_prefix()
    {
        var controllers = typeof(DevOpsController).Assembly.GetTypes()
            .Where(type => type.IsClass && !type.IsAbstract && typeof(ManagementApiControllerBase).IsAssignableFrom(type))
            .ToList();

        Assert.NotEmpty(controllers);
        Assert.All(controllers, type => Assert.True(
            type.Name.StartsWith("DevOps", StringComparison.Ordinal) || type.Name.StartsWith("TicTac", StringComparison.Ordinal),
            $"{type.Name}: Umbraco refuses two controllers with the same name, so a controller here must not have a name Umbraco or another package could use"));
    }
}
