using Microsoft.AspNetCore.DataProtection;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class TicTacCodeVaultTests
{
    private const string Code = "eyJhbGciOi-A-Tic-Tac-code-0123456789";

    [Fact]
    public void A_code_comes_back_as_it_went_in()
    {
        var vault = new TicTacCodeVault(new EphemeralDataProtectionProvider());

        Assert.Equal(Code, vault.Unprotect(vault.Protect(Code)));
    }

    [Fact]
    public void What_is_stored_does_not_hold_the_code()
    {
        var stored = new TicTacCodeVault(new EphemeralDataProtectionProvider()).Protect(Code);

        Assert.DoesNotContain(Code, stored);
        Assert.DoesNotContain("Tic-Tac-code", stored);
    }

    [Fact]
    public void A_code_protected_by_another_key_ring_counts_as_none()
    {
        // The key ring was lost or replaced: the code is entered again, nothing crashes.
        var stored = new TicTacCodeVault(new EphemeralDataProtectionProvider()).Protect(Code);

        Assert.Null(new TicTacCodeVault(new EphemeralDataProtectionProvider()).Unprotect(stored));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not protected at all")]
    [InlineData("CfDJ8-broken")]
    public void Nothing_readable_counts_as_none(string? stored) =>
        Assert.Null(new TicTacCodeVault(new EphemeralDataProtectionProvider()).Unprotect(stored));

    [Fact]
    public void The_purpose_is_part_of_the_key()
    {
        // The same key ring must not open this code for another purpose.
        var provider = new EphemeralDataProtectionProvider();
        var stored = new TicTacCodeVault(provider).Protect(Code);

        Assert.Throws<System.Security.Cryptography.CryptographicException>(() => provider.CreateProtector("something else").Unprotect(stored));
    }
}
