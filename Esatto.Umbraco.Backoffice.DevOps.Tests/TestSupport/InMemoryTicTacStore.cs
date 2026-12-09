namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The TicTac store the service tests run on. Like the real one: ids only go up, what you read is a copy (a change counts only once you
/// <c>Update</c> it), <c>Claim</c> changes a state in one step, and writing to a row that is not there is an error.
/// </summary>
public sealed class InMemoryTicTacStore : ITicTacStore
{
    private TicTacSettingsEntity? _settings;
    private readonly List<TicTacActivityEntity> _rows = [];
    private int _lastId;
    private int _lastSettingsId;

    /// <summary>Makes every read throw, as a database that is down would.</summary>
    public bool FailReads { get; set; }

    public TicTacSettingsEntity? Settings()
    {
        ThrowIfDown();
        return _settings is null ? null : Copy(_settings);
    }

    public void SaveSettings(TicTacSettingsEntity settings)
    {
        if (settings.Id == 0) settings.Id = ++_lastSettingsId;
        _settings = Copy(settings);
    }

    public IReadOnlyList<TicTacActivityEntity> Activities(int limit) =>
        _rows.OrderByDescending(row => row.CreatedUtc).ThenByDescending(row => row.Id).Take(limit).Select(Copy).ToList();

    public TicTacActivityEntity? Activity(int id) => _rows.Where(row => row.Id == id).Select(Copy).SingleOrDefault();

    public int Insert(TicTacActivityEntity row)
    {
        row.Id = ++_lastId;
        _rows.Add(Copy(row));
        return row.Id;
    }

    public void Update(TicTacActivityEntity row)
    {
        var index = _rows.FindIndex(existing => existing.Id == row.Id);
        if (index < 0) throw new InvalidOperationException($"{nameof(TicTacActivityEntity)} {row.Id} is not in the database.");
        _rows[index] = Copy(row);
    }

    public bool Claim(int id, string from, string to, DateTime nowUtc)
    {
        var row = _rows.SingleOrDefault(existing => existing.Id == id);
        if (row is null || row.State != from) return false;

        row.State = to;
        row.ChangedUtc = nowUtc;
        return true;
    }

    public IReadOnlyList<int> IdsInState(string state, DateTime? changedBeforeUtc = null)
    {
        ThrowIfDown();
        return _rows.Where(row => row.State == state && (changedBeforeUtc is null || row.ChangedUtc < changedBeforeUtc))
            .OrderBy(row => row.Id).Select(row => row.Id).ToList();
    }

    private void ThrowIfDown()
    {
        if (FailReads) throw new InvalidOperationException("The database is down.");
    }

    private static TicTacSettingsEntity Copy(TicTacSettingsEntity s) =>
        new() { Id = s.Id, Enabled = s.Enabled, ProjectId = s.ProjectId, ProjectName = s.ProjectName, ApiCode = s.ApiCode };

    private static TicTacActivityEntity Copy(TicTacActivityEntity r) => new()
    {
        Id = r.Id, TicketId = r.TicketId, TicketTitle = r.TicketTitle, ProjectId = r.ProjectId, ProjectName = r.ProjectName,
        ActivityId = r.ActivityId, Name = r.Name, State = r.State, Error = r.Error, CreatedUtc = r.CreatedUtc, ChangedUtc = r.ChangedUtc,
    };
}
