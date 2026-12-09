using System.Text.Encodings.Web;
using System.Text.Json;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>Tags are stored as a JSON array of strings in one column.</summary>
public static class TagList
{
    // Relaxed escaping keeps "Åtgärd" as 6 characters instead of 36, which matters for the 1000-character column.
    private static readonly JsonSerializerOptions Options = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    /// <summary>Reads the stored value. Null, empty or invalid JSON, or anything but an array, reads as no tags; items that are not strings are skipped.</summary>
    public static IReadOnlyList<string> Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];

        try
        {
            using var document = JsonDocument.Parse(json);
            if (document.RootElement.ValueKind != JsonValueKind.Array) return [];

            return document.RootElement.EnumerateArray()
                .Where(item => item.ValueKind == JsonValueKind.String)
                .Select(item => item.GetString()!)
                .ToList();
        }
        catch (JsonException)
        {
            return [];
        }
    }

    /// <summary>The value to store: always a JSON array, <c>[]</c> for no tags.</summary>
    public static string Format(IReadOnlyList<string> tags) => JsonSerializer.Serialize(tags, Options);
}
