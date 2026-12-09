using System.Globalization;
using System.Text;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The name of the activity made for a card. Follows Esatto.Maintenance (<c>TimeTexts</c>), so the two sites name a card's activity alike:
/// <c>{card number} - {title}</c>.
/// </summary>
public static class TicTacNames
{
    /// <summary>
    /// <c>{ticketId} - {title}</c>, cut to <see cref="TicTacConstants.MaxActivityNameLength"/> characters (a cut never leaves a space at the end);
    /// just the number when the title is empty. Tic-Tac takes only letters, digits, spaces, hyphens and parentheses in an activity name (it
    /// answers 400 to <c>Webinar: "Anmäl dig"</c>), so any other character of the title becomes a space, a dash a hyphen, and spaces run together.
    /// </summary>
    public static string ActivityName(int ticketId, string? title)
    {
        var number = ticketId.ToString(CultureInfo.InvariantCulture);
        var name = ActivityTitle(title ?? string.Empty);
        var text = name.Length == 0 ? number : $"{number} - {name}";
        return text.Length <= TicTacConstants.MaxActivityNameLength ? text : text[..TicTacConstants.MaxActivityNameLength].TrimEnd();
    }

    /// <summary>
    /// True when the activity's name starts with the card's number, as <c>12345 - This is a test</c> does: what follows the dash does not
    /// matter (a card may be renamed, or its activity made by hand or by Esatto.Maintenance), but a longer or shorter number is another card
    /// (<c>123456</c> is not <c>12345</c>), a number inside a longer word or range (<c>1-800 Support</c>) is not the card, and neither is a
    /// name that has the number elsewhere than at the start.
    /// </summary>
    public static bool IsActivityOf(int ticketId, string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return false;

        var number = ticketId.ToString(CultureInfo.InvariantCulture);
        var text = name.TrimStart();
        if (!text.StartsWith(number, StringComparison.Ordinal)) return false;

        var rest = text[number.Length..];
        if (rest.Length == 0) return true;                                   // "12345": a card without a title
        if (rest[0] == '-') return rest.Length == 1 || char.IsWhiteSpace(rest[1]); // "12345- x", but not "1-800 Support" for card 1
        if (!char.IsWhiteSpace(rest[0])) return false;                      // "12345abc"

        rest = rest.TrimStart();
        return rest.Length == 0 || rest[0] == '-';                           // "12345 - x", "12345 -x"
    }

    private static string ActivityTitle(string title)
    {
        var text = new StringBuilder(title.Length);
        foreach (var c in title)
        {
            var kept = char.IsLetterOrDigit(c) || c is '(' or ')' ? c : c is '-' or '–' or '—' ? '-' : ' ';
            if (kept != ' ' || (text.Length > 0 && text[^1] != ' ')) text.Append(kept);
        }

        return text.ToString().Trim();
    }
}
