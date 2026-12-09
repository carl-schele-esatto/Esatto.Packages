using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class DevOpsMigrationPlanTests
{
    [Fact]
    public void Migration_plan_creates_the_tables_then_adds_the_status_column_then_the_TicTac_tables()
    {
        var plan = new DevOpsMigrationPlan();

        // Umbraco also keeps a null entry in Transitions for the end of the chain; only real steps count.
        var steps = plan.Transitions.Values.Where(transition => transition is not null).ToList();
        Assert.Equal(3, steps.Count);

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

        Assert.Equal("add-tictac-tables", plan.FinalState);
    }

    [Fact]
    public void Migration_plan_key_is_the_package_name()
    {
        // The key names this package's row in Umbraco's migration state: changing it would make every site run the plan again.
        Assert.Equal("Esatto.Umbraco.Backoffice.DevOps", new DevOpsMigrationPlan().Name);
    }
}
