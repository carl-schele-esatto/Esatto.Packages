using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class RichTextSizeTests
{
    private static string Picture(int dataChars, string marker = "base64,") =>
        $"<img src=\"data:image/png;{marker}{new string('A', dataChars)}\">";

    [Fact]
    public void MarkupLength_leaves_out_the_data_of_a_picture()
    {
        var html = "<p>hi</p>" + Picture(2_800_000);

        var shape = RichTextSize.Measure(html);

        Assert.Equal(html.Length - 2_800_000, shape.MarkupLength);
    }

    [Fact]
    public void MarkupLength_finds_the_marker_in_any_letter_case_and_in_every_picture()
    {
        var html = Picture(1_000, "BASE64,") + "<p>x</p>" + Picture(2_000);

        Assert.Equal(html.Length - 3_000, RichTextSize.Measure(html).MarkupLength);
    }

    [Fact]
    public void MarkupLength_counts_a_long_run_that_does_not_follow_the_marker()
    {
        var html = "<p>" + new string('A', 600_000) + "</p>";

        Assert.Equal(html.Length, RichTextSize.Measure(html).MarkupLength);
    }

    [Fact]
    public void MarkupLength_counts_what_follows_the_data_of_a_picture()
    {
        // The run ends at the first character that is not base64, so markup cannot hide behind it.
        var html = "<img src=\"data:image/png;base64,AAAA\" " + new string('x', 5_000) + ">";

        Assert.Equal(html.Length - 4, RichTextSize.Measure(html).MarkupLength);
    }

    [Fact]
    public void Measure_counts_tags_and_the_elements_that_make_a_parser_work_hard()
    {
        var shape = RichTextSize.Measure("<p><a href=x>t</a></p><A HREF=y><nobr>z");

        Assert.Equal(6, shape.Tags);  // <p> <a> </a> </p> <A> <nobr>
        Assert.Equal(3, shape.Links); // <a, <A and <nobr: a start tag that makes the parser look back through everything open
    }

    [Fact]
    public void Measure_of_nothing_is_zero()
    {
        Assert.Equal(new RichTextShape(0, 0, 0), RichTextSize.Measure(""));
        Assert.Equal(new RichTextShape(0, 0, 0), RichTextSize.Measure(null));
    }
}
