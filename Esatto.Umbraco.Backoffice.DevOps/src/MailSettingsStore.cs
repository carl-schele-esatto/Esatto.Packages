using Umbraco.Cms.Infrastructure.Scoping;
using Umbraco.Extensions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The mail settings table: one row, or none. Every call is one statement.</summary>
public interface IMailSettingsStore
{
    /// <summary>The one row, or null while nothing has been saved.</summary>
    MailSettingsEntity? Settings();

    /// <summary>Inserts the row when <c>Id</c> is 0 (and sets it), otherwise updates it.</summary>
    void Save(MailSettingsEntity settings);

    /// <summary>Removes the row, so the site's own mail settings are used again.</summary>
    void Delete();
}

public sealed class MailSettingsStore(IScopeProvider scopeProvider) : IMailSettingsStore
{
    public MailSettingsEntity? Settings() => Run(scope =>
        scope.Database.FirstOrDefault<MailSettingsEntity>(
                scope.SqlContext.Sql().Select<MailSettingsEntity>().From<MailSettingsEntity>().OrderBy<MailSettingsEntity>(settings => settings.Id)) is { } found
            ? AsUtc(found)
            : null);

    public void Save(MailSettingsEntity settings) => Run(scope =>
    {
        if (settings.Id == 0) settings.Id = Convert.ToInt32(scope.Database.Insert(settings));
        else if (scope.Database.Update(settings) == 0) throw new InvalidOperationException($"{nameof(MailSettingsEntity)} {settings.Id} is not in the database.");
        return 0;
    });

    public void Delete() => Run(scope => scope.Database.Execute(scope.SqlContext.Sql().Delete<MailSettingsEntity>()));

    private T Run<T>(Func<IScope, T> work)
    {
        using var scope = scopeProvider.CreateScope();
        var result = work(scope);
        scope.Complete();
        return result;
    }

    // The column holds UTC, but the database hands back DateTime with Kind=Unspecified.
    private static MailSettingsEntity AsUtc(MailSettingsEntity row)
    {
        row.UpdatedUtc = DateTime.SpecifyKind(row.UpdatedUtc, DateTimeKind.Utc);
        return row;
    }
}
