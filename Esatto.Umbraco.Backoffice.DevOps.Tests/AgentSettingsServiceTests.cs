using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class AgentSettingsServiceTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 10, 0, 0, TimeSpan.Zero);

    private readonly InMemoryAgentStore _store = new();
    private readonly AgentKeyVault _vault = new(new EphemeralDataProtectionProvider());
    private readonly AgentSettingsService _service;

    public AgentSettingsServiceTests() => _service = new AgentSettingsService(_store, _vault, new FakeTimeProvider(Now));

    private static SaveAgentSettingsRequest Valid => new(
        Repository: "esatto-ab/lindahls", AppId: 12345, InstallationId: 67890, PrivateKey: TestKeys.Pkcs1Pem,
        WriterWorkflow: "agent.yml", TestRebuildWorkflow: "test-rebuild.yml", TestUrl: "https://lindahls-test.example.com",
        SiteUrl: "https://lindahls.example.com", ReviewMode: "AlwaysAsk", MaxParallel: 2, MaxMinutes: 30, MaxUsd: 5, RebuildBatchSeconds: 180, SmokePages: "/\n/om-oss");

    private static void AssertRefused(Action action)
    {
        var exception = Assert.Throws<DevOpsException>(action);
        Assert.Equal(DevOpsError.AgentSettingsInvalid, exception.Error);
        Assert.False(string.IsNullOrWhiteSpace(exception.Message));
    }

    private AgentSettingsEntity? Stored() => _store.InTransaction(data => data.Settings());

    // ---- nothing saved ----

    [Fact]
    public void With_nothing_saved_the_form_gets_defaults_and_there_is_no_config()
    {
        var view = _service.Get();

        Assert.Equal(new AgentSettingsView(false, "", 0, 0, false, "agent.yml", "test-rebuild.yml", "", "", "AlwaysAsk", 2, 30, 5, 180, "/"), view);
        Assert.Null(_service.Current());
    }

    // ---- saving ----

    [Fact]
    public void Saving_gives_the_values_back_and_says_a_key_is_set_but_never_the_key()
    {
        var view = _service.Save(Valid);

        Assert.Equal(new AgentSettingsView(true, "esatto-ab/lindahls", 12345, 67890, true, "agent.yml", "test-rebuild.yml", "https://lindahls-test.example.com", "https://lindahls.example.com", "AlwaysAsk", 2, 30, 5, 180, "/\n/om-oss"), view);
        Assert.Equal(view, _service.Get());
        var json = JsonSerializer.Serialize(view);
        Assert.DoesNotContain("PRIVATE KEY", json);
        Assert.DoesNotContain(TestKeys.Pkcs1Pem.Split('\n')[1], json);
    }

    [Fact]
    public void The_key_is_stored_encrypted_and_the_config_gives_it_back_in_clear_with_the_mode_as_an_enum()
    {
        _service.Save(Valid with { ReviewMode = "RiskyOnly" });

        Assert.DoesNotContain("PRIVATE KEY", Stored()!.PrivateKey);

        var config = _service.Current()!;
        Assert.Equal(TestKeys.Pkcs1Pem, config.PrivateKeyPem);
        Assert.Equal(AgentReviewMode.RiskyOnly, config.ReviewMode);
        Assert.Equal(("esatto-ab/lindahls", 12345L, 67890L, "https://lindahls-test.example.com"), (config.Repository, config.AppId, config.InstallationId, config.TestUrl));
        Assert.Equal(new[] { "/", "/om-oss" }, config.SmokePages);
        Assert.Equal(Now.UtcDateTime, Stored()!.UpdatedUtc);
    }

    [Fact]
    public void Text_is_trimmed_and_a_pkcs8_key_is_accepted_too()
    {
        _service.Save(Valid with { Repository = "  esatto-ab/lindahls ", TestUrl = " https://lindahls-test.example.com ", WriterWorkflow = " agent.yml ", PrivateKey = "\n" + TestKeys.Pkcs8Pem + "\n" });

        var config = _service.Current()!;
        Assert.Equal(("esatto-ab/lindahls", "https://lindahls-test.example.com", "agent.yml"), (config.Repository, config.TestUrl, config.WriterWorkflow));
        Assert.Equal(TestKeys.Pkcs8Pem.Trim(), config.PrivateKeyPem);
    }

    [Theory]
    [InlineData("esatto-ab/lindahls")]
    [InlineData("carl-schele-esatto/Esatto.Packages")]
    [InlineData("a/b")]
    public void A_repository_as_owner_slash_name_is_accepted(string repository)
    {
        Assert.Equal(repository, _service.Save(Valid with { Repository = repository }).Repository);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    [InlineData("lindahls")]
    [InlineData("esatto-ab/")]
    [InlineData("/lindahls")]
    [InlineData("a/b/c")]
    [InlineData("esatto ab/lindahls")]
    [InlineData("esatto-ab/lind ahls")]
    [InlineData("https://github.com/esatto-ab/lindahls")]
    [InlineData("esatto-ab/..")]
    [InlineData("esatto-ab/.")]
    [InlineData("esatto-ab/lind\nahls")]
    [InlineData("esatto-ab/lindahls?x=1")]
    public void A_repository_that_is_not_owner_slash_name_is_refused(string? repository)
    {
        AssertRefused(() => _service.Save(Valid with { Repository = repository }));
    }

    [Theory]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("http://lindahls-test.example.com")]
    [InlineData("ftp://lindahls-test.example.com")]
    [InlineData("lindahls-test.example.com")]
    [InlineData("https://")]
    [InlineData("https://user:pw@lindahls-test.example.com")]
    [InlineData("https://lindahls-test.example.com/?x=1")]
    [InlineData("https://lindahls-test.example.com/#top")]
    [InlineData("https://lindahls test.example.com")]
    [InlineData("javascript:alert(1)")]
    public void A_test_address_that_is_not_a_plain_https_address_is_refused(string? url)
    {
        AssertRefused(() => _service.Save(Valid with { TestUrl = url }));
    }

    [Theory]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("http://lindahls.example.com")]
    [InlineData("lindahls.example.com")]
    [InlineData("https://")]
    [InlineData("https://user:pw@lindahls.example.com")]
    [InlineData("https://lindahls.example.com/?x=1")]
    [InlineData("https://lindahls.example.com/#top")]
    [InlineData("javascript:alert(1)")]
    public void A_site_address_that_is_not_a_plain_https_address_is_refused(string? url)
    {
        AssertRefused(() => _service.Save(Valid with { SiteUrl = url }));
    }

    // The kit's check-inputs.mjs refuses an address the site would send to every run as site_url, and a run that is refused there never starts: so what the
    // site accepts is what the kit accepts (the same letters of a host and of a path, no escapes, no dot segments).
    [Theory]
    [InlineData("https://åkeri.se")]
    [InlineData("https://my_site.example.com")]
    [InlineData("https://lindahls.example.com/%41")]
    [InlineData("https://lindahls.example.com/a/../b")]
    [InlineData("https://lindahls.example.com/a//b/..")]
    [InlineData("https://lindahls.example.com/ö")]
    [InlineData("https://-lindahls.example.com")]
    [InlineData("https://lindahls.example.com:")]
    public void An_address_the_kit_would_refuse_is_refused_by_the_site_too(string url)
    {
        AssertRefused(() => _service.Save(Valid with { SiteUrl = url }));
        AssertRefused(() => _service.Save(Valid with { TestUrl = url }));
    }

    [Theory]
    [InlineData("https://lindahls.example.com", "https://lindahls.example.com")]
    [InlineData("https://lindahls.example.com/", "https://lindahls.example.com")]
    [InlineData("https://lindahls.example.com:44375", "https://lindahls.example.com:44375")]
    [InlineData("https://lindahls.dev.localhost:44375/", "https://lindahls.dev.localhost:44375")]
    [InlineData("https://example.com/sub/site", "https://example.com/sub/site")]
    [InlineData("https://example.com/a.b_c~d-e/", "https://example.com/a.b_c~d-e")]
    public void An_address_the_kit_accepts_is_accepted(string url, string kept)
    {
        var view = _service.Save(Valid with { SiteUrl = url });

        Assert.Equal(kept, view.SiteUrl);
    }

    [Fact]
    public void The_test_address_is_kept_without_a_closing_slash_too_because_the_variable_of_the_workflows_has_none_and_must_be_the_same()
    {
        var view = _service.Save(Valid with { TestUrl = " https://lindahls-test.example.com/ " });

        Assert.Equal("https://lindahls-test.example.com", view.TestUrl);
        Assert.Equal("https://lindahls-test.example.com", _service.Current()!.TestUrl);
        Assert.Equal("https://lindahls-test.example.com", Stored()!.TestUrl);
    }

    [Fact]
    public void The_site_address_is_kept_without_a_closing_slash_because_the_workflows_add_their_own_path()
    {
        var view = _service.Save(Valid with { SiteUrl = " https://lindahls.example.com/ " });

        Assert.Equal("https://lindahls.example.com", view.SiteUrl);
        Assert.Equal("https://lindahls.example.com", _service.Current()!.SiteUrl);
        Assert.Equal("https://lindahls.example.com", Stored()!.SiteUrl);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void An_app_or_installation_id_that_is_not_positive_is_refused(long id)
    {
        AssertRefused(() => _service.Save(Valid with { AppId = id }));
        AssertRefused(() => _service.Save(Valid with { InstallationId = id }));
    }

    [Fact]
    public void The_numbers_have_limits_and_the_limits_themselves_are_accepted()
    {
        // (how to set the number, just below the lowest allowed, the lowest, the highest, just above the highest)
        var limits = new (Func<SaveAgentSettingsRequest, double, SaveAgentSettingsRequest> Set, double Below, double Min, double Max, double Above)[]
        {
            ((r, v) => r with { MaxParallel = (int)v }, 0, 1, 10, 11),
            ((r, v) => r with { RebuildBatchSeconds = (int)v }, 29, 30, 1800, 1801),
            ((r, v) => r with { MaxMinutes = (int)v }, 4, 5, 240, 241),
            ((r, v) => r with { MaxUsd = v }, 0.49, 0.5, 100, 100.01),
        };

        foreach (var (set, below, min, max, above) in limits)
        {
            AssertRefused(() => _service.Save(set(Valid, below)));
            AssertRefused(() => _service.Save(set(Valid, above)));
            _service.Save(set(Valid, min));
            _service.Save(set(Valid, max));
        }
    }

    [Theory]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void A_cost_cap_that_is_not_a_number_is_refused(double usd)
    {
        AssertRefused(() => _service.Save(Valid with { MaxUsd = usd }));
    }

    [Theory]
    [InlineData("agent.yml")]
    [InlineData("test-rebuild.yml")]
    [InlineData("Agent_2.yml")]
    public void A_workflow_file_name_ending_in_yml_is_accepted(string name)
    {
        Assert.Equal(name, _service.Save(Valid with { WriterWorkflow = name }).WriterWorkflow);
    }

    [Theory]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("agent")]
    [InlineData("agent.yaml")]
    [InlineData("agent.yml.txt")]
    [InlineData("../agent.yml")]
    [InlineData("a/agent.yml")]
    [InlineData(".github/workflows/agent.yml")]
    [InlineData("a b.yml")]
    [InlineData("agent.yml?ref=x")]
    public void A_workflow_name_that_is_not_a_bare_yml_file_is_refused_because_it_goes_into_a_URL(string? name)
    {
        AssertRefused(() => _service.Save(Valid with { WriterWorkflow = name }));
        AssertRefused(() => _service.Save(Valid with { TestRebuildWorkflow = name }));
    }

    [Theory]
    [InlineData("AlwaysAsk")]
    [InlineData("RiskyOnly")]
    public void A_known_review_mode_is_accepted(string mode)
    {
        Assert.Equal(mode, _service.Save(Valid with { ReviewMode = mode }).ReviewMode);
    }

    [Theory]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("Never")]
    [InlineData("alwaysask")]
    [InlineData("0")]
    public void An_unknown_review_mode_is_refused(string? mode)
    {
        AssertRefused(() => _service.Save(Valid with { ReviewMode = mode }));
    }

    // ---- smoke pages ----

    [Fact]
    public void No_smoke_pages_means_the_front_page_and_the_lines_are_tidied()
    {
        Assert.Equal("/", _service.Save(Valid with { SmokePages = null }).SmokePages);
        Assert.Equal("/", _service.Save(Valid with { SmokePages = " \r\n\n" }).SmokePages);
        Assert.Equal("/\n/om-oss", _service.Save(Valid with { SmokePages = " /\r\n/om-oss \r\n\r\n/ \n/om-oss" }).SmokePages);
        Assert.Equal(new[] { "/", "/om-oss" }, _service.Current()!.SmokePages);
    }

    [Theory]
    [InlineData("https://evil.example.com/")]
    [InlineData("//evil.example.com/")]
    [InlineData("om-oss")]
    [InlineData("/om oss")]
    [InlineData("/om-oss\t/x")]
    [InlineData("/a\\b")]
    public void A_smoke_page_that_is_not_a_path_on_the_site_is_refused(string page)
    {
        AssertRefused(() => _service.Save(Valid with { SmokePages = "/\n" + page }));
    }

    [Fact]
    public void Too_many_or_too_long_smoke_pages_are_refused_and_the_limits_are_accepted()
    {
        var twenty = string.Join('\n', Enumerable.Range(1, AgentConstants.SmokePagesMax).Select(n => "/p" + n));

        _service.Save(Valid with { SmokePages = twenty });
        AssertRefused(() => _service.Save(Valid with { SmokePages = twenty + "\n/p21" }));

        _service.Save(Valid with { SmokePages = "/" + new string('a', AgentConstants.SmokePageMaxLength - 1) });
        AssertRefused(() => _service.Save(Valid with { SmokePages = "/" + new string('a', AgentConstants.SmokePageMaxLength) }));
    }

    // ---- the key ----

    [Fact]
    public void A_key_that_is_not_a_private_RSA_key_of_at_least_2048_bits_is_refused()
    {
        foreach (var bad in new[] { "garbage", "-----BEGIN RSA PRIVATE KEY-----\nnope\n-----END RSA PRIVATE KEY-----", TestKeys.PublicPem, TestKeys.EcPem, TestKeys.Small1024Pem })
            AssertRefused(() => _service.Save(Valid with { PrivateKey = bad }));
    }

    [Fact]
    public void A_key_that_is_too_long_is_refused_without_trying_to_parse_it()
    {
        AssertRefused(() => _service.Save(Valid with { PrivateKey = new string('A', AgentConstants.KeyMaxLength + 1) }));
    }

    [Fact]
    public void A_blank_key_keeps_the_saved_one_and_a_new_key_replaces_it()
    {
        _service.Save(Valid);

        _service.Save(Valid with { PrivateKey = null, MaxParallel = 3 });
        Assert.Equal(TestKeys.Pkcs1Pem, _service.Current()!.PrivateKeyPem);
        Assert.Equal(3, _service.Get().MaxParallel);

        _service.Save(Valid with { PrivateKey = "  " });
        Assert.Equal(TestKeys.Pkcs1Pem, _service.Current()!.PrivateKeyPem);

        _service.Save(Valid with { PrivateKey = TestKeys.OtherPem });
        Assert.Equal(TestKeys.OtherPem, _service.Current()!.PrivateKeyPem);
    }

    [Fact]
    public void A_blank_key_is_refused_when_nothing_was_saved_before()
    {
        AssertRefused(() => _service.Save(Valid with { PrivateKey = null }));
    }

    [Fact]
    public void A_blank_key_is_refused_when_the_saved_one_can_no_longer_be_read()
    {
        _service.Save(Valid);
        var otherKeyRing = new AgentSettingsService(_store, new AgentKeyVault(new EphemeralDataProtectionProvider()), new FakeTimeProvider(Now));

        Assert.False(otherKeyRing.Get().HasKey);
        Assert.Null(otherKeyRing.Current());
        AssertRefused(() => otherKeyRing.Save(Valid with { PrivateKey = null }));
        Assert.True(otherKeyRing.Save(Valid).HasKey);
    }

    [Fact]
    public void A_saved_review_mode_that_is_not_known_is_read_as_the_safe_one()
    {
        _service.Save(Valid with { ReviewMode = "RiskyOnly" });
        _store.InTransaction(data => { var row = data.Settings()!; row.ReviewMode = "Anything"; data.Save(row); return 0; });

        Assert.Equal(AgentReviewMode.AlwaysAsk, _service.Current()!.ReviewMode);
    }

    // ---- refusals ----

    [Fact]
    public void A_refused_save_changes_nothing_that_was_saved_before()
    {
        _service.Save(Valid);
        var before = Stored();

        AssertRefused(() => _service.Save(Valid with { Repository = "nope", PrivateKey = TestKeys.OtherPem, MaxParallel = 9 }));

        var after = Stored()!;
        Assert.Equal((before!.Repository, before.PrivateKey, before.MaxParallel, before.UpdatedUtc), (after.Repository, after.PrivateKey, after.MaxParallel, after.UpdatedUtc));
        Assert.Equal(TestKeys.Pkcs1Pem, _service.Current()!.PrivateKeyPem);
    }

    [Fact]
    public void A_refused_first_save_writes_no_row()
    {
        AssertRefused(() => _service.Save(Valid with { MaxParallel = 0 }));

        Assert.Null(Stored());
    }

    [Fact]
    public void A_refusal_does_not_repeat_what_was_given_as_the_key()
    {
        var exception = Assert.Throws<DevOpsException>(() => _service.Save(Valid with { PrivateKey = "unique-key-text-123" }));

        Assert.DoesNotContain("unique-key-text-123", exception.Message);
    }

    // ---- the key stays out of sight ----

    [Fact]
    public void The_form_as_sent_and_the_config_never_show_the_key_when_written_out()
    {
        _service.Save(Valid);
        var body = TestKeys.Pkcs1Pem.Split('\n')[1];

        foreach (var text in new[] { Valid.ToString(), _service.Current()!.ToString() })
        {
            Assert.DoesNotContain("PRIVATE KEY", text);
            Assert.DoesNotContain(body, text);
            Assert.Contains("esatto-ab/lindahls", text);
        }
    }

    [Fact]
    public void No_type_that_carries_a_private_key_has_the_ToString_a_record_generates()
    {
        // Same guard as for passwords: a record's generated ToString lists every property, the key with them.
        var carriers = typeof(AgentSettingsService).Assembly.GetTypes()
            .Where(type => type.GetProperties().Any(property => property.Name.StartsWith("PrivateKey", StringComparison.Ordinal) && property.PropertyType == typeof(string)))
            .ToList();

        Assert.Contains(typeof(SaveAgentSettingsRequest), carriers);
        Assert.Contains(typeof(AgentConfig), carriers);
        Assert.DoesNotContain(typeof(AgentSettingsView), carriers);
        Assert.All(carriers, type =>
        {
            var toString = type.GetMethod(nameof(ToString), Type.EmptyTypes)!;
            var generated = toString.DeclaringType == type && toString.IsDefined(typeof(System.Runtime.CompilerServices.CompilerGeneratedAttribute), false);
            Assert.False(generated, $"{type.Name} has a private key and the ToString a record generates, which would print it");
        });
    }
}
