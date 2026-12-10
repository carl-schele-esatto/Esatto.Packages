using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>What the ticket and comment services tell the things that want to know what happens to cards (the email notifications are one).</summary>
public class TicketEventTests
{
    private readonly InMemoryDevOpsStore _store = new();
    private readonly FakeUsers _users = new();
    private readonly FakeTimeProvider _time = new(new DateTimeOffset(2026, 12, 10, 12, 0, 0, TimeSpan.Zero));
    private readonly Guid _me = Guid.NewGuid();
    private readonly Guid _per = Guid.NewGuid();
    private readonly Guid _kim = Guid.NewGuid();
    private readonly int _newColumn;
    private readonly int _doingColumn;

    private sealed class Recording : ITicketEventHandler
    {
        public List<TicketEvent> Events { get; } = [];
        public Action<TicketEvent>? Also { get; set; }
        public Exception? Throws { get; set; }

        public void Handle(TicketEvent ticketEvent)
        {
            Events.Add(ticketEvent);
            Also?.Invoke(ticketEvent);
            if (Throws is not null) throw Throws;
        }
    }

    public TicketEventTests()
    {
        _users.Add(_me, "Me").Add(_per, "Per").Add(_kim, "Kim");
        _users.CurrentKey = _me;
        (_newColumn, _doingColumn) = _store.InTransaction(data =>
            (data.Insert(new DevOpsColumnEntity { Name = "New", Position = 0 }), data.Insert(new DevOpsColumnEntity { Name = "Doing", Position = 1 })));
    }

    private TicketService Tickets(params ITicketEventHandler[] handlers) =>
        new(_store, _users, new HtmlRichTextSanitizer(), _time, null, null, handlers);

    private CommentService Comments(params ITicketEventHandler[] handlers) => new(_store, _users, _time, handlers);

    private int NewTicket(string title = "Fix the footer") => Tickets().Create(title).Id;

    private static TicketEdit Edit(string title = "Fix the footer", Guid? assignee = null, string? status = null, int? priority = null, string? description = null) =>
        new(title, description, null, assignee, [], status, null, priority);

    // ---- created ----

    [Fact]
    public void Creating_a_card_tells_the_handler_who_what_and_that_it_is_stored()
    {
        var handler = new Recording();
        var storedWhenTold = false;
        handler.Also = e => storedWhenTold = _store.InTransaction(data => data.Ticket(e.TicketId) is not null);

        var created = Tickets(handler).Create("  New card ");

        var ticketEvent = Assert.Single(handler.Events);
        Assert.Equal(new TicketEvent(NotificationEvents.TicketCreated, created.Id, "New card", "Me"), ticketEvent);
        Assert.True(storedWhenTold, "told after the commit");
    }

    [Fact]
    public void A_card_that_cannot_be_created_tells_nobody()
    {
        var handler = new Recording();

        Assert.Throws<DevOpsException>(() => Tickets(handler).Create("   "));

        Assert.Empty(handler.Events);
    }

    // ---- edited ----

    [Fact]
    public void Changing_the_status_says_from_which_to_which()
    {
        var id = NewTicket();
        var handler = new Recording();

        Tickets(handler).Update(id, Edit(status: "Blocked"));

        Assert.Equal(new TicketEvent(NotificationEvents.StatusChanged, id, "Fix the footer", "Me", "Open", "Blocked"), Assert.Single(handler.Events));
    }

    [Fact]
    public void Assigning_a_card_says_to_whom_and_taking_it_away_says_nobody_with_names_not_keys()
    {
        var id = NewTicket();
        var handler = new Recording();
        var service = Tickets(handler);

        service.Update(id, Edit(assignee: _per));
        service.Update(id, Edit(assignee: _kim));
        service.Update(id, Edit(assignee: null));

        Assert.Equal(
            [
                new TicketEvent(NotificationEvents.AssigneeChanged, id, "Fix the footer", "Me", null, "Per"),
                new TicketEvent(NotificationEvents.AssigneeChanged, id, "Fix the footer", "Me", "Per", "Kim"),
                new TicketEvent(NotificationEvents.AssigneeChanged, id, "Fix the footer", "Me", "Kim", null),
            ],
            handler.Events);
    }

    [Fact]
    public void Changing_the_priority_says_from_which_to_which_and_not_set_for_none()
    {
        var id = NewTicket();
        var handler = new Recording();
        var service = Tickets(handler);

        service.Update(id, Edit(priority: 3));
        service.Update(id, Edit(priority: 1));
        service.Update(id, Edit(priority: 0));

        Assert.Equal(
            [("not set", "P3"), ("P3", "P1"), ("P1", "not set")],
            handler.Events.Select(e => (e.From!, e.To!)));
        Assert.All(handler.Events, e => Assert.Equal(NotificationEvents.PriorityChanged, e.Kind));
    }

    [Fact]
    public void Several_changes_in_one_save_are_several_events_in_a_fixed_order_with_the_new_title()
    {
        var id = NewTicket();
        var handler = new Recording();

        Tickets(handler).Update(id, Edit(title: "Renamed", assignee: _per, status: "Resolved", priority: 2));

        Assert.Equal([NotificationEvents.StatusChanged, NotificationEvents.AssigneeChanged, NotificationEvents.PriorityChanged], handler.Events.Select(e => e.Kind));
        Assert.All(handler.Events, e => Assert.Equal("Renamed", e.Title));
    }

