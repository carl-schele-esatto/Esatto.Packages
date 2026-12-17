using Esatto.Umbraco.Backoffice.Seo.Pages;
using Esatto.Umbraco.Backoffice.Seo.Persistence;
using Esatto.Umbraco.Backoffice.Seo.Scanning;
using Esatto.Umbraco.Backoffice.Seo.Settings;
using Esatto.Umbraco.Backoffice.Seo.Tests.Support;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using NSubstitute;
using Umbraco.Cms.Core.Sync;
using Umbraco.Cms.Infrastructure.BackgroundJobs;
using Xunit;

namespace Esatto.Umbraco.Backoffice.Seo.Tests;

public class SeoScanJobTests
{
    private static readonly DateTimeOffset ThreeAm = new(2026, 11, 9, 3, 10, 0, TimeSpan.Zero);
    private static SeoSettings On(int hour = 3) => new() { Schedule = new ScheduleSettings { Enabled = true, Hour = hour } };

    [Fact]
    public void Due_at_the_hour() => Assert.True(SeoScanJob.ScheduleDue(On(), ThreeAm, null));

    [Fact]
    public void Not_due_at_another_hour() => Assert.False(SeoScanJob.ScheduleDue(On(4), ThreeAm, null));

    [Fact]
    public void Not_due_twice_the_same_night()
        => Assert.False(SeoScanJob.ScheduleDue(On(), ThreeAm, ThreeAm.UtcDateTime.AddMinutes(-9)));

    [Fact]
    public void Due_again_the_next_night()
        => Assert.True(SeoScanJob.ScheduleDue(On(), ThreeAm, ThreeAm.UtcDateTime.AddDays(-1)));

    [Fact]
    public void Not_due_when_disabled()
        => Assert.False(SeoScanJob.ScheduleDue(new SeoSettings { Schedule = new ScheduleSettings { Enabled = false, Hour = 3 } }, ThreeAm, null));

    // ---- The job as Umbraco's scheduler sees it ----------------------------------------------------
    // Umbraco 19 made every member of IRecurringBackgroundJob abstract; a job that misses one fails when the
    // site starts. These run against whichever Umbraco the test project is built for (18 and 19).

    [Fact]
    public async Task Has_every_member_the_scheduler_reads()
    {
        var h = new Harness();
        IRecurringBackgroundJob job = h.Job;

        Assert.Equal(TimeSpan.FromMinutes(15), job.Period);
        Assert.Equal(TimeSpan.FromMinutes(2), job.Delay);
        Assert.True(job.IgnoredDelay > TimeSpan.Zero);
        Assert.Equal([ServerRole.Single, ServerRole.SchedulingPublisher], job.ServerRoles);
        job.PeriodChanged += (_, _) => { };
        job.IgnoredDelayChanged += (_, _) => { };

        await job.RunJobAsync(CancellationToken.None);
    }

    [Fact]
    public async Task Does_nothing_when_the_schedule_is_off()
    {
        var h = new Harness();
        await h.Settings.SaveAsync(new SeoSettings { Schedule = new ScheduleSettings { Enabled = false, Hour = 3 } });

        await h.Job.RunJobAsync(CancellationToken.None);

        _ = h.Source.DidNotReceive().GetSitesAsync();
        Assert.False(h.Coordinator.IsRunning(Rig.Site));
    }

    [Fact]
    public async Task Does_nothing_when_the_host_is_already_stopping()
    {
        var h = new Harness();
        using var stopping = new CancellationTokenSource();
        await stopping.CancelAsync();

        await h.Job.RunJobAsync(stopping.Token);

        _ = h.Source.DidNotReceive().GetSitesAsync();
        Assert.False(h.Coordinator.IsRunning(Rig.Site));
    }

    [Fact]
    public async Task Starts_the_scan_of_a_site_that_is_due()
    {
        using var h = new Harness { HoldScans = true };

        await h.Job.RunJobAsync(CancellationToken.None);

        Assert.True(h.Coordinator.IsRunning(Rig.Site));
    }

    [Fact]
    public async Task Does_not_start_a_scan_that_already_ran_tonight()
    {
        using var h = new Harness { HoldScans = true };
        h.Store.Scans.Add(new ScanEntity { SiteKey = Rig.Site, Trigger = ScanTrigger.Scheduled, StartedUtc = ThreeAm.UtcDateTime.AddMinutes(-9) });

        await h.Job.RunJobAsync(CancellationToken.None);

        Assert.False(h.Coordinator.IsRunning(Rig.Site));
    }

    /// <summary>
    /// The job over an in-memory store with one site, at 03:10 server time. With <see cref="HoldScans"/> a started
    /// scan stays "running" (its scope is never handed out until disposal), so a test can see that one was started.
    /// </summary>
    private sealed class Harness : IDisposable
    {
        private readonly ManualResetEventSlim _release = new();
        private readonly Rig _rig = new();

        public bool HoldScans { get; init; }
        public TestStore Store => _rig.Store;
        public SettingsService Settings => _settings ??= _rig.Settings();
        public IPageSource Source { get; }
        public ScanCoordinator Coordinator => _coordinator ??= new ScanCoordinator(ScanScopes(), NullLogger<ScanCoordinator>.Instance);
        public SeoScanJob Job => _job ??= new SeoScanJob(
            new ServiceCollection().AddSingleton(Source).BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(),
            Settings, Store, Coordinator, new FakeTimeProvider(ThreeAm));

        private SettingsService? _settings;
        private ScanCoordinator? _coordinator;
        private SeoScanJob? _job;

        public Harness() => Source = _rig.Source();

        private IServiceScopeFactory ScanScopes()
        {
            var scopes = Substitute.For<IServiceScopeFactory>();
            scopes.CreateScope().Returns(_ =>
            {
                if (HoldScans) _release.Wait(TimeSpan.FromSeconds(10));
                throw new InvalidOperationException("No scan runner in this test.");
            });
            return scopes;
        }

        public void Dispose() => _release.Set();
    }
}
