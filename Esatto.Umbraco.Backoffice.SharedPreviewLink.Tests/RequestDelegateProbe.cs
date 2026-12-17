using Microsoft.AspNetCore.Http;

namespace Esatto.Umbraco.Backoffice.SharedPreviewLink.Tests;

// Minimal RequestDelegate that records whether it ran.
internal sealed class RequestDelegateProbe
{
    public bool WasCalled { get; private set; }
    public Task Invoke(HttpContext context)
    {
        WasCalled = true;
        return Task.CompletedTask;
    }
}
