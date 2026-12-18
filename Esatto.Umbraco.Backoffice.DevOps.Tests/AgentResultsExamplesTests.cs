using System.Text.Json;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// Contract C3 from the reading side. The kit (AgentKit/scripts/results.mjs) writes the check runs and the site (<see cref="AgentResults"/>) reads
/// them; the two are written in different languages and meet only here: AgentKit/results.examples.json holds what the kit writes (its Node tests
/// prove that) and what the site must make of it (these tests prove that). A change to one side that the other does not follow fails a test.
/// </summary>
public class AgentResultsExamplesTests
{
    private const int RunId = 7;
    private const string Head = "aaa111";

    public static IEnumerable<object[]> Reviews() => Names("review");
    public static IEnumerable<object[]> Writers() => Names("writer");
    public static IEnumerable<object[]> Rebuilds() => Names("testRebuild");
    public static IEnumerable<object[]> Unusable() => Examples("unusable").Select(example => new object[] { example.GetProperty("kind").GetString()!, example.GetProperty("name").GetString()! });

    [Theory]
    [MemberData(nameof(Reviews))]
    public void A_review_the_kit_writes_is_read_as_the_kit_meant_it(string name)
    {
        var example = Example("review", name);
        var expect = example.GetProperty("expect");

        var review = AgentResults.ParseReview(example.GetProperty("checkText").GetRawText(), Head, RunId);

        Assert.NotNull(review);
        Assert.Equal(expect.GetProperty("verdict").GetString(), review.Verdict);
        Assert.Equal(expect.GetProperty("important").GetInt32(), review.ImportantFindings);
        Assert.Equal(expect.GetProperty("round").GetInt32(), review.Round);
        Assert.Equal(expect.GetProperty("cost").GetDouble(), review.CostUsd, precision: 6);
        Assert.Equal(Head, review.HeadSha);
    }

    [Theory]
    [MemberData(nameof(Writers))]
    public void A_writer_result_the_kit_writes_is_read_as_the_kit_meant_it(string name)
    {
        var example = Example("writer", name);
        var expect = example.GetProperty("expect");

        var result = AgentResults.ParseWriter(example.GetProperty("checkText").GetRawText(), RunId);

        Assert.NotNull(result);
        Assert.Equal(expect.GetProperty("status").GetString(), result.Status);
        Assert.Equal(expect.GetProperty("reason").GetString(), result.Reason);
        Assert.Equal(expect.GetProperty("pages").EnumerateArray().Select(page => page.GetString()), result.Pages);
        Assert.Equal(expect.GetProperty("cost").GetDouble(), result.CostUsd, precision: 6);
        Assert.Equal(example.GetProperty("checkText").GetProperty("summarySv").GetString(), result.SummarySv);
    }

    [Theory]
    [MemberData(nameof(Rebuilds))]
    public void A_test_rebuild_result_the_kit_writes_is_read_as_the_kit_meant_it(string name)
    {
        var example = Example("testRebuild", name);
        var expect = example.GetProperty("expect");

        var result = AgentResults.ParseTestRebuild(example.GetProperty("checkText").GetRawText());

        Assert.NotNull(result);
        Assert.Equal(expect.GetProperty("setId").GetString(), result.SetId);
        Assert.Equal(expect.GetProperty("included").EnumerateArray().Select(id => id.GetInt32()), result.Included);
        Assert.Equal(
            expect.GetProperty("conflicts").EnumerateArray().Select(conflict => (conflict.GetProperty("ticketId").GetInt32(), conflict.GetProperty("reason").GetString()!)),
            result.Conflicts);
        Assert.Equal(expect.GetProperty("deployed").GetBoolean(), result.Deployed);
        Assert.Equal(expect.GetProperty("smokeOk").GetBoolean(), result.SmokeOk);
        Assert.Equal(expect.GetProperty("failedUrl").GetString(), result.FailedUrl);
    }

    [Theory]
    [MemberData(nameof(Unusable))]
    public void What_the_site_must_not_read_is_not_read(string kind, string name)
    {
        var example = Examples("unusable").Single(candidate => candidate.GetProperty("kind").GetString() == kind && candidate.GetProperty("name").GetString() == name);
        var json = example.GetProperty("json").ValueKind == JsonValueKind.String ? example.GetProperty("json").GetString() : example.GetProperty("json").GetRawText();

        object? read = kind switch
        {
            "review" => AgentResults.ParseReview(json, Head, RunId),
            "writer" => AgentResults.ParseWriter(json, RunId),
            "testRebuild" => AgentResults.ParseTestRebuild(json),
            _ => throw new InvalidOperationException($"The examples have a kind the test does not know: {kind}"),
        };

        Assert.Null(read);
    }

    [Theory]
    [MemberData(nameof(Reviews))]
    public void A_review_is_for_the_run_it_names_and_for_no_other(string name)
    {
        var text = Example("review", name).GetProperty("checkText").GetRawText();

        Assert.Null(AgentResults.ParseReview(text, Head, RunId + 1));
    }

    [Theory]
    [MemberData(nameof(Writers))]
    public void A_writer_result_is_for_the_run_it_names_and_for_no_other(string name)
    {
        var text = Example("writer", name).GetProperty("checkText").GetRawText();

        Assert.Null(AgentResults.ParseWriter(text, RunId + 1));
    }

    [Fact]
    public void The_examples_cover_what_the_kit_writes_so_that_an_empty_file_cannot_pass()
    {
        Assert.True(Examples("review").Count >= 5, "review examples");
        Assert.True(Examples("writer").Count >= 2, "writer examples");
        Assert.True(Examples("testRebuild").Count >= 4, "test rebuild examples");
        Assert.True(Examples("unusable").Count >= 10, "unusable examples");
        Assert.Contains(Examples("review"), example => example.GetProperty("expect").GetProperty("verdict").GetString() == "escalate");
        Assert.Contains(Examples("testRebuild"), example => !example.GetProperty("expect").GetProperty("deployed").GetBoolean());
    }

    private static IEnumerable<object[]> Names(string kind) => Examples(kind).Select(example => new object[] { example.GetProperty("name").GetString()! });

    private static JsonElement Example(string kind, string name) => Examples(kind).Single(example => example.GetProperty("name").GetString() == name);

    private static List<JsonElement> Examples(string kind)
    {
        // Not disposed on purpose: the elements are handed out, and the document is small and lives as long as the test run.
        var root = JsonDocument.Parse(File.ReadAllText(ExamplesPath())).RootElement;
        return root.GetProperty(kind).EnumerateArray().ToList();
    }

    private static string ExamplesPath()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            var candidate = Path.Combine(directory.FullName, "Esatto.Umbraco.Backoffice.DevOps", "AgentKit", "results.examples.json");
            if (File.Exists(candidate)) return candidate;
        }

        throw new FileNotFoundException($"Could not find Esatto.Umbraco.Backoffice.DevOps/AgentKit/results.examples.json above {AppContext.BaseDirectory}.");
    }
}
