using NPoco;
using Umbraco.Cms.Infrastructure.Persistence.DatabaseAnnotations;

namespace Esatto.Umbraco.Backoffice.DevOps;

// The package's three tables, all prefixed EsattoDevOps. Public because NPoco and the migration need them;
// nothing outside the package should depend on their shape.

[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class DevOpsColumnEntity
{
    public const string TableName = "EsattoDevOpsColumns";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    [Column("name")]
    [Length(DevOpsConstants.ColumnNameMaxLength)]
    public string Name { get; set; } = string.Empty;

    /// <summary>Dense, 0..n-1 across the board.</summary>
    [Column("position")]
    public int Position { get; set; }
}

[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class DevOpsTicketEntity
{
    public const string TableName = "EsattoDevOpsTickets";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    [Column("columnId")]
    [Index(IndexTypes.NonClustered, Name = "IX_EsattoDevOpsTickets_columnId")]
    public int ColumnId { get; set; }

    /// <summary>Dense, 0..n-1 within the column.</summary>
    [Column("position")]
    public int Position { get; set; }

    [Column("title")]
    [Length(DevOpsConstants.TitleMaxLength)]
    public string Title { get; set; } = string.Empty;

    /// <summary>Sanitized HTML.</summary>
    [Column("description")]
    [SpecialDbType(SpecialDbTypes.NVARCHARMAX)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? Description { get; set; }

    /// <summary>Sanitized HTML.</summary>
    [Column("acceptanceCriteria")]
    [SpecialDbType(SpecialDbTypes.NVARCHARMAX)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? AcceptanceCriteria { get; set; }

    /// <summary>The key of a backoffice user.</summary>
    [Column("assigneeKey")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public Guid? AssigneeKey { get; set; }

    /// <summary>A JSON array of strings.</summary>
    [Column("tags")]
    [Length(DevOpsConstants.TagsStorageMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? TagsJson { get; set; }

    /// <summary>One of <see cref="DevOpsConstants.Statuses"/>. Null (a row from before the column was added) reads as <see cref="DevOpsConstants.DefaultStatus"/>.</summary>
    [Column("status")]
    [Length(DevOpsConstants.StatusMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? Status { get; set; }

    /// <summary>Story points, one of <see cref="DevOpsConstants.EffortPoints"/>. Null is not estimated (and a row from before the column was added).</summary>
    [Column("effort")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public int? Effort { get; set; }

    /// <summary>1 (highest) to 5 (lowest), one of <see cref="DevOpsConstants.PriorityLevels"/>. Null is not set (and a row from before the column was added).</summary>
    [Column("priority")]
    [NullSetting(NullSetting = NullSettings.Null)]
    public int? Priority { get; set; }

    [Column("createdByKey")]
    public Guid CreatedByKey { get; set; }

    [Column("createdUtc")]
    public DateTime CreatedUtc { get; set; }

    [Column("updatedUtc")]
    public DateTime UpdatedUtc { get; set; }
}

[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class DevOpsCommentEntity
{
    public const string TableName = "EsattoDevOpsComments";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    [Column("ticketId")]
    [Index(IndexTypes.NonClustered, Name = "IX_EsattoDevOpsComments_ticketId")]
    public int TicketId { get; set; }

    [Column("authorKey")]
    public Guid AuthorKey { get; set; }

    /// <summary>Plain text; the client escapes it when rendering.</summary>
    [Column("text")]
    [SpecialDbType(SpecialDbTypes.NVARCHARMAX)]
    public string Text { get; set; } = string.Empty;

    [Column("createdUtc")]
    public DateTime CreatedUtc { get; set; }

    [Column("updatedUtc")]
    public DateTime UpdatedUtc { get; set; }
}
