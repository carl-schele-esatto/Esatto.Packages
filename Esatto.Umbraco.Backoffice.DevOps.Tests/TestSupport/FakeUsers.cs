namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>A backoffice-user directory for tests: set <see cref="CurrentKey"/> to sign someone in, <see cref="Add"/> to create users.</summary>
public sealed class FakeUsers : IDevOpsUsers
{
    private readonly Dictionary<Guid, string> _users = [];

    public Guid? CurrentKey { get; set; }

    public FakeUsers Add(Guid key, string name)
    {
        _users[key] = name;
        return this;
    }

    public FakeUsers Remove(Guid key)
    {
        _users.Remove(key);
        return this;
    }

    public IReadOnlyList<DevOpsUser> All() => _users.Select(pair => new DevOpsUser(pair.Key, pair.Value)).ToList();

    public IReadOnlyDictionary<Guid, string> Names(IEnumerable<Guid> keys) =>
        keys.Distinct().Where(_users.ContainsKey).ToDictionary(key => key, key => _users[key]);

    public bool Exists(Guid key) => _users.ContainsKey(key);
}
