using Microsoft.Extensions.Logging;
using Umbraco.Cms.Infrastructure.BackgroundJobs;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Every 5 seconds: makes the Tic-Tac activity of each card that is waiting for one (<see cref="TicTacService.ProcessPendingAsync"/>). Umbraco
/// runs it on the scheduling server only, so a load-balanced site does not make an activity twice; the service claims each row as well.
/// </summary>
public sealed class TicTacActivityJob(TicTacService service, ILogger<TicTacActivityJob> logger)
    : RecurringBackgroundJobBase(TicTacConstants.JobPeriod)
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
            logger.LogError(exception, "Making the TicTac activities failed unexpectedly; it runs again at the next interval.");
        }
    }
}
