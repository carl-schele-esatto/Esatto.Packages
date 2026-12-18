namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>Who is signed in, as far as the agent service cares: Esatto or not.</summary>
public sealed class FakeRoles : IDevOpsRoles
{
    public bool IsEsatto { get; set; } = true;
}

/// <summary>Records every event the service raises. <see cref="Throw"/> makes it fail, to show that a failing handler does not stop the service.</summary>
public sealed class RecordingEvents : ITicketEventHandler
{
    public List<TicketEvent> Events { get; } = [];

    public bool Throw { get; set; }

    public void Handle(TicketEvent ticketEvent)
    {
        Events.Add(ticketEvent);
        if (Throw) throw new InvalidOperationException("The handler is broken.");
    }
}

/// <summary>
/// The agent store with a fault in it. While <see cref="FailWhen"/> says true, writing (insert, update, save) throws, as a database that went
/// away would; reading still works. A test uses it for "the process crashed after GitHub was called but before the row was updated".
/// </summary>
public sealed class FlakyAgentStore(IAgentStore inner) : IAgentStore
{
    public Func<bool>? FailWhen { get; set; }

    /// <summary>Runs whenever the active runs are read: a test sleeps here to make two callers overlap between their read and their write.</summary>
    public Action? OnActiveRead { get; set; }

    public T InTransaction<T>(Func<IAgentData, T> work) => inner.InTransaction(data => work(new Data(data, this)));

    private sealed class Data(IAgentData inner, FlakyAgentStore owner) : IAgentData
    {
        private void MayFail()
        {
            if (owner.FailWhen?.Invoke() == true) throw new InvalidOperationException("The database is gone.");
        }

        public AgentRunEntity? Run(int id) => inner.Run(id);

        public AgentRunEntity? LatestForTicket(int ticketId) => inner.LatestForTicket(ticketId);

        public IReadOnlyList<AgentRunEntity> Active()
        {
            owner.OnActiveRead?.Invoke();
            return inner.Active();
        }

        public IReadOnlyList<AgentRunEntity> LatestForTickets(IEnumerable<int> ticketIds) => inner.LatestForTickets(ticketIds);

        public int Insert(AgentRunEntity run)
        {
            MayFail();
            return inner.Insert(run);
        }

        public void Update(AgentRunEntity run)
        {
            MayFail();
            inner.Update(run);
        }

        public AgentSettingsEntity? Settings() => inner.Settings();

        public void Save(AgentSettingsEntity settings)
        {
            MayFail();
            inner.Save(settings);
        }
    }
}
