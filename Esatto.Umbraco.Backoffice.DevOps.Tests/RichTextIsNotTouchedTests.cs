using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// Descriptions can hold pictures (megabytes). Everything that is not an edit of that ticket, that is loading the board, creating,
/// moving or deleting tickets and commenting, must neither read nor rewrite them: through <see cref="RecordingStore"/> not one
/// call may bring a ticket's text with it.
/// </summary>
public class RichTextIsNotTouchedTests
{
    private static readonly DateTime Now = new(2026, 12, 9, 12, 0, 0, DateTimeKind.Utc);
    private const string BigText = "<p>text with a picture</p>";

    private readonly InMemoryDevOpsStore _inner = new();
    private readonly RecordingStore _store;
    private readonly FakeUsers _users = new();
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(Now));
    private readonly Guid _me = Guid.NewGuid();
    private readonly (int A, int B, int[] InA, int[] InB) _seed;

    public RichTextIsNotTouchedTests()
    {
        _store = new RecordingStore(_inner);
        _users.Add(_me, "Me").CurrentKey = _me;
        _seed = _inner.InTransaction(data =>
        {
            var a = data.Insert(new DevOpsColumnEntity { Name = "A", Position = 0 });
            var b = data.Insert(new DevOpsColumnEntity { Name = "B", Position = 1 });
            int[] inA = [Ticket(data, a, 0), Ticket(data, a, 1), Ticket(data, a, 2)];
            int[] inB = [Ticket(data, b, 0), Ticket(data, b, 1)];
            return (a, b, inA, inB);
        });
    }

    private static int Ticket(IDevOpsData data, int column, int position) => data.Insert(new DevOpsTicketEntity
    {
        ColumnId = column, Position = position, Title = $"t{column}/{position}", Description = BigText, AcceptanceCriteria = BigText,
        CreatedByKey = Guid.NewGuid(), CreatedUtc = Now, UpdatedUtc = Now,
    });

    private TicketService Tickets() => new(_store, _users, new Identity(), _time);

    private string[] TextCalls => _store.Calls.Where(call => call is RecordingStore.FullRead or RecordingStore.FullWrite).ToArray();

    private void AssertTextUntouched(int seededLeft = 5)
    {
        Assert.Empty(TextCalls);
        var stored = _inner.InTransaction(data => data.TicketCards().Select(card => data.Ticket(card.Id)!).ToList());
        var seeded = stored.Where(ticket => ticket.Id <= 5).ToList(); // the five from the constructor; a ticket the test creates has no text
        Assert.Equal(seededLeft, seeded.Count);
        Assert.All(seeded, ticket => Assert.Equal((BigText, BigText, Now), (ticket.Description, ticket.AcceptanceCriteria, ticket.UpdatedUtc)));
    }

    [Fact]
    public void Loading_the_board_reads_no_text()
    {
        new BoardService(_store, _users).Get();

        Assert.Contains("TicketCards", _store.Calls);
        AssertTextUntouched();
    }

    [Fact]
    public void Creating_a_ticket_reads_and_rewrites_no_other_ticket_text()
    {
        Tickets().Create("new");

        Assert.Contains("SetPlacement", _store.Calls); // the three below were pushed down one place
        AssertTextUntouched();
    }

    [Fact]
    public void Moving_a_ticket_to_another_column_and_within_a_column_reads_and_rewrites_no_text()
    {
        Tickets().Move(_seed.InA[0], _seed.B, 1);
        Tickets().Move(_seed.InA[2], _seed.A, 0);

        Assert.Contains("SetPlacement", _store.Calls);
        AssertTextUntouched();
    }

    [Fact]
    public void Deleting_a_ticket_reads_and_rewrites_no_text_of_the_others()
    {
        Tickets().Delete(_seed.InA[0]);

        AssertTextUntouched(seededLeft: 4);
    }

    [Fact]
    public void Commenting_on_a_ticket_reads_no_text()
    {
        new CommentService(_store, _users, _time).Add(_seed.InB[0], "hello");

        AssertTextUntouched();
    }

    [Fact]
    public void Saving_columns_and_repairing_a_stranded_ticket_read_no_text()
    {
        var stranded = _inner.InTransaction(data => Ticket(data, 999, 0));
        var board = new BoardService(_store, _users);

        board.Get(); // adopts the stranded ticket
        board.SaveColumns([new ColumnDraft(_seed.A, "A"), new ColumnDraft(_seed.B, "B"), new ColumnDraft(null, "C")]);

        Assert.Empty(TextCalls);
        var adopted = _inner.InTransaction(data => data.Ticket(stranded))!;
        Assert.Equal((_seed.A, BigText), (adopted.ColumnId, adopted.Description));
    }

    private sealed class Identity : IRichTextSanitizer
    {
        public string Sanitize(string? html) => html ?? string.Empty;
    }
}
