using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using NSubstitute;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Security;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class DevOpsSectionAccessFilterTests
{
    private readonly IBackOfficeSecurityAccessor _accessor = Substitute.For<IBackOfficeSecurityAccessor>();
    private readonly IBackOfficeSecurity _security = Substitute.For<IBackOfficeSecurity>();

    public DevOpsSectionAccessFilterTests()
    {
        _accessor.BackOfficeSecurity.Returns(_security);
    }

    private void SignIn(params string[] allowedSections)
    {
        var user = Substitute.For<IUser>();
        user.AllowedSections.Returns(allowedSections);
        _security.CurrentUser.Returns(user);
    }

    private async Task<(ActionExecutingContext Context, bool NextRan)> Run()
    {
        var http = new DefaultHttpContext();
        var action = new ActionContext(http, new RouteData(), new ActionDescriptor());
        var executing = new ActionExecutingContext(action, new List<IFilterMetadata>(), new Dictionary<string, object?>(), new object());
        var nextRan = false;

        await new DevOpsSectionAccessFilter(_accessor).OnActionExecutionAsync(executing, () =>
        {
            nextRan = true;
            return Task.FromResult(new ActionExecutedContext(action, new List<IFilterMetadata>(), new object()));
        });

        return (executing, nextRan);
    }

    [Fact]
    public async Task Filter_answers_403_when_the_user_lacks_the_section()
    {
        SignIn("content", "media", "settings");

        var (context, nextRan) = await Run();

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<StatusCodeResult>(context.Result).StatusCode);
        Assert.False(nextRan);
    }

    [Fact]
    public async Task Filter_answers_403_when_nobody_is_signed_in()
    {
        _security.CurrentUser.Returns((IUser?)null);

        var (context, nextRan) = await Run();

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<StatusCodeResult>(context.Result).StatusCode);
        Assert.False(nextRan);
    }

    [Fact]
    public async Task Filter_answers_403_when_there_is_no_security_context_at_all()
    {
        _accessor.BackOfficeSecurity.Returns((IBackOfficeSecurity?)null);

        var (context, nextRan) = await Run();

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<StatusCodeResult>(context.Result).StatusCode);
        Assert.False(nextRan);
    }

    [Theory]
    [InlineData("Esatto.DevOps")]
    [InlineData("esatto.devops")]
    [InlineData("ESATTO.DEVOPS")]
    public async Task Filter_lets_the_request_through_for_a_user_with_the_section(string granted)
    {
        SignIn("content", granted);

        var (context, nextRan) = await Run();

        Assert.Null(context.Result);
        Assert.True(nextRan);
    }

    [Fact]
    public async Task Filter_does_not_accept_a_section_that_only_looks_similar()
    {
        SignIn("Esatto.DevOps2", "DevOps", "Esatto");

        var (context, nextRan) = await Run();

        Assert.IsType<StatusCodeResult>(context.Result);
        Assert.False(nextRan);
    }
}