    [Fact]
    public void A_save_that_changes_none_of_those_tells_nobody()
    {
        var id = NewTicket();
        var handler = new Recording();
        var service = Tickets(handler);
        service.Update(id, Edit(assignee: _per, status: "Blocked", priority: 2));
        handler.Events.Clear();

        service.Update(id, Edit(title: "Another title", assignee: _per, status: "Blocked", priority: 2, description: "<p>More</p>"));

        Assert.Empty(handler.Events);
    }

    [Fact]
    public void An_older_client_that_leaves_status_and_priority_out_changes_neither()
    {
        var id = NewTicket();
        var service = Tickets();
        service.Update(id, Edit(status: "Blocked", priority: 2));
        var handler = new Recording();

        Tickets(handler).Update(id, new TicketEdit("Fix the footer", null, null, null, [], null, null, null));

        Assert.Empty(handler.Events);
    }

    [Fact]
    public void A_save_that_is_refused_tells_nobody()
    {
        var id = NewTicket();
        var handler = new Recording();

        Assert.Throws<DevOpsException>(() => Tickets(handler).Update(id, Edit(status: "Nope", priority: 2)));

        Assert.Empty(handler.Events);
    }

    // ---- moved ----

    [Fact]
    public void Moving_a_card_to_another_column_says_from_which_to_which()
    {
        var id = NewTicket();
        var handler = new Recording();

        Tickets(handler).Move(id, _doingColumn, 0);

        Assert.Equal(new TicketEvent(NotificationEvents.TicketMoved, id, "Fix the footer", "Me", "New", "Doing"), Assert.Single(handler.Events));
    }

    [Fact]
    public void Moving_a_card_inside_its_column_is_not_an_event()
    {
        var id = NewTicket();
        NewTicket("Second");
        var handler = new Recording();

        Tickets(handler).Move(id, _newColumn, 1);

        Assert.Empty(handler.Events);
    }

    [Fact]
    public void A_move_to_a_column_that_is_gone_tells_nobody()
    {
        var id = NewTicket();
        var handler = new Recording();

        Assert.Throws<DevOpsException>(() => Tickets(handler).Move(id, 999, 0));

        Assert.Empty(handler.Events);
    }

    // ---- deleted ----

    [Fact]
    public void Deleting_a_card_says_which_one_by_its_title_as_it_was()
    {
        var id = NewTicket("Old news");
        var handler = new Recording();

        Tickets(handler).Delete(id);

        Assert.Equal(new TicketEvent(NotificationEvents.TicketDeleted, id, "Old news", "Me"), Assert.Single(handler.Events));
    }

    [Fact]
    public void Deleting_a_card_that_is_gone_tells_nobody()
    {
        var handler = new Recording();

        Assert.Throws<DevOpsException>(() => Tickets(handler).Delete(999));

        Assert.Empty(handler.Events);
    }

    // ---- commented ----

    [Fact]
    public void A_comment_says_on_which_card_and_by_whom_but_not_what_it_says()
    {
        var id = NewTicket("Fix the footer");
        var handler = new Recording();

        Comments(handler).Add(id, "This is the secret text");

        var ticketEvent = Assert.Single(handler.Events);
        Assert.Equal(new TicketEvent(NotificationEvents.CommentAdded, id, "Fix the footer", "Me"), ticketEvent);
    }

    [Fact]
    public void A_comment_that_is_refused_tells_nobody()
    {
        var id = NewTicket();
        var handler = new Recording();

        Assert.Throws<DevOpsException>(() => Comments(handler).Add(id, "   "));
        Assert.Throws<DevOpsException>(() => Comments(handler).Add(999, "text"));

        Assert.Empty(handler.Events);
    }

    // ---- handlers that misbehave ----

    [Fact]
    public void A_handler_that_throws_never_fails_what_the_user_did_and_the_others_are_still_told()
    {
        var failing = new Recording { Throws = new InvalidOperationException("mail table is gone") };
        var healthy = new Recording();
        var service = Tickets(failing, healthy);

        var created = service.Create("A card");
        service.Update(created.Id, Edit(title: "A card", status: "Blocked"));
        service.Move(created.Id, _doingColumn, 0);
        service.Delete(created.Id);

        Assert.Equal(
            [NotificationEvents.TicketCreated, NotificationEvents.StatusChanged, NotificationEvents.TicketMoved, NotificationEvents.TicketDeleted],
            healthy.Events.Select(e => e.Kind));
        Assert.Equal(4, failing.Events.Count);
    }

    [Fact]
    public void A_comment_handler_that_throws_does_not_fail_the_comment()
    {
        var id = NewTicket();
        var failing = new Recording { Throws = new InvalidOperationException("boom") };

        var view = Comments(failing).Add(id, "text");

        Assert.Equal("text", view.Text);
    }

    [Fact]
    public void Without_a_signed_in_name_the_event_has_no_actor()
    {
        var id = NewTicket();
        var handler = new Recording();
        _users.Remove(_me); // the key is still current, but the user cannot be found

        Tickets(handler).Update(id, Edit(status: "Blocked"));

        Assert.Null(Assert.Single(handler.Events).ActorName);
    }
}
