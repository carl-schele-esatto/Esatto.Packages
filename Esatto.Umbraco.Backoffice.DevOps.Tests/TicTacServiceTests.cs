using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class TicTacServiceTests
{
    private const string Code = "SECRET-CODE-1";
    private static readonly DateTimeOffset Start = new(2026, 12, 9, 12, 0, 0, TimeSpan.Zero);

    private readonly InMemoryTicTacStore _store = new();
    private readonly FakeTicTacClient _client = new();
    private readonly FakeTimeProvider _time = new(Start);
    private readonly TicTacCodeVault _vault = new(new EphemeralDataProtectionProvider());

    private TicTacService Service() => new(_store, _client, _vault, _time, NullLogger<TicTacService>.Instance);

    /// <summary>A service with a code and the project "P1" saved, and the option on unless <paramref name="enabled"/> says otherwise.</summary>
    private async Task<TicTacService> Ready(bool enabled = true)
    {
        _client.Projects.Add(new TicTacProject("P1", "Alpha", true));
        var service = Service();
        service.SaveCode(Code);
        await service.SaveOptionsAsync(enabled, "P1", default);
        return service;
    }

    private static DevOpsError ErrorOf(Action action) => Assert.Throws<DevOpsException>(action).Error;

    private static async Task<DevOpsError> ErrorOfAsync(Func<Task> action) => (await Assert.ThrowsAsync<DevOpsException>(action)).Error;

    private TicTacActivityEntity Row(int id) => _store.Activity(id)!;

    // ---- options and the code ----

    [Fact]
    public void With_nothing_saved_the_overview_is_empty_and_off()
    {
        var overview = Service().Overview();

        Assert.False(overview.CodeIsSet);
        Assert.False(overview.Enabled);
        Assert.Null(overview.ProjectId);
        Assert.Empty(overview.Activities);
    }

    [Fact]
    public void Saving_a_code_stores_it_encrypted_and_the_overview_never_holds_it()
    {
        var overview = Service().SaveCode("  " + Code + "  ");

        Assert.True(overview.CodeIsSet);
        var stored = _store.Settings()!.ApiCode!;
        Assert.DoesNotContain(Code, stored);
        Assert.Equal(Code, _vault.Unprotect(stored));
        Assert.DoesNotContain(Code, JsonSerializer.Serialize(overview));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void An_empty_code_is_refused(string? code) =>
        Assert.Equal(DevOpsError.TicTacCodeInvalid, ErrorOf(() => Service().SaveCode(code)));

    [Theory]
    [InlineData("two words")]
    [InlineData("Bearer abc123")]
    [InlineData("line\nbreak")]
    [InlineData("tab\there")]
    [InlineData("åäö-not-ascii")]
    public void A_code_that_is_not_one_piece_of_plain_text_is_refused(string code) =>
        Assert.Equal(DevOpsError.TicTacCodeInvalid, ErrorOf(() => Service().SaveCode(code)));

    [Fact]
    public async Task Removing_the_code_while_the_project_is_being_checked_is_not_undone_by_the_save()
    {
        var service = await Ready();
        _client.Projects.Add(new TicTacProject("P2", "Beta", true));
        _client.BeforeProjects = () => service.RemoveCode(); // someone else removes the code while Tic-Tac is answering

        // The save then has no code to turn the option on with.
        await Assert.ThrowsAsync<DevOpsException>(() => service.SaveOptionsAsync(true, "P2", default));

        Assert.False(service.Overview().CodeIsSet);
        Assert.False(service.Overview().Enabled);
    }

    [Fact]
    public async Task A_new_code_entered_while_the_project_is_being_checked_is_not_replaced_by_the_save()
    {
        var service = await Ready();
        _client.Projects.Add(new TicTacProject("P2", "Beta", true));
        _client.BeforeProjects = () => service.SaveCode("A-NEWER-CODE");

        await service.SaveOptionsAsync(true, "P2", default);

        Assert.Equal("A-NEWER-CODE", _vault.Unprotect(_store.Settings()!.ApiCode));
        Assert.Equal("P2", _store.Settings()!.ProjectId);
    }

    [Fact]
    public void A_code_that_is_too_long_is_refused() =>
        Assert.Equal(DevOpsError.TicTacCodeInvalid, ErrorOf(() => Service().SaveCode(new string('x', TicTacConstants.MaxCodeLength + 1))));

    [Fact]
    public async Task Removing_the_code_clears_it_and_turns_the_option_off()
    {
        var service = await Ready();

        var overview = service.RemoveCode();

        Assert.False(overview.CodeIsSet);
        Assert.False(overview.Enabled);
        Assert.Null(_store.Settings()!.ApiCode);
        Assert.Equal("P1", overview.ProjectId); // the project choice stays
    }

    [Fact]
    public async Task The_option_cannot_be_turned_on_without_a_code()
    {
        _client.Projects.Add(new TicTacProject("P1", "Alpha", true));

        Assert.Equal(DevOpsError.TicTacNotConfigured, await ErrorOfAsync(() => Service().SaveOptionsAsync(true, "P1", default)));
    }

    [Fact]
    public async Task The_option_cannot_be_turned_on_without_a_project()
    {
        var service = Service();
        service.SaveCode(Code);

        Assert.Equal(DevOpsError.TicTacNotConfigured, await ErrorOfAsync(() => service.SaveOptionsAsync(true, null, default)));
        Assert.Equal(DevOpsError.TicTacNotConfigured, await ErrorOfAsync(() => service.SaveOptionsAsync(true, "  ", default)));
    }

    [Fact]
    public async Task The_project_is_checked_with_Tic_Tac_and_its_name_is_kept()
    {
        var overview = (await Ready(enabled: false)).Overview();

        Assert.Equal("P1", overview.ProjectId);
        Assert.Equal("Alpha", overview.ProjectName);
        Assert.False(overview.Enabled);
    }

    [Fact]
    public async Task A_project_that_is_unknown_or_inactive_is_refused()
    {
        _client.Projects.Add(new TicTacProject("P2", "Old one", false));
        var service = Service();
        service.SaveCode(Code);

        Assert.Equal(DevOpsError.TicTacProjectNotFound, await ErrorOfAsync(() => service.SaveOptionsAsync(false, "nope", default)));
        Assert.Equal(DevOpsError.TicTacProjectNotFound, await ErrorOfAsync(() => service.SaveOptionsAsync(false, "P2", default)));
    }

    [Fact]
    public async Task Switching_the_option_without_changing_the_project_does_not_ask_Tic_Tac_again()
    {
        var service = await Ready(enabled: false);
        var asked = _client.ProjectCalls;

        var overview = await service.SaveOptionsAsync(true, "P1", default);

        Assert.True(overview.Enabled);
        Assert.Equal(asked, _client.ProjectCalls);
    }

    [Fact]
    public async Task Choosing_another_project_asks_Tic_Tac_and_takes_its_name()
    {
        var service = await Ready();
        _client.Projects.Add(new TicTacProject("P3", "Gamma", true));

        var overview = await service.SaveOptionsAsync(true, "P3", default);

        Assert.Equal(("P3", "Gamma"), (overview.ProjectId, overview.ProjectName));
    }

    [Fact]
    public async Task Projects_are_the_active_ones_by_name()
    {
        _client.Projects.AddRange([new TicTacProject("2", "Zed", true), new TicTacProject("3", "Off", false), new TicTacProject("1", "alpha", true)]);
        var service = Service();
        service.SaveCode(Code);

        var projects = await service.ProjectsAsync(default);

        Assert.Equal(new[] { "1", "2" }, projects.Select(project => project.Id));
    }

    [Fact]
    public async Task Projects_need_a_code() =>
        Assert.Equal(DevOpsError.TicTacNotConfigured, await ErrorOfAsync(() => Service().ProjectsAsync(default)));

    [Fact]
    public async Task A_Tic_Tac_refusal_becomes_a_TicTacFailed_error_with_its_message()
    {
        var service = Service();
        service.SaveCode(Code);
        _client.ProjectsFail = FakeTicTacClient.Refusal(401);

        var error = await Assert.ThrowsAsync<DevOpsException>(() => service.ProjectsAsync(default));

        Assert.Equal(DevOpsError.TicTacFailed, error.Error);
        Assert.Contains("401", error.Message);
    }

    [Fact]
    public async Task Testing_the_connection_reports_the_greeting_or_the_reason()
    {
        var service = Service();
        service.SaveCode(Code);

        var ok = await service.TestAsync(default);
        _client.HelloFails = FakeTicTacClient.Refusal(401);
        var refused = await service.TestAsync(default);

        Assert.Equal((true, "Hello from Tic-Tac"), (ok.Ok, ok.Message));
        Assert.False(refused.Ok);
        Assert.Contains("401", refused.Message);
    }

    [Fact]
    public async Task Testing_the_connection_needs_a_code() =>
        Assert.Equal(DevOpsError.TicTacNotConfigured, await ErrorOfAsync(() => Service().TestAsync(default)));

    // ---- a card is created ----

    [Fact]
    public async Task A_new_card_gets_a_pending_row_named_after_it()
    {
        var service = await Ready();

        service.TicketCreated(12, "Fix: the login");

        var row = Assert.Single(_store.Activities(10));
        Assert.Equal((12, "Fix: the login", "12 - Fix the login"), (row.TicketId, row.TicketTitle, row.Name));
        Assert.Equal((TicTacStates.Pending, "P1", "Alpha"), (row.State, row.ProjectId, row.ProjectName));
        Assert.Null(row.ActivityId);
        Assert.Equal(Start.UtcDateTime, row.CreatedUtc);
    }

    [Fact]
    public async Task No_row_is_made_while_the_option_is_off()
    {
        var service = await Ready(enabled: false);

        service.TicketCreated(12, "x");

        Assert.Empty(_store.Activities(10));
    }

    [Fact]
    public void No_row_is_made_before_anything_is_saved()
    {
        Service().TicketCreated(12, "x");

        Assert.Empty(_store.Activities(10));
    }

    [Fact]
    public async Task No_row_is_made_when_the_saved_code_cannot_be_read()
    {
        var service = await Ready();
        var settings = _store.Settings()!;
        settings.ApiCode = "damaged";
        _store.SaveSettings(settings);

        service.TicketCreated(12, "x");

        Assert.Empty(_store.Activities(10));
    }

    // ---- the job makes the activity ----

    [Fact]
    public async Task A_pending_row_becomes_an_activity_made_with_the_clear_code()
    {
        var service = await Ready();
        service.TicketCreated(12, "Fix login");

        await service.ProcessPendingAsync(default);

        var made = Assert.Single(_client.Created);
        Assert.Equal((Code, "P1", "12 - Fix login"), made);
        var row = Row(1);
        Assert.Equal(TicTacStates.Created, row.State);
        Assert.Equal("1000", row.ActivityId);
        Assert.Null(row.Error);
    }

    [Fact]
    public async Task An_activity_that_starts_with_the_card_number_is_used_and_not_made_twice()
    {
        var service = await Ready();
        _client.Activities["P1"] = [new TicTacActivity("55", "12 - Fix login", true)];
        service.TicketCreated(12, "Fix login");

        await service.ProcessPendingAsync(default);

        Assert.Empty(_client.Created);
        Assert.Equal(("55", TicTacStates.Created), (Row(1).ActivityId, Row(1).State));
    }

    [Fact]
    public async Task Only_the_number_counts_not_the_title_and_the_row_shows_the_name_that_exists()
    {
        // Made by hand, or by Esatto.Maintenance, or before the card was renamed: "12 - ..." is the card's activity whatever follows.
        var service = await Ready();
        _client.Activities["P1"] = [new TicTacActivity("55", "12 - A title somebody typed", true)];
        service.TicketCreated(12, "Fix login");

        await service.ProcessPendingAsync(default);

        Assert.Empty(_client.Created);
        Assert.Equal("55", Row(1).ActivityId);
        Assert.Equal("12 - A title somebody typed", Row(1).Name);
    }

    [Fact]
    public async Task An_activity_that_was_switched_off_still_counts_and_is_left_as_it_is()
    {
        var service = await Ready();
        _client.Activities["P1"] = [new TicTacActivity("55", "12 - Fix login", false)];
        service.TicketCreated(12, "Fix login");

        await service.ProcessPendingAsync(default);

        Assert.Empty(_client.Created);
        Assert.Equal(("55", TicTacStates.Created), (Row(1).ActivityId, Row(1).State));
        Assert.False(_client.Activities["P1"].Single().IsActive);
    }

    [Fact]
    public async Task A_longer_or_shorter_number_is_another_card_and_does_not_count()
    {
        var service = await Ready();
        _client.Activities["P1"] = [new TicTacActivity("55", "123 - Fix login", true), new TicTacActivity("56", "1 - Fix login", true), new TicTacActivity("57", "Ticket 12 - Fix login", true)];
        service.TicketCreated(12, "Fix login");

        await service.ProcessPendingAsync(default);

        Assert.Single(_client.Created);
        Assert.Equal("1000", Row(1).ActivityId);
    }

    [Fact]
    public async Task A_cut_off_earlier_try_that_did_make_the_activity_is_found_by_the_retry()
    {
        // The activity was made but the answer was lost: the row failed. Trying again finds the activity by the card number and makes no second one.
        var service = await Ready();
        service.TicketCreated(12, "Fix login");
        _client.CreateFails = FakeTicTacClient.Refusal(500);
        await service.ProcessPendingAsync(default);
        Assert.Equal(TicTacStates.Failed, Row(1).State);
        _client.CreateFails = null;
        _client.Activities["P1"] = [new TicTacActivity("77", "12 - Fix login", true)];

        service.Retry(1);
        await service.ProcessPendingAsync(default);

        Assert.Empty(_client.Created);
        Assert.Equal(("77", TicTacStates.Created), (Row(1).ActivityId, Row(1).State));
    }

    [Fact]
    public async Task An_activity_id_longer_than_the_column_is_cut_so_the_row_still_saves()
    {
        var service = await Ready();
        _client.ForcedActivityId = new string('9', 200);
        service.TicketCreated(12, "Fix login");

        await service.ProcessPendingAsync(default);

        Assert.Equal(TicTacStates.Created, Row(1).State);
        Assert.Equal(TicTacConstants.ActivityIdMaxLength, Row(1).ActivityId!.Length);
    }

    [Fact]
    public async Task A_refusal_fails_the_row_with_the_reason()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        _client.CreateFails = FakeTicTacClient.Refusal(400);

        await service.ProcessPendingAsync(default);

        Assert.Equal(TicTacStates.Failed, Row(1).State);
        Assert.Contains("400", Row(1).Error);
        Assert.Null(Row(1).ActivityId);
    }

    [Fact]
    public async Task A_failure_of_one_row_does_not_stop_the_others()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        service.TicketCreated(2, "second");
        var calls = 0;
        _client.BeforeCreate = () => _client.CreateFails = ++calls == 1 ? FakeTicTacClient.Refusal(500) : null;

        await service.ProcessPendingAsync(default);

        Assert.Equal(TicTacStates.Failed, Row(1).State);
        Assert.Equal(TicTacStates.Created, Row(2).State);
    }

    [Fact]
    public async Task The_reason_never_holds_the_code()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        _client.CreateFails = new TicTacException($"Tic-Tac answered 400 to POST v1/activities: bad token {Code}", 400, false);

        await service.ProcessPendingAsync(default);

        Assert.DoesNotContain(Code, Row(1).Error);
        Assert.Contains("***", Row(1).Error);
    }

    [Fact]
    public async Task A_reason_too_long_for_the_column_is_cut()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        _client.CreateFails = new TicTacException(new string('e', 2000), 400, false);

        await service.ProcessPendingAsync(default);

        Assert.Equal(TicTacConstants.ErrorMaxLength, Row(1).Error!.Length);
    }

    [Fact]
    public async Task An_unexpected_exception_fails_the_row_without_its_text()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        _client.CreateFails = new InvalidOperationException($"something with {Code} in it");

        await service.ProcessPendingAsync(default);

        Assert.Equal(TicTacStates.Failed, Row(1).State);
        Assert.DoesNotContain(Code, Row(1).Error);
        Assert.Contains(nameof(InvalidOperationException), Row(1).Error);
    }

    [Fact]
    public async Task A_row_whose_code_has_been_removed_fails_with_that_reason()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        service.RemoveCode();

        await service.ProcessPendingAsync(default);

        Assert.Equal(TicTacStates.Failed, Row(1).State);
        Assert.Contains("code", Row(1).Error, StringComparison.OrdinalIgnoreCase);
        Assert.Empty(_client.Created);
    }

    [Fact]
    public async Task A_row_someone_else_has_claimed_is_left_alone()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        _store.Claim(1, TicTacStates.Pending, TicTacStates.Creating, Start.UtcDateTime); // another server got there first

        await service.ProcessPendingAsync(default);

        Assert.Empty(_client.Created);
        Assert.Equal(TicTacStates.Creating, Row(1).State);
    }

    [Fact]
    public async Task A_row_stuck_in_creating_is_failed_as_interrupted_but_a_fresh_one_is_not()
    {
        var service = await Ready();
        service.TicketCreated(1, "old");
        _store.Claim(1, TicTacStates.Pending, TicTacStates.Creating, _time.GetUtcNow().UtcDateTime);
        _time.Advance(TicTacConstants.CreatingTimeout + TimeSpan.FromSeconds(1));
        service.TicketCreated(2, "fresh");
        _store.Claim(2, TicTacStates.Pending, TicTacStates.Creating, _time.GetUtcNow().UtcDateTime);

        await service.ProcessPendingAsync(default);

        Assert.Equal(TicTacStates.Failed, Row(1).State);
        Assert.Contains("interrupted", Row(1).Error, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(TicTacStates.Creating, Row(2).State);
    }

    [Fact]
    public async Task When_the_job_is_stopped_during_the_call_the_row_goes_back_to_pending()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        using var stop = new CancellationTokenSource();
        _client.BeforeCreate = stop.Cancel;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.ProcessPendingAsync(stop.Token));

        Assert.Equal(TicTacStates.Pending, Row(1).State);
    }

    [Fact]
    public async Task Nothing_pending_means_no_call_to_Tic_Tac()
    {
        var service = await Ready();

        await service.ProcessPendingAsync(default);

        Assert.Empty(_client.Created);
    }

    // ---- retry ----

    [Fact]
    public async Task A_failed_row_can_be_tried_again()
    {
        var service = await Ready();
        service.TicketCreated(1, "first");
        _client.CreateFails = FakeTicTacClient.Refusal(500);
        await service.ProcessPendingAsync(default);
        _client.CreateFails = null;

        var overview = service.Retry(1);

        Assert.Equal(TicTacStates.Pending, Row(1).State);
        Assert.Null(Row(1).Error);
        Assert.Equal(TicTacStates.Pending, overview.Activities.Single().State);
        await service.ProcessPendingAsync(default);
        Assert.Equal(TicTacStates.Created, Row(1).State);
    }

    [Fact]
    public async Task Only_a_failed_row_can_be_tried_again()
    {
        var service = await Ready();
        service.TicketCreated(1, "first"); // pending

        Assert.Equal(DevOpsError.TicTacActivityState, ErrorOf(() => service.Retry(1)));
        Assert.Equal(DevOpsError.TicTacActivityNotFound, ErrorOf(() => service.Retry(99)));
    }

    // ---- the list ----

    [Fact]
    public async Task The_overview_lists_newest_first_and_shows_what_happened()
    {
        var service = await Ready();
        service.TicketCreated(1, "older");
        _time.Advance(TimeSpan.FromMinutes(1));
        service.TicketCreated(2, "newer");
        await service.ProcessPendingAsync(default);

        var activities = service.Overview().Activities;

        Assert.Equal(new[] { 2, 1 }, activities.Select(activity => activity.TicketId));
        Assert.All(activities, activity => Assert.Equal(TicTacStates.Created, activity.State));
        Assert.Equal("2 - newer", activities[0].Name);
        Assert.Equal("Alpha", activities[0].ProjectName);
        Assert.Equal("newer", activities[0].TicketTitle);
    }
}
