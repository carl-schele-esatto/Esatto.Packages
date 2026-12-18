using NPoco;
using Umbraco.Cms.Infrastructure.Persistence.DatabaseAnnotations;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The numbers and names of the mail server settings, in one place.</summary>
public static class MailSettingsConstants
{
    public const int HostMaxLength = 255;
    public const int SecurityMaxLength = 20;

    /// <summary>A username is usually a mailbox address, so it gets an address's room.</summary>
    public const int UsernameMaxLength = NotificationConstants.AddressMaxLength;

    public const int FromNameMaxLength = 100;

    /// <summary>The longest password accepted (the stored form is longer: it is encrypted).</summary>
    public const int PasswordMaxLength = 500;

    public const int DefaultPort = 587;

    /// <summary>Data Protection purpose of the stored password. Changing it makes every saved password unreadable.</summary>
    public const string PasswordPurpose = "Esatto.DevOps.MailPassword.v1";

    /// <summary>How long a send may take, from connecting to the server accepting the message.</summary>
    public static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(30);
}

/// <summary>How the connection to the mail server is secured. Stored as text, so a value is never renamed.</summary>
public static class MailSecurity
{
    /// <summary>Not encrypted. Only for a server on the same network.</summary>
    public const string None = "None";

    /// <summary>Starts plain and switches to encryption (STARTTLS), usually port 587. Refused when the server does not offer it.</summary>
    public const string StartTls = "StartTls";

    /// <summary>Encrypted from the first byte (SSL/TLS), usually port 465.</summary>
    public const string SslOnConnect = "SslOnConnect";

    public static readonly IReadOnlyList<string> All = [None, StartTls, SslOnConnect];

    public static bool IsKnown(string? value) => value is not null && All.Contains(value);
}

/// <summary>
/// The mail server the package sends its notification email through. One row; there is none until something is saved (the site's own mail
/// settings are then used). Public because NPoco and the migration need it.
/// </summary>
[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class MailSettingsEntity
{
    public const string TableName = "EsattoDevOpsMailSettings";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    [Column("host")]
    [Length(MailSettingsConstants.HostMaxLength)]
    public string Host { get; set; } = string.Empty;

    [Column("port")]
    public int Port { get; set; } = MailSettingsConstants.DefaultPort;

    /// <summary>One of <see cref="MailSecurity"/>.</summary>
    [Column("security")]
    [Length(MailSettingsConstants.SecurityMaxLength)]
    public string Security { get; set; } = MailSecurity.StartTls;

    /// <summary>The sign-in name; null when the server needs none.</summary>
    [Column("username")]
    [Length(MailSettingsConstants.UsernameMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? Username { get; set; }

    /// <summary>The password, encrypted by <see cref="MailPasswordVault"/>. Never sent to the browser.</summary>
    [Column("password")]
    [SpecialDbType(SpecialDbTypes.NVARCHARMAX)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? Password { get; set; }

    /// <summary>The address mail is sent from.</summary>
    [Column("fromAddress")]
    [Length(NotificationConstants.AddressMaxLength)]
    public string FromAddress { get; set; } = string.Empty;

    /// <summary>The name shown next to the address; null for none.</summary>
    [Column("fromName")]
    [Length(MailSettingsConstants.FromNameMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? FromName { get; set; }

    [Column("updatedUtc")]
    public DateTime UpdatedUtc { get; set; }
}
