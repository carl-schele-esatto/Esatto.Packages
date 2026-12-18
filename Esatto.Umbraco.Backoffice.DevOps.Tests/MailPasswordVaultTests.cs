using Microsoft.AspNetCore.DataProtection;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class MailPasswordVaultTests
{
    private const string Password = "s3cret pass/word æøå ?&=";

    [Fact]
    public void A_password_round_trips_and_is_not_stored_as_it_was_typed()
    {
        var vault = new MailPasswordVault(new EphemeralDataProtectionProvider());

        var stored = vault.Protect(Password);

        Assert.DoesNotContain("s3cret", stored);
        Assert.Equal(Password, vault.Unprotect(stored));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public void Nothing_stored_is_no_password(string? stored)
    {
        Assert.Null(new MailPasswordVault(new EphemeralDataProtectionProvider()).Unprotect(stored));
    }

    [Fact]
    public void A_stored_value_that_is_not_ciphertext_is_no_password_rather_than_an_error()
    {
        Assert.Null(new MailPasswordVault(new EphemeralDataProtectionProvider()).Unprotect("not-protected-at-all"));
    }

    [Fact]
    public void A_password_saved_under_another_key_ring_is_no_password()
    {
        // The site's key ring was replaced: the stored password is unreadable and has to be entered again.
        var stored = new MailPasswordVault(new EphemeralDataProtectionProvider()).Protect(Password);

        Assert.Null(new MailPasswordVault(new EphemeralDataProtectionProvider()).Unprotect(stored));
    }

    [Fact]
    public void The_mail_password_and_the_TicTac_code_cannot_read_each_other()
    {
        // Same key ring, different purpose: a value copied from one column to the other stays unreadable.
        var provider = new EphemeralDataProtectionProvider();

        Assert.Null(new TicTacCodeVault(provider).Unprotect(new MailPasswordVault(provider).Protect(Password)));
        Assert.Null(new MailPasswordVault(provider).Unprotect(new TicTacCodeVault(provider).Protect(Password)));
    }

    [Fact]
    public void The_purpose_is_pinned_because_changing_it_makes_every_saved_password_unreadable()
    {
        Assert.Equal("Esatto.DevOps.MailPassword.v1", MailSettingsConstants.PasswordPurpose);
    }
}
