using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// What the Agent settings form shows. There is no key in it, on purpose: <paramref name="HasKey"/> says whether one is saved (and can be read).
/// <paramref name="Saved"/> is whether these settings are the ones in use; when false the rest is what a new form starts with.
/// <paramref name="SmokePages"/> is one page path per line.
/// </summary>
public sealed record AgentSettingsView(
    bool Saved,
    string Repository,
    long AppId,
    long InstallationId,
    bool HasKey,
    string WriterWorkflow,
    string TestRebuildWorkflow,
    string TestUrl,
    string SiteUrl,
    string ReviewMode,
    int MaxParallel,
    int MaxMinutes,
    double MaxUsd,
    int RebuildBatchSeconds,
    string SmokePages);

/// <summary>
/// The form as sent. A blank <paramref name="PrivateKey"/> means "keep the saved one". <see cref="ToString"/> leaves the key out: ASP.NET Core
/// writes an action's arguments to the log with it when its logging is turned up, and a generated one would print every property.
/// </summary>
public sealed record SaveAgentSettingsRequest(
    string? Repository,
    long AppId,
    long InstallationId,
    string? PrivateKey,
    string? WriterWorkflow,
    string? TestRebuildWorkflow,
    string? TestUrl,
    string? SiteUrl,
    string? ReviewMode,
    int MaxParallel,
    int MaxMinutes,
    double MaxUsd,
    int RebuildBatchSeconds,
    string? SmokePages)
{
    public override string ToString() =>
        $"{Repository} (app {AppId}, installation {InstallationId}), key {(string.IsNullOrWhiteSpace(PrivateKey) ? "kept" : "new")}, mode {ReviewMode}";
}

/// <summary>
/// What the agent service works with, for the server only (never sent over the API). <see cref="PrivateKeyPem"/> is the key in clear text.
/// <see cref="ToString"/> leaves it out, so a log line or an error text cannot leak it.
/// </summary>
public sealed record AgentConfig(
    string Repository,
    long AppId,
    long InstallationId,
    string PrivateKeyPem,
    string WriterWorkflow,
    string TestRebuildWorkflow,
    string TestUrl,
    string SiteUrl,
    AgentReviewMode ReviewMode,
    int MaxParallel,
    int MaxMinutes,
    double MaxUsd,
    int RebuildBatchSeconds,
    IReadOnlyList<string> SmokePages)
{
    public override string ToString() => $"{Repository} (app {AppId}, installation {InstallationId}), mode {ReviewMode}";
}

/// <summary>
/// How the site reaches GitHub and how the agent loop behaves, set in the backoffice (<see cref="Save"/>). Until something is saved there is no
/// config (<see cref="Current"/> is null) and the loop stays off. A request is refused as a whole: nothing is saved when anything is wrong.
/// </summary>
public sealed partial class AgentSettingsService(IAgentStore store, AgentKeyVault vault, TimeProvider time)
{
    private static readonly string[] DefaultSmokePages = ["/"];

    // GitHub's own rules: an owner is letters, digits and hyphens (at most 39); a repository adds dots and underscores, and is not "." or "..".
    [GeneratedRegex(@"^[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}\z")]
    private static partial Regex RepositoryPattern();

    // A bare file name: it is put into a URL path, so no slash, dot-dot, query or space can be allowed through.
    [GeneratedRegex(AgentConstants.WorkflowFilePattern)]
    private static partial Regex WorkflowPattern();

    public AgentSettingsView Get() => ToView(store.InTransaction(data => data.Settings()));

