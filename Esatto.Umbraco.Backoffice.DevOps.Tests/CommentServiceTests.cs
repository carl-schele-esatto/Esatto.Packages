using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class CommentServiceTests
{
    private static readonly DateTimeOffset Start = new(2026, 12, 9, 12, 0, 0, TimeSpan.Zero);

    private readonly InMemoryDevOpsStore _store = new();
    private readonly FakeUsers _users = new();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly Guid _me = Guid.NewGuid();
    private readonly Guid _other = Guid.NewGuid();
    private readonly int _ticket;

    public CommentServiceTests()
    {
        _users.Add(_me, "Me").Add(_other, "Other");
        _users.CurrentKey = _me;
        _ticket = _store.InTransaction(data =>
        {
            var column = data.Insert(new DevOpsColumnEntity { Name = "New", Position = 0 });
            return data.Insert(new DevOpsTicketEntity
            {
                ColumnId = column, Title = "t", CreatedByKey = _me, CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime,
            });
        });
    }

    private CommentService Service() => new(_store, _users, _time);

    // ---- Add ----

    [Fact]
    public void Add_stores_trimmed_text_with_the_current_user_and_time()
    {
        _time.Advance(TimeSpan.FromMinutes(7));

        var view = Service().Add(_ticket, "  Looks good to me \n");

        var stored = Assert.Single(Stored());
        Assert.Equal("Looks good to me", stored.Text);
        Assert.Equal((_ticket, _me), (stored.TicketId, stored.AuthorKey));
        Assert.Equal(Start.UtcDateTime.AddMinutes(7), stored.CreatedUtc);
        Assert.Equal(stored.CreatedUtc, stored.UpdatedUtc);

        Assert.Equal(stored.Id, view.Id);
        Assert.Equal("Looks good to me", view.Text);
        Assert.Equal((_me, "Me"), (view.AuthorKey, view.AuthorName));
        Assert.Equal((stored.CreatedUtc, stored.UpdatedUtc), (view.CreatedUtc, view.UpdatedUtc));
        Assert.False(view.IsEdited);
        Assert.True(view.CanModify);
    }

    [Fact]
    public void Add_keeps_the_text_as_typed_including_markup_characters()
    {
        // Comments are plain text: the client escapes them when rendering, so the server stores them as they came.
        const string text = "<script>alert(1)</script> & <b>bold</b> \"quoted\"";

        Assert.Equal(text, Service().Add(_ticket, text).Text);
        Assert.Equal(text, Assert.Single(Stored()).Text);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\n\t ")]
    public void Add_rejects_blank_text(string text)
    {
        AssertFails(DevOpsError.TextRequired, () => Service().Add(_ticket, text));
    }

    [Fact]
    public void Add_rejects_4001_character_text_and_accepts_4000_measured_after_trimming()
    {
        AssertFails(DevOpsError.TextTooLong, () => Service().Add(_ticket, new string('x', 4_001)));

        Assert.Equal(4_000, Service().Add(_ticket, $"  {new string('x', 4_000)}  ").Text.Length);
    }

    [Fact]
    public void Add_to_a_missing_ticket_throws_TicketNotFound()
    {
        AssertFails(DevOpsError.TicketNotFound, () => Service().Add(999, "hello"));
    }

    [Fact]
    public void Add_needs_a_signed_in_user()
    {
        _users.CurrentKey = null;

        AssertFails(DevOpsError.Forbidden, () => Service().Add(_ticket, "hello"));
    }

    // ---- Edit ----

    [Fact]
    public void Edit_by_the_author_updates_text_and_marks_it_edited()
    {
        var id = AddComment(_me, "first draft");
        _time.Advance(TimeSpan.FromMinutes(5));

        var view = Service().Edit(id, "  second draft ");

        var stored = Assert.Single(Stored());
        Assert.Equal("second draft", stored.Text);
        Assert.Equal(Start.UtcDateTime, stored.CreatedUtc);
        Assert.Equal(Start.UtcDateTime.AddMinutes(5), stored.UpdatedUtc);
        Assert.Equal("second draft", view.Text);
        Assert.True(view.IsEdited);
        Assert.True(view.CanModify);
        Assert.Equal((_me, "Me"), (view.AuthorKey, view.AuthorName));
    }

    [Theory]
    [InlineData("same")]
    [InlineData("  same  ")]
    public void Edit_with_unchanged_text_does_not_mark_it_edited(string text)
    {
        var id = AddComment(_me, "same");
        _time.Advance(TimeSpan.FromMinutes(5));

        var view = Service().Edit(id, text);

        Assert.Equal(Start.UtcDateTime, Assert.Single(Stored()).UpdatedUtc);
        Assert.False(view.IsEdited);
        Assert.Equal("same", view.Text);
    }

    [Fact]
    public void Edit_rejects_blank_and_too_long_text_and_changes_nothing()
    {
        var id = AddComment(_me, "keep");

        AssertFails(DevOpsError.TextRequired, () => Service().Edit(id, "   "));
        AssertFails(DevOpsError.TextTooLong, () => Service().Edit(id, new string('x', 4_001)));

        Assert.Equal("keep", Assert.Single(Stored()).Text);
    }

    [Fact]
    public void Edit_and_Delete_by_someone_else_throw_Forbidden()
    {
        var id = AddComment(_other, "not mine");

        AssertFails(DevOpsError.Forbidden, () => Service().Edit(id, "hijacked"));
        AssertFails(DevOpsError.Forbidden, () => Service().Delete(id));

        Assert.Equal("not mine", Assert.Single(Stored()).Text);
    }

    [Fact]
    public void Edit_and_Delete_throw_Forbidden_when_nobody_is_signed_in()
    {
        var id = AddComment(_me, "mine");
        _users.CurrentKey = null;

        AssertFails(DevOpsError.Forbidden, () => Service().Edit(id, "changed"));
        AssertFails(DevOpsError.Forbidden, () => Service().Delete(id));
    }

    [Fact]
    public void Edit_and_Delete_of_a_missing_comment_throw_CommentNotFound()
    {
        AssertFails(DevOpsError.CommentNotFound, () => Service().Edit(404, "x"));
        AssertFails(DevOpsError.CommentNotFound, () => Service().Delete(404));
    }

    // ---- Delete ----

    [Fact]
    public void Delete_by_the_author_removes_it_and_only_it()
    {
        var mine = AddComment(_me, "mine");
        var theirs = AddComment(_other, "theirs");

        Service().Delete(mine);

        Assert.Equal(theirs, Assert.Single(Stored()).Id);
    }

    // ---- helpers ----

    private void AssertFails(DevOpsError expected, Action action)
    {
        var before = Snapshot();

        var failure = Assert.Throws<DevOpsException>(action);

        Assert.Equal(expected, failure.Error);
        Assert.Equal(before, Snapshot());
    }

    private int AddComment(Guid author, string text) =>
        _store.InTransaction(data => data.Insert(new DevOpsCommentEntity
        {
            TicketId = _ticket, AuthorKey = author, Text = text, CreatedUtc = Start.UtcDateTime, UpdatedUtc = Start.UtcDateTime,
        }));

    private IReadOnlyList<DevOpsCommentEntity> Stored() => _store.InTransaction(data => data.Comments(_ticket));

    private string Snapshot() => string.Join("|", Stored().Select(c => $"{c.Id}:{c.AuthorKey}:{c.Text}:{c.UpdatedUtc:O}"));
}
