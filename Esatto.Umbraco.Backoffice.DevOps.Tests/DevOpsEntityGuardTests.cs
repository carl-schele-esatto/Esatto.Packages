using System.Reflection;
using NPoco;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The table and column names are the package's storage contract: a rename in a later change would silently orphan
/// every site's data (the migration only creates tables that are missing), so they are pinned here.
/// </summary>
public class DevOpsEntityGuardTests
{
    [Theory]
    [InlineData(typeof(DevOpsColumnEntity), "EsattoDevOpsColumns", "id,name,position")]
    [InlineData(typeof(DevOpsTicketEntity), "EsattoDevOpsTickets",
        "id,columnId,position,title,description,acceptanceCriteria,assigneeKey,tags,status,effort,priority,createdByKey,createdUtc,updatedUtc")]
    [InlineData(typeof(DevOpsCommentEntity), "EsattoDevOpsComments", "id,ticketId,authorKey,text,createdUtc,updatedUtc")]
    [InlineData(typeof(TicTacSettingsEntity), "EsattoDevOpsTicTacSettings", "id,enabled,projectId,projectName,apiCode")]
    [InlineData(typeof(TicTacActivityEntity), "EsattoDevOpsTicTacActivities",
        "id,ticketId,ticketTitle,projectId,projectName,activityId,name,state,error,createdUtc,changedUtc")]
    [InlineData(typeof(NotificationRuleEntity), "EsattoDevOpsNotificationRules", "id,eventKey,enabled,recipients,updatedUtc")]
    [InlineData(typeof(NotificationMailEntity), "EsattoDevOpsNotificationMails",
        "id,eventKey,ticketId,ticketTitle,recipient,subject,body,state,error,createdUtc,changedUtc")]
    [InlineData(typeof(MailSettingsEntity), "EsattoDevOpsMailSettings", "id,host,port,security,username,password,fromAddress,fromName,updatedUtc")]
    [InlineData(typeof(AgentRunEntity), "EsattoDevOpsAgentRuns",
        "id,ticketId,state,reason,branch,prNumber,headSha,writerWorkflowRunId,clientOkUtc,clientOkHeadSha,clientOkByKey,esattoAllowedTestUtc,joinedTestUtc,mergeSha,costWriterUsd,costReviewerUsd,round,createdUtc,updatedUtc,finishedUtc")]
    [InlineData(typeof(AgentSettingsEntity), "EsattoDevOpsAgentSettings",
        "id,repository,appId,installationId,privateKey,writerWorkflow,testRebuildWorkflow,testUrl,siteUrl,reviewMode,maxParallel,maxMinutes,maxUsd,rebuildBatchSeconds,smokePagesJson,updatedUtc")]
    public void Entities_keep_their_table_and_column_names(Type entity, string table, string columns)
    {
        Assert.Equal(table, entity.GetCustomAttribute<TableNameAttribute>()!.Value);

        var primaryKey = entity.GetCustomAttribute<PrimaryKeyAttribute>()!;
        Assert.Equal(("id", true), (primaryKey.Value, primaryKey.AutoIncrement));

        Assert.NotNull(entity.GetCustomAttribute<ExplicitColumnsAttribute>());

        // Every public property is mapped: none is silently left out of the table.
        var mapped = entity.GetProperties().Select(property => property.GetCustomAttribute<ColumnAttribute>()?.Name ?? $"(unmapped {property.Name})");
        Assert.Equal(columns.Split(',').Order(), mapped.Order());
    }

    [Fact]
    public void The_table_name_constants_match_the_attributes()
    {
        Assert.Equal("EsattoDevOpsColumns", DevOpsColumnEntity.TableName);
        Assert.Equal("EsattoDevOpsTickets", DevOpsTicketEntity.TableName);
        Assert.Equal("EsattoDevOpsComments", DevOpsCommentEntity.TableName);
        Assert.Equal("EsattoDevOpsTicTacSettings", TicTacSettingsEntity.TableName);
        Assert.Equal("EsattoDevOpsTicTacActivities", TicTacActivityEntity.TableName);
        Assert.Equal("EsattoDevOpsNotificationRules", NotificationRuleEntity.TableName);
        Assert.Equal("EsattoDevOpsNotificationMails", NotificationMailEntity.TableName);
        Assert.Equal("EsattoDevOpsMailSettings", MailSettingsEntity.TableName);
        Assert.Equal("EsattoDevOpsAgentRuns", AgentRunEntity.TableName);
        Assert.Equal("EsattoDevOpsAgentSettings", AgentSettingsEntity.TableName);
    }
}
