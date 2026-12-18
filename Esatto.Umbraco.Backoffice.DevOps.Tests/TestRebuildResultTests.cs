using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>The parser of the <c>agent-test-rebuild</c> check run (contract C3). Like the others it fails closed: unusable means null.</summary>
public class TestRebuildResultTests
{
    [Fact]
    public void A_valid_result_maps_every_field()
    {
        const string json = """
            { "setId": "0123456789ab", "included": [12, 14],
              "conflicts": [ { "ticketId": 13, "reason": "conflicts with #12" } ],
              "deployed": true, "smoke": { "ok": true, "failedUrl": null } }
            """;

        var result = AgentResults.ParseTestRebuild(json)!;

        Assert.Equal(("0123456789ab", true, true, null), (result.SetId, result.Deployed, result.SmokeOk, result.FailedUrl));
        Assert.Equal([12, 14], result.Included);
        Assert.Equal([(13, "conflicts with #12")], result.Conflicts);
    }

    [Fact]
    public void A_smoke_failure_keeps_the_address_that_failed()
    {
        const string json = """{ "setId": "0123456789ab", "included": [12], "deployed": true, "smoke": { "ok": false, "failedUrl": "https://test.example.com/om-oss" } }""";

        var result = AgentResults.ParseTestRebuild(json)!;

        Assert.Equal((true, false, "https://test.example.com/om-oss"), (result.Deployed, result.SmokeOk, result.FailedUrl));
        Assert.Empty(result.Conflicts);
    }

    [Fact]
    public void A_set_that_did_not_deploy_needs_no_smoke_part_and_can_never_have_passed_it()
    {
        const string json = """{ "setId": "0123456789ab", "included": [12], "deployed": false }""";
        const string contradicting = """{ "setId": "0123456789ab", "included": [12], "deployed": false, "smoke": { "ok": true } }""";

        Assert.Equal((false, false), (AgentResults.ParseTestRebuild(json)!.Deployed, AgentResults.ParseTestRebuild(json)!.SmokeOk));
        Assert.False(AgentResults.ParseTestRebuild(contradicting)!.SmokeOk);
    }

    [Fact]
    public void An_empty_set_is_a_valid_result()
    {
        var result = AgentResults.ParseTestRebuild("""{ "setId": "0123456789ab", "included": [], "deployed": true, "smoke": { "ok": true } }""")!;

        Assert.Empty(result.Included);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("\"text\"")]
    [InlineData("{}")]
    [InlineData("""{ "included": [1], "deployed": true, "smoke": { "ok": true } }""")]                                    // no set id
    [InlineData("""{ "setId": "", "included": [1], "deployed": true, "smoke": { "ok": true } }""")]
    [InlineData("""{ "setId": "NOT-HEX!", "included": [1], "deployed": true, "smoke": { "ok": true } }""")]               // not a set id
    [InlineData("""{ "setId": "0123456789abcdef0123", "included": [1], "deployed": true, "smoke": { "ok": true } }""")]   // too long
    [InlineData("""{ "setId": "0123456789ab", "deployed": true, "smoke": { "ok": true } }""")]                           // no included
    [InlineData("""{ "setId": "0123456789ab", "included": "1", "deployed": true, "smoke": { "ok": true } }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [1, "2"], "deployed": true, "smoke": { "ok": true } }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [0], "deployed": true, "smoke": { "ok": true } }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [-3], "deployed": true, "smoke": { "ok": true } }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [1], "smoke": { "ok": true } }""")]                            // no deployed
    [InlineData("""{ "setId": "0123456789ab", "included": [1], "deployed": "yes", "smoke": { "ok": true } }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [1], "deployed": true }""")]                                    // deployed, but no word on the smoke check
    [InlineData("""{ "setId": "0123456789ab", "included": [1], "deployed": true, "smoke": { "ok": "yes" } }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [1], "deployed": true, "smoke": true }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [1], "conflicts": [ { "ticketId": "x", "reason": "r" } ], "deployed": true, "smoke": { "ok": true } }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [1], "conflicts": [ { "ticketId": 2 } ], "deployed": true, "smoke": { "ok": true } }""")]
    [InlineData("""{ "setId": "0123456789ab", "included": [1], "conflicts": "none", "deployed": true, "smoke": { "ok": true } }""")]
    public void Anything_unusable_is_null_never_a_guess(string? json)
    {
        Assert.Null(AgentResults.ParseTestRebuild(json));
    }

    [Fact]
    public void Repeats_are_dropped_and_a_ridiculous_number_of_changes_is_not_a_result()
    {
        var repeated = AgentResults.ParseTestRebuild("""{ "setId": "0123456789ab", "included": [3, 1, 3, 1], "deployed": true, "smoke": { "ok": true } }""")!;
        Assert.Equal([3, 1], repeated.Included);

        var many = string.Join(",", Enumerable.Range(1, 200));
        Assert.Null(AgentResults.ParseTestRebuild($$"""{ "setId": "0123456789ab", "included": [{{many}}], "deployed": true, "smoke": { "ok": true } }"""));
    }

    [Fact]
    public void Text_that_comes_through_a_model_is_made_one_line_and_cut()
    {
        var reason = "conflicts\nwith #12 " + new string('x', 500);
        var json = $$"""{ "setId": "0123456789ab", "included": [1], "conflicts": [ { "ticketId": 13, "reason": {{System.Text.Json.JsonSerializer.Serialize(reason)}} } ], "deployed": true, "smoke": { "ok": false, "failedUrl": {{System.Text.Json.JsonSerializer.Serialize("https://t.example.com/\r\n" + new string('y', 900))}} } }""";

        var result = AgentResults.ParseTestRebuild(json)!;

        Assert.DoesNotContain('\n', result.Conflicts[0].Reason);
        Assert.StartsWith("conflicts with #12 ", result.Conflicts[0].Reason);
        Assert.True(result.Conflicts[0].Reason.Length <= 200);
        Assert.DoesNotContain('\n', result.FailedUrl!);
        Assert.DoesNotContain('\r', result.FailedUrl!);
        Assert.True(result.FailedUrl!.Length <= 300);
    }
}
