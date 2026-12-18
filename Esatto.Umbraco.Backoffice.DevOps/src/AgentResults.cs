using System.Text.Json;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The parsed <c>agent-writer</c> check run (contract C3). <paramref name="Status"/> is <c>done</c> or <c>cannot</c>.</summary>
public sealed record WriterResult(string Status, string? Reason, string SummarySv, IReadOnlyList<string> Pages, double CostUsd);

/// <summary>
/// Parsers of the JSON the agent's check runs carry (contract C3). The text comes from a model and goes through GitHub, so nothing about it
/// is trusted: anything missing, malformed or outside the contract is <c>null</c>, and the rules treat null as "no result", never as approval.
/// </summary>
public static class AgentResults
{
    public const int SummaryMaxLength = 400;
    public const int TestSetMaxChanges = 50;
    private const int ConflictReasonMaxLength = 200;
    private const int FailedUrlMaxLength = 300;

    private static readonly string[] Verdicts = ["approve", "changes", "escalate"];

    private static readonly JsonDocumentOptions Options = new() { MaxDepth = 16 };

    /// <summary>
    /// The review for <paramref name="headSha"/> made by the run <paramref name="runId"/>, or null when the text is unusable or is another run's.
    /// A review that says <c>approve</c> but lists an important finding contradicts itself and is taken as <c>escalate</c>. A finding without a
    /// recognisable severity counts as important.
    /// </summary>
    public static ReviewFacts? ParseReview(string? json, string headSha, int runId)
    {
        if (Root(json) is not { } root || !IsRun(root, runId)) return null;

        if (!root.TryGetProperty("verdict", out var verdictElement) || verdictElement.ValueKind != JsonValueKind.String) return null;
        var verdict = verdictElement.GetString()!.Trim().ToLowerInvariant();
        if (!Verdicts.Contains(verdict)) return null;

        var important = 0;
        if (root.TryGetProperty("findings", out var findings) && findings.ValueKind != JsonValueKind.Null)
        {
            if (findings.ValueKind != JsonValueKind.Array) return null;
            foreach (var finding in findings.EnumerateArray())
            {
                var severity = finding.ValueKind == JsonValueKind.Object && finding.TryGetProperty("severity", out var s) && s.ValueKind == JsonValueKind.String
                    ? s.GetString()!.Trim()
                    : null;
                if (!string.Equals(severity, "minor", StringComparison.OrdinalIgnoreCase)) important++;
            }
        }

        if (verdict == "approve" && important > 0) verdict = "escalate";

        return new ReviewFacts(verdict, Round(root), important, headSha, Cost(root));
    }

    /// <summary>
    /// The result of the run <paramref name="runId"/>'s writer, or null when the text is unusable or is another run's. The Swedish summary is cut
    /// to <see cref="SummaryMaxLength"/> characters.
    /// </summary>
    public static WriterResult? ParseWriter(string? json, int runId)
    {
        if (Root(json) is not { } root || !IsRun(root, runId)) return null;

        if (!root.TryGetProperty("status", out var statusElement) || statusElement.ValueKind != JsonValueKind.String) return null;
        var status = statusElement.GetString()!.Trim().ToLowerInvariant();
        if (status is not ("done" or "cannot")) return null;

        var pages = new List<string>();
        if (root.TryGetProperty("pages", out var pagesElement) && pagesElement.ValueKind == JsonValueKind.Array)
            foreach (var page in pagesElement.EnumerateArray())
                if (page.ValueKind == JsonValueKind.String && page.GetString() is { Length: > 0 } text)
                    pages.Add(text);

        return new WriterResult(status, Text(root, "reason"), Cut(Text(root, "summarySv") ?? string.Empty, SummaryMaxLength), pages, Cost(root));
    }

