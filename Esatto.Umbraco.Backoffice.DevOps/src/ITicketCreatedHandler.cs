namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Something that wants to know when a ticket is created (the TicTac activity is one). Called by <see cref="TicketService.Create"/> after the
/// ticket is committed, in the request, so it must be quick: anything slow is left for a background job. A handler that throws is logged and
/// ignored; it never fails the create.
/// </summary>
public interface ITicketCreatedHandler
{
    /// <param name="ticketId">The new ticket.</param>
    /// <param name="title">Its title, as stored.</param>
    void TicketCreated(int ticketId, string title);
}
