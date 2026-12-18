using System.Net;
using System.Text;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The email about a card event: a subject and a small HTML body. It carries the least that is useful: the card's number and title, who did it,
/// the old and new value, and a link to the board. Never the description, acceptance criteria, comment text or pictures (an email leaves the
/// backoffice login), and nothing about hours, rates or prices. Every piece of text from a person is encoded, and the subject is one line.
/// </summary>
public static class NotificationMail
{
    private const int Short = 100;

    public static (string Subject, string Body) Compose(TicketEvent ticket, string? boardUrl)
    {
        var title = OneLine(ticket.Title, DevOpsConstants.TitleMaxLength);
        var actor = OneLine(ticket.ActorName, Short) is { Length: > 0 } name ? name : "Someone";
        var from = OneLine(ticket.From, Short);
        var to = OneLine(ticket.To, Short);
        var number = ticket.TicketId;

        var (phrase, sentence) = ticket.Kind switch
        {
            NotificationEvents.TicketCreated => ($"Card #{number} created", $"Created by {Enc(actor)}."),
            NotificationEvents.TicketMoved => ($"Card #{number} moved to {to}", $"Moved from {Enc(from)} to {Enc(to)} by {Enc(actor)}."),
            NotificationEvents.StatusChanged => ($"Card #{number} status changed to {to}", $"Status changed from {Enc(from)} to {Enc(to)} by {Enc(actor)}."),
            NotificationEvents.AssigneeChanged => AssigneeChange(number, actor, from, to),
            NotificationEvents.PriorityChanged => ($"Card #{number} priority changed to {to}", $"Priority changed from {Enc(from)} to {Enc(to)} by {Enc(actor)}."),
            NotificationEvents.CommentAdded => ($"New comment on card #{number}", $"{Enc(actor)} added a comment."),
            NotificationEvents.TicketDeleted => ($"Card #{number} deleted", $"Deleted by {Enc(actor)}."),
            _ => ($"Card #{number} changed", $"Changed by {Enc(actor)}."),
        };

        var subject = Cut(OneLine($"[DevOps] {phrase}: {title}", int.MaxValue), NotificationConstants.SubjectMaxLength);

        var body = new StringBuilder();
        body.Append($"<p><strong>Card #{number}: {Enc(title)}</strong></p>");
        body.Append($"<p>{sentence}</p>");
        if (BoardLink(boardUrl) is { } link) body.Append($"<p><a href=\"{Enc(link)}\">Open the board</a></p>");
        body.Append($"<p style=\"color:#6b6b6b;font-size:12px\">Sent by Esatto DevOps because \"{Enc(Label(ticket.Kind))}\" is switched on in the Notifications tab.</p>");
        return (subject, body.ToString());
    }

    private static (string Phrase, string Sentence) AssigneeChange(int number, string actor, string from, string to)
    {
        var was = from.Length > 0 ? $" (was {Enc(from)})" : string.Empty;
        return to.Length > 0
            ? ($"Card #{number} assigned to {to}", $"Assigned to {Enc(to)}{was} by {Enc(actor)}.")
            : ($"Card #{number} unassigned", $"Unassigned{was} by {Enc(actor)}.");
    }

    /// <summary>The event in words, for the line that says why the mail was sent.</summary>
    private static string Label(string kind) => kind switch
    {
        NotificationEvents.TicketCreated => "A card is created",
        NotificationEvents.TicketMoved => "A card is moved to another column",
        NotificationEvents.StatusChanged => "A card's status changes",
        NotificationEvents.AssigneeChanged => "A card is assigned to someone else",
        NotificationEvents.PriorityChanged => "A card's priority changes",
        NotificationEvents.CommentAdded => "A comment is added to a card",
        NotificationEvents.TicketDeleted => "A card is deleted",
        _ => kind,
    };

    /// <summary>The link, when it is a web address (http or https); otherwise none. Made from the parsed address, so a quote or a script cannot ride along.</summary>
    internal static string? BoardLink(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" ? uri.AbsoluteUri : null;

    internal static string Enc(string text) => WebUtility.HtmlEncode(text);

    /// <summary>One line: control characters and line separators become spaces, runs of spaces become one, cut to <paramref name="max"/>.</summary>
    internal static string OneLine(string? text, int max)
    {
        if (string.IsNullOrEmpty(text)) return string.Empty;

        var flat = new StringBuilder(text.Length);
        foreach (var c in text) flat.Append(char.IsControl(c) || c is '\u2028' or '\u2029' ? ' ' : c);
        var collapsed = string.Join(' ', flat.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
        return Cut(collapsed, max);
    }

    internal static string Cut(string text, int max) => text.Length <= max ? text : text[..(max - 1)] + "…";
}
