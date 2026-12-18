using System.Text.RegularExpressions;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class AgentTextsTests
{
    private const string Board = "https://site.test/umbraco/section/devops";

    private static readonly string[] Links = ["https://test.example.com/", "https://test.example.com/om-oss"];

    private static readonly string[] ClientEvents = [NotificationEvents.AgentReadyOnTest, NotificationEvents.AgentLive];
    private static readonly string[] EsattoEvents = [NotificationEvents.AgentNeedsChanges, NotificationEvents.AgentFailed, NotificationEvents.AgentApproved];

    /// <summary>What a client must never read in a mail, even by accident: files, money, tokens, and the machinery behind the change.</summary>
    private static readonly string[] Technical =
        [".cs", ".css", ".js", ".yml", ".json", "$", "USD", "token", " PR", "pull request", "branch", "commit", "GitHub", "Claude", "OpenAI", "Codex", "workflow", "SHA", "Views/"];

    // The links and the title are the only places a technical-looking word may be (they are the client's own or the Test site's).
    private static string WithoutLinksAndTitle(string text, string title, IEnumerable<string> links) =>
        links.Concat([Board, title, Rendered(title)]).Aggregate(text, (current, piece) => current.Replace(piece, string.Empty));

    private static string Rendered(string text) => System.Net.WebUtility.HtmlEncode(text);

    [Fact]
    public void The_five_agent_events_are_agent_events_and_the_card_events_are_not()
    {
        Assert.All(ClientEvents.Concat(EsattoEvents), kind => Assert.True(NotificationEvents.IsAgent(kind), kind));
        Assert.All(NotificationEvents.All.Except(ClientEvents).Except(EsattoEvents), kind => Assert.False(NotificationEvents.IsAgent(kind), kind));
        Assert.False(NotificationEvents.IsAgent("Nope"));
        Assert.False(NotificationEvents.IsAgent(null));
    }

    // ---------- the texts for the client: Swedish, short, plain

    [Theory]
    [InlineData("Byt bild på startsidan")]
    [InlineData("Ändra öppettider")]
    [InlineData("Ny knapp i sidfoten")]
    public void The_client_events_read_in_Swedish_name_the_ticket_and_say_nothing_technical(string title)
    {
        foreach (var kind in ClientEvents)
        {
            var subject = AgentTexts.Subject(kind, title);
            var body = AgentTexts.Body(kind, title, Links, Board, reason: "Needs a look at line 12 of Views/Start.cshtml");

            Assert.Contains(title, subject);
            Assert.Contains(Rendered(title), body);
            foreach (var word in Technical)
            {
                Assert.DoesNotContain(word, WithoutLinksAndTitle(subject, title, Links));
                Assert.DoesNotContain(word, WithoutLinksAndTitle(body, title, Links));
            }

            // The reason is for Esatto: it never reaches the client's mail.
            Assert.DoesNotContain("line 12", body);
            Assert.DoesNotContain("[DevOps]", subject);
            Assert.Matches("[åäöÅÄÖ]|att |och |är |den |det ", subject + body);
        }
    }

    [Fact]
    public void The_subjects_say_what_the_client_is_asked_to_do_or_has_got()
    {
        Assert.Equal("Redo att granska: Byt bild", AgentTexts.Subject(NotificationEvents.AgentReadyOnTest, "Byt bild"));
        Assert.Equal("Nu är det live: Byt bild", AgentTexts.Subject(NotificationEvents.AgentLive, "Byt bild"));
    }

    [Fact]
    public void Ready_on_Test_lists_each_Test_link_once_and_no_link_that_is_not_a_web_address()
    {
        var links = new[]
        {
            "https://test.example.com/", " https://test.example.com/ ", "https://test.example.com/om-oss", "javascript:alert(1)", "ftp://test.example.com/x",
            "not a link", "", "https://test.example.com/?a=1&b=2",
        };

        var body = AgentTexts.Body(NotificationEvents.AgentReadyOnTest, "Byt bild", links, Board, null);

        Assert.Equal(1, Regex.Count(body, Regex.Escape("href=\"https://test.example.com/\"")));
        Assert.Contains("href=\"https://test.example.com/om-oss\"", body);
        Assert.Contains("href=\"https://test.example.com/?a=1&amp;b=2\"", body);
        Assert.DoesNotContain("javascript", body);
        Assert.DoesNotContain("ftp:", body);
        Assert.DoesNotContain("not a link", body);
        Assert.Equal(3, Regex.Matches(body, "<li>").Count);
    }

    [Fact]
    public void Ready_on_Test_without_any_link_still_reads_well_and_has_no_empty_list()
    {
        var body = AgentTexts.Body(NotificationEvents.AgentReadyOnTest, "Byt bild", [], Board, null);

        Assert.DoesNotContain("<li>", body);
        Assert.DoesNotContain("<ul>", body);
        Assert.Contains("testsidan", body);
        Assert.Contains($"href=\"{Board}\"", body);
    }

    [Fact]
    public void Live_says_it_is_published_and_has_no_Test_links()
    {
        var body = AgentTexts.Body(NotificationEvents.AgentLive, "Byt bild", Links, Board, null);

        Assert.Contains("publicerad", body);
        Assert.DoesNotContain("test.example.com", body);
        Assert.Contains($"href=\"{Board}\"", body);
    }

    // ---------- the texts for Esatto: English, with the reason

    [Fact]
    public void The_Esatto_events_read_in_English_with_the_reason_the_title_and_the_ticket_link()
    {
        Assert.Equal("[DevOps] The client asked for changes: Byt bild", AgentTexts.Subject(NotificationEvents.AgentNeedsChanges, "Byt bild"));
        Assert.Equal("[DevOps] The agent could not finish: Byt bild", AgentTexts.Subject(NotificationEvents.AgentFailed, "Byt bild"));

        foreach (var kind in EsattoEvents)
        {
            var body = AgentTexts.Body(kind, "Byt bild", Links, Board, "The image is too small & the colour is wrong");

            Assert.Contains("Byt bild", body);
            Assert.Contains("The image is too small &amp; the colour is wrong", body);
            Assert.Contains($"href=\"{Board}\"", body);
            Assert.DoesNotContain("test.example.com", body);
        }
    }

    [Fact]
    public void Without_a_reason_there_is_no_reason_line()
    {
        var body = AgentTexts.Body(NotificationEvents.AgentFailed, "Byt bild", [], Board, null);

        Assert.DoesNotContain("Reason", body);
        Assert.DoesNotContain("null", body);
    }

    // ---------- safety of what goes into the mail

    [Fact]
    public void Everything_a_person_wrote_is_encoded_and_a_subject_is_one_line_within_its_limit()
    {
        const string title = "Fix <script>alert(1)</script>\r\nBcc: x@example.com";
        const string reason = "<img src=x onerror=alert(1)>";

        foreach (var kind in ClientEvents.Concat(EsattoEvents))
        {
            var subject = AgentTexts.Subject(kind, title);
            var body = AgentTexts.Body(kind, title, Links, Board, reason);

            Assert.DoesNotContain("<script>", body);
            Assert.DoesNotContain("<img", body);
            Assert.DoesNotContain("\n", subject);
            Assert.DoesNotContain("\r", subject);
            Assert.True(subject.Length <= NotificationConstants.SubjectMaxLength);
        }

        Assert.True(AgentTexts.Subject(NotificationEvents.AgentLive, new string('x', 5000)).Length <= NotificationConstants.SubjectMaxLength);
    }

    [Fact]
    public void A_ticket_link_that_is_not_a_web_address_is_left_out()
    {
        var body = AgentTexts.Body(NotificationEvents.AgentFailed, "Byt bild", [], "javascript:alert(1)", "x");

        Assert.DoesNotContain("javascript", body);
        Assert.DoesNotContain("href", body);
    }

    [Fact]
    public void However_much_is_given_the_body_fits_the_column()
    {
        var links = Enumerable.Range(1, 60).Select(n => "https://test.example.com/" + new string('a', 190) + n).ToList();
        var title = new string('&', DevOpsConstants.TitleMaxLength);
        var reason = new string('<', 500);

        foreach (var kind in ClientEvents.Concat(EsattoEvents))
            Assert.True(AgentTexts.Body(kind, title, links, Board, reason).Length <= NotificationConstants.BodyMaxLength, kind);
    }
}