    /// <summary>
    /// Saves the form. The text is trimmed. A blank key keeps the saved one, unless that cannot be read any more; a new key has to be a private
    /// RSA key of at least 2048 bits, which is what a GitHub App has. Everything is checked before anything is written.
    /// </summary>
    public AgentSettingsView Save(SaveAgentSettingsRequest request)
    {
        var repository = Clean(request.Repository);
        var testUrl = Clean(request.TestUrl).TrimEnd('/');
        var siteUrl = Clean(request.SiteUrl).TrimEnd('/');
        var writerWorkflow = Clean(request.WriterWorkflow);
        var rebuildWorkflow = Clean(request.TestRebuildWorkflow);

        if (!RepositoryPattern().IsMatch(repository) || repository.EndsWith("/.") || repository.EndsWith("/.."))
            throw Refused("Enter the repository as owner/name, like esatto-ab/lindahls.");
        if (request.AppId < 1)
            throw Refused("Enter the GitHub App's id (a number).");
        if (request.InstallationId < 1)
            throw Refused("Enter the installation id (a number).");
        if (!IsPlainHttpsAddress(testUrl))
            throw Refused("Enter the Test site's address, starting with https:// and without a user name, query or anchor.");
        if (!IsPlainHttpsAddress(siteUrl))
            throw Refused("Enter this site's own public address, starting with https:// and without a user name, query or anchor.");
        if (!WorkflowPattern().IsMatch(writerWorkflow) || !WorkflowPattern().IsMatch(rebuildWorkflow))
            throw Refused("A workflow is a file name in .github/workflows ending in .yml, like agent.yml (no folder).");
        if (!Enum.TryParse<AgentReviewMode>(request.ReviewMode, ignoreCase: false, out var mode) || !Enum.IsDefined(mode) || int.TryParse(request.ReviewMode, out _))
            throw Refused("Choose who approves before a merge: AlwaysAsk or RiskyOnly.");
        if (request.MaxParallel is < AgentConstants.MaxParallelMin or > AgentConstants.MaxParallelMax)
            throw Refused($"At most {AgentConstants.MaxParallelMin} to {AgentConstants.MaxParallelMax} writer runs can go at once.");
        if (request.RebuildBatchSeconds is < AgentConstants.RebuildBatchSecondsMin or > AgentConstants.RebuildBatchSecondsMax)
            throw Refused($"The wait before Test is rebuilt has to be {AgentConstants.RebuildBatchSecondsMin} to {AgentConstants.RebuildBatchSecondsMax} seconds.");
        if (request.MaxMinutes is < AgentConstants.MaxMinutesMin or > AgentConstants.MaxMinutesMax)
            throw Refused($"The time cap has to be {AgentConstants.MaxMinutesMin} to {AgentConstants.MaxMinutesMax} minutes.");
        if (!double.IsFinite(request.MaxUsd) || request.MaxUsd < AgentConstants.MaxUsdMin || request.MaxUsd > AgentConstants.MaxUsdMax)
            throw Refused($"The cost cap has to be {AgentConstants.MaxUsdMin} to {AgentConstants.MaxUsdMax} US dollars.");

        var pages = ParsePages(request.SmokePages);

        var newKey = request.PrivateKey?.Trim();
        if (!string.IsNullOrEmpty(newKey) && !IsUsableKey(newKey))
            throw Refused("That is not a private key from a GitHub App. Paste the whole .pem file, including the BEGIN and END lines.");

        return store.InTransaction(data =>
        {
            var row = data.Settings() ?? new AgentSettingsEntity();

            string protectedKey;
            if (!string.IsNullOrEmpty(newKey)) protectedKey = vault.Protect(newKey);
            else if (vault.Unprotect(row.PrivateKey) is not null) protectedKey = row.PrivateKey!;
            else throw Refused("Enter the GitHub App's private key.");

            row.Repository = repository;
            row.AppId = request.AppId;
            row.InstallationId = request.InstallationId;
            row.PrivateKey = protectedKey;
            row.WriterWorkflow = writerWorkflow;
            row.TestRebuildWorkflow = rebuildWorkflow;
            row.TestUrl = testUrl;
            row.SiteUrl = siteUrl;
            row.ReviewMode = mode.ToString();
            row.MaxParallel = request.MaxParallel;
            row.MaxMinutes = request.MaxMinutes;
            row.MaxUsd = request.MaxUsd;
            row.RebuildBatchSeconds = request.RebuildBatchSeconds;
            row.SmokePagesJson = JsonSerializer.Serialize(pages);
            row.UpdatedUtc = time.GetUtcNow().UtcDateTime;
            data.Save(row);
            return ToView(row);
        });
    }

    /// <summary>
    /// What to run with, or null when nothing is saved or the saved key can no longer be read. Not for the API: it carries the key in clear
    /// text. A review mode that is not known (a hand-edited row) is read as the careful one.
    /// </summary>
    public AgentConfig? Current()
    {
        if (store.InTransaction(data => data.Settings()) is not { } row) return null;
        if (vault.Unprotect(row.PrivateKey) is not { } pem) return null;

        var mode = Enum.TryParse<AgentReviewMode>(row.ReviewMode, out var parsed) && Enum.IsDefined(parsed) ? parsed : AgentReviewMode.AlwaysAsk;
        return new AgentConfig(
            row.Repository, row.AppId, row.InstallationId, pem, row.WriterWorkflow, row.TestRebuildWorkflow, row.TestUrl, row.SiteUrl, mode,
            row.MaxParallel, row.MaxMinutes, row.MaxUsd, row.RebuildBatchSeconds, ReadPages(row.SmokePagesJson));
    }

