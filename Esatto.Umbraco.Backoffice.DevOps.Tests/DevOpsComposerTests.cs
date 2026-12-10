using Microsoft.Extensions.DependencyInjection;
using NSubstitute;
using Umbraco.Cms.Core.DependencyInjection;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Notifications;
using Umbraco.Cms.Infrastructure.BackgroundJobs;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class DevOpsComposerTests
{
    private static ServiceCollection Compose()
    {
        var services = new ServiceCollection();
        var builder = Substitute.For<IUmbracoBuilder>();
        builder.Services.Returns(services);

        new DevOpsComposer().Compose(builder);

        return services;
    }

    [Theory]
    [InlineData(typeof(IDevOpsStore), typeof(DevOpsStore))]
    [InlineData(typeof(IDevOpsUsers), typeof(UmbracoDevOpsUsers))]
    [InlineData(typeof(BoardService), typeof(BoardService))]
    [InlineData(typeof(TicketService), typeof(TicketService))]
    [InlineData(typeof(CommentService), typeof(CommentService))]
    [InlineData(typeof(DevOpsSectionAccessFilter), typeof(DevOpsSectionAccessFilter))]
    [InlineData(typeof(ITicTacStore), typeof(TicTacStore))]
    [InlineData(typeof(TicTacService), typeof(TicTacService))]
    [InlineData(typeof(TicTacCodeVault), typeof(TicTacCodeVault))]
    [InlineData(typeof(INotificationStore), typeof(NotificationStore))]
    [InlineData(typeof(IDevOpsMailer), typeof(UmbracoDevOpsMailer))]
    [InlineData(typeof(IDevOpsLinks), typeof(UmbracoDevOpsLinks))]
    [InlineData(typeof(NotificationService), typeof(NotificationService))]
    public void Composer_registers_the_services_the_controller_needs(Type service, Type implementation)
    {
        var descriptor = Assert.Single(Compose(), d => d.ServiceType == service);

        Assert.Equal(implementation, descriptor.ImplementationType);
    }

    [Fact]
    public void Composer_wires_the_HTML_sanitizer()
    {
        // The only registration, and the real one: ticket content can never be stored unsanitized by a wiring slip.
        var descriptor = Assert.Single(Compose(), d => d.ServiceType == typeof(IRichTextSanitizer));

        Assert.Equal(typeof(HtmlRichTextSanitizer), descriptor.ImplementationType);
    }

    [Fact]
    public void Composer_registers_a_clock_and_runs_the_migration_at_startup()
    {
        var services = Compose();

        Assert.Contains(services, d => d.ServiceType == typeof(TimeProvider));
        var handler = Assert.Single(services, d => d.ServiceType == typeof(INotificationAsyncHandler<UmbracoApplicationStartingNotification>));
        Assert.Equal(typeof(RunDevOpsMigration), handler.ImplementationType);
    }

    [Fact]
    public void Composer_registers_the_TicTac_client_the_ticket_hook_and_the_job()
    {
        var services = Compose();

        Assert.Contains(services, d => d.ServiceType == typeof(ITicTacClient));
        Assert.Contains(services, d => d.ServiceType == typeof(ITicketCreatedHandler));
        Assert.Contains(services, d => d.ServiceType == typeof(IRecurringBackgroundJob) && d.ImplementationType == typeof(TicTacActivityJob));
    }

    [Fact]
    public void Composer_registers_the_notification_hook_and_the_mail_job()
    {
        var services = Compose();

        Assert.Contains(services, d => d.ServiceType == typeof(ITicketEventHandler));
        Assert.Contains(services, d => d.ServiceType == typeof(IRecurringBackgroundJob) && d.ImplementationType == typeof(NotificationMailJob));
    }

    [Fact]
    public void The_services_that_share_state_are_singletons()
    {
        var services = Compose();

        Assert.All(
            new[] { typeof(IDevOpsStore), typeof(IDevOpsUsers), typeof(IRichTextSanitizer), typeof(BoardService), typeof(TicketService), typeof(CommentService), typeof(ITicTacStore), typeof(TicTacService), typeof(TicTacCodeVault), typeof(INotificationStore), typeof(IDevOpsMailer), typeof(IDevOpsLinks), typeof(NotificationService) },
            service => Assert.Equal(ServiceLifetime.Singleton, Assert.Single(services, d => d.ServiceType == service).Lifetime));
    }
}
