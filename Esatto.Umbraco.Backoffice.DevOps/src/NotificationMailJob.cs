using Microsoft.Extensions.Logging;
using Umbraco.Cms.Infrastructure.BackgroundJobs;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Every 10 seconds: sends the emails that are waiting (<see cref="NotificationService.ProcessPendingAsync"/>). Umbraco runs it on the scheduling
/// server only, so a load-balanced site does not send an email twice; the service claims each row as well.
/// </summary>
public sealed class NotificationMailJob(NotificationService service, ILogger<NotificationMailJob> logger)
    : RecurringBackgroundJobBase(NotificationConstants.JobPeriod)
{
    public override TimeSpan Delay => TimeSpan.FromSeconds(15);

    public override async Task RunJobAsync(CancellationToken cancellationToken)
    {
        try
        {
            await service.ProcessPendingAsync(cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogError(exception, "Sending the notification emails failed unexpectedly; it runs again at the next interval.");
        }
    }
}
