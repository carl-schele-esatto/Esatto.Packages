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

        builder.AddNotificationAsyncHandler<UmbracoApplicationStartingNotification, RunDevOpsMigration>();
    }
}
