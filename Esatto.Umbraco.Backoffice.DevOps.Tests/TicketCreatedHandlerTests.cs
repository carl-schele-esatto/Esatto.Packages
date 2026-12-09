using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>What <see cref="TicketService.Create"/> tells the things that want to know about a new card (the TicTac activity is one).</summary>
public class TicketCreatedHandlerTests
{
    private readonly InMemoryDevOpsStore _store = new();
    private readonly FakeUsers _users = new();
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2026, 12, 9, 12, 0, 0, TimeSpan.Zero));

    private sealed class Recording : ITicketCreatedHandler
    {
        public List<(int Id, string Title)> Calls { get; } = [];
        public Action<int, string>? Also { get; set; }
        public Exception? Throws { get; set; }

        public void TicketCreated(int ticketId, string title)
        {
            Calls.Add((ticketId, title));
            Also?.Invoke(ticketId, title);
            if (Throws is not null) throw Throws;
        }
    }

    public TicketCreatedHandlerTests()
    {
        var me = Guid.NewGuid();
        _users.Add(me, "Me");
        _users.CurrentKey = me;
        _store.InTransaction(data => data.Insert(new DevOpsColumnEntity { Name = "New", Position = 0 }));
    }

    private TicketService Service(params ITicketCreatedHandler[] handlers) => new(_store, _users, new HtmlRichTextSanitizer(), _time, handlers);

    [Fact]
    public void A_handler_is_told_the_new_ticket_s_id_and_clean_title_once_it_is_stored()
    {
        var handler = new Recording();
        var storedWhenTold = false;
        handler.Also = (id, _) => storedWhenTold = _store.InTransaction(data => data.Ticket(id) is not null);

        var created = Service(handler).Create("  New card ");

        Assert.Equal((created.Id, "New card"), Assert.Single(handler.Calls));
        Assert.True(storedWhenTold, "the handler runs after the ticket is committed, so what it reads is there");
    }

    [Fact]
    public void Every_handler_is_told()
    {
        var first = new Recording();
        var second = new Recording();

        Service(first, second).Create("x");

        Assert.Single(first.Calls);
        Assert.Single(second.Calls);
    }

    [Fact]
    public void A_handler_that_throws_does_not_fail_the_create_or_stop_the_others()
    {
        var broken = new Recording { Throws = new InvalidOperationException("Tic-Tac is on fire") };
        var after = new Recording();

        var created = Service(broken, after).Create("x");

        Assert.Single(after.Calls);
        Assert.Equal(created.Id, _store.InTransaction(data => data.Ticket(created.Id)!.Id));
    }

    [Fact]
    public void No_handler_is_told_when_the_create_fails()
    {
        var handler = new Recording();

        Assert.Throws<DevOpsException>(() => Service(handler).Create("   "));
        _users.CurrentKey = null;
        Assert.Throws<DevOpsException>(() => Service(handler).Create("x"));

        Assert.Empty(handler.Calls);
    }

    [Fact]
    public void A_service_without_handlers_creates_as_before() =>
        Assert.Equal("x", new TicketService(_store, _users, new HtmlRichTextSanitizer(), _time).Create("x").Title);
}
