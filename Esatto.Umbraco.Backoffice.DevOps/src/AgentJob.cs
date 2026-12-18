using Microsoft.Extensions.Logging;
using Umbraco.Cms.Infrastructure.BackgroundJobs;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Every 30 seconds, while any run is active: starts what is queued, reads what GitHub says about the runs, merges what the client and Esatto
/// have approved, and keeps Test as <c>main</c> plus what is waiting there. Nothing is asked of GitHub when no run is active. Umbraco runs it on
/// the scheduling server only; the agent assumes one site instance (see <see cref="AgentService"/>). A step that fails is logged and the next
/// step still runs; the next tick tries again. Only shutting down stops it.
/// </summary>
public sealed class AgentJob(AgentService agent, IAgentStore store, ILogger<AgentJob> logger)
    : RecurringBackgroundJobBase(AgentConstants.JobPeriod)
{
    public override TimeSpan Delay => TimeSpan.FromSeconds(20);

    public override async Task RunJobAsync(CancellationToken cancellationToken)
    {
        try
        {
            if (store.InTransaction(data => data.Active()).Count == 0) return;
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogError(exception, "The agent's runs could not be read; it tries again at the next tick.");
            return;
        }

        await Step("starting what is queued", agent.DispatchQueuedAsync, cancellationToken);
        await Step("reading the runs from GitHub", agent.ReconcileAsync, cancellationToken);
        await Step("merging what is approved", agent.MergeReadyAsync, cancellationToken);
        await Step("rebuilding Test", agent.RebuildTestAsync, cancellationToken);
    }

    private async Task Step(string what, Func<CancellationToken, Task> step, CancellationToken cancellationToken)
    {
        try
        {
            await step(cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogError(exception, "The agent failed while {Step}; the other steps still run, and this one is tried again at the next tick.", what);
        }
    }
}
