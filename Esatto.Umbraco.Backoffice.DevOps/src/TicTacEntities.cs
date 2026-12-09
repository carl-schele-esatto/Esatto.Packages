using NPoco;
using Umbraco.Cms.Infrastructure.Persistence.DatabaseAnnotations;

namespace Esatto.Umbraco.Backoffice.DevOps;

// The two tables of the TicTac part, prefixed EsattoDevOpsTicTac. Public because NPoco and the migration need them.

/// <summary>The options. One row; there is none until something is saved.</summary>
[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class TicTacSettingsEntity
{
    public const string TableName = "EsattoDevOpsTicTacSettings";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    /// <summary>Whether a new card gets an activity.</summary>
    [Column("enabled")]
    public bool Enabled { get; set; }

    /// <summary>The Tic-Tac project the activities are made on.</summary>
    [Column("projectId")]
    [Length(TicTacConstants.ProjectIdMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? ProjectId { get; set; }

    /// <summary>The project's name when it was chosen, for showing.</summary>
    [Column("projectName")]
    [Length(TicTacConstants.ProjectNameMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? ProjectName { get; set; }

    /// <summary>The API code, encrypted by <see cref="TicTacCodeVault"/>. Never sent to the browser.</summary>
    [Column("apiCode")]
    [SpecialDbType(SpecialDbTypes.NVARCHARMAX)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? ApiCode { get; set; }
}

/// <summary>One activity made (or to be made, or failed) for a card.</summary>
[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class TicTacActivityEntity
{
    public const string TableName = "EsattoDevOpsTicTacActivities";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    /// <summary>The card. No foreign key: the row outlives a deleted card.</summary>
    [Column("ticketId")]
    [Index(IndexTypes.NonClustered, Name = "IX_EsattoDevOpsTicTacActivities_ticketId")]
    public int TicketId { get; set; }

    /// <summary>The card's title when it was created.</summary>
    [Column("ticketTitle")]
    [Length(DevOpsConstants.TitleMaxLength)]
    public string TicketTitle { get; set; } = string.Empty;

    [Column("projectId")]
    [Length(TicTacConstants.ProjectIdMaxLength)]
    public string ProjectId { get; set; } = string.Empty;

    [Column("projectName")]
    [Length(TicTacConstants.ProjectNameMaxLength)]
    public string ProjectName { get; set; } = string.Empty;

    /// <summary>Tic-Tac's id of the activity; null until it exists.</summary>
    [Column("activityId")]
    [Length(TicTacConstants.ActivityIdMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? ActivityId { get; set; }

    /// <summary>The activity's name, as it is (or will be) in Tic-Tac.</summary>
    [Column("name")]
    [Length(TicTacConstants.ActivityNameStorageMaxLength)]
    public string Name { get; set; } = string.Empty;

    /// <summary>One of <see cref="TicTacStates"/>.</summary>
    [Column("state")]
    [Length(TicTacConstants.StateMaxLength)]
    [Index(IndexTypes.NonClustered, Name = "IX_EsattoDevOpsTicTacActivities_state")]
    public string State { get; set; } = TicTacStates.Pending;

    /// <summary>Why the last try failed (the API code blanked out); null otherwise.</summary>
    [Column("error")]
    [Length(TicTacConstants.ErrorMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? Error { get; set; }

    [Column("createdUtc")]
    public DateTime CreatedUtc { get; set; }

    [Column("changedUtc")]
    public DateTime ChangedUtc { get; set; }
}
