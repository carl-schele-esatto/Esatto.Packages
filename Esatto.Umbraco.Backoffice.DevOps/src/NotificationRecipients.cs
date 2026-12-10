using System.Net.Mail;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The addresses an event sends to: what is typed in, what is accepted, and the stored form (one per line).</summary>
public static class NotificationRecipients
{
    private static readonly char[] Separators = ['\r', '\n', ',', ';'];

    /// <summary>What was typed into the box, split on line breaks, commas and semicolons, trimmed, without the empty parts.</summary>
    public static IReadOnlyList<string> Split(string? text) =>
        string.IsNullOrWhiteSpace(text) ? [] : text.Split(Separators, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    /// <summary>
    /// The addresses to keep: each one a single plain address (no name, no quotes, no spaces, no line breaks, at most 254 characters), a repeat
    /// (in any case) left out, at most ten. Anything else is refused, naming the address.
    /// </summary>
    public static IReadOnlyList<string> Clean(IEnumerable<string>? addresses)
    {
        var kept = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var typed in addresses ?? [])
        {
            var address = typed?.Trim() ?? string.Empty;
            if (address.Length == 0) continue;

            if (!IsValid(address))
                throw new DevOpsException(DevOpsError.InvalidRecipient, $"\"{Shown(address)}\" is not a valid email address.");
            if (seen.Add(address)) kept.Add(address);
        }

        if (kept.Count > NotificationConstants.MaxRecipients)
            throw new DevOpsException(DevOpsError.TooManyRecipients, $"An event can send to at most {NotificationConstants.MaxRecipients} addresses.");
        return kept;
    }

    /// <summary>Whether the text is one plain email address that the mail standard allows (also used for the test email).</summary>
    public static bool IsValid(string address)
    {
        if (address.Length == 0 || address.Length > NotificationConstants.AddressMaxLength) return false;
        if (address.Any(c => char.IsWhiteSpace(c) || char.IsControl(c) || c is ',' or ';' or '<' or '>' or '"')) return false;
        return MailAddress.TryCreate(address, out var parsed) && parsed.Address == address;
    }

    /// <summary>The stored form: one address per line.</summary>
    public static string Format(IEnumerable<string> addresses) => string.Join('\n', addresses);

    public static IReadOnlyList<string> FromStored(string? stored) =>
        string.IsNullOrEmpty(stored) ? [] : stored.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    // What was typed, made safe to show back in a sentence: no line breaks or other control characters, and cut short.
    private static string Shown(string address)
    {
        var line = new string(address.Select(c => char.IsControl(c) ? ' ' : c).ToArray());
        return line.Length <= 60 ? line : line[..60] + "…";
    }
}
