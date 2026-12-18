using Microsoft.AspNetCore.DataProtection;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class AgentKeyVaultTests
{
    [Fact]
    public void A_key_round_trips_and_is_not_stored_as_it_was_given()
    {
        var vault = new AgentKeyVault(new EphemeralDataProtectionProvider());
        var pem = TestKeys.Pkcs1Pem;

        var stored = vault.Protect(pem);

        Assert.DoesNotContain("PRIVATE KEY", stored);
        Assert.Equal(pem, vault.Unprotect(stored));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not-protected-at-all")]
    public void Nothing_stored_or_a_value_that_is_not_ciphertext_is_no_key_rather_than_an_error(string? stored)
    {
        Assert.Null(new AgentKeyVault(new EphemeralDataProtectionProvider()).Unprotect(stored));
    }

    [Fact]
    public void A_key_saved_under_another_key_ring_is_no_key_and_has_to_be_entered_again()
    {
        var stored = new AgentKeyVault(new EphemeralDataProtectionProvider()).Protect(TestKeys.Pkcs1Pem);

        Assert.Null(new AgentKeyVault(new EphemeralDataProtectionProvider()).Unprotect(stored));
    }

    [Fact]
    public void The_key_and_the_mail_password_and_the_TicTac_code_cannot_read_each_other()
    {
        var provider = new EphemeralDataProtectionProvider();
        var key = new AgentKeyVault(provider).Protect("value");

        Assert.Null(new MailPasswordVault(provider).Unprotect(key));
        Assert.Null(new TicTacCodeVault(provider).Unprotect(key));
        Assert.Null(new AgentKeyVault(provider).Unprotect(new MailPasswordVault(provider).Protect("value")));
        Assert.Null(new AgentKeyVault(provider).Unprotect(new TicTacCodeVault(provider).Protect("value")));
    }

    [Fact]
    public void The_purpose_is_pinned_because_changing_it_makes_the_saved_key_unreadable()
    {
        Assert.Equal("Esatto.DevOps.AgentKey.v1", AgentConstants.KeyPurpose);
    }
}
