namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The mail settings store the service tests run on. Like the real one: one row, what you read is a copy (a change counts only once you
/// <c>Save</c> it), and writing to a row that is not there is an error.
/// </summary>
public sealed class InMemoryMailSettingsStore : IMailSettingsStore
{
    private MailSettingsEntity? _row;
    private int _lastId;

    /// <summary>How many times the row was written (to see that a refused request writes nothing).</summary>
    public int Saves { get; private set; }

    public MailSettingsEntity? Settings() => _row is null ? null : Copy(_row);

    public void Save(MailSettingsEntity settings)
    {
        if (settings.Id == 0) settings.Id = ++_lastId;
        else if (_row is null || _row.Id != settings.Id) throw new InvalidOperationException($"{nameof(MailSettingsEntity)} {settings.Id} is not in the database.");

        _row = Copy(settings);
        Saves++;
    }

    public void Delete() => _row = null;

    private static MailSettingsEntity Copy(MailSettingsEntity s) => new()
    {
        Id = s.Id, Host = s.Host, Port = s.Port, Security = s.Security, Username = s.Username, Password = s.Password,
        FromAddress = s.FromAddress, FromName = s.FromName, UpdatedUtc = s.UpdatedUtc,
    };
}
