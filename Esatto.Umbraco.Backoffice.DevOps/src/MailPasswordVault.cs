using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Keeps the mail server password encrypted in the database with ASP.NET Core Data Protection, the site's own key ring, so the package needs
/// no secret of its own. A stored password that cannot be read (the key ring was lost or replaced) counts as none and is entered again.
/// It has a purpose of its own: a value cannot be read back through <see cref="TicTacCodeVault"/> or the other way round.
/// </summary>
public sealed class MailPasswordVault(IDataProtectionProvider provider)
{
    private readonly IDataProtector _protector = provider.CreateProtector(MailSettingsConstants.PasswordPurpose);

    /// <summary>The password, encrypted, as text for a column.</summary>
    public string Protect(string password) => _protector.Protect(password);

    /// <summary>The password in clear text; null when there is none or it cannot be read.</summary>
    public string? Unprotect(string? stored)
    {
        if (string.IsNullOrEmpty(stored)) return null;

        try
        {
            return _protector.Unprotect(stored);
        }
        catch (Exception exception) when (exception is CryptographicException or FormatException)
        {
            return null;
        }
    }
}
