namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The notification store the service tests run on. Like the real one: ids only go up, what you read is a copy (a change counts only once you
/// save or <c>Update</c> it), <c>Claim</c> changes a state in one step, and writing to a row that is not there is an error.
/// </summary>
public sealed class InMemoryNotificationStore : INotificationStore
{
    private readonly List<NotificationRuleEntity> _rules = [];
    private readonly List<NotificationMailEntity> _mails = [];
    private int _lastRuleId;
    private int _lastMailId;

    /// <summary>Makes the reads the job starts with throw, as a database that is down would.</summary>
    public bool FailReads { get; set; }

    public IReadOnlyList<NotificationRuleEntity> Rules() => _rules.Select(Copy).ToList();

    public NotificationRuleEntity? Rule(string eventKey) => _rules.Where(rule => rule.EventKey == eventKey).Select(Copy).SingleOrDefault();

    public void SaveRule(NotificationRuleEntity rule)
    {
        if (rule.Id == 0)
        {
            if (_rules.Any(existing => existing.EventKey == rule.EventKey))
                throw new InvalidOperationException($"There is already a rule for {rule.EventKey}."); // the unique index
            rule.Id = ++_lastRuleId;
            _rules.Add(Copy(rule));
            return;
        }

        var index = _rules.FindIndex(existing => existing.Id == rule.Id);
        if (index < 0) throw new InvalidOperationException($"{nameof(NotificationRuleEntity)} {rule.Id} is not in the database.");
        _rules[index] = Copy(rule);
    }

    public IReadOnlyList<NotificationMailEntity> Mails(int limit) =>
        _mails.OrderByDescending(row => row.CreatedUtc).ThenByDescending(row => row.Id).Take(limit).Select(Copy).ToList();

    public NotificationMailEntity? Mail(int id) => _mails.Where(row => row.Id == id).Select(Copy).SingleOrDefault();

    public int Insert(NotificationMailEntity row)
    {
        row.Id = ++_lastMailId;
        _mails.Add(Copy(row));
        return row.Id;
    }

    public void Update(NotificationMailEntity row)
    {
        var index = _mails.FindIndex(existing => existing.Id == row.Id);
        if (index < 0) throw new InvalidOperationException($"{nameof(NotificationMailEntity)} {row.Id} is not in the database.");
        _mails[index] = Copy(row);
    }

    public bool Claim(int id, string from, string to, DateTime nowUtc)
    {
        var row = _mails.SingleOrDefault(existing => existing.Id == id);
        if (row is null || row.State != from) return false;

        row.State = to;
        row.ChangedUtc = nowUtc;
        return true;
    }

    public IReadOnlyList<int> IdsInState(string state, DateTime? changedBeforeUtc = null) =>
        FailReads ? throw new InvalidOperationException("The database is down.") : _mails.Where(row => row.State == state && (changedBeforeUtc is null || row.ChangedUtc < changedBeforeUtc))
            .OrderBy(row => row.Id).Select(row => row.Id).ToList();

    public int DeleteFinishedBefore(DateTime cutoffUtc) =>
        _mails.RemoveAll(row => row.State is NotificationStates.Sent or NotificationStates.Failed && row.ChangedUtc < cutoffUtc);

    private static NotificationRuleEntity Copy(NotificationRuleEntity r) =>
        new() { Id = r.Id, EventKey = r.EventKey, Enabled = r.Enabled, Recipients = r.Recipients, UpdatedUtc = r.UpdatedUtc };

    private static NotificationMailEntity Copy(NotificationMailEntity m) => new()
    {
        Id = m.Id, EventKey = m.EventKey, TicketId = m.TicketId, TicketTitle = m.TicketTitle, Recipient = m.Recipient, Subject = m.Subject,
        Body = m.Body, State = m.State, Error = m.Error, CreatedUtc = m.CreatedUtc, ChangedUtc = m.ChangedUtc,
    };
}
