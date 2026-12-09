namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// Wraps a store and writes down which data calls were made, so a test can say what a service must NOT do. The names are
/// the data methods; the two calls that move a whole ticket (with its description) are told apart.
/// </summary>
public sealed class RecordingStore(IDevOpsStore inner) : IDevOpsStore
{
    public List<string> Calls { get; } = [];

    public T InTransaction<T>(Func<IDevOpsData, T> work) => inner.InTransaction(data => work(new Recording(data, Calls)));

    private sealed class Recording(IDevOpsData data, List<string> calls) : IDevOpsData
    {
        private T Log<T>(string name, T result) { calls.Add(name); return result; }

        public IReadOnlyList<DevOpsColumnEntity> Columns() => Log("Columns", data.Columns());
        public DevOpsColumnEntity? Column(int id) => Log("Column", data.Column(id));
        public int Insert(DevOpsColumnEntity column) => Log("Insert(column)", data.Insert(column));
        public void Update(DevOpsColumnEntity column) { calls.Add("Update(column)"); data.Update(column); }
        public void DeleteColumn(int id) { calls.Add("DeleteColumn"); data.DeleteColumn(id); }

        public IReadOnlyList<DevOpsTicketCard> TicketCards() => Log("TicketCards", data.TicketCards());
        public IReadOnlyList<DevOpsTicketCard> TicketCardsInColumn(int columnId) => Log("TicketCardsInColumn", data.TicketCardsInColumn(columnId));
        public DevOpsTicketCard? TicketCard(int id) => Log("TicketCard", data.TicketCard(id));
        public void SetPlacement(int ticketId, int columnId, int position) { calls.Add("SetPlacement"); data.SetPlacement(ticketId, columnId, position); }

        public DevOpsTicketEntity? Ticket(int id) => Log(FullRead, data.Ticket(id));
        public int Insert(DevOpsTicketEntity ticket) => Log("Insert(ticket)", data.Insert(ticket));
        public void Update(DevOpsTicketEntity ticket) { calls.Add(FullWrite); data.Update(ticket); }
        public void DeleteTicket(int id) { calls.Add("DeleteTicket"); data.DeleteTicket(id); }

        public IReadOnlyList<DevOpsCommentEntity> Comments(int ticketId) => Log("Comments", data.Comments(ticketId));
        public DevOpsCommentEntity? Comment(int id) => Log("Comment", data.Comment(id));
        public int Insert(DevOpsCommentEntity comment) => Log("Insert(comment)", data.Insert(comment));
        public void Update(DevOpsCommentEntity comment) { calls.Add("Update(comment)"); data.Update(comment); }
        public void DeleteComment(int id) { calls.Add("DeleteComment"); data.DeleteComment(id); }
    }

    /// <summary>Reads that bring a ticket's description and acceptance criteria with them.</summary>
    public const string FullRead = "full ticket read";

    /// <summary>A write that sends a ticket's description and acceptance criteria back.</summary>
    public const string FullWrite = "full ticket write";
}
