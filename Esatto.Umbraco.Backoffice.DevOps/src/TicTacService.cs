using Microsoft.Extensions.Logging;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The TicTac part of the board: the options and the API code, the activity made for each new card, and trying a failed one again. Creating a card only
/// writes a <see cref="TicTacStates.Pending"/> row (<see cref="TicketCreated"/>); <see cref="TicTacActivityJob"/> makes the activity, so the
/// board never waits for Tic-Tac. Every outcome is a row the TicTac tab shows.
/// </summary>
public sealed class TicTacService(ITicTacStore store, ITicTacClient client, TicTacCodeVault vault, TimeProvider time, ILogger<TicTacService> logger)
    : ITicketCreatedHandler
{
    // ---- the overview ----

    public TicTacOverview Overview() => ToOverview(store.Settings());

    private TicTacOverview ToOverview(TicTacSettingsEntity? settings)
    {
        var codeIsSet = settings is not null && vault.Unprotect(settings.ApiCode) is not null;
        var enabled = codeIsSet && settings!.Enabled && !string.IsNullOrEmpty(settings.ProjectId);
        return new TicTacOverview(
            codeIsSet,
            enabled,
            settings?.ProjectId,
            settings?.ProjectName,
            store.Activities(TicTacConstants.ListLimit).Select(ToView).ToList());
    }

    private static TicTacActivityView ToView(TicTacActivityEntity row) =>
        new(row.Id, row.TicketId, row.TicketTitle, row.Name, row.ActivityId, row.ProjectName, row.State, row.Error, row.CreatedUtc, row.ChangedUtc);

    // ---- the options and the code ----

    /// <summary>Stores the API code encrypted (replacing any); it can never be read back, only replaced or removed.</summary>
    public TicTacOverview SaveCode(string? code)
    {
        var clean = (code ?? string.Empty).Trim();
        if (clean.Length == 0)
            throw new DevOpsException(DevOpsError.TicTacCodeInvalid, "Enter the Tic-Tac API code.");
        if (clean.Length > TicTacConstants.MaxCodeLength)
            throw new DevOpsException(DevOpsError.TicTacCodeInvalid, "That API code is too long.");
        if (!clean.All(character => character is > ' ' and <= '~'))
            throw new DevOpsException(DevOpsError.TicTacCodeInvalid, "That is not one piece of plain text: paste only the code, with no spaces or line breaks (and without \"Bearer\").");

        var settings = store.Settings() ?? new TicTacSettingsEntity();
        settings.ApiCode = vault.Protect(clean);
        store.SaveSettings(settings);
        return ToOverview(settings);
    }

    /// <summary>Removes the code and turns the option off (nothing can be made without it); the project choice stays.</summary>
    public TicTacOverview RemoveCode()
    {
        var settings = store.Settings();
        if (settings is null) return ToOverview(null);

        settings.ApiCode = null;
        settings.Enabled = false;
        store.SaveSettings(settings);
        return ToOverview(settings);
    }

    /// <summary>
    /// Saves the project and the switch. A project that is not the saved one is checked with Tic-Tac (it must be an active project of the
    /// account) and its name is kept for showing. The switch cannot be on without a readable code and a project.
    /// </summary>
    public async Task<TicTacOverview> SaveOptionsAsync(bool enabled, string? projectId, CancellationToken ct)
    {
        var id = (projectId ?? string.Empty).Trim();
        if (id.Length == 0 && enabled) throw new DevOpsException(DevOpsError.TicTacNotConfigured, "Choose a Tic-Tac project first.");

        TicTacProject? chosen = null;
        var before = store.Settings() ?? new TicTacSettingsEntity();
        if (id.Length > 0 && id != before.ProjectId)
        {
            var code = vault.Unprotect(before.ApiCode) ?? throw new DevOpsException(DevOpsError.TicTacNotConfigured, "Enter the Tic-Tac API code first.");

            var projects = await Call(() => client.GetProjectsAsync(code, ct));
            chosen = projects.FirstOrDefault(candidate => candidate.IsActive && candidate.Id == id)
                ?? throw new DevOpsException(DevOpsError.TicTacProjectNotFound, "Tic-Tac has no active project with that id.");
        }

        // Tic-Tac may have been slow: the settings are read again, so a code removed or replaced meanwhile is not put back by this save.
        var settings = store.Settings() ?? new TicTacSettingsEntity();
        if (id.Length == 0)
        {
            settings.ProjectId = null;
            settings.ProjectName = null;
        }
        else if (chosen is not null)
        {
            settings.ProjectId = chosen.Id;
            settings.ProjectName = Cut(chosen.Name, TicTacConstants.ProjectNameMaxLength);
        }

        if (enabled && vault.Unprotect(settings.ApiCode) is null) throw new DevOpsException(DevOpsError.TicTacNotConfigured, "Enter the Tic-Tac API code first.");

        settings.Enabled = enabled;
        store.SaveSettings(settings);
        return ToOverview(settings);
    }

    /// <summary>The account's active projects, by name, for the project dropdown.</summary>
    public async Task<IReadOnlyList<TicTacProjectOption>> ProjectsAsync(CancellationToken ct)
    {
        var code = CurrentCode() ?? throw new DevOpsException(DevOpsError.TicTacNotConfigured, "Enter the Tic-Tac API code first.");
        var projects = await Call(() => client.GetProjectsAsync(code, ct));
        return projects.Where(project => project.IsActive)
            .OrderBy(project => project.Name, StringComparer.CurrentCultureIgnoreCase)
            .Select(project => new TicTacProjectOption(project.Id, project.Name)).ToList();
    }

    /// <summary>Asks Tic-Tac to say hello with the saved code. A refusal is a result (<c>Ok</c> false), not an error.</summary>
    public async Task<TicTacTestResult> TestAsync(CancellationToken ct)
    {
        var code = CurrentCode() ?? throw new DevOpsException(DevOpsError.TicTacNotConfigured, "Enter the Tic-Tac API code first.");
        try
        {
            return new TicTacTestResult(true, await client.HelloAsync(code, ct));
        }
        catch (TicTacException exception)
        {
            return new TicTacTestResult(false, exception.Message);
        }
    }

    // ---- a card is created ----

    /// <summary>
    /// Writes a Pending row for the new card when the option is on and a code and a project are saved; otherwise nothing. Quick on purpose
    /// (no call to Tic-Tac): the job does that.
    /// </summary>
    public void TicketCreated(int ticketId, string title)
    {
        var settings = store.Settings();
        if (settings is not { Enabled: true, ProjectId: { Length: > 0 } projectId } || vault.Unprotect(settings.ApiCode) is null) return;

        var now = time.GetUtcNow().UtcDateTime;
        store.Insert(new TicTacActivityEntity
        {
            TicketId = ticketId,
            TicketTitle = Cut(title, DevOpsConstants.TitleMaxLength),
            ProjectId = projectId,
            ProjectName = Cut(settings.ProjectName ?? string.Empty, TicTacConstants.ProjectNameMaxLength),
            Name = TicTacNames.ActivityName(ticketId, title),
            State = TicTacStates.Pending,
            CreatedUtc = now,
            ChangedUtc = now,
        });
    }

    // ---- the job ----

    /// <summary>
    /// Makes the activity of every Pending row, oldest first; first fails the rows that were being made when the site stopped. One row's
    /// trouble never stops the others. Stopping (the token) puts the row being made back to Pending and ends the run.
    /// </summary>
    public async Task ProcessPendingAsync(CancellationToken ct)
    {
        var now = time.GetUtcNow().UtcDateTime;
        foreach (var id in store.IdsInState(TicTacStates.Creating, now - TicTacConstants.CreatingTimeout))
        {
            if (!store.Claim(id, TicTacStates.Creating, TicTacStates.Failed, now)) continue;
            if (store.Activity(id) is not { } stuck) continue;

            stuck.Error = "Interrupted: the site stopped while this was being made. Check Tic-Tac for the activity, then try again.";
            store.Update(stuck);
        }

        foreach (var id in store.IdsInState(TicTacStates.Pending))
        {
            ct.ThrowIfCancellationRequested();
            await CreateAsync(id, ct);
        }
    }

    private async Task CreateAsync(int id, CancellationToken ct)
    {
        // One writer wins the claim, so two servers (or two runs) never make the same activity.
        if (!store.Claim(id, TicTacStates.Pending, TicTacStates.Creating, time.GetUtcNow().UtcDateTime)) return;
        if (store.Activity(id) is not { } row) return;

        var code = CurrentCode();
        if (code is null)
        {
            Fail(row, "No Tic-Tac API code is saved.", null);
            return;
        }

        try
        {
            // Asked afresh each time, so an activity made by an earlier try that was cut off, or by hand, is found and not made twice. An
            // activity whose name starts with the card's number is the card's (an active one first); it is used as it is, never changed.
            var existing = (await client.GetActivitiesAsync(code, row.ProjectId, ct))
                .Where(activity => TicTacNames.IsActivityOf(row.TicketId, activity.Name))
                .OrderByDescending(activity => activity.IsActive)
                .FirstOrDefault();
            if (existing is null)
            {
                row.ActivityId = Cut(await client.CreateActivityAsync(code, row.ProjectId, row.Name, ct), TicTacConstants.ActivityIdMaxLength);
            }
            else
            {
                row.ActivityId = Cut(existing.Id, TicTacConstants.ActivityIdMaxLength);
                row.Name = Cut(existing.Name.Trim(), TicTacConstants.ActivityNameStorageMaxLength); // the list shows the activity that exists
            }

            row.State = TicTacStates.Created;
            row.Error = null;
            row.ChangedUtc = time.GetUtcNow().UtcDateTime;
            store.Update(row);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            row.State = TicTacStates.Pending;
            row.ChangedUtc = time.GetUtcNow().UtcDateTime;
            store.Update(row);
            throw;
        }
        catch (TicTacException exception)
        {
            Fail(row, exception.Message, code);
        }
        catch (Exception exception)
        {
            // Only the kind, never its text: nothing says what an unexpected exception might hold.
            logger.LogError("Making the TicTac activity of ticket {TicketId} failed unexpectedly ({Kind}).", row.TicketId, exception.GetType().Name);
            Fail(row, $"Unexpected error ({exception.GetType().Name}).", code);
        }
    }

    private void Fail(TicTacActivityEntity row, string message, string? code)
    {
        row.State = TicTacStates.Failed;
        row.Error = Cut(code is null ? message : message.Replace(code, "***", StringComparison.Ordinal), TicTacConstants.ErrorMaxLength);
        row.ChangedUtc = time.GetUtcNow().UtcDateTime;
        store.Update(row);
    }

    // ---- retry ----

    /// <summary>Puts a Failed row back to Pending, for the job to try again.</summary>
    public TicTacOverview Retry(int id)
    {
        var row = store.Activity(id) ?? throw NotFound();
        if (row.State != TicTacStates.Failed)
            throw new DevOpsException(DevOpsError.TicTacActivityState, "Only an activity that failed can be tried again.");
        if (!store.Claim(id, TicTacStates.Failed, TicTacStates.Pending, time.GetUtcNow().UtcDateTime))
            throw ChangedUnderYou();

        var again = store.Activity(id)!;
        again.Error = null;
        store.Update(again);
        return Overview();
    }

    // ---- helpers ----

    private string? CurrentCode() => vault.Unprotect(store.Settings()?.ApiCode);

    private static DevOpsException NotFound() => new(DevOpsError.TicTacActivityNotFound, "That activity no longer exists.");

    private static DevOpsException ChangedUnderYou() =>
        new(DevOpsError.TicTacActivityState, "It changed while you were doing that. Look at the list again.");

    private static async Task<T> Call<T>(Func<Task<T>> call)
    {
        try
        {
            return await call();
        }
        catch (TicTacException exception)
        {
            throw new DevOpsException(DevOpsError.TicTacFailed, exception.Message);
        }
    }

    private static string Cut(string text, int max) => text.Length <= max ? text : text[..max];
}
