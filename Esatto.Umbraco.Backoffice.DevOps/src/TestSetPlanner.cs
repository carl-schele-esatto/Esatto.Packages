using System.Security.Cryptography;
using System.Text;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// What a rebuild of Test did (contract C3, <c>agent-test-rebuild</c>). <paramref name="SetId"/> is the id the rebuild was asked for;
/// <paramref name="Included"/> is what actually went in (a change that conflicted is not in it).
/// </summary>
public sealed record TestSetResult(
    string SetId,
    IReadOnlyList<int> Included,
    IReadOnlyList<(int TicketId, string Reason)> Conflicts,
    bool Deployed,
    bool SmokeOk,
    string? FailedUrl)
{
    /// <summary>The set was built, deployed and its pages answered: this is what is on Test.</summary>
    public bool Verified => Deployed && SmokeOk;
}

/// <summary>
/// The next set for Test. <paramref name="Branches"/> are in join order. <paramref name="Excluded"/> are candidates the plan leaves out (a
/// conflict, or held back after a failed rebuild so the culprit can be found). <paramref name="RebuildDue"/> is whether to start a rebuild now.
/// </summary>
public sealed record TestSetPlan(string SetId, IReadOnlyList<(int TicketId, string Branch)> Branches, bool RebuildDue, IReadOnlyList<int> Excluded);

/// <summary>
/// Decides what Test should hold. Pure: no clock, no GitHub, no store. Test is rebuilt as <c>main</c> plus every change that has joined, in the
/// order they joined; a rebuild starts a while after the last change joined (so several that arrive together are built once) and never while
/// another one runs. When a rebuild fails, the changes that were already verified stay, and the new ones are tried one at a time in join order,
/// so the one that broke Test can be named.
/// </summary>
public static class TestSetPlanner
{
    /// <param name="force">A person asked for a rebuild: the set is built again even if it is the one that is already there or has just failed.</param>
    public static TestSetPlan Plan(IReadOnlyList<AgentRunEntity> candidates, TestSetResult? lastResult, bool rebuildRunning, DateTime now, TimeSpan batch, bool force = false)
    {
        var members = candidates
            .Where(run => run.JoinedTestUtc is not null && (run.State == AgentStates.InReview || run.State == AgentStates.OnTest))
            .OrderBy(run => run.JoinedTestUtc)
            .ThenBy(run => run.Id)
            .ToList();

        var excluded = new HashSet<int>();

        // A change that did not merge into the last set stays out while the change it clashed with is still in. A clash with something that is not
        // another change (main) names nobody, so nothing the set does can clear it: it stays out until an Esatto person reruns it.
        if (lastResult is not null)
        {
            foreach (var (ticketId, reason) in lastResult.Conflicts)
            {
                if (members.All(run => run.TicketId != ticketId)) continue;
                var blocker = AgentReasons.BlockerOf(reason);
                if (blocker is null || members.Any(run => run.TicketId == blocker && run.TicketId != ticketId)) excluded.Add(ticketId);
            }
            members.RemoveAll(run => excluded.Contains(run.TicketId));
        }

        // After a failure: what is on Test (verified) stays; of the new changes that were in the failed set only the oldest is tried again, and
        // the others wait for it. A single new change that fails has nobody else to blame, so the service fails that one (see AgentService).
        if (lastResult is { Verified: false })
        {
            var fresh = members.Where(run => run.State == AgentStates.InReview).ToList();
            var freshInTheFailedSet = fresh.Where(run => lastResult.Included.Contains(run.TicketId)).ToList();
            if (freshInTheFailedSet.Count > 1)
            {
                var keep = freshInTheFailedSet[0];
                foreach (var run in fresh.Where(run => run != keep)) excluded.Add(run.TicketId);
                members.RemoveAll(run => run.State == AgentStates.InReview && run != keep);
            }
        }

        var setId = IdOf(members);
        var branches = members.Select(run => (run.TicketId, run.Branch)).ToList();
        var excludedInOrder = candidates
            .Where(run => excluded.Contains(run.TicketId))
            .OrderBy(run => run.JoinedTestUtc)
            .ThenBy(run => run.Id)
            .Select(run => run.TicketId)
            .ToList();

        return new TestSetPlan(setId, branches, IsDue(members, setId, lastResult, rebuildRunning, now, batch, force), excludedInOrder);
    }

    private static bool IsDue(IReadOnlyList<AgentRunEntity> members, string setId, TestSetResult? last, bool running, DateTime now, TimeSpan batch, bool force)
    {
        if (running) return false;
        if (force) return members.Count > 0;
        if (last is null && members.Count == 0) return false; // Test was never built and there is nothing to put on it
        if (last?.SetId == setId) return false; // this set is already there (or has just failed: the service deals with that)

        // Only a new change waits: others may be about to join with it. A set that merely got smaller has nobody to wait for.
        var newest = members.Where(run => run.State == AgentStates.InReview).Select(run => run.JoinedTestUtc).Max();
        return newest is null || now - newest.Value >= batch;
    }

    /// <summary>
    /// Twelve lowercase hex characters from the branches and the commits they are at, in join order. The commit is part of it so that a change
    /// that got a new commit is a different set and is built again; when it joined is not, only its place in line.
    /// </summary>
    internal static string IdOf(IEnumerable<AgentRunEntity> inOrder)
    {
        var text = string.Join('\n', inOrder.Select(run => $"{run.Branch}@{run.HeadSha}"));
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text)))[..AgentConstants.SetIdLength].ToLowerInvariant();
    }
}
