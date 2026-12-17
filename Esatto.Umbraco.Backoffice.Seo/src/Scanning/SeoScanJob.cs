using Esatto.Umbraco.Backoffice.Seo.Pages;
using Esatto.Umbraco.Backoffice.Seo.Persistence;
using Esatto.Umbraco.Backoffice.Seo.Settings;
using Microsoft.Extensions.DependencyInjection;
using Umbraco.Cms.Core.Sync;
using Umbraco.Cms.Infrastructure.BackgroundJobs;

namespace Esatto.Umbraco.Backoffice.Seo.Scanning;

/// <summary>
/// Starts the nightly scan of every site. Wakes every 15 minutes; a site is scanned once per night, in the
/// configured hour (server time). Runs only on the scheduling server, so load-balanced sites scan once.
/// </summary>
/// <remarks>
/// Derives from <see cref="RecurringBackgroundJobBase"/> instead of implementing <c>IRecurringBackgroundJob</c>
/// by hand: Umbraco 18 gave most of that interface default members, Umbraco 19 made every one abstract and
/// dropped the parameterless <c>RunJobAsync</c>. The base class has the same shape in both, so this one
/// source file loads on either.
/// </remarks>
public sealed class SeoScanJob(IServiceScopeFactory scopes, SettingsService settings, ISeoStore store, ScanCoordinator coordinator, TimeProvider time)
    : RecurringBackgroundJobBase(TimeSpan.FromMinutes(15))
{
    /// <summary>Two scheduled starts this close together are the same night.</summary>
    private static readonly TimeSpan SameNight = TimeSpan.FromHours(20);

    public override TimeSpan Delay => TimeSpan.FromMinutes(2);

    public override ServerRole[] ServerRoles => [ServerRole.Single, ServerRole.SchedulingPublisher];

    public override async Task RunJobAsync(CancellationToken cancellationToken)
    {
        if (cancellationToken.IsCancellationRequested) return;

        var s = (await settings.GetAsync()).Settings;
        if (!s.Schedule.Enabled) return;

        IReadOnlyList<SiteInfo> sites;
        await using (var scope = scopes.CreateAsyncScope())
            sites = await scope.ServiceProvider.GetRequiredService<IPageSource>().GetSitesAsync();

        var now = time.GetLocalNow();
        foreach (var site in sites)
        {
            // The host is stopping: leave the rest for the next wake-up rather than start scans into a shutdown.
            if (cancellationToken.IsCancellationRequested) return;

            var last = (await store.GetScansAsync(site.Key, 20)).FirstOrDefault(x => x.Trigger == ScanTrigger.Scheduled)?.StartedUtc;
            if (ScheduleDue(s, now, last)) coordinator.TryStart(site.Key, ScanTrigger.Scheduled, "Scheduled", requestBase: null);
        }
    }

    public static bool ScheduleDue(SeoSettings s, DateTimeOffset nowLocal, DateTime? lastScheduledStartUtc)
        => s.Schedule.Enabled
            && nowLocal.Hour == s.Schedule.Hour
            && (lastScheduledStartUtc is null || nowLocal.UtcDateTime - lastScheduledStartUtc.Value >= SameNight);
}
