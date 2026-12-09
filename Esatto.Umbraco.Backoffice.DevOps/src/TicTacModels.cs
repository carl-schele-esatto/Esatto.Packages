namespace Esatto.Umbraco.Backoffice.DevOps;

// What the TicTac endpoints send and take. The API code is in none of the answers: it can only be sent in, never read back.

/// <summary>One row of the list: an activity made (or to be made, or failed) for a card.</summary>
public sealed record TicTacActivityView(
    int Id,
    int TicketId,
    string TicketTitle,
    string Name,
    string? ActivityId,
    string ProjectName,
    string State,
    string? Error,
    DateTime CreatedUtc,
    DateTime ChangedUtc);

/// <summary>The options and the list. <c>Enabled</c> is what counts: on, with a readable code and a project.</summary>
public sealed record TicTacOverview(bool CodeIsSet, bool Enabled, string? ProjectId, string? ProjectName, IReadOnlyList<TicTacActivityView> Activities);

public sealed record TicTacProjectOption(string Id, string Name);

public sealed record TicTacTestResult(bool Ok, string Message);

public sealed record SaveTicTacOptionsRequest(bool Enabled, string? ProjectId);

public sealed record SaveTicTacCodeRequest(string? Code);
