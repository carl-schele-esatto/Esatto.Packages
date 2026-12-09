using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Xml;
using System.Xml.Linq;
using Microsoft.Extensions.Options;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>A Tic-Tac project (only what the options need: an id to choose by and a name to show).</summary>
public sealed record TicTacProject(string Id, string Name, bool IsActive);

/// <summary>An activity of a Tic-Tac project, the thing time is booked on.</summary>
public sealed record TicTacActivity(string Id, string Name, bool IsActive);

/// <summary>
/// A Tic-Tac call failed. <see cref="Transient"/> means trying again later may work. The message never holds the API code: whatever
/// came from Tic-Tac has it blanked out.
/// </summary>
public sealed class TicTacException(string message, int? statusCode, bool transient) : Exception(message)
{
    /// <summary>The HTTP status, or null when there was no answer (or no readable one).</summary>
    public int? StatusCode { get; } = statusCode;

    public bool Transient { get; } = transient;
}

/// <summary>Tic-Tac Mobile's REST API as far as the board needs it. Every call takes the API code of the account to act in.</summary>
public interface ITicTacClient
{
    /// <summary>The API's greeting: a cheap way to check that the code is accepted.</summary>
    Task<string> HelloAsync(string apiCode, CancellationToken ct);

    Task<IReadOnlyList<TicTacProject>> GetProjectsAsync(string apiCode, CancellationToken ct);

    /// <summary>A project's activities, asked every time (never cached), so one made a moment ago is found.</summary>
    Task<IReadOnlyList<TicTacActivity>> GetActivitiesAsync(string apiCode, string projectId, CancellationToken ct);

    /// <summary>Makes an active activity on the project, with Tic-Tac's defaults for everything else, and returns its id.</summary>
    Task<string> CreateActivityAsync(string apiCode, string projectId, string name, CancellationToken ct);
}

/// <summary>
/// Talks to Tic-Tac with the API code as a bearer token. Adapted from Esatto.Maintenance's client: projects are only documented as XML and
/// the JSON shapes only in part, so reading is forgiving (case-insensitive names, a wrapper object or a bare array, ids and flags as text
/// or numbers) and an answer it cannot read is a clear non-transient error, not an empty list.
/// </summary>
public sealed class TicTacClient(HttpClient http, IOptions<TicTacOptions> options) : ITicTacClient
{
    private const int MaxMessageAnswer = 300;

    public async Task<string> HelloAsync(string apiCode, CancellationToken ct)
    {
        using var json = ParseJson(await SendAsync(HttpMethod.Get, "v1/hello", apiCode, "application/json", null, ct), apiCode);
        return Cut(Redact(Text(Property(json.RootElement, "HelloFromTicTacAPI")) ?? throw Unreadable("hello"), apiCode));
    }

    public async Task<IReadOnlyList<TicTacProject>> GetProjectsAsync(string apiCode, CancellationToken ct) =>
        ReadProjects(await SendAsync(HttpMethod.Get, "v1/projects", apiCode, "application/xml", null, ct), apiCode);

    public async Task<IReadOnlyList<TicTacActivity>> GetActivitiesAsync(string apiCode, string projectId, CancellationToken ct)
    {
        using var json = ParseJson(await SendActivitiesAsync(apiCode, projectId, ct), apiCode);
        return Items(json.RootElement, "activities", "activities").Select(item => new TicTacActivity(
            ActivityId(item) ?? throw Unreadable("activities"),
            Text(Property(item, "name")) ?? "",
            Flag(Property(item, "isActive")))).ToList();
    }

