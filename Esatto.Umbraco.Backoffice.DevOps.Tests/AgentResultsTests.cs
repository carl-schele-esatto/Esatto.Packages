using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The parsers of the check-run JSON (contract C3). They fail closed: anything unusable is null, never a guess.</summary>
public class AgentResultsTests
{
    private const string Head = "aaa111";

    [Fact]
    public void A_valid_review_parses_into_facts_for_the_head_commit()
    {
        const string json = """
            { "runId": 1, "verdict": "changes", "round": 2, "summary": "s", "costUsd": 0.31,
              "findings": [ { "severity": "important", "file": "Views/Start.cshtml", "line": 4, "problem": "p", "scenario": "x" },
                            { "severity": "minor", "file": "a", "line": 1, "problem": "p", "scenario": "x" } ] }
            """;

        var review = AgentResults.ParseReview(json, Head, 1)!;

        Assert.Equal(("changes", 2, 1, Head, 0.31), (review.Verdict, review.Round, review.ImportantFindings, review.HeadSha, review.CostUsd));
    }

    [Fact]
    public void A_review_that_approves_but_lists_an_important_finding_is_taken_as_escalate()
    {
        const string json = """{ "runId": 1, "verdict": "approve", "round": 1, "findings": [ { "severity": "important", "problem": "p" } ] }""";

        var review = AgentResults.ParseReview(json, Head, 1)!;

        Assert.Equal(("escalate", 1), (review.Verdict, review.ImportantFindings));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("""{ "runId": 1, "round": 1 }""")]
    [InlineData("""{ "runId": 1, "verdict": "looks-fine" }""")]
    [InlineData("""{ "runId": 1, "verdict": 7 }""")]
    public void A_review_that_is_missing_or_unusable_is_null(string? json)
    {
        Assert.Null(AgentResults.ParseReview(json, Head, 1));
    }

    [Fact]
    public void A_review_without_findings_or_cost_still_parses_and_unknown_fields_are_ignored()
    {
        var review = AgentResults.ParseReview("""{ "runId": 1, "verdict": "approve", "extra": { "a": 1 } }""", Head, 1)!;

        Assert.Equal(("approve", 0, 0, 0.0), (review.Verdict, review.ImportantFindings, review.Round, review.CostUsd));
    }

    [Fact]
    public void A_valid_writer_result_parses_and_a_cannot_keeps_its_reason()
    {
        var done = AgentResults.ParseWriter("""{ "runId": 1, "status": "done", "summarySv": "Klart.", "pages": ["/", "/om"], "costUsd": 0.5 }""", 1)!;
        var cannot = AgentResults.ParseWriter("""{ "runId": 1, "status": "cannot", "reason": "Needs a schema change." }""", 1)!;

        Assert.Equal(("done", "Klart.", 2, 0.5), (done.Status, done.SummarySv, done.Pages.Count, done.CostUsd));
        Assert.Equal(("cannot", "Needs a schema change."), (cannot.Status, cannot.Reason));
    }

    [Fact]
    public void A_writer_summary_over_400_characters_is_cut()
    {
        var json = $$"""{ "runId": 1, "status": "done", "summarySv": "{{new string('a', 900)}}" }""";

        Assert.Equal(400, AgentResults.ParseWriter(json, 1)!.SummarySv.Length);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not json")]
    [InlineData("""{ "runId": 1, "status": "maybe" }""")]
    [InlineData("""{ "runId": 1, "summarySv": "x" }""")]
    public void A_writer_result_that_is_missing_or_unusable_is_null(string? json)
    {
        Assert.Null(AgentResults.ParseWriter(json, 1));
    }

    // A ticket's branch and pull request outlive a run, so a rerun finds the results of the run before it on the same commit.
    [Theory]
    [InlineData("""{ "runId": 2, "verdict": "approve" }""")]
    [InlineData("""{ "verdict": "approve" }""")]
    [InlineData("""{ "runId": "1", "verdict": "approve" }""")]
    [InlineData("""{ "runId": 1.5, "verdict": "approve" }""")]
    [InlineData("""{ "runId": null, "verdict": "approve" }""")]
    public void A_review_that_is_not_for_this_run_is_null(string json)
    {
        Assert.Null(AgentResults.ParseReview(json, Head, 1));
    }

    [Theory]
    [InlineData("""{ "runId": 2, "status": "done" }""")]
    [InlineData("""{ "status": "done" }""")]
    [InlineData("""{ "runId": "1", "status": "done" }""")]
    [InlineData("""{ "runId": null, "status": "done" }""")]
    public void A_writer_result_that_is_not_for_this_run_is_null(string json)
    {
        Assert.Null(AgentResults.ParseWriter(json, 1));
    }
}
