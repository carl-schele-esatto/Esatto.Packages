namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Something that happened to a card, as the notification part needs to hear of it. <paramref name="Kind"/> is one of <see cref="NotificationEvents"/>;
/// <paramref name="From"/> and <paramref name="To"/> are the old and the new value as text (a column, a status, a person, a priority), where the kind has them.
/// </summary>
public sealed record TicketEvent(string Kind, int TicketId, string Title, string? ActorName, string? From = null, string? To = null);

/// <summary>
/// Something that wants to know what happens to cards (the email notifications are one). Called by the ticket and comment services after the
/// change is committed, in the request, so it must be quick. A handler that throws is logged and ignored; it never fails what the user did.
/// </summary>
public interface ITicketEventHandler
{
    void Handle(TicketEvent ticketEvent);
}
