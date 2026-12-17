using Xunit;

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink.Tests;

// The payload format shared by PreviewLinkController (mint) and PreviewLinkMiddleware (verify). Runs for both
// builds of the package: the Umbraco 17/18 build still mints and reads the older two forms byte for byte.
public class ShareTokenTests
{
    private static readonly Guid Content = Guid.Parse("11111111-2222-3333-4444-555555555555");
    private static readonly Guid Editor = Guid.Parse("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");

    [Fact]
    public void Content_key_only_is_the_pre_1_0_4_form()
    {
        var token = new ShareToken(Content, null, null);

        Assert.Equal("11111111222233334444555555555555", token.Format());
        Assert.Equal(token, ShareToken.Parse(token.Format()));
    }

    [Fact]
    public void Content_key_and_path_is_the_1_0_4_form()
    {
        var token = new ShareToken(Content, "/about", null);

        Assert.Equal("11111111222233334444555555555555|/about", token.Format());
        Assert.Equal(token, ShareToken.Parse(token.Format()));
    }

    [Fact]
    public void Content_editor_and_path_is_the_umbraco_19_form()
    {
        var token = new ShareToken(Content, "/about", Editor);

        Assert.Equal("11111111222233334444555555555555|aaaaaaaabbbbccccddddeeeeeeeeeeee|/about", token.Format());
        Assert.Equal(token, ShareToken.Parse(token.Format()));
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/a|b")]
    [InlineData("/a|aaaaaaaabbbbccccddddeeeeeeeeeeee|c")]
    [InlineData("/ä/ö")]
    public void A_path_comes_back_exactly_even_when_it_looks_like_the_other_parts(string path)
    {
        // The path is free text and comes last, so a '|' or a key-shaped segment in it cannot be misread.
        var withEditor = new ShareToken(Content, path, Editor);
        var withoutEditor = new ShareToken(Content, path, null);

        Assert.Equal(withEditor, ShareToken.Parse(withEditor.Format()));
        Assert.Equal(withoutEditor, ShareToken.Parse(withoutEditor.Format()));
    }

    [Theory]
    [InlineData("not-a-guid")]
    [InlineData("not-a-guid|/about")]
    [InlineData("")]
    public void A_payload_that_does_not_start_with_a_content_key_is_a_format_error(string payload)
        => Assert.Throws<FormatException>(() => ShareToken.Parse(payload));
}
