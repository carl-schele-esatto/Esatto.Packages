using System.Globalization;
using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>What a run token says: the run it is for and the part it plays there.</summary>
public sealed record RunTokenClaims(int RunId, string Role);

/// <summary>
/// The key a workflow run holds to read its brief. It is encrypted and signed with the site's Data Protection key ring (a purpose of its own),
/// names one run and one role, and runs out. Nothing else about the site can be done with it. The expiry is kept inside the token and
/// checked against the site's clock (<see cref="TimeProvider"/>), so it can be tested and does not depend on the data protection library's own.
/// </summary>
public sealed class RunToken(IDataProtectionProvider provider, TimeProvider time)
{
    public const string Writer = "writer";
    public const string Reviewer = "reviewer";

    private const string Version = "1";
    private static readonly TimeSpan MaxLifetime = TimeSpan.FromDays(7);

    // A token is about 150 characters; anything longer than this is not one and is not worth decrypting.
    private const int MaxTokenLength = 1024;

    private readonly IDataProtector _protector = provider.CreateProtector(AgentConstants.RunTokenPurpose);

    public static bool IsKnownRole(string? role) => role is Writer or Reviewer;

    /// <summary>The token for run <paramref name="runId"/> and <paramref name="role"/>, good for <paramref name="lifetime"/> from now. Safe in a header.</summary>
    public string Create(int runId, string role, TimeSpan lifetime)
    {
        if (runId < 1) throw new ArgumentOutOfRangeException(nameof(runId));
        if (!IsKnownRole(role)) throw new ArgumentException("Not a role a run token can have.", nameof(role));
        if (lifetime <= TimeSpan.Zero || lifetime > MaxLifetime) throw new ArgumentOutOfRangeException(nameof(lifetime));

        var expires = time.GetUtcNow().Add(lifetime).ToUnixTimeSeconds();
        return _protector.Protect(string.Create(CultureInfo.InvariantCulture, $"{Version}|{runId}|{role}|{expires}"));
    }

    /// <summary>The claims, or null when the text is no token of this site, was changed, has run out, or names a role nobody has.</summary>
    public RunTokenClaims? Validate(string? token)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length > MaxTokenLength) return null;

        string plain;
        try
        {
            plain = _protector.Unprotect(token);
        }
        catch (Exception exception) when (exception is CryptographicException or FormatException)
        {
            return null;
        }

        var parts = plain.Split('|');
        if (parts.Length != 4 || parts[0] != Version) return null;
        if (!int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var runId) || runId < 1) return null;
        if (!IsKnownRole(parts[2])) return null;
        if (!long.TryParse(parts[3], NumberStyles.None, CultureInfo.InvariantCulture, out var expires)) return null;
        if (time.GetUtcNow().ToUnixTimeSeconds() >= expires) return null;

        return new RunTokenClaims(runId, parts[2]);
    }

    /// <summary>Whether two run ids are the same, taking the same time whatever they hold, so a guess cannot be refined by timing the answer.</summary>
    public static bool SameRun(int a, int b) =>
        CryptographicOperations.FixedTimeEquals(BitConverter.GetBytes(a), BitConverter.GetBytes(b));
}
