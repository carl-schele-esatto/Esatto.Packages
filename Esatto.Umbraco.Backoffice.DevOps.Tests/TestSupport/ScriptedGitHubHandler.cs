using System.Net;
using System.Text;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// A stand-in for api.github.com under <see cref="HttpClient"/>. Routes are scripted by method and the start of the path and query; the
/// answers of a route are given in order and the last one repeats. A request nobody scripted fails the test loudly instead of returning
/// something plausible.
/// </summary>
public sealed class ScriptedGitHubHandler : HttpMessageHandler
{
    public sealed record Recorded(HttpMethod Method, string PathAndQuery, string? Authorization, string Body, IReadOnlyDictionary<string, string> Headers);

    private sealed class Route(HttpMethod method, string prefix)
    {
        public HttpMethod Method { get; } = method;
        public string Prefix { get; } = prefix;
        public List<Func<HttpRequestMessage, HttpResponseMessage>> Answers { get; } = [];
        public int Next { get; set; }
    }

    private readonly List<Route> _routes = [];

    public List<Recorded> Requests { get; } = [];

    /// <summary>When set, every request throws this instead of being answered (a network failure).</summary>
    public Exception? Throw { get; set; }

    /// <summary>The route of a request, created on first use.</summary>
    private Route RouteFor(HttpMethod method, string prefix)
    {
        var route = _routes.FirstOrDefault(existing => existing.Method == method && existing.Prefix == prefix);
        if (route is null) _routes.Add(route = new Route(method, prefix));
        return route;
    }

    /// <summary>Adds an answer to the route (the first request gets the first answer, and so on; the last repeats).</summary>
    public ScriptedGitHubHandler On(HttpMethod method, string pathAndQueryStart, HttpStatusCode status, string? json = null, params (string Name, string Value)[] headers)
    {
        RouteFor(method, pathAndQueryStart).Answers.Add(_ =>
        {
            var response = new HttpResponseMessage(status) { Content = new StringContent(json ?? string.Empty, Encoding.UTF8, "application/json") };
            foreach (var (name, value) in headers)
                if (!response.Headers.TryAddWithoutValidation(name, value))
                    response.Content.Headers.TryAddWithoutValidation(name, value);
            return response;
        });
        return this;
    }

    /// <summary>The same, but the answer is made from the request (to echo something back).</summary>
    public ScriptedGitHubHandler On(HttpMethod method, string pathAndQueryStart, Func<HttpRequestMessage, HttpResponseMessage> answer)
    {
        RouteFor(method, pathAndQueryStart).Answers.Add(answer);
        return this;
    }

    public IEnumerable<Recorded> To(HttpMethod method, string pathAndQueryStart) =>
        Requests.Where(request => request.Method == method && request.PathAndQuery.StartsWith(pathAndQueryStart, StringComparison.Ordinal));

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var body = request.Content is null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken);
        var headers = request.Headers.ToDictionary(header => header.Key, header => string.Join(",", header.Value), StringComparer.OrdinalIgnoreCase);
        Requests.Add(new Recorded(request.Method, request.RequestUri!.PathAndQuery, request.Headers.Authorization?.ToString(), body, headers));

        cancellationToken.ThrowIfCancellationRequested();
        if (Throw is not null) throw Throw;

        var pathAndQuery = request.RequestUri.PathAndQuery;
        var route = _routes.Where(candidate => candidate.Method == request.Method && pathAndQuery.StartsWith(candidate.Prefix, StringComparison.Ordinal))
            .OrderByDescending(candidate => candidate.Prefix.Length)
            .FirstOrDefault();
        if (route is null || route.Answers.Count == 0)
            throw new InvalidOperationException($"Nobody scripted {request.Method} {pathAndQuery}.");

        return route.Answers[Math.Min(route.Next++, route.Answers.Count - 1)](request);
    }
}
