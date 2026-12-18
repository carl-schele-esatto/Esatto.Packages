using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using Umbraco.Cms.Core.Composing;
using Umbraco.Cms.Core.DependencyInjection;
using Umbraco.Cms.Core.Notifications;
using Umbraco.Extensions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>Registers the DevOps services. The section and its views are in <c>umbraco-package.json</c>.</summary>
public sealed class DevOpsComposer : IComposer
{
    public void Compose(IUmbracoBuilder builder)
    {
        builder.Services.TryAddSingleton(TimeProvider.System);

        builder.Services.AddSingleton<IDevOpsStore, DevOpsStore>();
        builder.Services.AddSingleton<IDevOpsUsers, UmbracoDevOpsUsers>();

        // Added outright, not TryAdd: whatever else is registered, ticket text goes through this sanitizer.
        builder.Services.AddSingleton<IRichTextSanitizer, HtmlRichTextSanitizer>();

        builder.Services.AddSingleton<BoardService>();
        builder.Services.AddSingleton<TicketService>();
        builder.Services.AddSingleton<CommentService>();

        // The controller names this filter in a [ServiceFilter], so the container has to be able to build it.
        builder.Services.AddScoped<DevOpsSectionAccessFilter>();

        // Esatto only (Tic-Tac, notifications and mail, and later the agent's controls): a user group named in configuration.
        builder.Services.AddOptions<EsattoAccessOptions>().BindConfiguration(EsattoAccessOptions.SectionName);
        builder.Services.AddScoped<EsattoAccessFilter>();
        builder.Services.AddSingleton<IDevOpsRoles, DevOpsRoles>();

        // TicTac: an activity for each new card. The ticket service tells the handler; a background job makes the activity.
        builder.Services.AddOptions<TicTacOptions>().BindConfiguration(TicTacOptions.SectionName);
        builder.Services.AddSingleton<ITicTacStore, TicTacStore>();
        builder.Services.AddSingleton<TicTacCodeVault>();
        // One client for the whole site (the service is a singleton): its connections are recycled so a changed address is picked up.
        builder.Services.AddSingleton<ITicTacClient>(services => new TicTacClient(
            new HttpClient(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(2), AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(30) },
            services.GetRequiredService<IOptions<TicTacOptions>>()));
        builder.Services.AddSingleton<TicTacService>();
        builder.Services.AddSingleton<ITicketCreatedHandler>(services => services.GetRequiredService<TicTacService>());
        builder.Services.AddRecurringBackgroundJob<TicTacActivityJob>();

        // Email notifications: the services tell the handler what happens to a card; it queues the mail; a background job sends it through
        // the mail server saved on the Notifications tab, or else the site's own mail settings.
        builder.Services.AddHttpContextAccessor();
        builder.Services.AddSingleton<INotificationStore, NotificationStore>();
        builder.Services.AddSingleton<IMailSettingsStore, MailSettingsStore>();
        builder.Services.AddSingleton<MailPasswordVault>();
        builder.Services.AddSingleton<MailSettingsService>();
        builder.Services.AddSingleton<ISmtpTransport>(_ => new MailKitSmtpTransport());
        builder.Services.AddKeyedSingleton<IDevOpsMailer, UmbracoDevOpsMailer>(DevOpsMailer.SiteMailerKey);
        builder.Services.AddSingleton<IDevOpsMailer, DevOpsMailer>();
        builder.Services.AddSingleton<IDevOpsLinks, UmbracoDevOpsLinks>();
        builder.Services.AddSingleton<NotificationService>();
        builder.Services.AddSingleton<ITicketEventHandler>(services => services.GetRequiredService<NotificationService>());
        builder.Services.AddRecurringBackgroundJob<NotificationMailJob>();

        // The agent loop: runs on the board, a poll that follows them on GitHub, and the brief a workflow fetches (that controller is found by MVC).
        // Singletons all: the service keeps the queue's gate and the GitHub client its installation token in memory.
        builder.Services.AddSingleton<IAgentStore, AgentStore>();
        builder.Services.AddSingleton<AgentKeyVault>();
        builder.Services.AddSingleton<AgentSettingsService>();
        builder.Services.AddSingleton<RunToken>();
        builder.Services.AddSingleton<IGitHubClient>(services => new GitHubClient(
            CreateGitHubHttpClient(), services.GetRequiredService<AgentSettingsService>(), services.GetRequiredService<TimeProvider>()));
        builder.Services.AddSingleton<AgentService>();
        builder.Services.AddSingleton<AgentBrief>();
        builder.Services.AddRecurringBackgroundJob<AgentJob>();

        builder.AddNotificationAsyncHandler<UmbracoApplicationStartingNotification, RunDevOpsMigration>();
    }

    // One client for the whole site. Its connections are recycled so that a changed address is picked up; it follows no redirect (the
    // installation token must never be carried to wherever a reply points); a call takes 30 seconds at most.
    public static SocketsHttpHandler CreateGitHubHandler() => new() { PooledConnectionLifetime = TimeSpan.FromMinutes(2), AllowAutoRedirect = false };

    public static HttpClient CreateGitHubHttpClient() => new(CreateGitHubHandler()) { Timeout = TimeSpan.FromSeconds(30) };
}
