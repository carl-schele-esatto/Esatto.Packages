using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class NotificationMailJobTests
{
    private readonly InMemoryNotificationStore _store = new();
    private readonly FakeMailer _mailer = new();

    private NotificationService Service() =>
        new(_store, _mailer, new FakeLinks(), new FakeTimeProvider(new DateTimeOffset(2026, 12, 10, 12, 0, 0, TimeSpan.Zero)), NullLogger<NotificationService>.Instance);

    private static NotificationMailJob Job(NotificationService service) => new(service, NullLogger<NotificationMailJob>.Instance);

    [Fact]
    public void The_job_runs_every_ten_seconds_after_a_short_delay()
    {
        var job = Job(Service());

        Assert.Equal(TimeSpan.FromSeconds(10), job.Period);
        Assert.Equal(TimeSpan.FromSeconds(15), job.Delay);
    }

    [Fact]
    public async Task A_run_sends_the_pending_emails()
    {
        var service = Service();
        service.SaveEvent(NotificationEvents.TicketCreated, true, ["a@example.com"]);
        service.Handle(new TicketEvent(NotificationEvents.TicketCreated, 7, "Seven", "Anna"));

        await Job(service).RunJobAsync(default);

        Assert.Equal("a@example.com", Assert.Single(_mailer.Sent).To);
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
        var service = Service();
        service.SaveEvent(NotificationEvents.TicketCreated, true, ["a@example.com"]);
        service.Handle(new TicketEvent(NotificationEvents.TicketCreated, 7, "Seven", "Anna"));
        using var stop = new CancellationTokenSource();
        _mailer.DuringSend = _ => stop.Cancel();
        _mailer.Fails = new OperationCanceledException(stop.Token);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Job(service).RunJobAsync(stop.Token));
    }
}
