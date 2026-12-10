using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class NotificationRecipientsTests
{
    private static DevOpsError ErrorOf(Func<object?> action) => Assert.Throws<DevOpsException>(action).Error;

    // ---- Split: what was typed into the box ----

    [Fact]
    public void Typed_text_is_split_on_line_breaks_commas_and_semicolons_and_trimmed()
    {
        var parts = NotificationRecipients.Split(" a@example.com,b@example.com ;c@example.com\r\nd@example.com\ne@example.com\r\n\r\n");

        Assert.Equal(["a@example.com", "b@example.com", "c@example.com", "d@example.com", "e@example.com"], parts);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  \n , ; ")]
    public void Nothing_typed_is_no_addresses(string? text) => Assert.Empty(NotificationRecipients.Split(text));

    // ---- Clean: what is kept ----

    [Fact]
    public void Clean_keeps_valid_addresses_in_order_and_drops_repeats_whatever_their_case()
    {
        var clean = NotificationRecipients.Clean(["Anna@Example.com", "per@example.com", "anna@example.COM", " per@example.com "]);

        Assert.Equal(["Anna@Example.com", "per@example.com"], clean);
    }

    [Fact]
    public void Clean_of_nothing_is_nothing()
    {
        Assert.Empty(NotificationRecipients.Clean(null));
        Assert.Empty(NotificationRecipients.Clean([]));
    }

    [Theory]
    [InlineData("not an address")]
    [InlineData("anna")]
    [InlineData("anna@")]
    [InlineData("@example.com")]
    [InlineData("Anna <anna@example.com>")]
    [InlineData("anna@example.com>")]
    [InlineData("\"anna\"@example.com")]
    [InlineData("anna@exa mple.com")]
    [InlineData("anna@example.com\r\nBcc: boss@example.com")]
    [InlineData("anna@example.com\nBcc: boss@example.com")]
    [InlineData("a@b.com,c@d.com")]
    public void Clean_refuses_what_is_not_one_plain_address(string bad)
    {
        Assert.Equal(DevOpsError.InvalidRecipient, ErrorOf(() => NotificationRecipients.Clean([bad])));
    }

    [Fact]
    public void An_address_over_254_characters_is_refused()
    {
        var tooLong = new string('a', 250) + "@x.se"; // 255

        Assert.Equal(DevOpsError.InvalidRecipient, ErrorOf(() => NotificationRecipients.Clean([tooLong])));
        Assert.Single(NotificationRecipients.Clean([new string('a', 249) + "@x.se"])); // 254
    }

    [Fact]
    public void The_refusal_names_the_address_without_line_breaks_and_cut_short()
    {
        var exception = Assert.Throws<DevOpsException>(() => NotificationRecipients.Clean(["bad\r\naddress" + new string('x', 200)]));

        Assert.DoesNotContain('\r', exception.Message);
        Assert.DoesNotContain('\n', exception.Message);
        Assert.Contains("bad", exception.Message);
        Assert.True(exception.Message.Length < 200);
    }

    [Fact]
    public void Ten_addresses_are_the_most()
    {
        var ten = Enumerable.Range(1, NotificationConstants.MaxRecipients).Select(i => $"u{i}@example.com").ToList();

        Assert.Equal(ten, NotificationRecipients.Clean(ten));
        Assert.Equal(DevOpsError.TooManyRecipients, ErrorOf(() => NotificationRecipients.Clean([.. ten, "u11@example.com"])));
    }

    [Fact]
    public void Repeats_do_not_count_towards_the_ten()
    {
        var addresses = Enumerable.Range(1, NotificationConstants.MaxRecipients).Select(i => $"u{i}@example.com").ToList();

        Assert.Equal(10, NotificationRecipients.Clean([.. addresses, "U1@EXAMPLE.com"]).Count);
    }

    // ---- stored form ----

    [Fact]
    public void The_stored_form_is_one_address_per_line_and_reads_back()
    {
        var list = new[] { "a@example.com", "b@example.com" };

        Assert.Equal("a@example.com\nb@example.com", NotificationRecipients.Format(list));
        Assert.Equal(list, NotificationRecipients.FromStored("a@example.com\nb@example.com"));
        Assert.Empty(NotificationRecipients.FromStored(""));
        Assert.Equal("", NotificationRecipients.Format([]));
    }

    [Fact]
    public void A_full_list_of_long_addresses_fits_the_stored_column()
    {
        var full = Enumerable.Range(0, NotificationConstants.MaxRecipients).Select(i => new string((char)('a' + i), 249) + "@x.se").ToList();

        var stored = NotificationRecipients.Format(NotificationRecipients.Clean(full));

        Assert.True(stored.Length <= NotificationConstants.RecipientsStorageMaxLength);
    }
}
