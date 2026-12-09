using AngleSharp.Html.Parser;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class HtmlRichTextSanitizerTests
{
    private readonly HtmlRichTextSanitizer _sanitizer = new();

    [Fact]
    public void Sanitizer_removes_script_elements()
    {
        var result = _sanitizer.Sanitize("<p>safe</p><script>alert(1)</script><SCRIPT src=\"https://evil.example/x.js\"></SCRIPT>");

        Assert.DoesNotContain("<script", result, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("evil.example", result);
        Assert.StartsWith("<p>safe</p>", result);
    }


    [Theory]
    [InlineData("<p>safe</p><script>alert(1)</script>", "<p>safe</p>")]
    [InlineData("<script>alert(1)</script>text", "text")]
    [InlineData("<style>p{color:red}</style>text", "text")]
    [InlineData("<svg><script>alert(1)</script></svg>after", "after")]
    [InlineData("<p>a<noscript>fallback</noscript>b</p>", "<p>ab</p>")]
    public void Sanitizer_drops_the_code_inside_script_and_style_instead_of_showing_it_as_text(string html, string expected)
    {
        Assert.Equal(expected, _sanitizer.Sanitize(html));
    }

    [Fact]
    public void Sanitizer_removes_event_handler_attributes()
    {
        Assert.Equal("<p>hi</p>", _sanitizer.Sanitize("<p onclick=\"x()\">hi</p>"));
        Assert.DoesNotContain("onerror", _sanitizer.Sanitize("<p><b onmouseover=\"x()\" onerror=\"y()\">hi</b></p>"));
    }

    [Theory]
    [InlineData("<a href=\"javascript:alert(1)\">x</a>")]
    [InlineData("<a href=\"JaVaScRiPt:alert(1)\">x</a>")]
    [InlineData("<a href=\"  javascript:alert(1)\">x</a>")]
    [InlineData("<a href=\"java\tscript:alert(1)\">x</a>")]
    [InlineData("<a href=\"jav&#x61;script:alert(1)\">x</a>")]
    [InlineData("<a href=\"vbscript:msgbox(1)\">x</a>")]
    [InlineData("<a href=\"data:text/html,<script>alert(1)</script>\">x</a>")]
    [InlineData("<a href=\"data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==\">x</a>")]
    public void Sanitizer_removes_javascript_and_data_links(string html)
    {
        var result = _sanitizer.Sanitize(html);

        Assert.DoesNotContain("href", result);
        Assert.DoesNotContain("javascript", result, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("data:", result);
        Assert.Contains(">x</a>", result);
    }

    [Fact]
    public void Sanitizer_removes_iframes_images_and_style()
    {
        var result = _sanitizer.Sanitize(
            "<p>a</p><iframe src=\"https://evil.example\"></iframe><img src=\"x\" onerror=\"alert(1)\"><style>p{color:red}</style><p style=\"color:red\">b</p>");

        Assert.DoesNotContain("<iframe", result);
        Assert.DoesNotContain("<img", result);
        Assert.DoesNotContain("<style", result);
        Assert.DoesNotContain("style=", result);
        Assert.DoesNotContain("onerror", result);
        Assert.DoesNotContain("evil.example", result);
        Assert.Contains("<p>a</p>", result);
        Assert.Contains("<p>b</p>", result);
    }

    [Fact]
    public void Sanitizer_removes_every_attribute_but_href()
    {
        var result = _sanitizer.Sanitize("<a href=\"https://example.com/a\" target=\"_blank\" class=\"x\" id=\"y\" style=\"z\" data-x=\"1\">x</a>");

        Assert.Equal("<a href=\"https://example.com/a\" rel=\"noopener noreferrer\">x</a>", result);
    }

    [Fact]
    public void Sanitizer_keeps_the_allowed_formatting()
    {
        const string html =
            "<h1>one</h1><h2>two</h2><h3>three</h3><h4>four</h4>" +
            "<p><strong>strong</strong> <b>b</b> <em>em</em> <i>i</i> <s>s</s> <code>code</code><br>after break</p>" +
            "<ul><li>bullet</li></ul><ol><li>number</li></ol>" +
            "<blockquote><p>quote</p></blockquote><pre><code>preformatted</code></pre>" +
            "<p><a href=\"https://example.com/page?a=1&amp;b=2\" rel=\"noopener noreferrer\">link</a> " +
            "<a href=\"http://example.com\" rel=\"noopener noreferrer\">http</a> " +
            "<a href=\"mailto:someone@example.com\" rel=\"noopener noreferrer\">mail</a></p>";

        Assert.Equal(html, _sanitizer.Sanitize(html));
    }

    [Fact]
    public void Sanitizer_adds_rel_noopener_to_links()
    {
        Assert.Equal(
            "<a href=\"https://example.com\" rel=\"noopener noreferrer\">x</a>",
            _sanitizer.Sanitize("<a href=\"https://example.com\">x</a>"));
        Assert.Equal(
            "<a href=\"https://example.com\" rel=\"noopener noreferrer\">x</a>",
            _sanitizer.Sanitize("<a href=\"https://example.com\" rel=\"opener\">x</a>"));
    }

    [Fact]
    public void Sanitizer_keeps_the_text_of_a_removed_wrapper()
    {
        var result = _sanitizer.Sanitize("<div>hello <span>there</span> <u>friend</u></div>");

        Assert.Equal("hello there friend", result);
    }

    [Fact]
    public void Sanitizer_survives_unclosed_and_nested_garbage()
    {
        var garbage = new[]
        {
            "<p><b>unclosed <i>nested</p></b>",
            "<<>>><a href=\">",
            "<p <b>>x</p>",
            "<a href=\"https://example.com\"><a href=\"https://example.org\">nested links",
            "</p></div></ul><li>stray closers",
            "<![CDATA[x]]><!-- comment --><?php echo 1; ?>text",
            "<svg><script>alert(1)</script></svg><math><mi xlink:href=\"javascript:alert(1)\">x</mi></math>",
            "&lt;script&gt;alert(1)&lt;/script&gt;",
        };

        foreach (var html in garbage)
        {
            var result = _sanitizer.Sanitize(html);

            Assert.DoesNotContain("<script", result, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("<svg", result, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("<math", result, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("javascript:", result, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public void Sanitizer_survives_very_deep_nesting()
    {
        var html = string.Concat(Enumerable.Repeat("<blockquote>", 20_000)) + "deep" + string.Concat(Enumerable.Repeat("</blockquote>", 20_000));

        Assert.Contains("deep", _sanitizer.Sanitize(html));
    }

    [Fact]
    public void Sanitizer_turns_null_and_empty_into_empty_string()
    {
        Assert.Equal("", _sanitizer.Sanitize(null));
        Assert.Equal("", _sanitizer.Sanitize(""));
        Assert.Equal("", _sanitizer.Sanitize("   \n\t"));
    }

    [Fact]
    public void Sanitizer_is_idempotent()
    {
        var inputs = new[]
        {
            "<p>a <a href=\"https://example.com\">b</a> <script>x</script> <div onclick=\"x\">c</div></p>",
            "<p><b>unclosed <i>nested</p></b>",
            "4 < 5 & 6 > 3 <3",
            "<ul><li>one<li>two</ul>",
        };

        foreach (var html in inputs)
        {
            var once = _sanitizer.Sanitize(html);
            Assert.Equal(once, _sanitizer.Sanitize(once));
        }
    }

    [Fact]
    public void Sanitizer_can_be_shared_between_threads()
    {
        var html = "<p onclick=\"x()\">hi <a href=\"https://example.com\">link</a><script>alert(1)</script></p>";
        var expected = _sanitizer.Sanitize(html);

        var results = Enumerable.Range(0, 200).AsParallel().Select(_ => _sanitizer.Sanitize(html)).ToList();

        Assert.All(results, result => Assert.Equal(expected, result));
    }

    // ---- Pictures: only an image that is inside the ticket itself (a data: URI of a picture), nothing fetched from anywhere ----

    private const string Png = "data:image/png;base64,iVBORw0KGgo=";

    [Theory]
    [InlineData("image/png")]
    [InlineData("image/jpeg")]
    [InlineData("image/gif")]
    [InlineData("image/webp")]
    public void Sanitizer_keeps_a_picture_stored_in_the_text_with_its_alt_text(string type)
    {
        var src = $"data:{type};base64,iVBORw0KGgo=";

        var result = _sanitizer.Sanitize($"<p>before</p><img src=\"{src}\" alt=\"a screenshot\"><p>after</p>");

        Assert.Equal($"<p>before</p><img src=\"{src}\" alt=\"a screenshot\"><p>after</p>", result);
    }

    [Theory]
    [InlineData("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")] // a picture that can carry script when opened on its own
    [InlineData("data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==")]
    [InlineData("data:image/png,not-base64-at-all")]
    [InlineData("data:image/png;base64,AAAA AAAA")]
    [InlineData("data:image/png;base64,AAAA\"onerror=\"alert(1)")]
    [InlineData("data:image/png;base64,")]
    [InlineData("https://tracker.example/pixel.png")]
    [InlineData("http://tracker.example/pixel.png")]
    [InlineData("//tracker.example/pixel.png")]
    [InlineData("/media/abc/pixel.png")]
    [InlineData("javascript:alert(1)")]
    [InlineData("vbscript:msgbox(1)")]
    [InlineData("x")]
    [InlineData("")]
    public void Sanitizer_removes_a_picture_that_is_not_a_data_uri_of_a_png_jpeg_gif_or_webp(string src)
    {
        var result = _sanitizer.Sanitize($"<p>keep me</p><img src='{src.Replace("'", "&#39;")}' alt=\"x\">");

        Assert.Equal("<p>keep me</p>", result);
    }

    [Fact]
    public void Sanitizer_removes_a_picture_without_a_source()
    {
        Assert.Equal("<p>a</p>", _sanitizer.Sanitize("<p>a</p><img alt=\"nothing\">"));
    }

    [Fact]
    public void Sanitizer_accepts_the_data_uri_in_any_letter_case()
    {
        var result = _sanitizer.Sanitize("<img src=\"DATA:IMAGE/PNG;BASE64,iVBORw0KGgo=\">");

        Assert.StartsWith("<img src=\"", result);
    }

    [Fact]
    public void Sanitizer_keeps_only_src_and_alt_on_a_picture()
    {
        var result = _sanitizer.Sanitize(
            $"<img src=\"{Png}\" onerror=\"alert(1)\" onload=\"alert(2)\" style=\"width:9999px\" class=\"c\" width=\"9999\" srcset=\"https://evil.example/x.png 2x\" data-udi=\"u\" title=\"t\" alt=\"ok\">");

        Assert.Equal($"<img src=\"{Png}\" alt=\"ok\">", result);
    }

    [Fact]
    public void Sanitizer_alt_text_cannot_leave_its_attribute()
    {
        var result = _sanitizer.Sanitize($"<img src=\"{Png}\" alt=\"&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;\">");

        var document = new HtmlParser().ParseDocument(result);
        Assert.Empty(document.QuerySelectorAll("script"));
        Assert.Equal("\"><script>alert(1)</script>", Assert.Single(document.QuerySelectorAll("img")).GetAttribute("alt"));
    }

    [Fact]
    public void Sanitizer_removes_a_picture_over_the_size_limit_and_keeps_one_exactly_at_it()
    {
        const string prefix = "data:image/png;base64,";
        var atLimit = prefix + new string('A', DevOpsConstants.MaxImageDataLength - prefix.Length);
        var overLimit = atLimit + "A";

        Assert.Contains("<img", _sanitizer.Sanitize($"<img src=\"{atLimit}\">"));
        Assert.Equal(string.Empty, _sanitizer.Sanitize($"<img src=\"{overLimit}\">"));
    }

    [Fact]
    public void Sanitizer_keeps_the_first_five_pictures_of_a_field_and_drops_the_rest()
    {
        var html = string.Concat(Enumerable.Range(1, 7).Select(n => $"<p>{n}</p><img src=\"data:image/png;base64,{new string((char)('A' + n), 4)}\">"));

        var result = _sanitizer.Sanitize(html);

        Assert.Equal(5, result.Split("<img").Length - 1);
        Assert.Contains("BBBB", result);
        Assert.Contains("FFFF", result);
        Assert.DoesNotContain("GGGG", result);
        Assert.DoesNotContain("HHHH", result);
        Assert.Contains("<p>7</p>", result); // only the picture goes, not the text around it
    }

    [Theory]
    [InlineData("<a href=\"data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==\">click</a>")]
    [InlineData("<a href=\"data:image/png;base64,iVBORw0KGgo=\">click</a>")]
    [InlineData("<a href=\" DATA:text/html,<b>x</b>\">click</a>")]
    [InlineData("<a href=\"da&#9;ta:text/html,x\">click</a>")]
    [InlineData("<a href=\"java&#10;script:alert(1)\">click</a>")]
    [InlineData("<a href=\"javascript:alert(1)\">click</a>")]
    public void Sanitizer_never_lets_a_link_point_at_a_data_or_script_address(string html)
    {
        var result = _sanitizer.Sanitize(html);

        Assert.Equal("<a rel=\"noopener noreferrer\">click</a>", result);
    }

    [Fact]
    public void Sanitizer_still_keeps_ordinary_links_next_to_pictures()
    {
        var result = _sanitizer.Sanitize($"<a href=\"https://example.com/a\">web</a> <a href=\"mailto:a@b.se\">mail</a> <a href=\"/page\">rel</a><img src=\"{Png}\">");

        Assert.Contains("href=\"https://example.com/a\"", result);
        Assert.Contains("href=\"mailto:a@b.se\"", result);
        Assert.Contains("href=\"/page\"", result);
        Assert.Contains("<img", result);
    }

    [Fact]
    public void Sanitizer_removes_src_from_anything_that_is_not_a_picture()
    {
        var result = _sanitizer.Sanitize($"<a href=\"https://example.com\" src=\"{Png}\">x</a><p src=\"{Png}\">y</p>");

        Assert.DoesNotContain("src=", result);
        Assert.DoesNotContain("data:", result);
    }

    [Theory]
    [InlineData("<b href=\"data:text/html,<script>alert(1)</script>\">c</b>")]
    [InlineData("<p href=\"https://evil.example\">d</p>")]
    [InlineData("<li href=\"/x\">e</li>")]
    public void Sanitizer_keeps_href_on_links_only(string html)
    {
        var clean = new HtmlRichTextSanitizer().Sanitize(html);

        Assert.DoesNotContain("href", clean);
    }

    [Fact]
    public void Sanitizer_accepts_only_ascii_in_the_data_of_a_picture()
    {
        // With case-insensitive matching the Kelvin sign (U+212A) would pass for the letter k, and a character that is not base64 would be stored.
        var clean = new HtmlRichTextSanitizer().Sanitize("<img src=\"data:image/png;base64,AA\u212aA\"><p>t</p>");

        Assert.DoesNotContain("<img", clean);
        Assert.Contains("t", clean);
    }
}