    /// <summary>
    /// The result of a rebuild of Test, or null when it is unusable. A rebuild that did not deploy never passed the smoke check, whatever it says.
    /// A set that deployed has to say how the smoke check went: silence is not a pass.
    /// </summary>
    public static TestSetResult? ParseTestRebuild(string? json)
    {
        if (Root(json) is not { } root) return null;

        if (Text(root, "setId") is not { } setId || !IsSetId(setId)) return null;
        if (!root.TryGetProperty("deployed", out var deployedElement) || deployedElement.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return null;
        var deployed = deployedElement.GetBoolean();

        if (Tickets(root, "included") is not { } included) return null;

        var conflicts = new List<(int, string)>();
        if (root.TryGetProperty("conflicts", out var conflictsElement) && conflictsElement.ValueKind != JsonValueKind.Null)
        {
            if (conflictsElement.ValueKind != JsonValueKind.Array) return null;
            foreach (var conflict in conflictsElement.EnumerateArray())
            {
                if (conflict.ValueKind != JsonValueKind.Object) return null;
                if (!conflict.TryGetProperty("ticketId", out var id) || id.ValueKind != JsonValueKind.Number || !id.TryGetInt32(out var ticketId) || ticketId <= 0) return null;
                if (Text(conflict, "reason") is not { } reason) return null;
                if (conflicts.All(known => known.Item1 != ticketId)) conflicts.Add((ticketId, NotificationMail.OneLine(reason, ConflictReasonMaxLength)));
            }
        }

        var smokeOk = false;
        string? failedUrl = null;
        if (root.TryGetProperty("smoke", out var smoke) && smoke.ValueKind == JsonValueKind.Object)
        {
            if (smoke.TryGetProperty("ok", out var ok) && ok.ValueKind is JsonValueKind.True or JsonValueKind.False) smokeOk = deployed && ok.GetBoolean();
            else if (deployed) return null;

            if (!smokeOk && Text(smoke, "failedUrl") is { } url && NotificationMail.OneLine(url, FailedUrlMaxLength) is { Length: > 0 } clean) failedUrl = clean;
        }
        else if (deployed)
        {
            return null;
        }

        return new TestSetResult(setId, included, conflicts, deployed, smokeOk, failedUrl);
    }

    // A ticket's branch and pull request outlive a run, so a rerun finds the results of the one before it on the same commit: a result counts
    // only for the run it says it is for (contract C3, `runId`). One that does not say, or says another, is not this run's.
    private static bool IsRun(JsonElement root, int runId) =>
        root.TryGetProperty("runId", out var id) && id.ValueKind == JsonValueKind.Number && id.TryGetInt32(out var value) && value == runId;

    private static bool IsSetId(string text) =>
        text.Length == AgentConstants.SetIdLength && text.All(c => c is (>= '0' and <= '9') or (>= 'a' and <= 'f'));

    // A required array of ticket numbers: positive whole numbers, repeats dropped, no more than a test set can hold. Anything else is null.
    private static IReadOnlyList<int>? Tickets(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var array) || array.ValueKind != JsonValueKind.Array) return null;
        var tickets = new List<int>();
        foreach (var element in array.EnumerateArray())
        {
            if (element.ValueKind != JsonValueKind.Number || !element.TryGetInt32(out var id) || id <= 0) return null;
            if (!tickets.Contains(id)) tickets.Add(id);
            if (tickets.Count > TestSetMaxChanges) return null;
        }
        return tickets;
    }

    private static JsonElement? Root(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            // The document is deliberately not disposed: it is small and short-lived, and the element is returned to the caller.
            var root = JsonDocument.Parse(json, Options).RootElement;
            return root.ValueKind == JsonValueKind.Object ? root : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string? Text(JsonElement root, string name) =>
        root.TryGetProperty(name, out var element) && element.ValueKind == JsonValueKind.String ? element.GetString() : null;

    private static int Round(JsonElement root) =>
        root.TryGetProperty("round", out var round) && round.ValueKind == JsonValueKind.Number && round.TryGetInt32(out var value) ? Math.Max(0, value) : 0;

    private static double Cost(JsonElement root) =>
        root.TryGetProperty("costUsd", out var cost) && cost.ValueKind == JsonValueKind.Number && cost.TryGetDouble(out var value) && double.IsFinite(value)
            ? Math.Max(0, value)
            : 0;

    // Never cut between the two halves of a surrogate pair.
    private static string Cut(string text, int max)
    {
        if (text.Length <= max) return text;
        return char.IsHighSurrogate(text[max - 1]) ? text[..(max - 1)] : text[..max];
    }
}
