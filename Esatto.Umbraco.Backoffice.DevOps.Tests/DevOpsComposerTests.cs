using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using NSubstitute;
using Umbraco.Cms.Core.Configuration.Models;
using Umbraco.Cms.Core.DependencyInjection;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Mail;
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
    [InlineData(typeof(EsattoAccessFilter), typeof(EsattoAccessFilter))]
    [InlineData(typeof(IDevOpsRoles), typeof(DevOpsRoles))]
    [InlineData(typeof(ITicTacStore), typeof(TicTacStore))]
    [InlineData(typeof(TicTacService), typeof(TicTacService))]
    [InlineData(typeof(TicTacCodeVault), typeof(TicTacCodeVault))]
    [InlineData(typeof(INotificationStore), typeof(NotificationStore))]
    [InlineData(typeof(IDevOpsMailer), typeof(DevOpsMailer))]
    [InlineData(typeof(IDevOpsLinks), typeof(UmbracoDevOpsLinks))]
    [InlineData(typeof(NotificationService), typeof(NotificationService))]
    [InlineData(typeof(IMailSettingsStore), typeof(MailSettingsStore))]
    [InlineData(typeof(MailPasswordVault), typeof(MailPasswordVault))]
    [InlineData(typeof(MailSettingsService), typeof(MailSettingsService))]
    [InlineData(typeof(IAgentStore), typeof(AgentStore))]
    [InlineData(typeof(AgentKeyVault), typeof(AgentKeyVault))]
    [InlineData(typeof(AgentSettingsService), typeof(AgentSettingsService))]
    [InlineData(typeof(RunToken), typeof(RunToken))]
    [InlineData(typeof(AgentService), typeof(AgentService))]
    [InlineData(typeof(AgentBrief), typeof(AgentBrief))]
    public void Composer_registers_the_services_the_controller_needs(Type service, Type implementation)
    {
        var descriptor = Assert.Single(Compose(), d => d.ServiceType == service && d.ServiceKey is null);

        Assert.Equal(implementation, descriptor.ImplementationType);
    }

    [Fact]
    public void Composer_registers_the_sites_own_mailer_under_a_key_and_the_MailKit_transport()
    {
        var services = Compose();

        var site = Assert.Single(services, d => d.ServiceType == typeof(IDevOpsMailer) && d.ServiceKey is not null);
        Assert.Equal(DevOpsMailer.SiteMailerKey, site.ServiceKey);
        Assert.Equal(typeof(UmbracoDevOpsMailer), site.KeyedImplementationType);
        Assert.Equal(ServiceLifetime.Singleton, site.Lifetime);

        var transport = Assert.Single(services, d => d.ServiceType == typeof(ISmtpTransport));
        Assert.Equal(ServiceLifetime.Singleton, transport.Lifetime);
    }

    [Fact]
    public void The_container_builds_the_mailer_with_the_site_s_own_mailer_behind_it()
    {
        // The wiring a descriptor check cannot see: the keyed site mailer is what gets injected, and it is not the mailer itself.
        var services = Compose();
        var sender = Substitute.For<IEmailSender>();
        sender.CanSendRequiredEmail().Returns(true);
        var globalSettings = Substitute.For<IOptionsMonitor<GlobalSettings>>();
        globalSettings.CurrentValue.Returns(new GlobalSettings { Smtp = new SmtpSettings { From = "site@site.test" } });
        services.AddSingleton(sender);
        services.AddSingleton(globalSettings);
        services.AddSingleton<IDataProtectionProvider>(new EphemeralDataProtectionProvider());
        services.RemoveAll<IMailSettingsStore>();
        services.AddSingleton<IMailSettingsStore>(new InMemoryMailSettingsStore());

        using var provider = services.BuildServiceProvider();
        var mailer = provider.GetRequiredService<IDevOpsMailer>();

        Assert.IsType<DevOpsMailer>(mailer);
        Assert.True(mailer.IsConfigured);
        Assert.Equal("site@site.test", mailer.FromAddress);
        Assert.IsType<UmbracoDevOpsMailer>(provider.GetRequiredKeyedService<IDevOpsMailer>(DevOpsMailer.SiteMailerKey));
    }

    [Fact]
    public void Composer_wires_the_HTML_sanitizer()
    {
        // The only registration, and the real one: ticket content can never be stored unsanitized by a wiring slip.
        var descriptor = Assert.Single(Compose(), d => d.ServiceType == typeof(IRichTextSanitizer));

        Assert.Equal(typeof(HtmlRichTextSanitizer), descriptor.ImplementationType);
    }

    [Fact]
    public void The_roles_service_is_a_singleton_and_the_Esatto_group_alias_comes_from_configuration()
    {
        var services = Compose();

        Assert.Equal(ServiceLifetime.Singleton, Assert.Single(services, d => d.ServiceType == typeof(IDevOpsRoles)).Lifetime);

        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Esatto:DevOps:EsattoGroupAlias"] = "esatto-staff" })
            .Build();
        services.AddSingleton<IConfiguration>(configuration);
        using var provider = services.BuildServiceProvider();

        Assert.Equal("esatto-staff", provider.GetRequiredService<IOptions<EsattoAccessOptions>>().Value.EsattoGroupAlias);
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
    public void Composer_registers_the_agent_job_and_one_GitHub_client_for_the_whole_site()
    {
        var services = Compose();

        Assert.Contains(services, d => d.ServiceType == typeof(IRecurringBackgroundJob) && d.ImplementationType == typeof(AgentJob));
        var client = Assert.Single(services, d => d.ServiceType == typeof(IGitHubClient));
        Assert.Equal(ServiceLifetime.Singleton, client.Lifetime);
    }

    [Fact]
    public void The_GitHub_client_has_connections_that_are_recycled_no_redirects_and_a_timeout()
    {
        // One HttpClient for the whole site: a pooled connection that never expires would keep a stale DNS answer, and a redirect would carry
        // the installation token to wherever it points.
        using var handler = DevOpsComposer.CreateGitHubHandler();
        using var client = DevOpsComposer.CreateGitHubHttpClient();

        Assert.Equal(TimeSpan.FromMinutes(2), handler.PooledConnectionLifetime);
        Assert.False(handler.AllowAutoRedirect);
        Assert.Equal(TimeSpan.FromSeconds(30), client.Timeout);
    }

    [Fact]
    public void The_container_builds_the_agent_with_everything_it_needs()
    {
        var services = Compose();
        services.AddSingleton<IDataProtectionProvider>(new EphemeralDataProtectionProvider());
        services.AddSingleton(Substitute.For<global::Umbraco.Cms.Infrastructure.Scoping.IScopeProvider>());
        services.AddSingleton(Substitute.For<global::Umbraco.Cms.Core.Security.IBackOfficeSecurityAccessor>());
        services.AddSingleton(Substitute.For<global::Umbraco.Cms.Core.Hosting.IHostingEnvironment>());
        services.AddSingleton(Substitute.For<global::Umbraco.Cms.Core.Services.IUserService>());
        services.AddSingleton(Substitute.For<global::Umbraco.Cms.Core.Services.IMediaService>());
        services.AddSingleton(Substitute.For<global::Umbraco.Cms.Core.Mail.IEmailSender>());
        services.AddSingleton(Substitute.For<IOptionsMonitor<GlobalSettings>>());
        services.AddLogging();
        services.AddSingleton<IConfiguration>(new ConfigurationBuilder().Build());

        using var provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = false });

        Assert.NotNull(provider.GetRequiredService<AgentService>());
        Assert.NotNull(provider.GetRequiredService<AgentBrief>());
        Assert.Same(provider.GetRequiredService<IGitHubClient>(), provider.GetRequiredService<IGitHubClient>());
        Assert.NotNull(provider.GetServices<IRecurringBackgroundJob>().OfType<AgentJob>().Single());
    }

    [Fact]
    public void The_services_that_share_state_are_singletons()
    {
        var services = Compose();

        Assert.All(
            new[] { typeof(IDevOpsStore), typeof(IDevOpsUsers), typeof(IRichTextSanitizer), typeof(BoardService), typeof(TicketService), typeof(CommentService), typeof(ITicTacStore), typeof(TicTacService), typeof(TicTacCodeVault), typeof(INotificationStore), typeof(IDevOpsMailer), typeof(IDevOpsLinks), typeof(NotificationService), typeof(IMailSettingsStore), typeof(MailPasswordVault), typeof(MailSettingsService), typeof(ISmtpTransport), typeof(IAgentStore), typeof(AgentKeyVault), typeof(AgentSettingsService), typeof(RunToken), typeof(IGitHubClient), typeof(AgentService), typeof(AgentBrief) },
            service => Assert.Equal(ServiceLifetime.Singleton, Assert.Single(services, d => d.ServiceType == service && d.ServiceKey is null).Lifetime));
    }
}
