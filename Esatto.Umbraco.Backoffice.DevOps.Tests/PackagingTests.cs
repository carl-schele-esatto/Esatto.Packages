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

    [Fact]
    public void The_package_can_be_packed_and_carries_its_icon_and_readme()
    {
        var project = XDocument.Load(ProjectPath());
        string? Property(string name) => project.Descendants(name).Select(element => element.Value).SingleOrDefault();
        var folder = Path.GetDirectoryName(ProjectPath())!;

        Assert.Equal("true", Property("IsPackable"));
        Assert.Equal("icon.png", Property("PackageIcon"));
        Assert.Equal("README.md", Property("PackageReadmeFile"));
        Assert.True(File.Exists(Path.Combine(folder, "icon.png")), "icon.png is not next to the project");
        Assert.True(File.Exists(Path.Combine(folder, "README.md")), "README.md is not next to the project");

        // each is put in the root of the package, where NuGet looks for it
        var packed = project.Descendants("None").Where(none => (string?)none.Attribute("Pack") == "true")
            .ToDictionary(none => (string)none.Attribute("Include")!, none => (string?)none.Attribute("PackagePath"));
        Assert.Equal(@"\", packed["icon.png"]);
        Assert.Equal(@"\", packed["README.md"]);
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
