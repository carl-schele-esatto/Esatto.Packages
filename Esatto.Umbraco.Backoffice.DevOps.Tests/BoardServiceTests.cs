using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class BoardServiceTests
{
    private static readonly DateTime Now = new(2026, 12, 9, 12, 0, 0, DateTimeKind.Utc);

    private readonly InMemoryDevOpsStore _store = new();
    private readonly FakeUsers _users = new();

    private BoardService Service() => new(_store, _users);

    // ---- Get ----

    [Fact]
    public void Get_seeds_New_Active_Review_Done_when_there_are_no_columns()
    {
        var board = Service().Get();

        Assert.Equal(["New", "Active", "Review", "Done"], board.Columns.Select(column => column.Name));
        Assert.All(board.Columns, column => Assert.Empty(column.Cards));
        Assert.Equal(["New", "Active", "Review", "Done"], StoredColumns().Select(column => column.Name));
        Assert.Equal([0, 1, 2, 3], StoredColumns().Select(column => column.Position));
    }

    [Fact]
    public void Get_does_not_reseed_when_columns_exist()
    {
        AddColumn("Backlog", 0);

        Assert.Equal(["Backlog"], Service().Get().Columns.Select(column => column.Name));

        var again = new BoardService(new InMemoryDevOpsStore(), _users);
        again.Get();
        Assert.Equal(4, again.Get().Columns.Count);
    }

    [Fact]
    public void Get_returns_cards_in_position_order_under_the_column_they_belong_to()
    {
        // "Active" has the lower id but the higher position, so grouping by id instead of by column would show.
        var active = AddColumn("Active", 1);
        var @new = AddColumn("New", 0);
        AddTicket(active, 1, "active second");
        AddTicket(@new, 1, "new second");
        AddTicket(active, 0, "active first");
        AddTicket(@new, 0, "new first");

        var board = Service().Get();

        Assert.Equal(["New", "Active"], board.Columns.Select(column => column.Name));
        Assert.Equal(["new first", "new second"], board.Columns[0].Cards.Select(card => card.Title));
        Assert.Equal(["active first", "active second"], board.Columns[1].Cards.Select(card => card.Title));
        Assert.Equal(@new, board.Columns[0].Id);
    }

    [Fact]
    public void Get_returns_the_tags_of_a_card()
    {
        var column = AddColumn("New", 0);
        AddTicket(column, 0, "tagged", tagsJson: """["bug","Åtgärd"]""");
        AddTicket(column, 1, "plain");
        AddTicket(column, 2, "broken tags", tagsJson: "not json");

        var cards = Service().Get().Columns.Single().Cards;

        Assert.Equal(["bug", "Åtgärd"], cards[0].Tags);
        Assert.Empty(cards[1].Tags);
        Assert.Empty(cards[2].Tags);
    }

    [Fact]
    public void Get_shows_the_assignee_name_and_Unknown_user_when_the_user_is_gone()
    {
        var ada = Guid.NewGuid();
        var gone = Guid.NewGuid();
        _users.Add(ada, "Ada");
        var column = AddColumn("New", 0);
        AddTicket(column, 0, "assigned", assignee: ada);
        AddTicket(column, 1, "orphaned", assignee: gone);
        AddTicket(column, 2, "unassigned");

        var cards = Service().Get().Columns.Single().Cards;

        Assert.Equal((ada, "Ada"), (cards[0].AssigneeKey, cards[0].AssigneeName));
        Assert.Equal((gone, DevOpsConstants.UnknownUser), (cards[1].AssigneeKey, cards[1].AssigneeName));
        Assert.Equal("Unknown user", cards[1].AssigneeName);
        Assert.Equal((null, null), (cards[2].AssigneeKey, cards[2].AssigneeName));
    }

    [Fact]
    public void Get_shows_the_status_of_each_card_and_Open_for_a_ticket_that_has_none()
    {
        var column = AddColumn("New", 0);
        AddTicket(column, 0, "plain");
        var blocked = AddTicket(column, 1, "blocked");
        _store.InTransaction(data =>
        {
            var ticket = data.Ticket(blocked)!;
            ticket.Status = "Blocked";
            data.Update(ticket);
            return 0;
        });

        var cards = Service().Get().Columns.Single().Cards;

        Assert.Equal(["Open", "Blocked"], cards.Select(card => card.Status));
    }

    [Fact]
    public void Get_shows_the_story_points_of_each_card_and_0_for_a_ticket_that_has_none()
    {
        var column = AddColumn("New", 0);
        AddTicket(column, 0, "plain");
        var estimated = AddTicket(column, 1, "estimated");
        _store.InTransaction(data =>
        {
            var ticket = data.Ticket(estimated)!;
            ticket.Effort = 5;
            data.Update(ticket);
            return 0;
        });

        var cards = Service().Get().Columns.Single().Cards;

        Assert.Equal([0, 5], cards.Select(card => card.Effort));
    }

    [Fact]
    public void Get_shows_the_priority_of_each_card_and_0_for_a_ticket_that_has_none()
    {
        var column = AddColumn("New", 0);
        AddTicket(column, 0, "plain");
        var urgent = AddTicket(column, 1, "urgent");
        _store.InTransaction(data =>
        {
            var ticket = data.Ticket(urgent)!;
            ticket.Priority = 1;
            data.Update(ticket);
            return 0;
        });

        var cards = Service().Get().Columns.Single().Cards;

        Assert.Equal([0, 1], cards.Select(card => card.Priority));
    }

    // ---- Stranded tickets: a column deleted in the same moment a ticket was moved or created into it ----

    private const int GoneColumn = 999;

    [Fact]
    public void Get_puts_a_ticket_whose_column_is_gone_at_the_bottom_of_the_first_column_and_keeps_it_there()
    {
        var @new = AddColumn("New", 0);
        AddColumn("Active", 1);
        AddTicket(@new, 0, "first");
        var stranded = AddTicket(GoneColumn, 0, "stranded");

        var board = Service().Get();

        Assert.Equal(["first", "stranded"], board.Columns[0].Cards.Select(card => card.Title));
        Assert.Empty(board.Columns[1].Cards);

        var stored = _store.InTransaction(data => data.Ticket(stranded))!;
        Assert.Equal((@new, 1, Now), (stored.ColumnId, stored.Position, stored.UpdatedUtc)); // moved for good; not an edit
        Assert.Equal(["first", "stranded"], Service().Get().Columns[0].Cards.Select(card => card.Title));
    }

    [Fact]
    public void Get_keeps_several_stranded_tickets_in_their_old_order()
    {
        var @new = AddColumn("New", 0);
        AddTicket(@new, 0, "first");
        AddTicket(GoneColumn + 1, 2, "c"); // from another gone column: ordered by old position, then by number
        AddTicket(GoneColumn, 1, "b");
        AddTicket(GoneColumn, 0, "a");

        Assert.Equal(["first", "a", "b", "c"], Service().Get().Columns.Single().Cards.Select(card => card.Title));
    }

    [Fact]
    public void Save_returns_a_stranded_ticket_under_the_column_that_is_first_after_the_save()
    {
        var service = Service();
        var ids = service.Get().Columns.ToDictionary(column => column.Name, column => column.Id);
        AddTicket(GoneColumn, 0, "stranded");

        var board = service.SaveColumns(
        [
            new ColumnDraft(ids["Active"], "Active"),
            new ColumnDraft(ids["New"], "New"),
        ]);

        Assert.Equal(["stranded"], board.Columns[0].Cards.Select(card => card.Title));
        Assert.Empty(board.Columns[1].Cards);
    }

    // ---- SaveColumns ----

    [Fact]
    public void Save_adds_renames_and_reorders_in_one_call()
    {
        var service = Service();
        var ids = service.Get().Columns.ToDictionary(column => column.Name, column => column.Id);

        var board = service.SaveColumns(
        [
            new ColumnDraft(ids["Review"], "Granskning"),
            new ColumnDraft(ids["Done"], "Done"),
            new ColumnDraft(null, "Blocked"),
            new ColumnDraft(ids["New"], "New"),
        ]);

        Assert.Equal(["Granskning", "Done", "Blocked", "New"], board.Columns.Select(column => column.Name));
        Assert.Equal([ids["Review"], ids["Done"], board.Columns[2].Id, ids["New"]], board.Columns.Select(column => column.Id));
        Assert.DoesNotContain(board.Columns[2].Id, ids.Values);
        Assert.Equal(["Granskning", "Done", "Blocked", "New"], StoredColumns().Select(column => column.Name));
        Assert.Equal([0, 1, 2, 3], StoredColumns().Select(column => column.Position));
    }

    [Fact]
    public void Save_trims_names()
    {
        var board = Service().SaveColumns([new ColumnDraft(null, "  Blocked \t")]);

        Assert.Equal("Blocked", Assert.Single(board.Columns).Name);
        Assert.Equal("Blocked", Assert.Single(StoredColumns()).Name);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\t\n")]
    public void Save_rejects_a_blank_name(string name)
    {
        AssertSaveFails(DevOpsError.NameRequired, new ColumnDraft(null, name));
    }

    [Fact]
    public void Save_rejects_a_51_character_name()
    {
        AssertSaveFails(DevOpsError.NameTooLong, new ColumnDraft(null, new string('x', 51)));
    }

    [Fact]
    public void Save_accepts_a_50_character_name()
    {
        var name = new string('x', 50);

        Assert.Equal(name, Assert.Single(Service().SaveColumns([new ColumnDraft(null, name)]).Columns).Name);
    }

    [Fact]
    public void Save_measures_the_name_length_after_trimming()
    {
        var name = new string('x', 50);

        Assert.Equal(name, Assert.Single(Service().SaveColumns([new ColumnDraft(null, $"   {name}   ")]).Columns).Name);
    }

    [Theory]
    [InlineData("Review", " review ")]
    [InlineData("Åtgärd", "åtgärd")]
    public void Save_rejects_names_that_differ_only_by_case_or_spaces(string first, string second)
    {
        AssertSaveFails(DevOpsError.NameNotUnique, new ColumnDraft(null, first), new ColumnDraft(null, second));
    }

    [Fact]
    public void Save_rejects_renaming_a_column_to_the_name_of_another()
    {
        var service = Service();
        var ids = service.Get().Columns.ToDictionary(column => column.Name, column => column.Id);

        var failure = Assert.Throws<DevOpsException>(() => service.SaveColumns(
        [
            new ColumnDraft(ids["New"], "Active"),
            new ColumnDraft(ids["Active"], "Active"),
        ]));

        Assert.Equal(DevOpsError.NameNotUnique, failure.Error);
    }

    [Fact]
    public void Save_deletes_an_empty_column_left_out_of_the_drafts()
    {
        var service = Service();
        var ids = service.Get().Columns.ToDictionary(column => column.Name, column => column.Id);

        var board = service.SaveColumns(
        [
            new ColumnDraft(ids["New"], "New"),
            new ColumnDraft(ids["Active"], "Active"),
            new ColumnDraft(ids["Done"], "Done"),
        ]);

        Assert.Equal(["New", "Active", "Done"], board.Columns.Select(column => column.Name));
        Assert.Equal(["New", "Active", "Done"], StoredColumns().Select(column => column.Name));
        Assert.Equal([0, 1, 2], StoredColumns().Select(column => column.Position));
    }

    [Fact]
    public void Save_refuses_to_delete_a_column_that_holds_tickets_and_changes_nothing()
    {
        var service = Service();
        var ids = service.Get().Columns.ToDictionary(column => column.Name, column => column.Id);
        AddTicket(ids["Done"], 0, "finished");
        var before = Snapshot();

        var failure = Assert.Throws<DevOpsException>(() => service.SaveColumns(
        [
            new ColumnDraft(ids["New"], "Backlog"), // an earlier change in the same call...
            new ColumnDraft(null, "Added"),
            new ColumnDraft(ids["Active"], "Active"),
            new ColumnDraft(ids["Review"], "Review"),
            // ...and Done, which holds a ticket, is left out.
        ]));

        Assert.Equal(DevOpsError.ColumnNotEmpty, failure.Error);
        Assert.Equal(before, Snapshot()); // ...is rolled back
    }

    [Fact]
    public void Save_refuses_an_empty_list()
    {
        var service = Service();
        service.Get();
        var before = Snapshot();

        var failure = Assert.Throws<DevOpsException>(() => service.SaveColumns([]));

        Assert.Equal(DevOpsError.LastColumn, failure.Error);
        Assert.Equal(before, Snapshot());
    }

    [Fact]
    public void Save_rejects_an_unknown_column_id()
    {
        var service = Service();
        var ids = service.Get().Columns.ToDictionary(column => column.Name, column => column.Id);
        var before = Snapshot();

        var failure = Assert.Throws<DevOpsException>(() => service.SaveColumns(
        [
            new ColumnDraft(ids["New"], "Renamed"),
            new ColumnDraft(999, "Ghost"),
        ]));

        Assert.Equal(DevOpsError.ColumnNotFound, failure.Error);
        Assert.Equal(before, Snapshot());
    }

    [Fact]
    public void Save_rejects_the_same_column_id_twice()
    {
        var service = Service();
        var id = service.Get().Columns[0].Id;
        var before = Snapshot();

        var failure = Assert.Throws<DevOpsException>(() => service.SaveColumns(
        [
            new ColumnDraft(id, "One"),
            new ColumnDraft(id, "Two"),
        ]));

        Assert.Equal(DevOpsError.ColumnNotFound, failure.Error);
        Assert.Equal(before, Snapshot());
    }

    [Fact]
    public void Save_does_not_touch_the_tickets_of_the_columns_it_keeps()
    {
        var service = Service();
        var ids = service.Get().Columns.ToDictionary(column => column.Name, column => column.Id);
        AddTicket(ids["Active"], 0, "keep me");

        var board = service.SaveColumns(
        [
            new ColumnDraft(ids["Active"], "In progress"),
            new ColumnDraft(ids["New"], "New"),
        ]);

        Assert.Equal("keep me", board.Columns[0].Cards.Single().Title);
        Assert.Equal("In progress", board.Columns[0].Name);
    }

    // ---- helpers ----

    private void AssertSaveFails(DevOpsError expected, params ColumnDraft[] drafts)
    {
        var service = Service();
        service.Get();
        var before = Snapshot();

        var failure = Assert.Throws<DevOpsException>(() => service.SaveColumns(drafts));

        Assert.Equal(expected, failure.Error);
        Assert.Equal(before, Snapshot());
    }

    private int AddColumn(string name, int position) =>
        _store.InTransaction(data => data.Insert(new DevOpsColumnEntity { Name = name, Position = position }));

    private int AddTicket(int columnId, int position, string title, Guid? assignee = null, string? tagsJson = null) =>
        _store.InTransaction(data => data.Insert(new DevOpsTicketEntity
        {
            ColumnId = columnId, Position = position, Title = title, AssigneeKey = assignee, TagsJson = tagsJson,
            CreatedByKey = Guid.NewGuid(), CreatedUtc = Now, UpdatedUtc = Now,
        }));

    private IReadOnlyList<DevOpsColumnEntity> StoredColumns() => _store.InTransaction(data => data.Columns());

    /// <summary>Columns and tickets as plain text, to compare "nothing changed".</summary>
    private string Snapshot() => _store.InTransaction(data =>
        string.Join("|", data.Columns().Select(column => $"c{column.Id}:{column.Name}@{column.Position}")
            .Concat(data.TicketCards().Select(ticket => $"t{ticket.Id}:{ticket.Title}@{ticket.ColumnId}/{ticket.Position}"))));
}
