using System.Text.Json.Serialization;

namespace Esatto.Umbraco.Backoffice.DevOps;

// The brief of contract C2. The names are written out because the workflow's scripts read them: a rename must not follow a serializer setting.

public sealed record BriefPicture(
    [property: JsonPropertyName("id")] int Id,
    [property: JsonPropertyName("mime")] string Mime,
    [property: JsonPropertyName("base64")] string Base64);

public sealed record BriefComment(
    [property: JsonPropertyName("author")] string Author,
    [property: JsonPropertyName("text")] string Text);

public sealed record BriefRules(
    [property: JsonPropertyName("allow")] IReadOnlyList<string> Allow,
    [property: JsonPropertyName("deny")] IReadOnlyList<string> Deny,
    [property: JsonPropertyName("maxChangedLines")] int MaxChangedLines);

/// <summary>
/// What one workflow run is told about its ticket: plain text and pictures, the comments, what the client asked to have changed last time, and
/// the hard rules. Nothing else about the site, and never another ticket.
/// </summary>
public sealed record Brief(
    [property: JsonPropertyName("role")] string Role,
    [property: JsonPropertyName("ticketId")] int TicketId,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("descriptionText")] string DescriptionText,
    [property: JsonPropertyName("acceptanceText")] string AcceptanceText,
    [property: JsonPropertyName("pictures")] IReadOnlyList<BriefPicture> Pictures,
    [property: JsonPropertyName("comments")] IReadOnlyList<BriefComment> Comments,
    [property: JsonPropertyName("feedback")] IReadOnlyList<string> Feedback,
    [property: JsonPropertyName("rules")] BriefRules Rules);

public enum BriefOutcome
{
    Ok,

    /// <summary>The token is not one of this site's, has run out, or is for another run.</summary>
    Forbidden,

    NotFound,

    /// <summary>The run has ended (or its ticket is gone): the token stops working with it.</summary>
    Gone,
}

public sealed record BriefResult(BriefOutcome Outcome, Brief? Brief = null);

/// <summary>
/// Builds the brief for a run, for the token that names it. It reads only: the run, its ticket and its comments. The caller (an anonymous
/// endpoint) has nothing but the token, so the token is checked first and is the only way in.
/// </summary>
public sealed class AgentBrief(IAgentStore store, IDevOpsStore tickets, IDevOpsUsers users, RunToken tokens)
{
    private const int MaxComments = 30;
    private const int MaxFeedback = 3;

    public BriefResult Build(int runId, string? token)
    {
        if (tokens.Validate(token) is not { } claims || !RunToken.SameRun(claims.RunId, runId))
            return new BriefResult(BriefOutcome.Forbidden);

        if (store.InTransaction(data => data.Run(runId)) is not { } run) return new BriefResult(BriefOutcome.NotFound);
        if (run.State is AgentStates.Live or AgentStates.Failed or AgentStates.NeedsChanges) return new BriefResult(BriefOutcome.Gone);

        var (ticket, comments) = tickets.InTransaction(data => (data.Ticket(run.TicketId), data.Comments(run.TicketId)));
        if (ticket is null) return new BriefResult(BriefOutcome.Gone);

        var pictures = new List<BriefPicture>();
        var description = BriefText.FromHtml(ticket.Description, pictures);
        var acceptance = BriefText.FromHtml(ticket.AcceptanceCriteria, pictures);

        var isFeedback = (DevOpsCommentEntity comment) => comment.Text.StartsWith(AgentConstants.NeedsChangesPrefix, StringComparison.Ordinal);
        var feedback = comments.Where(isFeedback)
            .Select(comment => BriefText.Plain(comment.Text[AgentConstants.NeedsChangesPrefix.Length..]))
            .Where(text => text.Length > 0)
            .TakeLast(MaxFeedback)
            .ToList();

        var recent = comments.Where(comment => !isFeedback(comment)).TakeLast(MaxComments).ToList();
        var names = users.Names(recent.Select(comment => comment.AuthorKey));
        var shown = recent
            .Select(comment => new BriefComment(names.TryGetValue(comment.AuthorKey, out var name) ? BriefText.Line(name) : "Unknown user", BriefText.Plain(comment.Text)))
            .ToList();

        var rules = new BriefRules(AgentRules.Allow, AgentRules.Deny, AgentRules.MaxChangedLines);
        return new BriefResult(BriefOutcome.Ok, new Brief(claims.Role, ticket.Id, BriefText.Line(ticket.Title), description, acceptance, pictures, shown, feedback, rules));
    }
}
