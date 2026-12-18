using System.Net;
using System.Net.Sockets;
using System.Text;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// A small SMTP server on the loopback address, for testing the real transport without a mail server: no encryption (it does not offer
/// STARTTLS), AUTH PLAIN when <see cref="ExpectedPassword"/> is set, and it keeps what it was told. It can also accept a connection and
/// never say anything (<c>silent</c>), as a server that hangs.
/// </summary>
public sealed class StubSmtpServer : IDisposable
{
    private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
    private readonly CancellationTokenSource _stop = new();
    private readonly bool _silent;
    private readonly object _lock = new();
    private readonly List<string> _commands = [];
    private readonly List<string> _recipients = [];

    public StubSmtpServer(string? expectedUser = null, string? expectedPassword = null, bool silent = false)
    {
        ExpectedUser = expectedUser;
        ExpectedPassword = expectedPassword;
        _silent = silent;
        _listener.Start();
        _ = Task.Run(AcceptAsync);
    }

    public int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;

    public string? ExpectedUser { get; }

    public string? ExpectedPassword { get; }

    /// <summary>The user name and password of the AUTH PLAIN the server saw (null if there was none), whether or not they were right.</summary>
    public (string User, string Password)? Credentials { get; private set; }

    public string? MailFrom { get; private set; }

    public IReadOnlyList<string> Recipients { get { lock (_lock) return _recipients.ToList(); } }

    /// <summary>The message as it was sent (headers and body, the dots un-stuffed); null if no message was sent.</summary>
    public string? Data { get; private set; }

    /// <summary>The command lines the server got, in order.</summary>
    public IReadOnlyList<string> Commands { get { lock (_lock) return _commands.ToList(); } }

    private async Task AcceptAsync()
    {
        try
        {
            while (!_stop.IsCancellationRequested)
            {
                var client = await _listener.AcceptTcpClientAsync(_stop.Token);
                _ = Task.Run(() => ServeAsync(client));
            }
        }
        catch (Exception) when (_stop.IsCancellationRequested)
        {
        }
    }

    private async Task ServeAsync(TcpClient client)
    {
        using (client)
        {
            try
            {
                if (_silent)
                {
                    await Task.Delay(Timeout.Infinite, _stop.Token);
                    return;
                }

                var stream = client.GetStream();
                using var reader = new StreamReader(stream, Encoding.Latin1, false, 1024, leaveOpen: true);
                async Task Say(string text) => await stream.WriteAsync(Encoding.ASCII.GetBytes(text + "\r\n"), _stop.Token);

                await Say("220 stub ESMTP ready");
                while (await reader.ReadLineAsync(_stop.Token) is { } line)
                {
                    lock (_lock) _commands.Add(line.StartsWith("AUTH", StringComparison.OrdinalIgnoreCase) ? "AUTH …" : line);
                    var verb = line.ToUpperInvariant();

                    if (verb.StartsWith("EHLO") || verb.StartsWith("HELO"))
                        await Say(ExpectedPassword is null ? "250 stub" : "250-stub\r\n250 AUTH PLAIN");
                    else if (verb.StartsWith("AUTH PLAIN"))
                        await Say(await CheckCredentialsAsync(line[10..].Trim(), reader, Say));
                    else if (verb.StartsWith("MAIL FROM:"))
                    {
                        MailFrom = Between(line);
                        await Say("250 ok");
                    }
                    else if (verb.StartsWith("RCPT TO:"))
                    {
                        lock (_lock) _recipients.Add(Between(line));
                        await Say("250 ok");
                    }
                    else if (verb == "DATA")
                    {
                        await Say("354 go ahead");
                        var data = new StringBuilder();
                        while (await reader.ReadLineAsync(_stop.Token) is { } dataLine && dataLine != ".")
                            data.Append(dataLine.StartsWith("..", StringComparison.Ordinal) ? dataLine[1..] : dataLine).Append("\r\n");
                        Data = data.ToString();
                        await Say("250 2.0.0 queued");
                    }
                    else if (verb == "QUIT")
                    {
                        await Say("221 bye");
                        return;
                    }
                    else
                        await Say("250 ok");
                }
            }
            catch (Exception) when (_stop.IsCancellationRequested || !client.Connected)
            {
            }
            catch (IOException)
            {
            }
        }
    }

    private async Task<string> CheckCredentialsAsync(string argument, StreamReader reader, Func<string, Task> say)
    {
        if (argument.Length == 0)
        {
            await say("334 ");
            argument = await reader.ReadLineAsync(_stop.Token) ?? string.Empty;
        }

        var parts = Encoding.UTF8.GetString(Convert.FromBase64String(argument)).Split('\0'); // authorization id, user, password
        Credentials = (parts[1], parts[2]);
        return parts[1] == ExpectedUser && parts[2] == ExpectedPassword ? "235 2.7.0 Authentication successful" : "535 5.7.8 Authentication credentials invalid";
    }

    private static string Between(string line) => line[(line.IndexOf('<') + 1)..line.IndexOf('>')];

    public void Dispose()
    {
        _stop.Cancel();
        _listener.Stop();
        _stop.Dispose();
    }
}
