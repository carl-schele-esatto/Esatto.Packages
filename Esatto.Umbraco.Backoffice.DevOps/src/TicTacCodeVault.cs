using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Keeps the Tic-Tac API code encrypted in the database with ASP.NET Core Data Protection, the site's own key ring, so the package needs
/// no secret of its own. A stored code that cannot be read (the key ring was lost or replaced) counts as none and is entered again.
/// </summary>
public sealed class TicTacCodeVault(IDataProtectionProvider provider)
{
    private readonly IDataProtector _protector = provider.CreateProtector(TicTacConstants.CodePurpose);

    /// <summary>The code, encrypted, as text for a column.</summary>
    public string Protect(string code) => _protector.Protect(code);

    /// <summary>The code in clear text; null when there is none or it cannot be read.</summary>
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
