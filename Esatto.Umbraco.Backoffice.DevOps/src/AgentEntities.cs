using NPoco;
using Umbraco.Cms.Infrastructure.Persistence.DatabaseAnnotations;

namespace Esatto.Umbraco.Backoffice.DevOps;

// The agent part's two tables, prefixed EsattoDevOps like the rest. Public because NPoco and the migration need them;
// nothing outside the package should depend on their shape.

/// <summary>
/// One handing of a ticket to the agent. A ticket can have several over time (a rerun makes a new one); the newest is the current one.
/// The site keeps only what GitHub cannot tell it: which ticket, the client's OK, and the cost. Everything else is read from GitHub.
/// </summary>
[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class AgentRunEntity
{
    public const string TableName = "EsattoDevOpsAgentRuns";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    [Column("ticketId")]
    [Index(IndexTypes.NonClustered, Name = "IX_EsattoDevOpsAgentRuns_ticketId")]
    public int TicketId { get; set; }

    /// <summary>One of <see cref="AgentStates"/>.</summary>
    [Column("state")]
    [Length(AgentConstants.StateMaxLength)]
    public string State { get; set; } = AgentStates.Queued;

    /// <summary>Why the run is in this state, where that is more than the state says (a conflict, a failure). Null for none.</summary>
    [Column("reason")]
    [Length(AgentConstants.ReasonMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? Reason { get; set; }

    /// <summary><c>automate/ticket-&lt;id&gt;</c>.</summary>
    [Column("branch")]
    [Length(AgentConstants.BranchMaxLength)]
    public string Branch { get; set; } = string.Empty;

    [Column("prNumber")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public int? PrNumber { get; set; }

    /// <summary>The pull request's head commit when it was last read.</summary>
    [Column("headSha")]
    [Length(AgentConstants.ShaMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? HeadSha { get; set; }

    /// <summary>GitHub's id of the writer workflow run, once the site has found it.</summary>
    [Column("writerWorkflowRunId")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public long? WriterWorkflowRunId { get; set; }

    [Column("clientOkUtc")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public DateTime? ClientOkUtc { get; set; }

    /// <summary>The head commit the client approved. An approval of another commit is no approval.</summary>
    [Column("clientOkHeadSha")]
    [Length(AgentConstants.ShaMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? ClientOkHeadSha { get; set; }

    [Column("clientOkByKey")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public Guid? ClientOkByKey { get; set; }

    /// <summary>When an Esatto user let this change onto Test although the review did not pass it.</summary>
    [Column("esattoAllowedTestUtc")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public DateTime? EsattoAllowedTestUtc { get; set; }

    /// <summary>When the change became ready for Test. The order of these is the order on Test.</summary>
    [Column("joinedTestUtc")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public DateTime? JoinedTestUtc { get; set; }

    /// <summary>The commit the merge made on main, used to find the deploy to Live.</summary>
    [Column("mergeSha")]
    [Length(AgentConstants.ShaMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? MergeSha { get; set; }

    [Column("costWriterUsd")]
    public double CostWriterUsd { get; set; }

    [Column("costReviewerUsd")]
    public double CostReviewerUsd { get; set; }

    /// <summary>The review round the workflow has reached (0 before the first review).</summary>
    [Column("round")]
    public int Round { get; set; }

    [Column("createdUtc")]
    public DateTime CreatedUtc { get; set; }

    [Column("updatedUtc")]
    public DateTime UpdatedUtc { get; set; }

    [Column("finishedUtc")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public DateTime? FinishedUtc { get; set; }
}

/// <summary>
/// How the site reaches GitHub and how the loop behaves. One row; there is none until something is saved. The private key is encrypted by
/// <c>AgentKeyVault</c> and never sent to the browser.
/// </summary>
[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class AgentSettingsEntity
{
    public const string TableName = "EsattoDevOpsAgentSettings";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    /// <summary><c>owner/repo</c>.</summary>
    [Column("repository")]
    [Length(AgentConstants.RepositoryMaxLength)]
    public string Repository { get; set; } = string.Empty;

    [Column("appId")]
    public long AppId { get; set; }

    [Column("installationId")]
    public long InstallationId { get; set; }

    /// <summary>The GitHub App's private key (PEM), encrypted. Null until one is saved.</summary>
    [Column("privateKey")]
    [SpecialDbType(SpecialDbTypes.NVARCHARMAX)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? PrivateKey { get; set; }

    [Column("writerWorkflow")]
    [Length(AgentConstants.WorkflowMaxLength)]
    public string WriterWorkflow { get; set; } = "agent.yml";

    [Column("testRebuildWorkflow")]
    [Length(AgentConstants.WorkflowMaxLength)]
    public string TestRebuildWorkflow { get; set; } = "test-rebuild.yml";

    /// <summary>The Test site's address, <c>https://…</c>.</summary>
    [Column("testUrl")]
    [Length(AgentConstants.UrlMaxLength)]
    public string TestUrl { get; set; } = string.Empty;

    /// <summary>
    /// The address the workflows reach this site on (the Live site), <c>https://…</c> without a closing slash. They fetch their brief from it.
    /// Saved because the poll that starts a run has no request to take it from.
    /// </summary>
    [Column("siteUrl")]
    [Length(AgentConstants.UrlMaxLength)]
    public string SiteUrl { get; set; } = string.Empty;

    /// <summary><c>AlwaysAsk</c> or <c>RiskyOnly</c>.</summary>
    [Column("reviewMode")]
    [Length(AgentConstants.ReviewModeMaxLength)]
    public string ReviewMode { get; set; } = "AlwaysAsk";

    /// <summary>How many writer runs may go at once.</summary>
    [Column("maxParallel")]
    public int MaxParallel { get; set; } = 2;

    [Column("maxMinutes")]
    public int MaxMinutes { get; set; } = AgentConstants.DefaultMaxMinutes;

    [Column("maxUsd")]
    public double MaxUsd { get; set; } = AgentConstants.DefaultMaxUsd;

    /// <summary>How long the Test rebuild waits after the newest change joined, so changes that arrive together share one rebuild.</summary>
    [Column("rebuildBatchSeconds")]
    public int RebuildBatchSeconds { get; set; } = 180;

    /// <summary>A JSON array of page paths the smoke check requests on Test.</summary>
    [Column("smokePagesJson")]
    [SpecialDbType(SpecialDbTypes.NVARCHARMAX)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? SmokePagesJson { get; set; }

    [Column("updatedUtc")]
    public DateTime UpdatedUtc { get; set; }
}