    public async Task<string> CreateActivityAsync(string apiCode, string projectId, string name, CancellationToken ct)
    {
        // Every field of Tic-Tac's own sample, set as a default activity: Tic-Tac answered 500 to a body with only the project, the name and
        // the active flag (found by Esatto.Maintenance). Type work hours, priced by the project, rate 0.
        var body = JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["projectId"] = projectId,
            ["name"] = name,
            ["description"] = "",
            ["hourRate"] = 0.0,
            ["otherCurrHourRate"] = 0.0,
            ["accountNumber"] = "",
            ["isActive"] = true,
            ["type"] = "WORKHOURS",
            ["priceMode"] = "PRICE_IN_PROJECT",
            ["priceListId"] = "",
        });
        using var json = ParseJson(await SendAsync(HttpMethod.Post, "v1/activities", apiCode, "application/json", body, ct), apiCode);
        var id = Text(Property(json.RootElement, "activityId"));
        return string.IsNullOrWhiteSpace(id) ? throw Unreadable("activities") : id;
    }

    private Task<string> SendActivitiesAsync(string apiCode, string projectId, CancellationToken ct) =>
        SendAsync(HttpMethod.Get, $"v1/activities?projectId={Uri.EscapeDataString(projectId)}", apiCode, "application/json", null, ct);

    /// <summary>The request as a message names it: the method and the resource, without the query.</summary>
    private static string Request(HttpMethod method, string path) => $"{method.Method} {path.Split('?')[0]}";

    /// <summary>
    /// The address of a call. The API code is a bearer token, so it goes only over https, or to this computer (a stand-in used in testing):
    /// an address configured as http to anywhere else would send it in the clear.
    /// </summary>
    private string Url(string path)
    {
        var baseUrl = string.IsNullOrWhiteSpace(options.Value.BaseUrl) ? TicTacConstants.DefaultBaseUrl : options.Value.BaseUrl;
        var safe = Uri.TryCreate(baseUrl, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || (uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback));
        if (!safe) throw new TicTacException("The Tic-Tac address is not an https address, so the API code is not sent to it.", null, false);

        return (baseUrl.EndsWith('/') ? baseUrl : baseUrl + "/") + path;
    }

    private async Task<string> SendAsync(HttpMethod method, string path, string apiCode, string accept, string? jsonBody, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, Url(path));
        try
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiCode);
        }
        catch (FormatException)
        {
            // Its own text quotes the value it refused: the code. Nothing is said about it but that it cannot be sent.
            throw new TicTacException("The Tic-Tac API code has characters that cannot be sent in a request. Enter it again.", null, false);
        }

        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue(accept));
        if (jsonBody is not null) request.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");

        try
        {
            using var response = await http.SendAsync(request, ct);
            var answer = await response.Content.ReadAsStringAsync(ct);
            if (response.IsSuccessStatusCode) return answer;

            var status = (int)response.StatusCode;
            var shown = Redact(answer, apiCode).Trim();
            if (shown.Length > MaxMessageAnswer) shown = shown[..MaxMessageAnswer];

            var transient = status is 408 or 429 || status >= 500;
            throw new TicTacException($"Tic-Tac answered {status} ({(HttpStatusCode)status}) to {Request(method, path)}: {shown}", status, transient);
        }
        catch (Exception exception) when (exception is HttpRequestException || (exception is TaskCanceledException && !ct.IsCancellationRequested))
        {
            // Only the kind of exception: its own text could hold the address with the code, and says nothing more.
            throw new TicTacException($"Tic-Tac did not answer {Request(method, path)}: {exception.GetType().Name}", null, true);
        }
    }

    /// <summary>
    /// The text with every occurrence of the API code replaced by <c>***</c>, blanked before any cut so not even the start is left. The code
    /// is also blanked as it is spelled when an answer echoes it in a URL, in JSON or in HTML.
    /// </summary>
    private static string Redact(string text, string? apiCode)
    {
        if (string.IsNullOrEmpty(apiCode)) return text;

        var spellings = new[] { apiCode, Uri.EscapeDataString(apiCode), apiCode.Replace("/", "\\/"), JsonEncodedText.Encode(apiCode).ToString(), WebUtility.HtmlEncode(apiCode) }
            .Where(spelling => spelling.Length > 0)
            .Distinct()
            .OrderByDescending(spelling => spelling.Length);

        foreach (var spelling in spellings) text = text.Replace(spelling, "***", StringComparison.Ordinal);
        return text;
    }

    private static TicTacException Unreadable(string what) => new($"Tic-Tac gave an answer about {what} that could not be read.", null, false);

    private static JsonDocument ParseJson(string answer, string apiCode)
    {
        try
        {
            return JsonDocument.Parse(answer);
        }
        catch (JsonException)
        {
            throw new TicTacException($"Tic-Tac gave an answer that is not JSON: {Cut(Redact(answer, apiCode))}", null, false);
        }
    }

    private static string Cut(string text) => text.Length > 100 ? text[..100] : text;

    private static IReadOnlyList<TicTacProject> ReadProjects(string answer, string apiCode)
    {
        XDocument document;
        try
        {
            document = XDocument.Parse(answer);
        }
        catch (XmlException)
        {
            throw new TicTacException($"Tic-Tac gave a projects answer that is not XML: {Cut(Redact(answer, apiCode))}", null, false);
        }

        var projects = document.Descendants().Where(element => Is(element, "TicTacProject")).ToList();
        if (projects.Count == 0 && !Is(document.Root!, "TicTacProjects")) throw Unreadable("projects");

        return projects.Select(project => new TicTacProject(
            Child(project, "projid") ?? throw Unreadable("projects"),
            Child(project, "name") ?? "",
            Flag(Child(project, "isActive")))).ToList();
    }

    private static bool Is(XElement element, string name) => string.Equals(element.Name.LocalName, name, StringComparison.OrdinalIgnoreCase);

    private static string? Child(XElement parent, string name) => parent.Elements().FirstOrDefault(element => Is(element, name))?.Value.Trim();

    private static string? ActivityId(JsonElement item) => Text(Property(item, "actid")) ?? Text(Property(item, "activityId"));

    /// <summary>The rows of an answer: the array under <paramref name="wrapper"/> (any case), or the answer itself when it is an array.</summary>
    private static IEnumerable<JsonElement> Items(JsonElement root, string wrapper, string what)
    {
        JsonElement? list = root.ValueKind == JsonValueKind.Array ? root : Property(root, wrapper);
        return list is { ValueKind: JsonValueKind.Array } array
            ? array.EnumerateArray().Where(item => item.ValueKind == JsonValueKind.Object).ToList()
            : throw Unreadable(what);
    }

    private static JsonElement? Property(JsonElement element, string name)
    {
        if (element.ValueKind != JsonValueKind.Object) return null;

        foreach (var property in element.EnumerateObject())
            if (string.Equals(property.Name, name, StringComparison.OrdinalIgnoreCase))
                return property.Value;

        return null;
    }

    private static string? Text(JsonElement? value) => value switch
    {
        { ValueKind: JsonValueKind.String } text => text.GetString(),
        { ValueKind: JsonValueKind.Number } number => number.GetRawText(),
        _ => null,
    };

    private static bool Flag(JsonElement? value) =>
        value is { ValueKind: JsonValueKind.True } || (Text(value) is { } text && Flag(text));

    private static bool Flag(string? text) => string.Equals(text?.Trim(), "true", StringComparison.OrdinalIgnoreCase) || text?.Trim() == "1";
}
