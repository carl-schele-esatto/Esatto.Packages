using System.Text;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The mail the agent loop sends. For the client (<see cref="NotificationEvents.AgentReadyOnTest"/>, <see cref="NotificationEvents.AgentLive"/>)
/// it is Swedish, short and plain: the change, what to do, where to look. Never a file name, a cost, a token, the pull request or any other
/// word from the machinery, and never the reason (that is for Esatto). For Esatto (<see cref="NotificationEvents.AgentNeedsChanges"/>,
/// <see cref="NotificationEvents.AgentFailed"/>) it is English and says why. Everything a person wrote is encoded, a subject is one line, and
/// the body always fits its column.
/// </summary>
public static class AgentTexts
{
    private const int MaxLinks = 5;

    /// <summary>One look: how many Test links, how long a reason, how long a title. If a body does not fit, the next, smaller look is tried.</summary>
    private static readonly (int Links, int Reason, int Title)[] Fits = [(MaxLinks, 500, DevOpsConstants.TitleMaxLength), (1, 200, 100), (0, 0, 40)];

    /// <summary>
    /// What a client is told of a run's reason: a plain Swedish note for the few that are theirs, nothing for the rest. A reason is English and
    /// internal (it can hold GitHub's words, a file name or what a model wrote), so it is Esatto's; the client has the state's own label.
    /// </summary>
    public static string? ClientNote(string? reason) => reason switch
    {
        null => null,
        AgentReasons.WaitingForAgent => "Väntar på tur.",
        AgentReasons.ChangeUpdatedApproveAgain => "Ändringen har uppdaterats. Titta på den igen och godkänn den när den ligger på testsidan.",
        AgentReasons.ChangeUpdated => "Ändringen har uppdaterats och granskas igen.",
        AgentReasons.TakenOffTest => "Pausad. Vi hör av oss.",
        AgentReasons.WaitingForApproval or AgentReasons.WaitingForCheck or AgentReasons.WaitingForMergeable => "Godkänd. Väntar på sista kontrollen innan den publiceras.",
        AgentReasons.Merging => "Publiceras just nu.",
        _ when AgentReasons.IsConflict(reason) => "Väntar på att en annan ändring ska bli klar.",
        _ => null,
    };

    public static string Subject(string kind, string? ticketTitle)
    {
        var title = NotificationMail.OneLine(ticketTitle, DevOpsConstants.TitleMaxLength);
        var subject = kind switch
        {
            NotificationEvents.AgentReadyOnTest => $"Redo att granska: {title}",
            NotificationEvents.AgentLive => $"Nu är det live: {title}",
            NotificationEvents.AgentNeedsChanges => $"[DevOps] The client asked for changes: {title}",
            NotificationEvents.AgentFailed => $"[DevOps] The agent could not finish: {title}",
            NotificationEvents.AgentApproved => $"[DevOps] The client approved: {title}",
            _ => $"[DevOps] {title}",
        };
        return NotificationMail.Cut(subject, NotificationConstants.SubjectMaxLength);
    }

    /// <summary>The body as HTML. <paramref name="testLinks"/> only matter for <see cref="NotificationEvents.AgentReadyOnTest"/>; <paramref name="reason"/> only for the Esatto events.</summary>
    public static string Body(string kind, string? ticketTitle, IReadOnlyList<string>? testLinks, string? ticketLink, string? reason)
    {
        var links = WebLinks(testLinks);
        var board = NotificationMail.BoardLink(ticketLink);

        foreach (var (linkCount, reasonLength, titleLength) in Fits)
        {
            var body = Compose(
                kind,
                NotificationMail.OneLine(ticketTitle, titleLength),
                links.Take(linkCount).ToList(),
                board,
                NotificationMail.OneLine(reason, reasonLength));
            if (body.Length <= NotificationConstants.BodyMaxLength) return body;
        }

        // Only a long address of the site itself can still be too much: send the words without the link rather than nothing.
        return Compose(kind, NotificationMail.OneLine(ticketTitle, 40), [], null, string.Empty);
    }

    private static string Compose(string kind, string title, IReadOnlyList<string> testLinks, string? board, string reason)
    {
        var enc = NotificationMail.Enc;
        var body = new StringBuilder();
        body.Append($"<p><strong>{enc(title)}</strong></p>");

        switch (kind)
        {
            case NotificationEvents.AgentReadyOnTest:
                body.Append("<p>Ändringen är klar och ligger nu på testsidan. Titta igenom den och godkänn den, eller be om ändringar.</p>");
                if (testLinks.Count > 0)
                {
                    body.Append("<p>Se ändringen här:</p><ul>");
                    foreach (var link in testLinks) body.Append($"<li><a href=\"{enc(link)}\">{enc(link)}</a></li>");
                    body.Append("</ul>");
                }

                if (board is not null) body.Append($"<p><a href=\"{enc(board)}\">Öppna ärendet</a></p>");
                break;

            case NotificationEvents.AgentLive:
                body.Append("<p>Ändringen är godkänd och nu publicerad på webbplatsen.</p>");
                if (board is not null) body.Append($"<p><a href=\"{enc(board)}\">Öppna ärendet</a></p>");
                break;

            case NotificationEvents.AgentNeedsChanges:
                body.Append("<p>The client asked for changes. The change has left Test and waits for you.</p>");
                AppendEsattoEnding(body, board, reason);
                break;

            case NotificationEvents.AgentApproved:
                body.Append("<p>The client approved the change on Test. It goes live as soon as the merge's conditions are met (in the default mode that includes your approval of the pull request on GitHub).</p>");
                AppendEsattoEnding(body, board, reason);
                break;

            default:
                body.Append("<p>The agent could not finish this change.</p>");
                AppendEsattoEnding(body, board, reason);
                break;
        }

        return body.ToString();
    }

    private static void AppendEsattoEnding(StringBuilder body, string? board, string reason)
    {
        if (reason.Length > 0) body.Append($"<p>Reason: {NotificationMail.Enc(reason)}</p>");
        if (board is not null) body.Append($"<p><a href=\"{NotificationMail.Enc(board)}\">Open the board</a></p>");
    }

    // Each web address once, in order; anything else (a script address, a plain word, nothing) is dropped. Made from the parsed address.
    private static List<string> WebLinks(IReadOnlyList<string>? links) =>
        (links ?? [])
            .Select(link => NotificationMail.BoardLink(link?.Trim()))
            .OfType<string>()
            .Distinct(StringComparer.Ordinal)
            .ToList();
}
