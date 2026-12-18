using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class MailSettingsServiceTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 16, 10, 0, 0, TimeSpan.Zero);

    private readonly InMemoryMailSettingsStore _store = new();
    private readonly MailPasswordVault _vault = new(new EphemeralDataProtectionProvider());
    private readonly MailSettingsService _service;

    public MailSettingsServiceTests() => _service = new MailSettingsService(_store, _vault, new FakeTimeProvider(Now));

    /// <summary>What one.com asks for: its server, port 587 with STARTTLS, the whole mailbox address as the user name.</summary>
    private static SaveMailSettingsRequest OneCom { get; } = new(
        Host: "send.one.com", Port: 587, Security: MailSecurity.StartTls, Username: "devops@example.com", Password: "pw-1",
        FromAddress: "devops@example.com", FromName: "Esatto DevOps");

    private static void AssertRefused(Action action)
    {
        var exception = Assert.Throws<DevOpsException>(action);
        Assert.Equal(DevOpsError.MailSettingsInvalid, exception.Error);
        Assert.False(string.IsNullOrWhiteSpace(exception.Message));
    }

    // ---- nothing saved ----

    [Fact]
    public void With_nothing_saved_the_form_gets_defaults_and_the_site_s_own_settings_are_in_use()
    {
        var view = _service.Get();

        Assert.Equal(new MailSettingsView(false, "", 587, MailSecurity.StartTls, "", false, "", ""), view);
        Assert.Null(_service.Current());
    }

    // ---- saving ----

    [Fact]
    public void Saving_gives_the_values_back_and_says_a_password_is_set_but_never_the_password()
    {
        var view = _service.Save(OneCom);

        Assert.Equal(new MailSettingsView(true, "send.one.com", 587, MailSecurity.StartTls, "devops@example.com", true, "devops@example.com", "Esatto DevOps"), view);
        Assert.Equal(view, _service.Get());
        Assert.DoesNotContain("pw-1", JsonSerializer.Serialize(view));
    }

    [Fact]
    public void Text_is_trimmed_but_the_password_is_kept_exactly_as_typed()
    {
        _service.Save(OneCom with { Host = "  send.one.com ", Username = " devops@example.com ", FromAddress = " devops@example.com ", FromName = "  Esatto DevOps ", Password = " pw 1 " });

        var current = _service.Current()!;
        Assert.Equal("send.one.com", current.Host);
        Assert.Equal("devops@example.com", current.Username);
        Assert.Equal("devops@example.com", current.FromAddress);
        Assert.Equal("Esatto DevOps", current.FromName);
        Assert.Equal(" pw 1 ", current.Password);
    }

    [Fact]
    public void The_password_is_encrypted_in_the_database_and_readable_for_sending()
    {
        _service.Save(OneCom);

        var stored = _store.Settings()!.Password;
        Assert.NotEqual("pw-1", stored);
        Assert.DoesNotContain("pw-1", stored);
        Assert.Equal("pw-1", _vault.Unprotect(stored));
        Assert.Equal("pw-1", _service.Current()!.Password);
    }

    [Fact]
    public void Saving_again_updates_the_one_row_and_stamps_the_time()
    {
        _service.Save(OneCom);
        var firstId = _store.Settings()!.Id;

        _service.Save(OneCom with { Host = "mail.example.com", Port = 465, Security = MailSecurity.SslOnConnect });

        var row = _store.Settings()!;
        Assert.Equal(firstId, row.Id);
        Assert.Equal(("mail.example.com", 465, MailSecurity.SslOnConnect), (row.Host, row.Port, row.Security));
        Assert.Equal(Now.UtcDateTime, row.UpdatedUtc);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public void A_blank_password_keeps_the_saved_one(string? blank)
    {
        _service.Save(OneCom);

        var view = _service.Save(OneCom with { Host = "mail.example.com", Password = blank });

        Assert.True(view.HasPassword);
        Assert.Equal("mail.example.com", _service.Current()!.Host);
        Assert.Equal("pw-1", _service.Current()!.Password);
    }

    [Fact]
    public void A_typed_password_replaces_the_saved_one()
    {
        _service.Save(OneCom);

        _service.Save(OneCom with { Password = "pw-2" });

        Assert.Equal("pw-2", _service.Current()!.Password);
    }

    [Fact]
    public void A_user_name_needs_a_password_when_none_is_saved()
    {
        AssertRefused(() => _service.Save(OneCom with { Password = null }));
        AssertRefused(() => _service.Save(OneCom with { Password = "" }));

        Assert.Equal(0, _store.Saves);
    }

    [Fact]
    public void Clearing_the_user_name_drops_the_saved_password_because_there_is_then_no_sign_in()
    {
        _service.Save(OneCom);

        var view = _service.Save(OneCom with { Username = "  ", Password = null });

        Assert.False(view.HasPassword);
        Assert.Equal("", view.Username);
        var current = _service.Current()!;
        Assert.Null(current.Username);
        Assert.Null(current.Password);
        Assert.Null(_store.Settings()!.Password);
    }

    [Fact]
    public void A_server_that_needs_no_sign_in_needs_no_user_name_or_password_and_a_typed_password_without_a_user_name_is_not_kept()
    {
        _service.Save(OneCom with { Host = "relay.internal", Port = 25, Security = MailSecurity.None, Username = null, Password = "ignored" });

        var current = _service.Current()!;
        Assert.Equal(("relay.internal", 25, MailSecurity.None), (current.Host, current.Port, current.Security));
        Assert.Null(current.Username);
        Assert.Null(current.Password);
        Assert.Null(_store.Settings()!.Password);
    }

    [Fact]
    public void A_saved_password_that_can_no_longer_be_read_has_to_be_typed_again()
    {
        // The key ring was replaced: the row is still there, the password in it is not readable.
        _store.Save(new MailSettingsEntity
        {
            Host = "send.one.com", Port = 587, Security = MailSecurity.StartTls, Username = "devops@example.com",
            Password = new MailPasswordVault(new EphemeralDataProtectionProvider()).Protect("old"), FromAddress = "devops@example.com",
        });
        var saves = _store.Saves;

        var view = _service.Get();
        Assert.True(view.Saved);
        Assert.False(view.HasPassword);

        var current = _service.Current()!;
        Assert.Equal(("send.one.com", "devops@example.com"), (current.Host, current.Username));
        Assert.Null(current.Password);

        AssertRefused(() => _service.Save(OneCom with { Password = null }));
        Assert.Equal(saves, _store.Saves);

        Assert.True(_service.Save(OneCom with { Password = "new" }).HasPassword);
        Assert.Equal("new", _service.Current()!.Password);
    }

    // ---- refusals ----

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("smtp://send.one.com")]
    [InlineData("https://send.one.com/")]
    [InlineData("send.one.com/mail")]
    [InlineData("send one.com")]
    [InlineData("send.one.com:587")]
    [InlineData("user@send.one.com")]
    [InlineData("send.one.com\r\nBcc: x@example.com")]
    [InlineData("send.one.com​")] // a zero-width space, as pasted from a web page: not trimmed, and a DNS lookup of it fails with no hint why
    [InlineData("send.‍one.com")]
    [InlineData("⁠send.one.com")]
    [InlineData("send.one.com­")]
    public void A_host_that_is_not_just_a_server_name_is_refused(string? host)
    {
        AssertRefused(() => _service.Save(OneCom with { Host = host }));

        Assert.Equal(0, _store.Saves);
    }

    [Theory]
    [InlineData("send.one.com")]
    [InlineData("smtp.example.co.uk")]
    [InlineData("localhost")]
    [InlineData("127.0.0.1")]
    [InlineData("[::1]")]
    [InlineData("mail-01.internal")]
    public void A_server_name_or_address_is_accepted(string host)
    {
        Assert.Equal(host, _service.Save(OneCom with { Host = host }).Host);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(65536)]
    public void A_port_outside_1_to_65535_is_refused(int port)
    {
        AssertRefused(() => _service.Save(OneCom with { Port = port }));
    }

    [Theory]
    [InlineData(1)]
    [InlineData(465)]
    [InlineData(65535)]
    public void A_port_inside_1_to_65535_is_accepted(int port)
    {
        Assert.Equal(port, _service.Save(OneCom with { Port = port }).Port);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("tls")]
    [InlineData("starttls")]
    [InlineData("Ssl")]
    public void An_unknown_security_is_refused(string? security)
    {
        AssertRefused(() => _service.Save(OneCom with { Security = security }));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("nope")]
    [InlineData("Anna <anna@example.com>")]
    [InlineData("a b@example.com")]
    [InlineData("a@example.com\r\nBcc: x@example.com")]
    public void A_from_address_has_to_be_one_plain_address(string? from)
    {
        AssertRefused(() => _service.Save(OneCom with { FromAddress = from }));

        Assert.Equal(0, _store.Saves);
    }

    [Theory]
    [InlineData("Esatto\r\nBcc: x@example.com")]
    [InlineData("Esatto\tDevOps")]
    public void A_from_name_with_a_line_break_or_other_control_character_is_refused(string name)
    {
        AssertRefused(() => _service.Save(OneCom with { FromName = name }));
    }

    [Fact]
    public void A_user_name_with_a_line_break_is_refused()
    {
        AssertRefused(() => _service.Save(OneCom with { Username = "devops@example.com\r\nX: y" }));
    }

    [Fact]
    public void Text_that_is_too_long_for_its_column_is_refused_and_the_limit_itself_is_accepted()
    {
        var limits = new (Func<int, SaveMailSettingsRequest> Make, int Max)[]
        {
            (n => OneCom with { Host = HostOfLength(n) }, MailSettingsConstants.HostMaxLength),
            (n => OneCom with { Username = new string('u', n) }, MailSettingsConstants.UsernameMaxLength),
            (n => OneCom with { FromName = new string('n', n) }, MailSettingsConstants.FromNameMaxLength),
            (n => OneCom with { Password = new string('p', n) }, MailSettingsConstants.PasswordMaxLength),
        };

        foreach (var (make, max) in limits)
        {
            AssertRefused(() => _service.Save(make(max + 1)));
            _service.Save(make(max));
        }
    }

    // A name of the given length made of one-letter parts (a name's parts cannot be longer than 63 characters): "a.a.a.…a".
    private static string HostOfLength(int length) => string.Concat(Enumerable.Repeat("a.", length)).Substring(0, length).TrimEnd('.').PadRight(length, 'a');

    [Fact]
    public void A_refused_save_changes_nothing_that_was_saved_before()
    {
        _service.Save(OneCom);
        var before = _service.Get();

        AssertRefused(() => _service.Save(OneCom with { Host = "smtp://nope", Password = "pw-2" }));

        Assert.Equal(before, _service.Get());
        Assert.Equal("pw-1", _service.Current()!.Password);
        Assert.Equal(1, _store.Saves);
    }

    // ---- removing ----

    [Fact]
    public void Removing_goes_back_to_the_site_s_own_settings_and_forgets_the_password()
    {
        _service.Save(OneCom);

        var view = _service.Remove();

        Assert.False(view.Saved);
        Assert.Null(_service.Current());
        Assert.Null(_store.Settings());
        Assert.Equal(_service.Get(), view);
    }

    [Fact]
    public void Removing_when_nothing_is_saved_is_not_an_error()
    {
        Assert.False(_service.Remove().Saved);
    }

    // ---- the password stays out of sight ----

    [Fact]
    public void The_settings_used_for_sending_never_show_the_password_when_written_out()
    {
        _service.Save(OneCom with { Password = "pw-unique-123" });
        var current = _service.Current()!;

        Assert.DoesNotContain("pw-unique-123", current.ToString());
        Assert.Contains("send.one.com", current.ToString());
    }

    [Fact]
    public void The_form_as_sent_never_shows_the_password_when_written_out()
    {
        // ASP.NET Core writes an action's arguments to the log with ToString() when its logging is turned up (Trace).
        var text = (OneCom with { Password = "pw-unique-123" }).ToString();

        Assert.DoesNotContain("pw-unique-123", text);
        Assert.Contains("send.one.com", text);
    }

    [Fact]
    public void No_type_that_carries_a_password_has_the_ToString_a_record_generates()
    {
        // A record's generated ToString lists every property, the password with them. A type with a Password must write its own, or not be a
        // record (a plain class prints only its name). A guard, so a later type cannot forget.
        var carriers = typeof(MailSettingsService).Assembly.GetTypes()
            .Where(type => type.GetProperties().Any(property => property.Name == "Password" && property.PropertyType == typeof(string)))
            .ToList();

        Assert.Contains(typeof(SaveMailSettingsRequest), carriers);
        Assert.Contains(typeof(MailServerSettings), carriers);
        Assert.All(carriers, type =>
        {
            var toString = type.GetMethod(nameof(ToString), Type.EmptyTypes)!;
            var generated = toString.DeclaringType == type && toString.IsDefined(typeof(System.Runtime.CompilerServices.CompilerGeneratedAttribute), false);
            Assert.False(generated, $"{type.Name} has a Password and the ToString a record generates, which would print it");
        });
    }

    [Fact]
    public void A_refusal_does_not_repeat_what_was_typed_as_the_password()
    {
        var exception = Assert.Throws<DevOpsException>(() => _service.Save(OneCom with { Host = "", Password = "pw-unique-456" }));

        Assert.DoesNotContain("pw-unique-456", exception.Message);
    }
}