    private AgentSettingsView ToView(AgentSettingsEntity? row) =>
        row is null
            ? new AgentSettingsView(
                false, string.Empty, 0, 0, false, "agent.yml", "test-rebuild.yml", string.Empty, string.Empty, nameof(AgentReviewMode.AlwaysAsk), 2,
                AgentConstants.DefaultMaxMinutes, AgentConstants.DefaultMaxUsd, 180, string.Join('\n', DefaultSmokePages))
            : new AgentSettingsView(
                true, row.Repository, row.AppId, row.InstallationId, vault.Unprotect(row.PrivateKey) is not null, row.WriterWorkflow,
                row.TestRebuildWorkflow, row.TestUrl, row.SiteUrl, row.ReviewMode, row.MaxParallel, row.MaxMinutes, row.MaxUsd, row.RebuildBatchSeconds,
                string.Join('\n', ReadPages(row.SmokePagesJson)));

    private static string Clean(string? text) => text?.Trim() ?? string.Empty;

    // What the kit's check-inputs.mjs takes as site_url (the same letters of a host and of a path, no escapes, no dot segments; the closing slash has been
    // removed from both addresses before this is asked). An address the kit refuses would be sent to every run and stop each of them, so the site does not take one either.
    private static readonly Regex KitAddress = new(
        @"^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:/[A-Za-z0-9._~/-]*[A-Za-z0-9._~-])?$", RegexOptions.CultureInvariant);

    private static bool IsPlainHttpsAddress(string url) =>
        url.Length is > 0 and <= AgentConstants.UrlMaxLength
        && !url.Any(c => char.IsWhiteSpace(c) || char.IsControl(c))
        && KitAddress.IsMatch(url)
        && !url.Split('/').Contains("..")
        && Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && uri.Scheme == Uri.UriSchemeHttps
        && uri.Host.Length > 0
        && uri.UserInfo.Length == 0
        && uri.Query.Length == 0
        && uri.Fragment.Length == 0;

    // One page path per line; blank lines and repeats are dropped; none at all means the front page. Each is a path on the site itself:
    // the smoke check requests Test's own address plus it, so nothing that can name another host is allowed.
    private static List<string> ParsePages(string? text)
    {
        var pages = (text ?? string.Empty).Split('\n').Select(line => line.Trim()).Where(line => line.Length > 0).Distinct(StringComparer.Ordinal).ToList();
        if (pages.Count == 0) return [.. DefaultSmokePages];

        if (pages.Count > AgentConstants.SmokePagesMax)
            throw Refused($"At most {AgentConstants.SmokePagesMax} pages can be checked.");
        foreach (var page in pages)
        {
            var isPath = page.StartsWith('/') && !page.StartsWith("//") && !page.Contains('\\') && !page.Any(c => char.IsWhiteSpace(c) || char.IsControl(c));
            if (!isPath || page.Length > AgentConstants.SmokePageMaxLength)
                throw Refused($"A page to check is a path on the site starting with /, like /om-oss (at most {AgentConstants.SmokePageMaxLength} characters, no spaces).");
        }

        return pages;
    }

    private static IReadOnlyList<string> ReadPages(string? json)
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(json) && JsonSerializer.Deserialize<List<string>>(json) is { Count: > 0 } pages) return pages;
        }
        catch (JsonException)
        {
            // A row edited by hand: fall back to the front page rather than check nothing.
        }

        return DefaultSmokePages;
    }

    private static bool IsUsableKey(string pem)
    {
        if (pem.Length > AgentConstants.KeyMaxLength) return false;

        try
        {
            using var rsa = RSA.Create();
            rsa.ImportFromPem(pem);
            rsa.ExportParameters(includePrivateParameters: true); // throws for a public key
            return rsa.KeySize >= 2048;
        }
        catch (Exception exception) when (exception is ArgumentException or CryptographicException)
        {
            return false;
        }
    }

    private static DevOpsException Refused(string message) => new(DevOpsError.AgentSettingsInvalid, message);
}
