namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The numbers and names of the TicTac part of the board, in one place.</summary>
public static class TicTacConstants
{
    public const string DefaultBaseUrl = "https://www.tictacmobile.com/api/rest/";

    /// <summary>The longest activity name made: Tic-Tac shows the account's activity names cut at 39 characters (the same limit as Esatto.Maintenance).</summary>
    public const int MaxActivityNameLength = 39;

    /// <summary>The longest API code accepted. Tic-Tac's codes are bearer tokens of several hundred characters.</summary>
    public const int MaxCodeLength = 4000;

    public const int ProjectIdMaxLength = 64;
    public const int ProjectNameMaxLength = 200;
    public const int ActivityIdMaxLength = 64;
    public const int ActivityNameStorageMaxLength = 100;
    public const int StateMaxLength = 20;
    public const int ErrorMaxLength = 500;

    /// <summary>Data Protection purpose of the stored API code. Changing it makes every stored code unreadable.</summary>
    public const string CodePurpose = "Esatto.DevOps.TicTacApiCode.v1";

    /// <summary>The most activities the list shows, newest first.</summary>
    public const int ListLimit = 200;

    /// <summary>How often the background job looks for activities to make.</summary>
    public static readonly TimeSpan JobPeriod = TimeSpan.FromSeconds(5);

    /// <summary>How long a row may stay in <see cref="TicTacStates.Creating"/> before it is taken to have been interrupted (a crash during the call).</summary>
    public static readonly TimeSpan CreatingTimeout = TimeSpan.FromMinutes(5);
}

/// <summary>What has happened to an activity row. Stored as text, so a value is never renumbered.</summary>
public static class TicTacStates
{
    /// <summary>Waiting for the background job.</summary>
    public const string Pending = "Pending";

    /// <summary>Claimed by the job, the call to Tic-Tac under way.</summary>
    public const string Creating = "Creating";

    /// <summary>Tic-Tac refused or could not be reached; <c>error</c> says why. Can be tried again.</summary>
    public const string Failed = "Failed";

    /// <summary>The activity exists in Tic-Tac.</summary>
    public const string Created = "Created";
}

/// <summary>Settings read from configuration (<c>Esatto:DevOps:TicTac</c>). Only the address; the API code is entered in the TicTac tab.</summary>
public sealed class TicTacOptions
{
    public const string SectionName = "Esatto:DevOps:TicTac";

    /// <summary>Tic-Tac's REST address. Changed only to point a test site at a stand-in.</summary>
    public string BaseUrl { get; set; } = TicTacConstants.DefaultBaseUrl;
}
