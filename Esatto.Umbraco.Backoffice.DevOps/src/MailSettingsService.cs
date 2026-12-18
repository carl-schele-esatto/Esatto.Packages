namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// What the Mail server form shows. There is no password in it, on purpose: <paramref name="HasPassword"/> says whether one is saved (and
/// can be read). <paramref name="Saved"/> is whether these settings are the ones in use; when false the site's own
/// (<c>Umbraco:CMS:Global:Smtp</c>) are, and the rest is what a new form starts with.
/// </summary>
public sealed record MailSettingsView(
    bool Saved,
    string Host,
    int Port,
    string Security,
    string Username,
    bool HasPassword,
    string FromAddress,
    string FromName);

/// <summary>
/// The form as sent. A blank <paramref name="Password"/> means "keep the saved one". <see cref="ToString"/> leaves the password out: ASP.NET
/// Core writes an action's arguments to the log with it when its logging is turned up, and a generated one would print every property.
/// </summary>
public sealed record SaveMailSettingsRequest(
    string? Host,
    int Port,
    string? Security,
    string? Username,
    string? Password,
    string? FromAddress,
    string? FromName)
{
    public override string ToString() => $"{Host}:{Port} ({Security}), user {Username ?? "(none)"}, from {FromAddress}";
}

/// <summary>
/// The mail server to send through, for the sender only (never sent over the API). <see cref="Password"/> is null when there is no sign-in, or
/// when the saved one can no longer be read. <see cref="ToString"/> leaves the password out, so a log line or an error text cannot leak it.
/// </summary>
public sealed record MailServerSettings(
    string Host,
    int Port,
    string Security,
    string? Username,
    string? Password,
    string FromAddress,
    string? FromName)
{
    public override string ToString() => $"{Host}:{Port} ({Security}), user {Username ?? "(none)"}, from {FromAddress}";
}

/// <summary>
/// The mail server the package sends its notification email through, set in the backoffice (<see cref="Save"/>). When there are none
/// (<see cref="Current"/> is null) the site's own mail settings are used. A request is refused as a whole: nothing is saved when anything is wrong.
/// </summary>
public sealed class MailSettingsService(IMailSettingsStore store, MailPasswordVault vault, TimeProvider time)
{
    public MailSettingsView Get() => ToView(store.Settings());

    /// <summary>
    /// Saves the form. The text is trimmed (the password is not). A blank password keeps the saved one; a user name needs one. Without a
    /// user name there is no sign-in, and no password is kept.
    /// </summary>
    public MailSettingsView Save(SaveMailSettingsRequest request)
    {
        var host = Clean(request.Host);
        var username = Clean(request.Username);
        var fromAddress = Clean(request.FromAddress);
        var fromName = Clean(request.FromName);

        if (host.Length == 0 || host.Length > MailSettingsConstants.HostMaxLength || host.Any(IsHidden) || Uri.CheckHostName(host) == UriHostNameType.Unknown || host.Contains(':') && !host.StartsWith('['))
            throw Refused("Enter the mail server's name on its own, like send.one.com (no smtp://, port, path or spaces).");
        if (request.Port is < 1 or > 65535)
            throw Refused("The port has to be a number from 1 to 65535.");
        if (!MailSecurity.IsKnown(request.Security))
            throw Refused("Choose how the connection is secured.");
        if (username.Length > MailSettingsConstants.UsernameMaxLength || HasControl(username))
            throw Refused($"The user name can be at most {MailSettingsConstants.UsernameMaxLength} characters, on one line.");
        if (!NotificationRecipients.IsValid(fromAddress))
            throw Refused("Enter the address to send from, like devops@example.com.");
        if (fromName.Length > MailSettingsConstants.FromNameMaxLength || HasControl(fromName))
            throw Refused($"The sender name can be at most {MailSettingsConstants.FromNameMaxLength} characters, on one line.");
        if ((request.Password?.Length ?? 0) > MailSettingsConstants.PasswordMaxLength)
            throw Refused($"The password can be at most {MailSettingsConstants.PasswordMaxLength} characters.");

        var row = store.Settings() ?? new MailSettingsEntity();

        string? password = null;
        if (username.Length > 0)
        {
            if (!string.IsNullOrEmpty(request.Password))
                password = vault.Protect(request.Password);
            else if (vault.Unprotect(row.Password) is not null)
                password = row.Password;
            else
                throw Refused("Enter the password for the user name.");
        }

        row.Host = host;
        row.Port = request.Port;
        row.Security = request.Security!;
        row.Username = username.Length > 0 ? username : null;
        row.Password = password;
        row.FromAddress = fromAddress;
        row.FromName = fromName.Length > 0 ? fromName : null;
        row.UpdatedUtc = time.GetUtcNow().UtcDateTime;
        store.Save(row);
        return ToView(row);
    }

    /// <summary>Forgets the settings (and the password), so the site's own mail settings are used again.</summary>
    public MailSettingsView Remove()
    {
        store.Delete();
        return ToView(null);
    }

    /// <summary>The settings to send with, or null when none are saved. Not for the API: it carries the password in clear text.</summary>
    public MailServerSettings? Current() =>
        store.Settings() is { } row
            ? new MailServerSettings(row.Host, row.Port, row.Security, row.Username, row.Username is null ? null : vault.Unprotect(row.Password), row.FromAddress, row.FromName)
            : null;

    private MailSettingsView ToView(MailSettingsEntity? row) =>
        row is null
            ? new MailSettingsView(false, string.Empty, MailSettingsConstants.DefaultPort, MailSecurity.StartTls, string.Empty, false, string.Empty, string.Empty)
            : new MailSettingsView(true, row.Host, row.Port, row.Security, row.Username ?? string.Empty, vault.Unprotect(row.Password) is not null, row.FromAddress, row.FromName ?? string.Empty);

    private static string Clean(string? text) => text?.Trim() ?? string.Empty;

    private static bool HasControl(string text) => text.Any(char.IsControl);

    /// <summary>A character that cannot be seen but is not trimmed away (a zero-width space pasted from a web page): a name with one in it looks right and never resolves.</summary>
    private static bool IsHidden(char c) =>
        char.IsControl(c) || char.IsWhiteSpace(c) || char.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.Format;

    private static DevOpsException Refused(string message) => new(DevOpsError.MailSettingsInvalid, message);
}
