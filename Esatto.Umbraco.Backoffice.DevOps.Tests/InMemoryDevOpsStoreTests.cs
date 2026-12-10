using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// Every service test runs on <see cref="InMemoryDevOpsStore"/>, so the promises the services lean on
/// (ids, rollback, cascade, ordering, isolation) are pinned here against the fake itself.
/// </summary>
public class InMemoryDevOpsStoreTests
{
    private static readonly DateTime Now = new(2026, 12, 9, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void Ids_increase_and_are_never_reused_after_a_delete()
    {
        var store = new InMemoryDevOpsStore();

        var ids = store.InTransaction(data =>
        {
            var column = data.Insert(Column("New", 0));
            var first = data.Insert(Ticket(column, 0, "First"));
            var second = data.Insert(Ticket(column, 1, "Second"));
            data.DeleteTicket(second);
            var third = data.Insert(Ticket(column, 1, "Third"));
            return (first, second, third);
        });

        Assert.Equal((1, 2, 3), ids);
    }

    [Fact]
    public void Insert_sets_the_id_on_the_entity_like_the_database_does()
    {
        var store = new InMemoryDevOpsStore();
        var column = Column("New", 0);

        var id = store.InTransaction(data => data.Insert(column));

        Assert.Equal(id, column.Id);
    }

    [Fact]
    public void A_transaction_that_throws_leaves_nothing_changed()
    {
        var store = new InMemoryDevOpsStore();
        store.InTransaction(data => data.Insert(Column("New", 0)));

        Assert.Throws<InvalidOperationException>(() => store.InTransaction<int>(data =>
        {
            data.Insert(Column("Active", 1));
            data.Update(new DevOpsColumnEntity { Id = 1, Name = "Renamed", Position = 0 });
            throw new InvalidOperationException("boom");
        }));

        var columns = store.InTransaction(data => data.Columns());
        var only = Assert.Single(columns);
        Assert.Equal("New", only.Name);

        // The counter is rolled back with the lists, so the next insert gets the id the failed one would have had.
        Assert.Equal(2, store.InTransaction(data => data.Insert(Column("Active", 1))));
    }

    [Fact]
    public void DeleteTicket_also_deletes_its_comments()
    {
        var store = new InMemoryDevOpsStore();
        var (kept, removed) = store.InTransaction(data =>
        {
            var column = data.Insert(Column("New", 0));
            var kept = data.Insert(Ticket(column, 0, "Kept"));
            var removed = data.Insert(Ticket(column, 1, "Removed"));
            data.Insert(Comment(kept, "stays", Now));
            data.Insert(Comment(removed, "goes", Now));
            data.Insert(Comment(removed, "also goes", Now));
            return (kept, removed);
        });

        store.InTransaction(data => { data.DeleteTicket(removed); return 0; });

        store.InTransaction(data =>
        {
            Assert.Empty(data.Comments(removed));
            Assert.Equal("stays", Assert.Single(data.Comments(kept)).Text);
            return 0;
        });
    }

    [Fact]
    public void Lists_come_back_in_the_documented_order()
    {
        var store = new InMemoryDevOpsStore();

        store.InTransaction(data =>
        {
            // "Active" is inserted first, so it has the lower id (1) but the higher position (1).
            var active = data.Insert(Column("Active", 1));
            var @new = data.Insert(Column("New", 0));

            data.Insert(Ticket(active, 1, "id 1, position 1"));
            data.Insert(Ticket(@new, 1, "id 2, position 1"));
            data.Insert(Ticket(active, 0, "id 1, position 0"));
            data.Insert(Ticket(@new, 0, "id 2, position 0"));

            var ticket = data.Insert(Ticket(@new, 2, "id 2, position 2"));
            data.Insert(Comment(ticket, "newer", Now.AddMinutes(5)));
            data.Insert(Comment(ticket, "older, inserted later", Now));
            data.Insert(Comment(ticket, "same time, inserted last", Now));

            // Columns by Position; tickets by ColumnId (the column's id, not its position), then Position.
            Assert.Equal(["New", "Active"], data.Columns().Select(column => column.Name));
            Assert.Equal(
                ["id 1, position 0", "id 1, position 1", "id 2, position 0", "id 2, position 1", "id 2, position 2"],
                data.TicketCards().Select(t => t.Title));
            Assert.Equal(
                ["id 1, position 0", "id 1, position 1"],
                data.TicketCardsInColumn(active).Select(t => t.Title));
            Assert.Equal(
                ["older, inserted later", "same time, inserted last", "newer"],
                data.Comments(ticket).Select(comment => comment.Text));
            return 0;
        });
    }

    [Fact]
    public void Reads_return_copies_so_an_unsaved_change_never_reaches_the_store()
    {
        var store = new InMemoryDevOpsStore();
        var id = store.InTransaction(data => data.Insert(Column("New", 0)));

        store.InTransaction(data =>
        {
            data.Column(id)!.Name = "Changed but never saved";
            data.Columns()[0].Position = 99;
            return 0;
        });

        var column = store.InTransaction(data => data.Column(id))!;
        Assert.Equal("New", column.Name);
        Assert.Equal(0, column.Position);
    }

    [Fact]
    public void Update_and_delete_by_id_replace_and_remove_the_stored_row()
    {
        var store = new InMemoryDevOpsStore();

        store.InTransaction(data =>
        {
            var id = data.Insert(Column("New", 0));
            var edited = data.Column(id)!;
            edited.Name = "Renamed";
            data.Update(edited);
            Assert.Equal("Renamed", data.Column(id)!.Name);

            data.DeleteColumn(id);
            Assert.Null(data.Column(id));
            Assert.Empty(data.Columns());
            return 0;
        });
    }

    [Fact]
    public void FakeUsers_answers_from_its_dictionary_and_omits_unknown_keys()
    {
        var ada = Guid.NewGuid();
        var users = new FakeUsers { CurrentKey = ada };
        users.Add(ada, "Ada");

        Assert.Equal(ada, users.CurrentKey);
        Assert.True(users.Exists(ada));
        Assert.False(users.Exists(Guid.NewGuid()));
        Assert.Equal("Ada", Assert.Single(users.All()).Name);
        Assert.Equal("Ada", Assert.Single(users.Names([ada, Guid.NewGuid()])).Value);
    }

    [Fact]
    public void SetPlacement_changes_the_column_and_the_position_and_nothing_else()
    {
        var store = new InMemoryDevOpsStore();
        var (a, b, id) = store.InTransaction(data =>
        {
            var a = data.Insert(Column("A", 0));
            var b = data.Insert(Column("B", 1));
            var ticket = Ticket(a, 0, "kept");
            ticket.Description = "<p>d</p>";
            ticket.AcceptanceCriteria = "<p>a</p>";
            ticket.Status = "Blocked";
            ticket.Effort = 3;
            ticket.Priority = 4;
            return (a, b, data.Insert(ticket));
        });

        store.InTransaction(data => { data.SetPlacement(id, b, 4); return 0; });

        var stored = store.InTransaction(data => data.Ticket(id))!;
        Assert.Equal((b, 4), (stored.ColumnId, stored.Position));
        Assert.Equal(("kept", "<p>d</p>", "<p>a</p>", "Blocked", 3, 4, Now), (stored.Title, stored.Description, stored.AcceptanceCriteria, stored.Status, stored.Effort, stored.Priority, stored.UpdatedUtc));
        Assert.NotEqual(a, stored.ColumnId);
    }

    [Fact]
    public void SetPlacement_of_a_ticket_that_is_not_there_is_an_error_like_Update()
    {
        var store = new InMemoryDevOpsStore();

        Assert.Throws<InvalidOperationException>(() => store.InTransaction(data => { data.SetPlacement(99, 1, 0); return 0; }));
    }

    [Fact]
    public void Ticket_cards_are_ordered_like_the_full_lists_were_and_carry_what_a_card_shows()
    {
        var store = new InMemoryDevOpsStore();
        var assignee = Guid.NewGuid();
        var (a, b) = store.InTransaction(data => (data.Insert(Column("A", 0)), data.Insert(Column("B", 1))));
        store.InTransaction(data =>
        {
            var second = Ticket(a, 1, "second");
            second.AssigneeKey = assignee;
            second.TagsJson = "[\"x\"]";
            second.Status = "OnHold";
            second.Effort = 8;
            second.Priority = 2;
            data.Insert(second);
            data.Insert(Ticket(b, 0, "other column"));
            data.Insert(Ticket(a, 0, "first"));
            return 0;
        });

        var inA = store.InTransaction(data => data.TicketCardsInColumn(a));
        var all = store.InTransaction(data => data.TicketCards());

        Assert.Equal(["first", "second"], inA.Select(card => card.Title));
        Assert.Equal(["first", "second", "other column"], all.Select(card => card.Title));
        Assert.Equal((assignee, "[\"x\"]", "OnHold", 8, 2), (inA[1].AssigneeKey, inA[1].TagsJson, inA[1].Status, inA[1].Effort, inA[1].Priority));
        Assert.Equal((null, null), (inA[0].Effort, inA[0].Priority));
        Assert.Equal("second", store.InTransaction(data => data.TicketCard(inA[1].Id))!.Title);
        Assert.Null(store.InTransaction(data => data.TicketCard(99)));
    }

    private static DevOpsColumnEntity Column(string name, int position) =>
        new() { Name = name, Position = position };

    private static DevOpsTicketEntity Ticket(int columnId, int position, string title) =>
        new() { ColumnId = columnId, Position = position, Title = title, CreatedByKey = Guid.NewGuid(), CreatedUtc = Now, UpdatedUtc = Now };

    private static DevOpsCommentEntity Comment(int ticketId, string text, DateTime createdUtc) =>
        new() { TicketId = ticketId, Text = text, AuthorKey = Guid.NewGuid(), CreatedUtc = createdUtc, UpdatedUtc = createdUtc };
}
