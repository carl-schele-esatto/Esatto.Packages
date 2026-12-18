using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class DevOpsMigrationPlanTests
{
    [Fact]
    public void Migration_plan_creates_the_tables_then_adds_the_status_column_then_the_TicTac_tables_then_the_effort_column_then_the_priority_column_then_the_notification_tables_then_the_mail_settings_table()
    {
        var plan = new DevOpsMigrationPlan();

        // Umbraco also keeps a null entry in Transitions for the end of the chain; only real steps count.
        var steps = plan.Transitions.Values.Where(transition => transition is not null).ToList();
        Assert.Equal(8, steps.Count);

        var create = plan.Transitions[string.Empty]!;
        Assert.Equal("create-devops-tables", create.TargetState);
        Assert.Equal(typeof(CreateDevOpsTablesMigration), create.MigrationType);

        // A site that already has the tables (step one ran before status existed) gets the column from this step; a new site's
        // step one already created it, because the entity has it, and this step then does nothing.
        var addStatus = plan.Transitions["create-devops-tables"]!;
        Assert.Equal("add-status-column", addStatus.TargetState);
        Assert.Equal(typeof(AddStatusColumnMigration), addStatus.MigrationType);

        // The TicTac tables are one more step, for sites that already have the three before them; a new site runs all three in turn.
        var addTicTac = plan.Transitions["add-status-column"]!;
        Assert.Equal("add-tictac-tables", addTicTac.TargetState);
        Assert.Equal(typeof(AddTicTacTablesMigration), addTicTac.MigrationType);

        // The effort column is one more step, for sites that already have everything before it; a new site's first step already
        // created it (the entity has it), and this step then does nothing.
        var addEffort = plan.Transitions["add-tictac-tables"]!;
        Assert.Equal("add-effort-column", addEffort.TargetState);
        Assert.Equal(typeof(AddEffortColumnMigration), addEffort.MigrationType);

        // And the priority column is the step after that, the same way.
        var addPriority = plan.Transitions["add-effort-column"]!;
        Assert.Equal("add-priority-column", addPriority.TargetState);
        Assert.Equal(typeof(AddPriorityColumnMigration), addPriority.MigrationType);

        // The notification tables are the last step: a site that already has the board gets them on its next start; a new site runs every step in turn.
        var addNotifications = plan.Transitions["add-priority-column"]!;
        Assert.Equal("add-notification-tables", addNotifications.TargetState);
        Assert.Equal(typeof(AddNotificationTablesMigration), addNotifications.MigrationType);

        // The mail server settings are the step after that, the same way.
        var addMailSettings = plan.Transitions["add-notification-tables"]!;
        Assert.Equal("add-mail-settings-table", addMailSettings.TargetState);
        Assert.Equal(typeof(AddMailSettingsTableMigration), addMailSettings.MigrationType);

        // The agent tables (the runs and the settings) are the last step, the same way.
        var addAgent = plan.Transitions["add-mail-settings-table"]!;
        Assert.Equal("add-agent-tables", addAgent.TargetState);
        Assert.Equal(typeof(AddAgentTablesMigration), addAgent.MigrationType);

        Assert.Equal("add-agent-tables", plan.FinalState);
    }

    [Fact]
    public void Migration_plan_key_is_the_package_name()
    {
        // The key names this package's row in Umbraco's migration state: changing it would make every site run the plan again.
        Assert.Equal("Esatto.Umbraco.Backoffice.DevOps", new DevOpsMigrationPlan().Name);
    }
}
