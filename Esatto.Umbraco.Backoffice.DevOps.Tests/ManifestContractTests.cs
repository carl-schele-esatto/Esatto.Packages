using System.Text.Json;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The backoffice manifest is plain JSON the server never reads; these tests keep it in step with <see cref="DevOpsConstants"/>.</summary>
public class ManifestContractTests
{
    [Fact]
    public void Manifest_registers_the_section_with_the_constant_alias()
    {
        using var manifest = JsonDocument.Parse(File.ReadAllText(ManifestPath()));
        var section = manifest.RootElement.GetProperty("extensions").EnumerateArray()
            .Single(extension => extension.GetProperty("type").GetString() == "section");

        Assert.Equal(DevOpsConstants.SectionAlias, section.GetProperty("alias").GetString());
        Assert.Equal(DevOpsConstants.SectionPath, section.GetProperty("meta").GetProperty("pathname").GetString());
    }

    [Fact]
    public void Manifest_registers_a_TicTac_tab_in_the_same_section()
    {
        using var manifest = JsonDocument.Parse(File.ReadAllText(ManifestPath()));
        var views = manifest.RootElement.GetProperty("extensions").EnumerateArray()
            .Where(extension => extension.GetProperty("type").GetString() == "sectionView")
            .ToDictionary(view => view.GetProperty("alias").GetString()!);

        var tictac = views["Esatto.DevOps.TicTac"];
        Assert.Equal("tictac", tictac.GetProperty("meta").GetProperty("pathname").GetString());
        Assert.Equal("esatto-devops-tictac-view", tictac.GetProperty("elementName").GetString());
        Assert.Equal("/App_Plugins/Esatto.Umbraco.Backoffice.DevOps/devops-tictac-view.js", tictac.GetProperty("element").GetString());
        // After the board, in the same section.
        Assert.True(tictac.GetProperty("weight").GetInt32() < views["Esatto.DevOps.Board"].GetProperty("weight").GetInt32());
        var section = tictac.GetProperty("conditions").EnumerateArray().Single();
        Assert.Equal("Umb.Condition.SectionAlias", section.GetProperty("alias").GetString());
        Assert.Equal(DevOpsConstants.SectionAlias, section.GetProperty("match").GetString());
    }

    private static string ManifestPath()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            var candidate = Path.Combine(directory.FullName, "Esatto.Umbraco.Backoffice.DevOps", "Client", "public", "umbraco-package.json");
            if (File.Exists(candidate)) return candidate;
        }

        throw new FileNotFoundException($"Could not find Esatto.Umbraco.Backoffice.DevOps/Client/public/umbraco-package.json above {AppContext.BaseDirectory}.");
    }

    [Fact]
    public void Manifest_registers_a_Notifications_tab_after_TicTac_in_the_same_section()
    {
        using var manifest = JsonDocument.Parse(File.ReadAllText(ManifestPath()));
        var views = manifest.RootElement.GetProperty("extensions").EnumerateArray()
            .Where(extension => extension.GetProperty("type").GetString() == "sectionView")
            .ToDictionary(view => view.GetProperty("alias").GetString()!);

        var notifications = views["Esatto.DevOps.Notifications"];
        Assert.Equal("notifications", notifications.GetProperty("meta").GetProperty("pathname").GetString());
        Assert.Equal("esatto-devops-notifications-view", notifications.GetProperty("elementName").GetString());
        Assert.Equal("/App_Plugins/Esatto.Umbraco.Backoffice.DevOps/devops-notifications-view.js", notifications.GetProperty("element").GetString());
        Assert.True(notifications.GetProperty("weight").GetInt32() < views["Esatto.DevOps.TicTac"].GetProperty("weight").GetInt32());

        var condition = notifications.GetProperty("conditions").EnumerateArray().Single();
        Assert.Equal("Umb.Condition.SectionAlias", condition.GetProperty("alias").GetString());
        Assert.Equal(DevOpsConstants.SectionAlias, condition.GetProperty("match").GetString());
    }
}
