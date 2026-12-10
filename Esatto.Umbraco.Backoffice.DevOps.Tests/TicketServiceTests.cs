using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class TicketServiceTests
{
    private static readonly DateTimeOffset Start = new(2026, 12, 9, 12, 0, 0, TimeSpan.Zero);

    private readonly InMemoryDevOpsStore _store = new();
    private readonly FakeUsers _users = new();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly Guid _me = Guid.NewGuid();

    public TicketServiceTests()
    {
        _users.Add(_me, "Me");
        _users.CurrentKey = _me;
    }

    private TicketService Service(IRichTextSanitizer? sanitizer = null) =>
        new(_store, _users, sanitizer ?? new TaggingSanitizer(), _time);

    private static TicketEdit Edit(
        string title = "Title", string? description = null, string? acceptance = null, Guid? assignee = null, params string[] tags) =>
        new(title, description, acceptance, assignee, tags);

    // ---- Create ----

    [Fact]
    public void Create_puts_the_ticket_first_in_the_first_column_and_pushes_the_rest_down()
    {
        // The first column by position is NOT the one with the lowest id.
        var second = AddColumn("Active", 1);
        var first = AddColumn("New", 0);
        var older = AddTicket(first, 0, "older");
        var oldest = AddTicket(first, 1, "oldest");
        var elsewhere = AddTicket(second, 0, "elsewhere");

        var created = Service().Create("  Brand new ");

        Assert.Equal("Brand new", created.Title);
        Assert.Equal(first, created.ColumnId);
        Assert.Equal([created.Id, older, oldest], TicketIds(first));
        Assert.Equal([0, 1, 2], Positions(first));
        Assert.Equal([elsewhere], TicketIds(second));
        Assert.Equal(_me, created.CreatedByKey);
        Assert.Equal("Me", created.CreatedByName);
        Assert.Equal(Start.UtcDateTime, created.CreatedUtc);
        Assert.Equal(created.CreatedUtc, created.UpdatedUtc);
        Assert.Equal("", created.Description);
        Assert.Equal("", created.AcceptanceCriteria);
        Assert.Empty(created.Tags);
        Assert.Empty(created.Comments);
        Assert.Null(created.AssigneeKey);
    }

    [Fact]
    public void Create_needs_a_signed_in_user()
    {
        AddColumn("New", 0);
        _users.CurrentKey = null;

        AssertFails(DevOpsError.Forbidden, () => Service().Create("Title"), unchanged: true);
    }

    [Fact]
    public void Create_without_any_columns_throws_ColumnNotFound()
    {
        AssertFails(DevOpsError.ColumnNotFound, () => Service().Create("Title"), unchanged: true);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_rejects_a_blank_title(string title)
    {
        AddColumn("New", 0);

        AssertFails(DevOpsError.TitleRequired, () => Service().Create(title), unchanged: true);
    }

    [Fact]
    public void Create_rejects_a_256_character_title_and_accepts_255()
    {
        AddColumn("New", 0);

        AssertFails(DevOpsError.TitleTooLong, () => Service().Create(new string('x', 256)), unchanged: true);
        Assert.Equal(255, Service().Create(new string('x', 255)).Title.Length);
    }

    [Fact]
    public void Create_numbers_are_never_reused_after_a_delete()
    {
        AddColumn("New", 0);
        var service = Service();
        var first = service.Create("one");
        var second = service.Create("two");

        service.Delete(second.Id);
        var third = service.Create("three");

        Assert.Equal([1, 2, 3], new[] { first.Id, second.Id, third.Id });
    }

    // ---- Update ----

    [Fact]
    public void Update_trims_and_dedupes_tags_ignoring_case()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");

        var view = Service().Update(id, Edit(tags: [" bug ", "Bug", "", "   ", "ui", "BUG", "Åtgärd", "åtgärd"]));

        Assert.Equal(["bug", "ui", "Åtgärd"], view.Tags);
        Assert.Equal(["bug", "ui", "Åtgärd"], TagList.Parse(Stored(id).TagsJson));
    }

    [Fact]
    public void Update_rejects_21_tags_and_accepts_20()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");
        string[] Tags(int count) => Enumerable.Range(1, count).Select(n => $"tag{n}").ToArray();

        AssertFails(DevOpsError.TooManyTags, () => Service().Update(id, Edit(tags: Tags(21))), unchanged: true);
        Assert.Equal(20, Service().Update(id, Edit(tags: Tags(20))).Tags.Count);
    }

    [Fact]
    public void Update_counts_tags_after_dropping_duplicates()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");
        var tags = Enumerable.Range(1, 20).Select(n => $"tag{n}").Append("TAG1").Append(" tag2 ").ToArray();

        Assert.Equal(20, Service().Update(id, Edit(tags: tags)).Tags.Count);
    }

    [Fact]
    public void Update_rejects_a_31_character_tag_and_accepts_30_measured_after_trimming()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");

        AssertFails(DevOpsError.TagTooLong, () => Service().Update(id, Edit(tags: [new string('x', 31)])), unchanged: true);
        Assert.Equal([new string('x', 30)], Service().Update(id, Edit(tags: [$"  {new string('x', 30)} "])).Tags);
    }

    [Fact]
    public void Update_rejects_tags_that_would_not_fit_the_1000_character_column()
    {
        // 20 tags of 30 quotes: each quote is stored as two characters, so ~1260 characters.
        var id = AddTicket(AddColumn("New", 0), 0, "t");
        var tags = Enumerable.Range(0, 20).Select(n => new string('"', 29) + (char)('a' + n)).ToArray();

        AssertFails(DevOpsError.TagTooLong, () => Service().Update(id, Edit(tags: tags)), unchanged: true);
    }

    [Fact]
    public void Update_stores_twenty_full_length_tags()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");
        var tags = Enumerable.Range(0, 20).Select(n => new string((char)('a' + n), 30)).ToArray();

        Assert.Equal(tags, Service().Update(id, Edit(tags: tags)).Tags);
    }

    [Fact]
    public void Update_rejects_an_unknown_assignee()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");

        AssertFails(DevOpsError.AssigneeNotFound, () => Service().Update(id, Edit(assignee: Guid.NewGuid())), unchanged: true);
    }

    [Fact]
    public void Update_assigns_a_known_user_and_null_clears_the_assignee()
    {
        var ada = Guid.NewGuid();
        _users.Add(ada, "Ada");
        var id = AddTicket(AddColumn("New", 0), 0, "t");

        var assigned = Service().Update(id, Edit(assignee: ada));
        Assert.Equal((ada, "Ada"), (assigned.AssigneeKey, assigned.AssigneeName));

        var cleared = Service().Update(id, Edit(assignee: null));
        Assert.Equal((null, null), (cleared.AssigneeKey, cleared.AssigneeName));
        Assert.Null(Stored(id).AssigneeKey);
    }

    [Theory]
    [InlineData("")]
    [InlineData("  ")]
    public void Update_rejects_a_blank_title(string title)
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");

        AssertFails(DevOpsError.TitleRequired, () => Service().Update(id, Edit(title: title)), unchanged: true);
    }

    [Fact]
    public void Update_rejects_a_256_character_title_and_trims_the_title()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");

        AssertFails(DevOpsError.TitleTooLong, () => Service().Update(id, Edit(title: new string('x', 256))), unchanged: true);
        Assert.Equal("Trimmed", Service().Update(id, Edit(title: "  Trimmed ")).Title);
    }

    [Fact]
    public void Update_stores_the_sanitizer_output_for_description_and_acceptance_criteria()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");

        var view = Service().Update(id, Edit(description: "<p>d</p>", acceptance: "<p>a</p>"));

        Assert.Equal("[clean]<p>d</p>", view.Description);
        Assert.Equal("[clean]<p>a</p>", view.AcceptanceCriteria);
        Assert.Equal("[clean]<p>d</p>", Stored(id).Description);
        Assert.Equal("[clean]<p>a</p>", Stored(id).AcceptanceCriteria);
    }

    [Fact]
    public void Update_with_no_description_stores_what_the_sanitizer_makes_of_nothing()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");

        var view = Service(new IdentitySanitizer()).Update(id, Edit(description: null, acceptance: null));

        Assert.Equal("", view.Description);
        Assert.Equal("", view.AcceptanceCriteria);
    }

    [Fact]
    public void Update_rejects_content_over_100000_characters_and_accepts_exactly_100000()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");
        var service = Service(new IdentitySanitizer());

        AssertFails(DevOpsError.ContentTooLong, () => service.Update(id, Edit(description: new string('x', 100_001))), unchanged: true);
        AssertFails(DevOpsError.ContentTooLong, () => service.Update(id, Edit(acceptance: new string('x', 100_001))), unchanged: true);
        Assert.Equal(100_000, service.Update(id, Edit(description: new string('x', 100_000))).Description.Length);
    }

    [Fact]
    public void Update_measures_the_content_after_sanitizing_not_before()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");
        var service = Service(new FixedSanitizer(new string('x', 100_001)));

        AssertFails(DevOpsError.ContentTooLong, () => service.Update(id, Edit(description: "<p>short</p>")), unchanged: true);
    }

    [Fact]
    public void Update_sets_UpdatedUtc_but_not_column_or_position()
    {
        var column = AddColumn("New", 0);
        AddTicket(column, 0, "above");
        var id = AddTicket(column, 1, "t");
        var before = Stored(id);
        _time.Advance(TimeSpan.FromHours(2));

        var view = Service().Update(id, Edit(title: "Renamed"));

        var after = Stored(id);
        Assert.Equal(Start.UtcDateTime.AddHours(2), after.UpdatedUtc);
        Assert.Equal(view.UpdatedUtc, after.UpdatedUtc);
        Assert.Equal(before.CreatedUtc, after.CreatedUtc);
        Assert.Equal((before.ColumnId, before.Position), (after.ColumnId, after.Position));
        Assert.Equal(before.CreatedByKey, after.CreatedByKey);
    }

    [Fact]
    public void Update_of_a_missing_ticket_throws_TicketNotFound()
    {
        AddColumn("New", 0);

        AssertFails(DevOpsError.TicketNotFound, () => Service().Update(99, Edit()), unchanged: true);
    }

    // ---- Move ----

    [Fact]
    public void Move_between_columns_renumbers_both_columns_and_returns_both_orders()
    {
        var (a, b, a1, a2, a3, b1, b2) = TwoColumns();

        var result = Service().Move(a2, b, 1);

        Assert.Equal([a1, a3], TicketIds(a));
        Assert.Equal([b1, a2, b2], TicketIds(b));
        Assert.Equal([0, 1], Positions(a));
        Assert.Equal([0, 1, 2], Positions(b));
        Assert.Equal(b, Stored(a2).ColumnId);
        Assert.Equal(2, result.Columns.Count);
        Assert.Equal([a1, a3], result.Columns.Single(column => column.ColumnId == a).TicketIds);
        Assert.Equal([b1, a2, b2], result.Columns.Single(column => column.ColumnId == b).TicketIds);
    }

    [Fact]
    public void Move_within_a_column_reorders_and_returns_one_order()
    {
        var (a, _, a1, a2, a3, _, _) = TwoColumns();

        var result = Service().Move(a1, a, 1);

        Assert.Equal([a2, a1, a3], TicketIds(a));
        Assert.Equal([0, 1, 2], Positions(a));
        var only = Assert.Single(result.Columns);
        Assert.Equal(a, only.ColumnId);
        Assert.Equal([a2, a1, a3], only.TicketIds);
    }

    [Fact]
    public void Move_to_the_end_of_the_same_column_puts_the_ticket_last()
    {
        var (a, _, a1, a2, a3, _, _) = TwoColumns();

        Service().Move(a1, a, 2);

        Assert.Equal([a2, a3, a1], TicketIds(a));
    }

    [Theory]
    [InlineData(99)]
    [InlineData(int.MaxValue)]
    public void Move_clamps_a_too_large_index_to_the_end(int index)
    {
        var (a, b, _, a2, _, b1, b2) = TwoColumns();

        Service().Move(a2, b, index);

        Assert.Equal([b1, b2, a2], TicketIds(b));
        Assert.Equal([0, 1, 2], Positions(b));
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(int.MinValue)]
    public void Move_clamps_a_negative_index_to_the_top(int index)
    {
        var (a, b, _, a2, _, b1, b2) = TwoColumns();

        Service().Move(a2, b, index);

        Assert.Equal([a2, b1, b2], TicketIds(b));
        Assert.Equal([0, 1, 2], Positions(b));
    }

    [Fact]
    public void Move_into_an_empty_column_works()
    {
        var (a, _, a1, a2, a3, _, _) = TwoColumns();
        var empty = AddColumn("Done", 2);

        Service().Move(a2, empty, 0);

        Assert.Equal([a2], TicketIds(empty));
        Assert.Equal([a1, a3], TicketIds(a));
    }

    [Fact]
    public void Move_does_not_change_UpdatedUtc()
    {
        var (_, b, _, a2, _, _, _) = TwoColumns();
        var before = Stored(a2).UpdatedUtc;
        _time.Advance(TimeSpan.FromDays(1));

        Service().Move(a2, b, 0);

        Assert.Equal(before, Stored(a2).UpdatedUtc);
    }

    [Fact]
    public void Move_to_a_column_that_no_longer_exists_throws_ColumnNotFound_and_changes_nothing()
    {
        var (_, _, _, a2, _, _, _) = TwoColumns();

        AssertFails(DevOpsError.ColumnNotFound, () => Service().Move(a2, 999, 0), unchanged: true);
    }

    [Fact]
    public void Move_of_a_deleted_ticket_throws_TicketNotFound()
    {
        var (_, b, _, a2, _, _, _) = TwoColumns();
        Service().Delete(a2);

        AssertFails(DevOpsError.TicketNotFound, () => Service().Move(a2, b, 0), unchanged: true);
    }

    // ---- Get / Delete ----

    [Fact]
    public void Get_and_Delete_of_a_missing_ticket_throw_TicketNotFound()
    {
        AddColumn("New", 0);

        AssertFails(DevOpsError.TicketNotFound, () => Service().Get(42), unchanged: true);
        AssertFails(DevOpsError.TicketNotFound, () => Service().Delete(42), unchanged: true);
    }

    [Fact]
    public void Delete_removes_comments_and_closes_the_gap_in_positions()
    {
        var column = AddColumn("New", 0);
        var first = AddTicket(column, 0, "first");
        var middle = AddTicket(column, 1, "middle");
        var last = AddTicket(column, 2, "last");
        AddComment(middle, _me, "going", Start.UtcDateTime);

        Service().Delete(middle);

        Assert.Equal([first, last], TicketIds(column));
        Assert.Equal([0, 1], Positions(column));
        Assert.Empty(_store.InTransaction(data => data.Comments(middle)));
    }

    [Fact]
    public void Get_marks_only_the_current_users_comments_as_modifiable_and_shows_Unknown_user_for_missing_authors()
    {
        var ada = Guid.NewGuid();
        var gone = Guid.NewGuid();
        _users.Add(ada, "Ada");
        var id = AddTicket(AddColumn("New", 0), 0, "t");
        var t0 = Start.UtcDateTime;
        AddComment(id, gone, "from a deleted user", t0.AddMinutes(3));
        AddComment(id, ada, "from Ada", t0.AddMinutes(1));
        AddComment(id, _me, "mine, edited", t0.AddMinutes(2), edited: true);

        var comments = Service().Get(id).Comments;

        Assert.Equal(["from Ada", "mine, edited", "from a deleted user"], comments.Select(comment => comment.Text));
        Assert.Equal([false, true, false], comments.Select(comment => comment.CanModify));
        Assert.Equal(["Ada", "Me", DevOpsConstants.UnknownUser], comments.Select(comment => comment.AuthorName));
        Assert.Equal([false, true, false], comments.Select(comment => comment.IsEdited));
    }

    [Fact]
    public void Get_marks_no_comment_as_modifiable_when_nobody_is_signed_in()
    {
        var id = AddTicket(AddColumn("New", 0), 0, "t");
        AddComment(id, _me, "mine", Start.UtcDateTime);
        _users.CurrentKey = null;

        Assert.False(Service().Get(id).Comments.Single().CanModify);
    }

    [Fact]
    public void Get_shows_Unknown_user_for_a_missing_creator_and_assignee()
    {
        var gone = Guid.NewGuid();
        var id = _store.InTransaction(data => data.Insert(new DevOpsTicketEntity
        {
            ColumnId = AddColumn("New", 0), Title = "t", AssigneeKey = gone, CreatedByKey = gone,
            CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime,
        }));

        var view = Service().Get(id);

        Assert.Equal(DevOpsConstants.UnknownUser, view.CreatedByName);
        Assert.Equal(DevOpsConstants.UnknownUser, view.AssigneeName);
        Assert.Equal(gone, view.AssigneeKey);
    }

    // ---- helpers ----

    // ---- Status ----

    private void SetStoredStatus(int id, string? status) => _store.InTransaction(data =>
    {
        var ticket = data.Ticket(id)!;
        ticket.Status = status;
        data.Update(ticket);
        return 0;
    });

    [Fact]
    public void Create_makes_a_new_ticket_Open()
    {
        AddColumn("New", 0);

        var created = Service().Create("x");

        Assert.Equal("Open", created.Status);
        Assert.Equal("Open", Stored(created.Id).Status);
    }

    [Theory]
    [InlineData("Open")]
    [InlineData("OnHold")]
    [InlineData("Blocked")]
    [InlineData("Resolved")]
    public void Update_saves_each_status(string status)
    {
        var t = TwoColumns();

        var saved = Service().Update(t.A1, new TicketEdit("T", null, null, null, [], status));

        Assert.Equal(status, saved.Status);
        Assert.Equal(status, Stored(t.A1).Status);
    }

    [Fact]
    public void Update_without_a_status_leaves_it_as_it_was_so_an_older_client_keeps_working()
    {
        var t = TwoColumns();
        SetStoredStatus(t.A1, "Blocked");

        var saved = Service().Update(t.A1, new TicketEdit("Renamed", null, null, null, [], null));

        Assert.Equal("Blocked", saved.Status);
        Assert.Equal("Blocked", Stored(t.A1).Status);
    }

    [Theory]
    [InlineData("blocked")]
    [InlineData("Done")]
    [InlineData("")]
    [InlineData(" Open")]
    [InlineData("Open ")]
    public void Update_rejects_a_status_that_is_not_one_of_the_four(string status)
    {
        var t = TwoColumns();

        AssertFails(DevOpsError.InvalidStatus, () => Service().Update(t.A1, new TicketEdit("T", null, null, null, [], status)), unchanged: true);
    }

    [Fact]
    public void A_ticket_from_before_status_existed_reads_as_Open()
    {
        var t = TwoColumns(); // AddTicket stores no status, like a row from before the column was added

        Assert.Null(Stored(t.A1).Status);
        Assert.Equal("Open", Service().Get(t.A1).Status);
    }

    [Fact]
    public void Move_leaves_the_status_alone()
    {
        var t = TwoColumns();
        SetStoredStatus(t.A1, "Blocked");

        Service().Move(t.A1, t.B, 0);

        Assert.Equal("Blocked", Stored(t.A1).Status);
    }

    // ---- Effort: story points on a fixed scale, 0 meaning not estimated ----

    private void SetStoredEffort(int id, int? effort) => _store.InTransaction(data =>
    {
        var ticket = data.Ticket(id)!;
        ticket.Effort = effort;
        data.Update(ticket);
        return 0;
    });

    [Fact]
    public void Create_makes_a_new_ticket_without_an_estimate()
    {
        AddColumn("New", 0);

        var created = Service().Create("x");

        Assert.Equal(0, created.Effort);
        Assert.Null(Stored(created.Id).Effort);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(5)]
    [InlineData(8)]
    [InlineData(13)]
    public void Update_saves_each_story_point_value(int points)
    {
        var t = TwoColumns();

        var saved = Service().Update(t.A1, new TicketEdit("T", null, null, null, [], null, points));

        Assert.Equal(points, saved.Effort);
        Assert.Equal(points, Stored(t.A1).Effort);
    }

    [Fact]
    public void Update_with_zero_clears_the_estimate()
    {
        var t = TwoColumns();
        SetStoredEffort(t.A1, 8);

        var saved = Service().Update(t.A1, new TicketEdit("T", null, null, null, [], null, 0));

        Assert.Equal(0, saved.Effort);
        Assert.Null(Stored(t.A1).Effort);
    }

    [Fact]
    public void Update_without_an_effort_leaves_it_as_it_was_so_an_older_client_keeps_working()
    {
        var t = TwoColumns();
        SetStoredEffort(t.A1, 5);

        var saved = Service().Update(t.A1, new TicketEdit("Renamed", null, null, null, [], null, null));

        Assert.Equal(5, saved.Effort);
        Assert.Equal(5, Stored(t.A1).Effort);
    }

    [Theory]
    [InlineData(4)]
    [InlineData(6)]
    [InlineData(7)]
    [InlineData(9)]
    [InlineData(14)]
    [InlineData(21)]
    [InlineData(100)]
    [InlineData(-1)]
    [InlineData(int.MaxValue)]
    public void Update_rejects_a_value_that_is_not_on_the_scale(int points)
    {
        var t = TwoColumns();

        AssertFails(DevOpsError.InvalidEffort, () => Service().Update(t.A1, new TicketEdit("T", null, null, null, [], null, points)), unchanged: true);
    }

    [Fact]
    public void A_ticket_from_before_effort_existed_reads_as_not_estimated()
    {
        var t = TwoColumns(); // AddTicket stores no effort, like a row from before the column was added

        Assert.Null(Stored(t.A1).Effort);
        Assert.Equal(0, Service().Get(t.A1).Effort);
    }

    [Fact]
    public void Move_leaves_the_effort_alone()
    {
        var t = TwoColumns();
        SetStoredEffort(t.A1, 13);

        Service().Move(t.A1, t.B, 0);

        Assert.Equal(13, Stored(t.A1).Effort);
    }

    // ---- Priority: 1 (highest) to 5 (lowest), 0 meaning not set ----

    private void SetStoredPriority(int id, int? priority) => _store.InTransaction(data =>
    {
        var ticket = data.Ticket(id)!;
        ticket.Priority = priority;
        data.Update(ticket);
        return 0;
    });

    [Fact]
    public void Create_makes_a_new_ticket_without_a_priority()
    {
        AddColumn("New", 0);

        var created = Service().Create("x");

        Assert.Equal(0, created.Priority);
        Assert.Null(Stored(created.Id).Priority);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(5)]
    public void Update_saves_each_priority(int level)
    {
        var t = TwoColumns();

        var saved = Service().Update(t.A1, new TicketEdit("T", null, null, null, [], null, null, level));

        Assert.Equal(level, saved.Priority);
        Assert.Equal(level, Stored(t.A1).Priority);
    }

    [Fact]
    public void Update_with_zero_takes_the_priority_away()
    {
        var t = TwoColumns();
        SetStoredPriority(t.A1, 2);

        var saved = Service().Update(t.A1, new TicketEdit("T", null, null, null, [], null, null, 0));

        Assert.Equal(0, saved.Priority);
        Assert.Null(Stored(t.A1).Priority);
    }

    [Fact]
    public void Update_without_a_priority_leaves_it_as_it_was_so_an_older_client_keeps_working()
    {
        var t = TwoColumns();
        SetStoredPriority(t.A1, 4);

        var saved = Service().Update(t.A1, new TicketEdit("Renamed", null, null, null, [], null, null, null));

        Assert.Equal(4, saved.Priority);
        Assert.Equal(4, Stored(t.A1).Priority);
    }

    [Theory]
    [InlineData(6)]
    [InlineData(10)]
    [InlineData(-1)]
    [InlineData(int.MaxValue)]
    [InlineData(int.MinValue)]
    public void Update_rejects_a_level_that_is_not_1_to_5(int level)
    {
        var t = TwoColumns();

        AssertFails(DevOpsError.InvalidPriority, () => Service().Update(t.A1, new TicketEdit("T", null, null, null, [], null, null, level)), unchanged: true);
    }

    [Fact]
    public void A_ticket_from_before_priority_existed_reads_as_not_set()
    {
        var t = TwoColumns(); // AddTicket stores no priority, like a row from before the column was added

        Assert.Null(Stored(t.A1).Priority);
        Assert.Equal(0, Service().Get(t.A1).Priority);
    }

    [Fact]
    public void Move_leaves_the_priority_alone()
    {
        var t = TwoColumns();
        SetStoredPriority(t.A1, 1);

        Service().Move(t.A1, t.B, 0);

        Assert.Equal(1, Stored(t.A1).Priority);
    }

    [Fact]
    public void Priority_and_effort_are_independent_of_each_other()
    {
        var t = TwoColumns();

        var saved = Service().Update(t.A1, new TicketEdit("T", null, null, null, [], null, 8, 2));
        Assert.Equal((8, 2), (saved.Effort, saved.Priority));

        saved = Service().Update(t.A1, new TicketEdit("T", null, null, null, [], null, 0, null));
        Assert.Equal((0, 2), (saved.Effort, saved.Priority));
    }

    // ---- Rich text size: pictures are not counted as text ----

    private static string WithPicture(string text, int pictureChars) =>
        $"<p>{text}</p><img src=\"data:image/png;base64,{new string('A', pictureChars)}\">";

    [Fact]
    public void Update_counts_only_the_text_against_the_text_limit_not_the_pictures()
    {
        var t = TwoColumns();
        var html = WithPicture(new string('x', DevOpsConstants.RichTextMaxLength - 7), 2_500_000); // "<p>" + text + "</p>" is exactly the limit

        var saved = Service(new IdentitySanitizer()).Update(t.A1, Edit(description: html));

        Assert.Equal(html, saved.Description);
    }

    [Fact]
    public void Update_refuses_text_over_the_limit_even_when_a_picture_sits_beside_it()
    {
        var t = TwoColumns();
        var html = WithPicture(new string('x', DevOpsConstants.RichTextMaxLength - 6), 100); // one over

        AssertFails(DevOpsError.ContentTooLong, () => Service(new IdentitySanitizer()).Update(t.A1, Edit(description: html)), unchanged: true);
    }

    [Fact]
    public void Update_refuses_a_field_larger_than_the_text_limit_plus_five_full_pictures_whatever_it_is_made_of()
    {
        var t = TwoColumns();
        // Text dressed up as picture data would escape the text count; the total cap still bounds it.
        var html = "<p>x</p>" + new string('A', DevOpsConstants.RichTextMaxLength + DevOpsConstants.MaxImagesPerField * DevOpsConstants.MaxImageDataLength);

        AssertFails(DevOpsError.ContentTooLong, () => Service(new IdentitySanitizer()).Update(t.A1, Edit(acceptance: html)), unchanged: true);
    }

    // ---- Rich text: the input is bounded before it is parsed ----

    [Theory]
    [InlineData(DevOpsConstants.MaxMarkupLength + 1)]
    public void Update_refuses_too_much_markup_without_parsing_it(int length)
    {
        var t = TwoColumns();

        AssertFails(DevOpsError.ContentTooLong, () => Service(new ThrowingSanitizer()).Update(t.A1, Edit(description: new string('x', length))), unchanged: true);
    }

    [Fact]
    public void Update_refuses_too_many_elements_without_parsing_them()
    {
        var t = TwoColumns();
        var html = string.Concat(Enumerable.Repeat("<br>", DevOpsConstants.MaxTagsPerField + 1));

        AssertFails(DevOpsError.ContentTooComplex, () => Service(new ThrowingSanitizer()).Update(t.A1, Edit(acceptance: html)), unchanged: true);
    }

    [Fact]
    public void Update_refuses_too_many_links_without_parsing_them()
    {
        var t = TwoColumns();
        var html = string.Concat(Enumerable.Repeat("<a href=/x><div>", DevOpsConstants.MaxLinksPerField + 1));

        AssertFails(DevOpsError.ContentTooComplex, () => Service(new ThrowingSanitizer()).Update(t.A1, Edit(description: html)), unchanged: true);
    }

    [Fact]
    public void Update_accepts_a_large_real_document()
    {
        var t = TwoColumns();
        var paragraphs = string.Concat(Enumerable.Range(0, 1_500).Select(i => $"<p>Paragraph {i} with <strong>bold</strong> text</p>"));
        var links = string.Concat(Enumerable.Range(0, DevOpsConstants.MaxLinksPerField / 2).Select(i => $"<p><a href=\"https://example.com/{i}\">link {i}</a></p>"));

        var saved = Service(new IdentitySanitizer()).Update(t.A1, Edit(description: paragraphs + links));

        Assert.Equal(paragraphs + links, saved.Description);
    }

    [Fact]
    public void Update_accepts_a_full_text_beside_five_full_size_pictures_with_the_longest_alt_text()
    {
        // Every limit at its edge at once, through the real sanitizer: the cap on the whole field must leave room for the tags around the data
        // and for the alt text (500 quotes, each written as &quot;), which the text limit does not count.
        var t = TwoColumns();
        var picture = $"<img src=\"data:image/png;base64,{new string('A', DevOpsConstants.MaxImageDataLength - "data:image/png;base64,".Length)}\" alt=\"{new string('"', 500)}\">";
        var html = "<p>" + new string('x', DevOpsConstants.RichTextMaxLength - 7) + "</p>" + string.Concat(Enumerable.Repeat(picture, DevOpsConstants.MaxImagesPerField));

        var saved = Service(new HtmlRichTextSanitizer()).Update(t.A1, Edit(description: html));

        Assert.Equal(DevOpsConstants.MaxImagesPerField, saved.Description.Split("<img ").Length - 1);
    }

    private void AssertFails(DevOpsError expected, Action action, bool unchanged)
    {
        var before = Snapshot();

        var failure = Assert.Throws<DevOpsException>(action);

        Assert.Equal(expected, failure.Error);
        if (unchanged) Assert.Equal(before, Snapshot());
    }

    private void AssertFails<T>(DevOpsError expected, Func<T> action, bool unchanged) =>
        AssertFails(expected, () => { action(); }, unchanged);

    private (int A, int B, int A1, int A2, int A3, int B1, int B2) TwoColumns()
    {
        var a = AddColumn("A", 0);
        var b = AddColumn("B", 1);
        return (a, b, AddTicket(a, 0, "a1"), AddTicket(a, 1, "a2"), AddTicket(a, 2, "a3"), AddTicket(b, 0, "b1"), AddTicket(b, 1, "b2"));
    }

    private int AddColumn(string name, int position) =>
        _store.InTransaction(data => data.Insert(new DevOpsColumnEntity { Name = name, Position = position }));

    private int AddTicket(int columnId, int position, string title) =>
        _store.InTransaction(data => data.Insert(new DevOpsTicketEntity
        {
            ColumnId = columnId, Position = position, Title = title,
            CreatedByKey = _me, CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime,
        }));

    private void AddComment(int ticketId, Guid author, string text, DateTime createdUtc, bool edited = false) =>
        _store.InTransaction(data => data.Insert(new DevOpsCommentEntity
        {
            TicketId = ticketId, AuthorKey = author, Text = text, CreatedUtc = createdUtc,
            UpdatedUtc = edited ? createdUtc.AddMinutes(1) : createdUtc,
        }));

    private DevOpsTicketEntity Stored(int id) => _store.InTransaction(data => data.Ticket(id))!;

    private int[] TicketIds(int columnId) => _store.InTransaction(data => data.TicketCardsInColumn(columnId).Select(ticket => ticket.Id).ToArray());

    private int[] Positions(int columnId) => _store.InTransaction(data => data.TicketCardsInColumn(columnId).Select(ticket => ticket.Position).ToArray());

    /// <summary>Everything in the store as plain text, to compare "nothing changed".</summary>
    private string Snapshot() => _store.InTransaction(data => string.Join("|",
        data.Columns().Select(column => $"c{column.Id}:{column.Name}@{column.Position}")
            .Concat(data.TicketCards().Select(card => data.Ticket(card.Id)!).Select(t =>
                $"t{t.Id}:{t.Title}@{t.ColumnId}/{t.Position}:{t.Description}:{t.AcceptanceCriteria}:{t.AssigneeKey}:{t.TagsJson}:{t.UpdatedUtc:O}"))
            .Concat(data.TicketCards().SelectMany(t => data.Comments(t.Id)).Select(c => $"m{c.Id}:{c.Text}"))));

    private sealed class TaggingSanitizer : IRichTextSanitizer
    {
        public string Sanitize(string? html) => "[clean]" + html;
    }

    private sealed class ThrowingSanitizer : IRichTextSanitizer
    {
        public string Sanitize(string? html) =>
            string.IsNullOrEmpty(html) ? string.Empty : throw new InvalidOperationException("The input should have been refused before it was parsed.");
    }

    private sealed class IdentitySanitizer : IRichTextSanitizer
    {
        public string Sanitize(string? html) => html ?? "";
    }

    private sealed class FixedSanitizer(string result) : IRichTextSanitizer
    {
        public string Sanitize(string? html) => result;
    }
}
