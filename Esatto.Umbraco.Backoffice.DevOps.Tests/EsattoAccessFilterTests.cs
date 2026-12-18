using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Options;
using NSubstitute;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Security;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class EsattoAccessFilterTests
{
    private readonly IBackOfficeSecurityAccessor _accessor = Substitute.For<IBackOfficeSecurityAccessor>();
    private readonly IBackOfficeSecurity _security = Substitute.For<IBackOfficeSecurity>();
    private readonly EsattoAccessOptions _options = new();

    public EsattoAccessFilterTests()
    {
        _accessor.BackOfficeSecurity.Returns(_security);
    }

    private void SignIn(string[] groupAliases, params string[] sections)
    {
        // The groups are made first: NSubstitute cannot configure one substitute while another's Returns() is being set up.
        var groups = new List<IReadOnlyUserGroup>();
        foreach (var alias in groupAliases)
        {
            var group = Substitute.For<IReadOnlyUserGroup>();
            group.Alias.Returns(alias);
            groups.Add(group);
        }

        var user = Substitute.For<IUser>();
        user.AllowedSections.Returns(sections.Length == 0 ? [DevOpsConstants.SectionAlias] : sections);
        user.Groups.Returns(groups);
        _security.CurrentUser.Returns(user);
    }

    private async Task<(ActionExecutingContext Context, bool NextRan)> Run()
    {
        var http = new DefaultHttpContext();
        var action = new ActionContext(http, new RouteData(), new ActionDescriptor());
        var executing = new ActionExecutingContext(action, new List<IFilterMetadata>(), new Dictionary<string, object?>(), new object());
        var nextRan = false;

        await new EsattoAccessFilter(_accessor, Options.Create(_options)).OnActionExecutionAsync(executing, () =>
        {
            nextRan = true;
            return Task.FromResult(new ActionExecutedContext(action, new List<IFilterMetadata>(), new object()));
        });

        return (executing, nextRan);
    }

    private IDevOpsRoles Roles() => new DevOpsRoles(_accessor, Options.Create(_options));

    [Fact]
    public async Task A_user_in_the_Esatto_group_passes_and_is_Esatto()
    {
        SignIn(["editor", "admin"]);

        var (context, nextRan) = await Run();

        Assert.Null(context.Result);
        Assert.True(nextRan);
        Assert.True(Roles().IsEsatto);
    }

    [Fact]
    public async Task A_user_with_only_the_DevOps_section_is_a_client_and_gets_403()
    {
        SignIn(["editor", "clients"], DevOpsConstants.SectionAlias, "content");

        var (context, nextRan) = await Run();

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<StatusCodeResult>(context.Result).StatusCode);
        Assert.False(nextRan);
        Assert.False(Roles().IsEsatto);
    }

    [Fact]
    public async Task A_user_with_no_groups_at_all_gets_403()
    {
        SignIn([]);

        var (context, nextRan) = await Run();

        Assert.IsType<StatusCodeResult>(context.Result);
        Assert.False(nextRan);
        Assert.False(Roles().IsEsatto);
    }

    [Fact]
    public async Task Nobody_signed_in_gets_403_and_is_not_Esatto()
    {
        _security.CurrentUser.Returns((IUser?)null);

        var (context, nextRan) = await Run();

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<StatusCodeResult>(context.Result).StatusCode);
        Assert.False(nextRan);
        Assert.False(Roles().IsEsatto);
    }

    [Fact]
    public async Task No_security_context_at_all_gets_403_and_is_not_Esatto()
    {
        _accessor.BackOfficeSecurity.Returns((IBackOfficeSecurity?)null);

        var (context, nextRan) = await Run();

        Assert.IsType<StatusCodeResult>(context.Result);
        Assert.False(nextRan);
        Assert.False(Roles().IsEsatto);
    }

    [Theory]
    [InlineData("Admin")]
    [InlineData("ADMIN")]
    public async Task The_group_alias_is_matched_ignoring_case(string alias)
    {
        SignIn([alias]);

        var (_, nextRan) = await Run();

        Assert.True(nextRan);
        Assert.True(Roles().IsEsatto);
    }

    [Theory]
    [InlineData("admins")]
    [InlineData("administrator")]
    [InlineData("sysadmin")]
    [InlineData("")]
    public async Task A_group_that_only_looks_similar_does_not_count(string alias)
    {
        SignIn([alias]);

        var (_, nextRan) = await Run();

        Assert.False(nextRan);
        Assert.False(Roles().IsEsatto);
    }

    [Fact]
    public async Task A_changed_alias_in_the_options_is_honoured_and_the_default_stops_counting()
    {
        _options.EsattoGroupAlias = "esatto-staff";

        SignIn(["esatto-staff"]);
        Assert.True((await Run()).NextRan);
        Assert.True(Roles().IsEsatto);

        SignIn(["admin"]);
        Assert.False((await Run()).NextRan);
        Assert.False(Roles().IsEsatto);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task A_blank_alias_in_the_options_lets_nobody_in_rather_than_everybody(string? alias)
    {
        _options.EsattoGroupAlias = alias!;
        SignIn([""], "x");

        var (context, nextRan) = await Run();

        Assert.IsType<StatusCodeResult>(context.Result);
        Assert.False(nextRan);
        Assert.False(Roles().IsEsatto);
    }

    [Fact]
    public void The_default_is_the_built_in_administrators_group_and_the_options_section_is_pinned()
    {
        Assert.Equal("admin", new EsattoAccessOptions().EsattoGroupAlias);
        Assert.Equal("Esatto:DevOps", EsattoAccessOptions.SectionName);
    }
}
