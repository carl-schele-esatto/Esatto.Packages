using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class NotificationServiceTests
{
    private static readonly DateTimeOffset Start = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    private readonly InMemoryNotificationStore _store = new();
    private readonly FakeMailer _mailer = new();
    private readonly FakeLinks _links = new();
    private readonly FakeTimeProvider _time = new(Start);

    private NotificationService Service() => new(_store, _mailer, _links, _time, NullLogger<NotificationService>.Instance);

    private static DevOpsError ErrorOf(Action action) => Assert.Throws<DevOpsException>(action).Error;

    private static TicketEvent Created(string title = "Fix the footer") => new(NotificationEvents.TicketCreated, 12, title, "Anna");

    /// <summary>A service with the event switched on for the given addresses.</summary>
    private NotificationService On(string key, params string[] addresses)
    {
        var service = Service();
        service.SaveEvent(key, true, addresses);
        return service;
    }

    private NotificationEventView EventOf(NotificationsOverview overview, string key) => overview.Events.Single(view => view.Key == key);

    // ---- the overview ----

    [Fact]
    public void With_nothing_saved_every_event_is_listed_off_and_without_addresses_in_the_tab_order()
    {
        var overview = Service().Overview();

        Assert.Equal(NotificationEvents.All, overview.Events.Select(view => view.Key));
        Assert.All(overview.Events, view =>
        {
            Assert.False(view.Enabled);
            Assert.Empty(view.Recipients);
        });
        Assert.Empty(overview.Mails);
    }

    [Fact]
    public void The_overview_says_whether_the_site_can_send_mail_and_from_which_address()
    {
        var service = Service();
        Assert.True(service.Overview().EmailConfigured);
        Assert.Equal("devops@site.test", service.Overview().FromAddress);

        _mailer.IsConfigured = false;
        _mailer.FromAddress = null;
        Assert.False(service.Overview().EmailConfigured);
        Assert.Null(service.Overview().FromAddress);
    }

    // ---- saving an event ----

    [Fact]
    public void Saving_an_event_keeps_it_on_with_its_cleaned_addresses_and_gives_the_new_overview()
    {
        var overview = Service().SaveEvent(NotificationEvents.TicketCreated, true, [" anna@example.com ", "Per@example.com", "ANNA@example.com"]);

        var view = EventOf(overview, NotificationEvents.TicketCreated);
        Assert.True(view.Enabled);
        Assert.Equal(["anna@example.com", "Per@example.com"], view.Recipients);
        Assert.False(EventOf(overview, NotificationEvents.TicketMoved).Enabled);
    }

    [Fact]
    public void Saving_again_changes_the_same_row_and_leaves_the_other_events_alone()
    {
        var service = Service();
        service.SaveEvent(NotificationEvents.TicketCreated, true, ["a@example.com"]);
        service.SaveEvent(NotificationEvents.TicketMoved, true, ["m@example.com"]);

        var overview = service.SaveEvent(NotificationEvents.TicketCreated, true, ["b@example.com"]);

        Assert.Equal(2, _store.Rules().Count);
        Assert.Equal(["b@example.com"], EventOf(overview, NotificationEvents.TicketCreated).Recipients);
        Assert.Equal(["m@example.com"], EventOf(overview, NotificationEvents.TicketMoved).Recipients);
    }

    [Fact]
    public void Switching_an_event_off_keeps_its_addresses()
    {
        var service = On(NotificationEvents.TicketCreated, "a@example.com");

        var overview = service.SaveEvent(NotificationEvents.TicketCreated, false, ["a@example.com"]);

        var view = EventOf(overview, NotificationEvents.TicketCreated);
        Assert.False(view.Enabled);
        Assert.Equal(["a@example.com"], view.Recipients);
    }

    [Fact]
    public void An_event_that_is_off_can_be_saved_with_no_addresses()
    {
        var overview = Service().SaveEvent(NotificationEvents.TicketCreated, false, null);

        Assert.False(EventOf(overview, NotificationEvents.TicketCreated).Enabled);
    }

    [Fact]
    public void An_event_cannot_be_switched_on_for_nobody()
    {
        var service = Service();

        Assert.Equal(DevOpsError.NoRecipients, ErrorOf(() => service.SaveEvent(NotificationEvents.TicketCreated, true, [])));
        Assert.Equal(DevOpsError.NoRecipients, ErrorOf(() => service.SaveEvent(NotificationEvents.TicketCreated, true, null)));
        Assert.Equal(DevOpsError.NoRecipients, ErrorOf(() => service.SaveEvent(NotificationEvents.TicketCreated, true, ["  ", ""])));
        Assert.Empty(_store.Rules());
    }

    [Fact]
    public void An_unknown_event_is_not_found()
    {
        Assert.Equal(DevOpsError.NotificationEventNotFound, ErrorOf(() => Service().SaveEvent("Nope", true, ["a@example.com"])));
        Assert.Equal(DevOpsError.NotificationEventNotFound, ErrorOf(() => Service().SaveEvent("ticketcreated", true, ["a@example.com"])));
    }

    [Fact]
    public void A_bad_address_or_too_many_refuses_the_whole_save_and_changes_nothing()
    {
        var service = On(NotificationEvents.TicketCreated, "keep@example.com");

        Assert.Equal(DevOpsError.InvalidRecipient, ErrorOf(() => service.SaveEvent(NotificationEvents.TicketCreated, true, ["ok@example.com", "nope"])));
        var eleven = Enumerable.Range(1, 11).Select(i => $"u{i}@example.com").ToList();
        Assert.Equal(DevOpsError.TooManyRecipients, ErrorOf(() => service.SaveEvent(NotificationEvents.TicketCreated, true, eleven)));

        Assert.Equal(["keep@example.com"], EventOf(service.Overview(), NotificationEvents.TicketCreated).Recipients);
    }

    // ---- an event happens ----

    [Fact]
    public void An_event_that_is_on_queues_one_pending_email_per_address_and_sends_nothing_itself()
    {
        var service = On(NotificationEvents.TicketCreated, "anna@example.com", "per@example.com");

        service.Handle(Created());

        var rows = _store.Mails(10).OrderBy(row => row.Id).ToList();
        Assert.Equal(["anna@example.com", "per@example.com"], rows.Select(row => row.Recipient));
        Assert.All(rows, row =>
        {
            Assert.Equal(NotificationStates.Pending, row.State);
            Assert.Equal(NotificationEvents.TicketCreated, row.EventKey);
            Assert.Equal(12, row.TicketId);
            Assert.Equal("Fix the footer", row.TicketTitle);
            Assert.Equal("[DevOps] Card #12 created: Fix the footer", row.Subject);
            Assert.Contains("Created by Anna", row.Body);
            Assert.Contains("href=\"https://site.test/umbraco/section/devops\"", row.Body);
            Assert.Null(row.Error);
            Assert.Equal(Start.UtcDateTime, row.CreatedUtc);
            Assert.Equal(Start.UtcDateTime, row.ChangedUtc);
        });
        Assert.Empty(_mailer.Sent);
    }

    [Fact]
    public void An_agent_event_that_is_on_queues_its_own_texts_not_the_card_texts()
    {
        var service = On(NotificationEvents.AgentReadyOnTest, "kund@example.com");

        service.Handle(new TicketEvent(NotificationEvents.AgentReadyOnTest, 12, "Byt bild", "Claude", To: "OnTest", Links: ["https://test.example.com/"]));

        var row = Assert.Single(_store.Mails(10));
        Assert.Equal("Redo att granska: Byt bild", row.Subject);
        Assert.Contains("href=\"https://test.example.com/\"", row.Body);
        Assert.Contains("href=\"https://site.test/umbraco/section/devops\"", row.Body);
        Assert.DoesNotContain("Notifications tab", row.Body);
        Assert.Equal(NotificationEvents.AgentReadyOnTest, row.EventKey);
        Assert.Equal(NotificationStates.Pending, row.State);
    }

    [Fact]
    public void An_agent_event_for_Esatto_carries_the_reason_into_the_mail()
    {
        var service = On(NotificationEvents.AgentFailed, "carl@example.com");

        service.Handle(new TicketEvent(NotificationEvents.AgentFailed, 12, "Byt bild", "Claude", Reason: "The deploy failed."));

        var row = Assert.Single(_store.Mails(10));
        Assert.Equal("[DevOps] The agent could not finish: Byt bild", row.Subject);
        Assert.Contains("The deploy failed.", row.Body);
    }

    [Fact]
    public void An_event_that_was_never_set_up_queues_nothing()
    {
        Service().Handle(Created());

        Assert.Empty(_store.Mails(10));
    }

    [Fact]
    public void An_event_that_is_off_queues_nothing_even_with_addresses_saved()
    {
        var service = On(NotificationEvents.TicketCreated, "a@example.com");
        service.SaveEvent(NotificationEvents.TicketCreated, false, ["a@example.com"]);

        service.Handle(Created());

        Assert.Empty(_store.Mails(10));
    }

    [Fact]
    public void Only_the_event_that_happened_is_looked_at()
    {
        var service = On(NotificationEvents.TicketMoved, "a@example.com");

        service.Handle(Created());

        Assert.Empty(_store.Mails(10));
    }

    [Fact]
    public void A_kind_nobody_listed_is_ignored()
    {
        var service = On(NotificationEvents.TicketCreated, "a@example.com");

        service.Handle(new TicketEvent("Nope", 1, "x", "Anna"));

        Assert.Empty(_store.Mails(10));
    }

    [Fact]
    public void A_rule_that_is_on_but_holds_no_addresses_queues_nothing()
    {
        _store.SaveRule(new NotificationRuleEntity { EventKey = NotificationEvents.TicketCreated, Enabled = true, Recipients = "" });

        Service().Handle(Created());

        Assert.Empty(_store.Mails(10));
    }

    [Fact]
    public void The_link_is_left_out_when_the_board_address_is_not_known()
    {
        _links.BoardUrl = null;
        var service = On(NotificationEvents.TicketCreated, "a@example.com");

        service.Handle(Created());

        Assert.DoesNotContain("<a ", Assert.Single(_store.Mails(10)).Body);
    }

    [Fact]
    public void A_title_longer_than_the_column_is_cut_for_the_row()
    {
        var service = On(NotificationEvents.TicketCreated, "a@example.com");

        service.Handle(Created(new string('t', DevOpsConstants.TitleMaxLength + 50)));

        Assert.True(Assert.Single(_store.Mails(10)).TicketTitle.Length <= DevOpsConstants.TitleMaxLength);
    }

    // ---- the test email ----

    [Fact]
    public async Task A_test_email_is_sent_at_once_not_queued()
    {
        var result = await Service().SendTestAsync(" anna@example.com ", default);

        Assert.Equal(new TestMailResult(true, null), result);
        var sent = Assert.Single(_mailer.Sent);
        Assert.Equal("anna@example.com", sent.To);
        Assert.Contains("test", sent.Subject, StringComparison.OrdinalIgnoreCase);
        Assert.Empty(_store.Mails(10));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("nope")]
    [InlineData("a@example.com\r\nBcc: b@example.com")]
    public async Task A_test_email_to_something_that_is_not_an_address_is_refused(string? address)
    {
        var exception = await Assert.ThrowsAsync<DevOpsException>(() => Service().SendTestAsync(address, default));

        Assert.Equal(DevOpsError.InvalidRecipient, exception.Error);
        Assert.Empty(_mailer.Sent);
    }

    [Fact]
    public async Task A_test_email_on_a_site_without_mail_settings_says_so()
    {
        _mailer.IsConfigured = false;

        var result = await Service().SendTestAsync("anna@example.com", default);

        Assert.Equal(new TestMailResult(false, NotificationConstants.NotConfiguredMessage), result);
        Assert.Empty(_mailer.Sent);
    }

    [Fact]
    public async Task A_test_email_that_fails_gives_the_reason_on_one_line_and_does_not_throw()
    {
        _mailer.Fails = new InvalidOperationException("The server said:\r\n550 no such user" + new string('x', 800));

        var result = await Service().SendTestAsync("anna@example.com", default);

        Assert.False(result.Sent);
        Assert.Contains("550 no such user", result.Error);
        Assert.DoesNotContain('\n', result.Error!);
        Assert.True(result.Error!.Length <= NotificationConstants.ErrorMaxLength);
    }

    [Fact]
    public async Task Stopping_the_site_during_a_test_email_is_not_a_failed_email()
    {
        using var stop = new CancellationTokenSource();
        await stop.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Service().SendTestAsync("anna@example.com", stop.Token));
    }

    // ---- retry ----

    private int FailedRow(string recipient = "a@example.com", string error = "boom")
    {
        var service = On(NotificationEvents.TicketCreated, recipient);
        service.Handle(Created());
        var id = _store.Mails(10).Single().Id;
        var row = _store.Mail(id)!;
        row.State = NotificationStates.Failed;
        row.Error = error;
        _store.Update(row);
        return id;
    }

    [Fact]
    public void A_failed_email_is_put_back_to_pending_with_its_error_cleared()
    {
        var id = FailedRow();
        _time.Advance(TimeSpan.FromMinutes(3));

        var overview = Service().Retry(id);

        var row = _store.Mail(id)!;
        Assert.Equal(NotificationStates.Pending, row.State);
        Assert.Null(row.Error);
        Assert.Equal(_time.GetUtcNow().UtcDateTime, row.ChangedUtc);
        Assert.Equal(NotificationStates.Pending, Assert.Single(overview.Mails).State);
    }

    [Theory]
    [InlineData(NotificationStates.Pending)]
    [InlineData(NotificationStates.Sending)]
    [InlineData(NotificationStates.Sent)]
    public void Only_a_failed_email_can_be_tried_again(string state)
    {
        var id = FailedRow();
        var row = _store.Mail(id)!;
        row.State = state;
        _store.Update(row);

        Assert.Equal(DevOpsError.NotificationMailState, ErrorOf(() => Service().Retry(id)));
        Assert.Equal(state, _store.Mail(id)!.State);
    }

    [Fact]
    public void An_email_that_is_gone_is_not_found()
    {
        Assert.Equal(DevOpsError.NotificationMailNotFound, ErrorOf(() => Service().Retry(999)));
    }

    // ---- the job: sending what is waiting ----

    private List<int> Queue(params string[] recipients)
    {
        var service = On(NotificationEvents.TicketCreated, recipients);
        service.Handle(Created());
        return _store.Mails(100).OrderBy(row => row.Id).Select(row => row.Id).ToList();
    }

    [Fact]
    public async Task Pending_emails_are_sent_oldest_first_and_marked_sent()
    {
        var ids = Queue("a@example.com", "b@example.com");
        _time.Advance(TimeSpan.FromSeconds(30));

        await Service().ProcessPendingAsync(default);

        Assert.Equal(["a@example.com", "b@example.com"], _mailer.Sent.Select(sent => sent.To));
        Assert.All(ids, id =>
        {
            var row = _store.Mail(id)!;
            Assert.Equal(NotificationStates.Sent, row.State);
            Assert.Null(row.Error);
            Assert.Equal(_time.GetUtcNow().UtcDateTime, row.ChangedUtc);
        });
    }

    [Fact]
    public async Task Each_email_is_sent_with_the_subject_and_body_that_were_made_when_it_happened()
    {
        Queue("a@example.com");
        var row = _store.Mails(10).Single();

        await Service().ProcessPendingAsync(default);

        Assert.Equal(("a@example.com", row.Subject, row.Body), Assert.Single(_mailer.Sent));
    }

    [Fact]
    public async Task An_email_that_fails_is_marked_failed_with_the_reason_and_the_others_are_still_sent()
    {
        var ids = Queue("a@example.com", "bad@example.com", "c@example.com");
        _mailer.FailsFor["bad@example.com"] = new InvalidOperationException("550 mailbox unavailable");

        await Service().ProcessPendingAsync(default);

        Assert.Equal(["a@example.com", "c@example.com"], _mailer.Sent.Select(sent => sent.To));
        Assert.Equal(NotificationStates.Sent, _store.Mail(ids[0])!.State);
        var failed = _store.Mail(ids[1])!;
        Assert.Equal(NotificationStates.Failed, failed.State);
        Assert.Equal("550 mailbox unavailable", failed.Error);
        Assert.Equal(NotificationStates.Sent, _store.Mail(ids[2])!.State);
    }

    [Fact]
    public async Task A_reason_is_cut_to_the_column_and_kept_on_one_line()
    {
        var ids = Queue("a@example.com");
        _mailer.Fails = new InvalidOperationException("line one\r\nline two " + new string('x', 900));

        await Service().ProcessPendingAsync(default);

        var error = _store.Mail(ids[0])!.Error!;
        Assert.True(error.Length <= NotificationConstants.ErrorMaxLength);
        Assert.DoesNotContain('\n', error);
        Assert.StartsWith("line one line two", error);
    }

    [Fact]
    public async Task On_a_site_without_mail_settings_the_emails_fail_with_that_reason_and_nothing_is_sent()
    {
        var ids = Queue("a@example.com", "b@example.com");
        _mailer.IsConfigured = false;

        await Service().ProcessPendingAsync(default);

        Assert.Empty(_mailer.Sent);
        Assert.All(ids, id =>
        {
            Assert.Equal(NotificationStates.Failed, _store.Mail(id)!.State);
            Assert.Equal(NotificationConstants.NotConfiguredMessage, _store.Mail(id)!.Error);
        });
    }

    [Fact]
    public async Task A_failed_email_is_not_sent_again_until_it_is_retried()
    {
        var id = Queue("a@example.com").Single();
        _mailer.Fails = new InvalidOperationException("down");
        await Service().ProcessPendingAsync(default);
        _mailer.Fails = null;

        await Service().ProcessPendingAsync(default);
        Assert.Empty(_mailer.Sent);

        Service().Retry(id);
        await Service().ProcessPendingAsync(default);
        Assert.Equal("a@example.com", Assert.Single(_mailer.Sent).To);
        Assert.Equal(NotificationStates.Sent, _store.Mail(id)!.State);
    }

    [Fact]
    public async Task An_email_another_server_is_already_sending_is_left_alone()
    {
        var id = Queue("a@example.com").Single();
        _store.Claim(id, NotificationStates.Pending, NotificationStates.Sending, _time.GetUtcNow().UtcDateTime);

        await Service().ProcessPendingAsync(default);

        Assert.Empty(_mailer.Sent);
        Assert.Equal(NotificationStates.Sending, _store.Mail(id)!.State);
    }

    [Fact]
    public async Task While_one_is_being_sent_it_is_in_the_sending_state()
    {
        var id = Queue("a@example.com").Single();
        string? seen = null;
        _mailer.DuringSend = _ => seen = _store.Mail(id)!.State;

        await Service().ProcessPendingAsync(default);

        Assert.Equal(NotificationStates.Sending, seen);
    }

    [Fact]
    public async Task An_email_stuck_in_sending_for_over_five_minutes_is_failed_as_interrupted_and_a_newer_one_is_left()
    {
        var old = Queue("old@example.com").Single();
        _store.Claim(old, NotificationStates.Pending, NotificationStates.Sending, _time.GetUtcNow().UtcDateTime);
        _time.Advance(NotificationConstants.SendingTimeout + TimeSpan.FromSeconds(1));
        var recent = FreshSending("recent@example.com");

        await Service().ProcessPendingAsync(default);

        Assert.Equal(NotificationStates.Failed, _store.Mail(old)!.State);
        Assert.Contains("interrupted", _store.Mail(old)!.Error, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(NotificationStates.Sending, _store.Mail(recent)!.State);
        Assert.Empty(_mailer.Sent);
    }

    private int FreshSending(string recipient)
    {
        var row = new NotificationMailEntity
        {
            EventKey = NotificationEvents.TicketCreated, TicketId = 1, TicketTitle = "t", Recipient = recipient, Subject = "s", Body = "b",
            State = NotificationStates.Sending, CreatedUtc = _time.GetUtcNow().UtcDateTime, ChangedUtc = _time.GetUtcNow().UtcDateTime,
        };
        return _store.Insert(row);
    }

    [Fact]
    public async Task Stopping_the_site_puts_the_email_being_sent_back_to_pending_and_ends_the_run()
    {
        var ids = Queue("a@example.com", "b@example.com");
        using var stop = new CancellationTokenSource();
        _mailer.DuringSend = _ => stop.Cancel();
        _mailer.Fails = new OperationCanceledException(stop.Token);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Service().ProcessPendingAsync(stop.Token));

        Assert.Equal(NotificationStates.Pending, _store.Mail(ids[0])!.State);
        Assert.Equal(NotificationStates.Pending, _store.Mail(ids[1])!.State);
    }

    [Fact]
    public async Task Emails_that_are_done_and_older_than_thirty_days_are_deleted_and_the_rest_kept()
    {
        var sentOld = NewRow(NotificationStates.Sent);
        var failedOld = NewRow(NotificationStates.Failed);
        var pendingOld = NewRow(NotificationStates.Pending);
        _time.Advance(NotificationConstants.Retention + TimeSpan.FromDays(1));
        var sentNew = NewRow(NotificationStates.Sent);
        _mailer.IsConfigured = true;

        await Service().ProcessPendingAsync(default);

        Assert.Null(_store.Mail(sentOld));
        Assert.Null(_store.Mail(failedOld));
        Assert.NotNull(_store.Mail(sentNew));
        // the old pending one was sent by this very run, so it is now Sent and new
        Assert.Equal(NotificationStates.Sent, _store.Mail(pendingOld)!.State);
    }

    private int NewRow(string state) => _store.Insert(new NotificationMailEntity
    {
        EventKey = NotificationEvents.TicketCreated, TicketId = 1, TicketTitle = "t", Recipient = "a@example.com", Subject = "s", Body = "b",
        State = state, CreatedUtc = _time.GetUtcNow().UtcDateTime, ChangedUtc = _time.GetUtcNow().UtcDateTime,
    });

    [Fact]
    public async Task A_run_with_nothing_waiting_does_nothing()
    {
        await Service().ProcessPendingAsync(default);

        Assert.Empty(_mailer.Sent);
    }
}
