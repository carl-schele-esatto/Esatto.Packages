using Umbraco.Cms.Core;
using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Migrations;
using Umbraco.Cms.Core.Notifications;
using Umbraco.Cms.Core.Scoping;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Infrastructure.Migrations;
using Umbraco.Cms.Infrastructure.Migrations.Upgrade;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Migration plan for the DevOps tables. Umbraco remembers the plan's state under this key, so the key must never change.
/// A change to the tables later is a new step, never an edit of this one.
/// </summary>
public sealed class DevOpsMigrationPlan : MigrationPlan
{
    public DevOpsMigrationPlan() : base("Esatto.Umbraco.Backoffice.DevOps")
    {
        From(string.Empty)
            .To<CreateDevOpsTablesMigration>("create-devops-tables")
            .To<AddStatusColumnMigration>("add-status-column")
            .To<AddTicTacTablesMigration>("add-tictac-tables")
            .To<AddEffortColumnMigration>("add-effort-column")
            .To<AddPriorityColumnMigration>("add-priority-column")
            .To<AddNotificationTablesMigration>("add-notification-tables")
            .To<AddMailSettingsTableMigration>("add-mail-settings-table")
            .To<AddAgentTablesMigration>("add-agent-tables");
    }
}

/// <summary>Creates the three tables, each only if it is missing, so a re-run is safe.</summary>
public sealed class CreateDevOpsTablesMigration : AsyncMigrationBase
{
    public CreateDevOpsTablesMigration(IMigrationContext context) : base(context)
    {
    }

    protected override Task MigrateAsync()
    {
        if (!TableExists(DevOpsColumnEntity.TableName)) Create.Table<DevOpsColumnEntity>().Do();
        if (!TableExists(DevOpsTicketEntity.TableName)) Create.Table<DevOpsTicketEntity>().Do();
        if (!TableExists(DevOpsCommentEntity.TableName)) Create.Table<DevOpsCommentEntity>().Do();
        return Task.CompletedTask;
    }
}

/// <summary>
/// Adds the ticket status column to tables made before it existed. A site that is new gets the column from the step before
/// (the entity has it), so the check makes this step do nothing there. The column is nullable: null reads as Open.
/// </summary>
public sealed class AddStatusColumnMigration : AsyncMigrationBase
{
    public AddStatusColumnMigration(IMigrationContext context) : base(context)
    {
    }

    protected override Task MigrateAsync()
    {
        if (!ColumnExists(DevOpsTicketEntity.TableName, "status"))
            AddColumn<DevOpsTicketEntity>("status");
        return Task.CompletedTask;
    }
}

/// <summary>Creates the two TicTac tables (the options and the activities), each only if it is missing, so a re-run is safe.</summary>
public sealed class AddTicTacTablesMigration : AsyncMigrationBase
{
    public AddTicTacTablesMigration(IMigrationContext context) : base(context)
    {
    }

    protected override Task MigrateAsync()
    {
        if (!TableExists(TicTacSettingsEntity.TableName)) Create.Table<TicTacSettingsEntity>().Do();
        if (!TableExists(TicTacActivityEntity.TableName)) Create.Table<TicTacActivityEntity>().Do();
        return Task.CompletedTask;
    }
}

/// <summary>
/// Adds the ticket effort (story points) column to tables made before it existed. A site that is new gets the column from the first step
/// (the entity has it), so the check makes this step do nothing there. The column is nullable: null is not estimated.
/// </summary>
/// <summary>The two notification tables, for sites that already have the board; a site that is new gets them in turn with the rest.</summary>
public sealed class AddNotificationTablesMigration : AsyncMigrationBase
{
    public AddNotificationTablesMigration(IMigrationContext context) : base(context)
    {
    }

    protected override Task MigrateAsync()
    {
        if (!TableExists(NotificationRuleEntity.TableName)) Create.Table<NotificationRuleEntity>().Do();
        if (!TableExists(NotificationMailEntity.TableName)) Create.Table<NotificationMailEntity>().Do();
        return Task.CompletedTask;
    }
}

public sealed class AddEffortColumnMigration : AsyncMigrationBase
{
    public AddEffortColumnMigration(IMigrationContext context) : base(context)
    {
    }

    protected override Task MigrateAsync()
    {
        if (!ColumnExists(DevOpsTicketEntity.TableName, "effort"))
            AddColumn<DevOpsTicketEntity>("effort");
        return Task.CompletedTask;
    }
}

/// <summary>
/// Adds the ticket priority column to tables made before it existed. A site that is new gets the column from the first step (the entity
/// has it), so the check makes this step do nothing there. The column is nullable: null is not set.
/// </summary>
public sealed class AddPriorityColumnMigration : AsyncMigrationBase
{
    public AddPriorityColumnMigration(IMigrationContext context) : base(context)
    {
    }

    protected override Task MigrateAsync()
    {
        if (!ColumnExists(DevOpsTicketEntity.TableName, "priority"))
            AddColumn<DevOpsTicketEntity>("priority");
        return Task.CompletedTask;
    }
}

/// <summary>The mail server settings table, only if it is missing, so a re-run is safe. A site that is new gets it in turn with the rest.</summary>
public sealed class AddMailSettingsTableMigration : AsyncMigrationBase
{
    public AddMailSettingsTableMigration(IMigrationContext context) : base(context)
    {
    }

    protected override Task MigrateAsync()
    {
        if (!TableExists(MailSettingsEntity.TableName)) Create.Table<MailSettingsEntity>().Do();
        return Task.CompletedTask;
    }
}

/// <summary>The two agent tables (the runs and the settings), each only if it is missing, so a re-run is safe. A site that is new gets them in turn with the rest.</summary>
public sealed class AddAgentTablesMigration : AsyncMigrationBase
{
    public AddAgentTablesMigration(IMigrationContext context) : base(context)
    {
    }

    protected override Task MigrateAsync()
    {
        if (!TableExists(AgentRunEntity.TableName)) Create.Table<AgentRunEntity>().Do();
        if (!TableExists(AgentSettingsEntity.TableName)) Create.Table<AgentSettingsEntity>().Do();
        return Task.CompletedTask;
    }
}

/// <summary>Runs <see cref="DevOpsMigrationPlan"/> when the site starts (and only when Umbraco is fully installed).</summary>
public sealed class RunDevOpsMigration(
    ICoreScopeProvider scopeProvider,
    IMigrationPlanExecutor executor,
    IKeyValueService keyValueService,
    IRuntimeState runtimeState) : INotificationAsyncHandler<UmbracoApplicationStartingNotification>
{
    public async Task HandleAsync(UmbracoApplicationStartingNotification notification, CancellationToken cancellationToken)
    {
        if (runtimeState.Level != RuntimeLevel.Run) return;

        await new Upgrader(new DevOpsMigrationPlan()).ExecuteAsync(executor, scopeProvider, keyValueService);
    }
}
