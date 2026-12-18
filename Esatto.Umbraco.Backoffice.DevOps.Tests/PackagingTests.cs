using System.Xml.Linq;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// What the package carries to the site that installs it. The agent kit (workflows, scripts, prompts, JSON contracts) is copied into the site's
/// repository by hand and must not ride along in the nupkg: the Razor SDK takes every *.json as <c>Content</c>, which a consumer's publish
/// would copy into the deployed site.
/// </summary>
public class PackagingTests
{
    [Fact]
    public void The_agent_kit_is_kept_out_of_the_package_content()
    {
        var removed = ContentRemoves(ProjectPath());

        Assert.Contains(@"AgentKit\**", removed);
        // Same rule for the client source, which the package builds but does not ship.
        Assert.Contains(@"Client\**", removed);
    }

    private static string[] ContentRemoves(string project) =>
        XDocument.Load(project).Descendants("Content")
            .Select(content => (string?)content.Attribute("Remove"))
            .Where(remove => remove is not null)
            .Select(remove => remove!)
            .ToArray();

    private static string ProjectPath()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            var candidate = Path.Combine(directory.FullName, "Esatto.Umbraco.Backoffice.DevOps", "Esatto.Umbraco.Backoffice.DevOps.csproj");
            if (File.Exists(candidate)) return candidate;
        }

        throw new FileNotFoundException($"Could not find Esatto.Umbraco.Backoffice.DevOps/Esatto.Umbraco.Backoffice.DevOps.csproj above {AppContext.BaseDirectory}.");
    }
}
