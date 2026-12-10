using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class NotificationMailTests
{
    private const string Board = "https://site.test/umbraco/section/devops";

    private static TicketEvent Event(string kind, string title = "Fix the footer", string? actor = "Anna", string? from = null, string? to = null) =>
        new(kind, 12, title, actor, from, to);

    // ---- one line per kind ----

    [Fact]
    public void A_created_card_says_who_created_it()
    {
        var (subject, body) = NotificationMail.Compose(Event(NotificationEvents.TicketCreated), Board);

        Assert.Equal("[DevOps] Card #12 created: Fix the footer", subject);
        Assert.Contains("Fix the footer", body);
        Assert.Contains("Card #12", body);
        Assert.Contains("Created by Anna", body);
    }

    [Fact]
    public void A_moved_card_says_from_which_column_to_which()
    {
        var (subject, body) = NotificationMail.Compose(Event(NotificationEvents.TicketMoved, from: "New", to: "Doing"), Board);

        Assert.Equal("[DevOps] Card #12 moved to Doing: Fix the footer", subject);
        Assert.Contains("Moved from New to Doing by Anna", body);
    }

    [Fact]
    public void A_status_change_says_old_and_new()
    {
        var (subject, body) = NotificationMail.Compose(Event(NotificationEvents.StatusChanged, from: "Open", to: "Blocked"), Board);

        Assert.Equal("[DevOps] Card #12 status changed to Blocked: Fix the footer", subject);
        Assert.Contains("Status changed from Open to Blocked by Anna", body);
    }

    [Fact]
    public void An_assignment_says_who_it_went_to_and_who_had_it()
    {
        var (subject, body) = NotificationMail.Compose(Event(NotificationEvents.AssigneeChanged, from: "Kim", to: "Per"), Board);

        Assert.Equal("[DevOps] Card #12 assigned to Per: Fix the footer", subject);
        Assert.Contains("Assigned to Per (was Kim) by Anna", body);
    }

    [Fact]
    public void Taking_the_assignee_away_says_so_and_nobody_is_not_a_name()
    {
        var (subject, body) = NotificationMail.Compose(Event(NotificationEvents.AssigneeChanged, from: "Kim", to: null), Board);

        Assert.Equal("[DevOps] Card #12 unassigned: Fix the footer", subject);
        Assert.Contains("Unassigned (was Kim) by Anna", body);
    }

    [Fact]
    public void A_first_assignment_has_no_was()
    {
        var (_, body) = NotificationMail.Compose(Event(NotificationEvents.AssigneeChanged, from: null, to: "Per"), Board);

        Assert.Contains("Assigned to Per by Anna", body);
        Assert.DoesNotContain("was", body);
    }

    [Fact]
    public void A_priority_change_says_old_and_new()
    {
        var (subject, body) = NotificationMail.Compose(Event(NotificationEvents.PriorityChanged, from: "P3", to: "P1"), Board);

        Assert.Equal("[DevOps] Card #12 priority changed to P1: Fix the footer", subject);
        Assert.Contains("Priority changed from P3 to P1 by Anna", body);
    }

    [Fact]
    public void A_comment_says_who_wrote_one_but_not_what_it_says()
    {
        var (subject, body) = NotificationMail.Compose(Event(NotificationEvents.CommentAdded), Board);

        Assert.Equal("[DevOps] New comment on card #12: Fix the footer", subject);
        Assert.Contains("Anna added a comment", body);
    }

    [Fact]
    public void A_deleted_card_says_who_deleted_it()
    {
        var (subject, body) = NotificationMail.Compose(Event(NotificationEvents.TicketDeleted), Board);

        Assert.Equal("[DevOps] Card #12 deleted: Fix the footer", subject);
        Assert.Contains("Deleted by Anna", body);
    }

    [Fact]
    public void Without_a_known_person_it_says_someone()
    {
        var (_, body) = NotificationMail.Compose(Event(NotificationEvents.TicketCreated, actor: null), Board);

        Assert.Contains("Created by Someone", body);
    }

    [Fact]
    public void Every_listed_event_can_be_composed()
    {
        foreach (var key in NotificationEvents.All)
        {
            var (subject, body) = NotificationMail.Compose(Event(key, from: "a", to: "b"), Board);
            Assert.StartsWith("[DevOps] ", subject);
            Assert.False(string.IsNullOrWhiteSpace(body));
        }
    }

    // ---- safe by construction ----

    [Fact]
    public void Text_from_people_is_encoded_in_the_body()
    {
        var (_, body) = NotificationMail.Compose(
            Event(NotificationEvents.TicketMoved, title: "<script>alert(1)</script> & \"x\"", actor: "<b>Mallory</b>", from: "<i>a</i>", to: "b&c"), Board);

        Assert.DoesNotContain("<script", body);
        Assert.DoesNotContain("<b>Mallory", body);
        Assert.DoesNotContain("<i>a</i>", body);
        Assert.Contains("&lt;script&gt;", body);
        Assert.Contains("b&amp;c", body);
    }

    [Fact]
    public void The_subject_is_one_line_whatever_the_text_has_in_it()
    {
        var (subject, _) = NotificationMail.Compose(Event(NotificationEvents.TicketMoved, title: "Fix\r\nBcc: boss@example.com", from: "a", to: "x\ny"), Board);

        Assert.DoesNotContain('\r', subject);
        Assert.DoesNotContain('\n', subject);
    }

    [Fact]
    public void A_very_long_title_gives_a_subject_and_body_within_the_columns()
    {
        var longName = new string('n', 200);
        var (subject, body) = NotificationMail.Compose(
            Event(NotificationEvents.AssigneeChanged, title: new string('t', DevOpsConstants.TitleMaxLength), actor: longName, from: longName, to: longName), Board);

        Assert.True(subject.Length <= NotificationConstants.SubjectMaxLength);
        Assert.True(body.Length <= NotificationConstants.BodyMaxLength);
    }

    // ---- the link ----

    [Fact]
    public void The_body_links_to_the_board()
    {
        var (_, body) = NotificationMail.Compose(Event(NotificationEvents.TicketCreated), Board);

        Assert.Contains($"href=\"{Board}\"", body);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("javascript:alert(1)")]
    [InlineData("/umbraco/section/devops")]
    [InlineData("ftp://x.test/")]
    public void No_link_is_made_from_something_that_is_not_a_web_address(string? url)
    {
        var (_, body) = NotificationMail.Compose(Event(NotificationEvents.TicketCreated), url);

        Assert.DoesNotContain("<a ", body);
        Assert.DoesNotContain("javascript", body);
    }

    [Fact]
    public void A_quote_in_the_address_cannot_break_out_of_the_link()
    {
        var (_, body) = NotificationMail.Compose(Event(NotificationEvents.TicketCreated), "https://site.test/\" onclick=\"x");

        Assert.DoesNotContain("onclick=\"x", body.Replace("&quot;", ""));
        Assert.DoesNotContain("\" onclick", body);
    }

    [Fact]
    public void Nothing_in_it_asks_for_or_shows_hours_rates_or_prices()
    {
        foreach (var key in NotificationEvents.All)
        {
            var (_, body) = NotificationMail.Compose(Event(key, from: "a", to: "b"), Board);
            Assert.DoesNotContain("hour", body, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("price", body, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("rate", body, StringComparison.OrdinalIgnoreCase);
        }
    }
}
