namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>Names and limits shared by the server and (by value, in <c>Client/</c>) the backoffice client.</summary>
public static class DevOpsConstants
{
    /// <summary>The backoffice section alias. Must match the section in <c>Client/public/umbraco-package.json</c>.</summary>
    public const string SectionAlias = "Esatto.DevOps";

    public const string SectionPath = "devops";

    /// <summary>Route prefix under the Management API: <c>/umbraco/management/api/v1/esatto/devops/...</c>.</summary>
    public const string ApiRoute = "esatto/devops";

    public const string ApiGroupName = "Esatto DevOps";

    public const int ColumnNameMaxLength = 50;

    public const int TitleMaxLength = 255;

    /// <summary>The longest text of a description or acceptance criteria, measured after sanitizing and without the data of any pictures.</summary>
    public const int RichTextMaxLength = 100_000;

    /// <summary>The longest <c>src</c> of one picture stored in a ticket's text: a data: URI of about 2 MB of picture (base64 is a third bigger).</summary>
    public const int MaxImageDataLength = 2_800_000;

    public const int MaxImagesPerField = 5;

    /// <summary>
    /// What a picture adds to the stored text besides its data: <c>&lt;img src="" alt=""&gt;</c> (19 characters) and an alt text of at most 500
    /// characters, each of which can be written as <c>&amp;quot;</c> (6). The text limit does not count any of it.
    /// </summary>
    public const int PictureOverhead = 3_100;

    /// <summary>The longest a description or acceptance criteria can be in all, pictures included. Bounds text dressed up as picture data.</summary>
    public const int RichTextTotalMaxLength = RichTextMaxLength + MaxImagesPerField * (MaxImageDataLength + PictureOverhead);

    /// <summary>
    /// The most markup a field may arrive with, measured before it is parsed and without the data of pictures. Five times the text limit leaves
    /// room for any real document; without it one request could make the parser work through tens of megabytes.
    /// </summary>
    public const int MaxMarkupLength = 5 * RichTextMaxLength;

    /// <summary>The most tags (every <c>&lt;</c>) a field may arrive with. The parser's work grows with the tags, and for some inputs faster than that.</summary>
    public const int MaxTagsPerField = 10_000;

    /// <summary>
    /// The most <c>&lt;a</c> and <c>&lt;nobr</c> start tags a field may arrive with. Each makes the HTML parser look back through the elements still
    /// open, so a long run of them unclosed takes time that grows with the square of the count (a 320 KB field took 12 seconds).
    /// </summary>
    public const int MaxLinksPerField = 500;

    public const int MaxTags = 20;

    public const int TagMaxLength = 30;

    /// <summary>Size of the column the tags are stored in, as a JSON array. Twenty tags of 30 characters fit; hostile ones that escape to more do not.</summary>
    public const int TagsStorageMaxLength = 1000;

    public const int CommentMaxLength = 4_000;

    /// <summary>What a new ticket has, and what a stored null (a ticket from before status existed) reads as.</summary>
    public const string DefaultStatus = "Open";

    public const int StatusMaxLength = 20;

    /// <summary>The statuses a ticket can have, independent of the column it sits in. The names are what is stored and sent; the client has the labels.</summary>
    public static readonly string[] Statuses = [DefaultStatus, "OnHold", "Blocked", "Resolved"];

    /// <summary>What the API sends for a ticket that has no estimate, and what a client sends to take an estimate away.</summary>
    public const int NoEffort = 0;

    /// <summary>The story points a ticket can be given: a fixed scale, so an estimate is a size and never a number of hours. The client has the same list.</summary>
    public static readonly int[] EffortPoints = [1, 2, 3, 5, 8, 13];

    /// <summary>What the API sends for a ticket that has no priority, and what a client sends to take a priority away.</summary>
    public const int NoPriority = 0;

    /// <summary>The priorities a ticket can have: 1 is the highest, 5 the lowest. The client has the same list.</summary>
    public static readonly int[] PriorityLevels = [1, 2, 3, 4, 5];

    /// <summary>Shown where a user key no longer resolves to a backoffice user.</summary>
    public const string UnknownUser = "Unknown user";

    /// <summary>Created once, when the board is first loaded and has no columns.</summary>
    public static readonly string[] DefaultColumns = ["New", "Active", "Review", "Done"];
}
