using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The name of a card's activity follows Esatto.Maintenance's rules, which come from what Tic-Tac refuses (a 400 for most punctuation).</summary>
public class TicTacNamesTests
{
    [Theory]
    [InlineData(12, "Fix the login", "12 - Fix the login")]
    [InlineData(12, "Webinar: \"Anmäl dig\"", "12 - Webinar Anmäl dig")]
    [InlineData(7, "Café – bar (new)", "7 - Café - bar (new)")]
    [InlineData(7, "a  b   c", "7 - a b c")]
    [InlineData(5, "", "5")]
    [InlineData(5, "   ", "5")]
    [InlineData(5, "!!!", "5")]
    public void An_activity_is_named_after_the_card_with_only_the_characters_Tic_Tac_takes(int id, string title, string expected) =>
        Assert.Equal(expected, TicTacNames.ActivityName(id, title));

    [Theory]
    [InlineData(12345, "12345 - This is a test", true)]
    [InlineData(12345, "12345 - Another title", true)]
    [InlineData(12345, "12345", true)]
    [InlineData(12345, "12345 -no space", true)]
    [InlineData(12345, "12345- no space before", true)]
    [InlineData(12345, "12345-no spaces", false)]
    [InlineData(1, "1-800 Support", false)]
    [InlineData(12345, "  12345 - padded", true)]
    [InlineData(12345, "123456 - a longer number", false)]
    [InlineData(12345, "1234 - a shorter number", false)]
    [InlineData(12345, "212345 - the number inside another", false)]
    [InlineData(12345, "12345abc", false)]
    [InlineData(12345, "Ticket 12345 - not at the start", false)]
    [InlineData(12345, "", false)]
    [InlineData(12345, null, false)]
    public void An_activity_belongs_to_the_card_when_its_name_starts_with_the_card_number(int id, string? name, bool expected) =>
        Assert.Equal(expected, TicTacNames.IsActivityOf(id, name));

    [Fact]
    public void A_missing_title_gives_just_the_number() =>
        Assert.Equal("9", TicTacNames.ActivityName(9, null));

    [Fact]
    public void A_long_title_is_cut_to_39_characters()
    {
        var name = TicTacNames.ActivityName(1, new string('x', 100));

        Assert.Equal(TicTacConstants.MaxActivityNameLength, name.Length);
        Assert.StartsWith("1 - xxx", name);
    }

    [Fact]
    public void A_cut_never_leaves_a_space_at_the_end()
    {
        // "1 - " is 4 characters; 34 letters bring it to 38, so the 39th character is the space.
        var name = TicTacNames.ActivityName(1, new string('a', 34) + " bbbbb");

        Assert.Equal(38, name.Length);
        Assert.False(name.EndsWith(' '));
    }
}
