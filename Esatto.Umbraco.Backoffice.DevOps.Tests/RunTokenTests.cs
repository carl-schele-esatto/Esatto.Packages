using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Time.Testing;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class RunTokenTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 10, 0, 0, TimeSpan.Zero);

    private readonly EphemeralDataProtectionProvider _provider = new();
    private readonly FakeTimeProvider _time = new(Now);
    private readonly RunToken _tokens;

    public RunTokenTests() => _tokens = new RunToken(_provider, _time);

    [Theory]
    [InlineData(5, "writer")]
    [InlineData(1, "reviewer")]
    [InlineData(2_000_000_000, "writer")]
    public void A_token_gives_back_the_run_and_the_role_it_was_made_for(int runId, string role)
    {
        var claims = _tokens.Validate(_tokens.Create(runId, role, TimeSpan.FromHours(1)));

        Assert.Equal(new RunTokenClaims(runId, role), claims);
    }

    [Fact]
    public void A_token_is_safe_to_put_in_a_header_and_does_not_show_what_is_in_it()
    {
        var token = _tokens.Create(5, "writer", TimeSpan.FromHours(1));

        Assert.Matches("^[A-Za-z0-9_-]+$", token);
        Assert.DoesNotContain("writer", token);
    }

    [Fact]
    public void A_token_works_until_it_expires_and_not_after()
    {
        var token = _tokens.Create(5, "writer", TimeSpan.FromMinutes(10));

        _time.Advance(TimeSpan.FromMinutes(9) + TimeSpan.FromSeconds(59));
        Assert.NotNull(_tokens.Validate(token));

        _time.Advance(TimeSpan.FromSeconds(2));
        Assert.Null(_tokens.Validate(token));
    }

    [Fact]
    public void Another_run_gets_a_token_that_says_so_and_one_run_s_token_does_not_pass_for_another()
    {
        var five = _tokens.Create(5, "writer", TimeSpan.FromHours(1));
        var six = _tokens.Create(6, "writer", TimeSpan.FromHours(1));

        Assert.Equal(5, _tokens.Validate(five)!.RunId);
        Assert.Equal(6, _tokens.Validate(six)!.RunId);
        Assert.NotEqual(five, six);
    }

    [Fact]
    public void A_token_that_was_changed_in_any_way_is_no_token()
    {
        var token = _tokens.Create(5, "writer", TimeSpan.FromHours(1));
        var flipped = token[..10] + (token[10] == 'A' ? 'B' : 'A') + token[11..];

        Assert.Null(_tokens.Validate(flipped));
        Assert.Null(_tokens.Validate(token[..^2]));
        Assert.Null(_tokens.Validate(token + "A"));
        Assert.Null(_tokens.Validate(token.ToUpperInvariant()));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("not-a-token")]
    [InlineData("a.b.c")]
    [InlineData("!!!")]
    public void Something_that_is_not_a_token_is_no_token(string? text)
    {
        Assert.Null(_tokens.Validate(text));
    }

    [Fact]
    public void An_enormous_value_is_refused_without_being_decrypted()
    {
        Assert.Null(_tokens.Validate(new string('A', 100_000)));
    }

    [Fact]
    public void A_token_made_on_another_site_or_for_another_purpose_is_no_token()
    {
        var token = _tokens.Create(5, "writer", TimeSpan.FromHours(1));

        Assert.Null(new RunToken(new EphemeralDataProtectionProvider(), _time).Validate(token));

        // Same key ring, another purpose: a value from the mail password vault or the agent key vault cannot pass for a run token.
        Assert.Null(_tokens.Validate(new MailPasswordVault(_provider).Protect("5|writer")));
        Assert.Null(_tokens.Validate(new AgentKeyVault(_provider).Protect("1|5|writer|99999999999")));
    }

    [Fact]
    public void A_token_made_by_hand_with_a_role_nobody_has_is_no_token()
    {
        var forged = _provider.CreateProtector(AgentConstants.RunTokenPurpose).Protect($"1|5|admin|{Now.AddHours(1).ToUnixTimeSeconds()}");

        Assert.Null(_tokens.Validate(forged));
    }

    [Fact]
    public void A_token_cannot_be_made_for_a_role_nobody_has_or_a_lifetime_that_is_not_positive_or_absurd()
    {
        Assert.ThrowsAny<ArgumentException>(() => _tokens.Create(5, "admin", TimeSpan.FromHours(1)));
        Assert.ThrowsAny<ArgumentException>(() => _tokens.Create(5, "", TimeSpan.FromHours(1)));
        Assert.ThrowsAny<ArgumentException>(() => _tokens.Create(5, "writer", TimeSpan.Zero));
        Assert.ThrowsAny<ArgumentException>(() => _tokens.Create(5, "writer", TimeSpan.FromMinutes(-1)));
        Assert.ThrowsAny<ArgumentException>(() => _tokens.Create(5, "writer", TimeSpan.FromDays(30)));
        Assert.ThrowsAny<ArgumentException>(() => _tokens.Create(0, "writer", TimeSpan.FromHours(1)));
    }

    [Fact]
    public void The_purpose_is_pinned_because_changing_it_ends_every_run_in_flight()
    {
        Assert.Equal("Esatto.DevOps.RunToken.v1", AgentConstants.RunTokenPurpose);
    }
}
