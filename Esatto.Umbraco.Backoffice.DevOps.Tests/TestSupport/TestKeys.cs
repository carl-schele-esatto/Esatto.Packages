using System.Security.Cryptography;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>Throw-away keys for the tests, made once (a 2048-bit RSA key takes a moment). None of them is used anywhere real.</summary>
public static class TestKeys
{
    private static readonly Lazy<RSA> Rsa2048 = new(() => RSA.Create(2048));
    private static readonly Lazy<RSA> Rsa2048Other = new(() => RSA.Create(2048));

    /// <summary>The shape GitHub hands out for an App: PKCS#1, <c>-----BEGIN RSA PRIVATE KEY-----</c>.</summary>
    public static string Pkcs1Pem => Rsa2048.Value.ExportRSAPrivateKeyPem();

    public static string Pkcs8Pem => Rsa2048.Value.ExportPkcs8PrivateKeyPem();

    public static string OtherPem => Rsa2048Other.Value.ExportRSAPrivateKeyPem();

    public static string PublicPem => Rsa2048.Value.ExportRSAPublicKeyPem();

    public static string Small1024Pem
    {
        get
        {
            using var rsa = RSA.Create(1024);
            return rsa.ExportRSAPrivateKeyPem();
        }
    }

    public static string EcPem
    {
        get
        {
            using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
            return ec.ExportECPrivateKeyPem();
        }
    }
}
