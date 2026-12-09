using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class TicTacActivityJobTests
{
    private readonly InMemoryTicTacStore _store = new();
    private readonly FakeTicTacClient _client = new();

    private TicTacService Service() =>
        new(_store, _client, new TicTacCodeVault(new EphemeralDataProtectionProvider()), new FakeTimeProvider(new DateTimeOffset(2026, 12, 9, 12, 0, 0, TimeSpan.Zero)), NullLogger<TicTacService>.Instance);

    private static TicTacActivityJob Job(TicTacService service) => new(service, NullLogger<TicTacActivityJob>.Instance);

    [Fact]
    public void The_job_runs_every_five_seconds_after_a_short_delay()
    {
        var job = Job(Service());

        Assert.Equal(TimeSpan.FromSeconds(5), job.Period);
        Assert.Equal(TimeSpan.FromSeconds(15), job.Delay);
    }

    [Fact]
    public async Task A_run_makes_the_pending_activities()
    {
        _client.Projects.Add(new TicTacProject("P1", "Alpha", true));
        var service = Service();
        service.SaveCode("code");
        await service.SaveOptionsAsync(true, "P1", default);
        service.TicketCreated(7, "Seven");

        await Job(service).RunJobAsync(default);

        Assert.Equal("7 - Seven", Assert.Single(_client.Created).Name);
    }

    [Fact]
    public async Task A_run_that_hits_an_error_is_logged_and_does_not_throw_so_the_next_run_happens()
    {
        _store.FailReads = true; // the database is down

        await Job(Service()).RunJobAsync(default);
    }

    [Fact]
    public async Task A_stopped_run_is_not_swallowed()
    {
        _client.Projects.Add(new TicTacProject("P1", "Alpha", true));
        var service = Service();
        service.SaveCode("code");
        await service.SaveOptionsAsync(true, "P1", default);
        service.TicketCreated(7, "Seven");
        using var stop = new CancellationTokenSource();
        _client.BeforeCreate = stop.Cancel;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Job(service).RunJobAsync(stop.Token));
    }
}
