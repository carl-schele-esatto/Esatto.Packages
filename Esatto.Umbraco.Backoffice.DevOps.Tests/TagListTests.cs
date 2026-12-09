using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class TagListTests
{
    [Fact]
    public void Round_trips_a_list()
    {
        var tags = new[] { "bug", "Åtgärd", "with \"quotes\"" };

        Assert.Equal(tags, TagList.Parse(TagList.Format(tags)));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("not json")]
    [InlineData("{\"a\":1}")]
    [InlineData("\"just a string\"")]
    public void Invalid_json_reads_as_no_tags(string? json)
    {
        Assert.Empty(TagList.Parse(json));
    }

    [Fact]
    public void Items_that_are_not_strings_are_skipped()
    {
        Assert.Equal(["a", "b"], TagList.Parse("""["a", 1, null, "b", {"x":1}]"""));
    }

    [Fact]
    public void An_empty_list_formats_as_an_empty_json_array()
    {
        Assert.Equal("[]", TagList.Format([]));
    }
}
