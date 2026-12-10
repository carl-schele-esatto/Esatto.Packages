using NPoco;
using Umbraco.Cms.Infrastructure.Persistence;
using Umbraco.Cms.Infrastructure.Scoping;
using Umbraco.Extensions;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The three tables, through NPoco inside an Umbraco scope. One scope per <see cref="InTransaction{T}"/>: it is completed
/// (committed) only when the work returns, so an exception anywhere rolls the whole operation back.
/// </summary>
public sealed class DevOpsStore(IScopeProvider scopeProvider) : IDevOpsStore
{
    public T InTransaction<T>(Func<IDevOpsData, T> work)
    {
        using var scope = scopeProvider.CreateScope();
        var result = work(new Data(scope));
        scope.Complete();
        return result;
    }

    private sealed class Data(IScope scope) : IDevOpsData
    {
        private IUmbracoDatabase Db => scope.Database;

        public IReadOnlyList<DevOpsColumnEntity> Columns() =>
            Db.Fetch<DevOpsColumnEntity>(
                scope.SqlContext.Sql().Select<DevOpsColumnEntity>().From<DevOpsColumnEntity>()
                    .OrderBy<DevOpsColumnEntity>(column => column.Position, column => column.Id));

        public DevOpsColumnEntity? Column(int id) =>
            Db.FirstOrDefault<DevOpsColumnEntity>(
                scope.SqlContext.Sql().Select<DevOpsColumnEntity>().From<DevOpsColumnEntity>()
                    .Where<DevOpsColumnEntity>(column => column.Id == id));

        public int Insert(DevOpsColumnEntity column) => column.Id = InsertRow(column);

        public void Update(DevOpsColumnEntity column) => UpdateRow(column, column.Id);

        public void DeleteColumn(int id) => DeleteRow<DevOpsColumnEntity>(id);

        public IReadOnlyList<DevOpsTicketCard> TicketCards() =>
            Db.Fetch<DevOpsTicketEntity>(
                    CardSelect().OrderBy<DevOpsTicketEntity>(ticket => ticket.ColumnId, ticket => ticket.Position, ticket => ticket.Id))
                .Select(ToCard).ToList();

        public IReadOnlyList<DevOpsTicketCard> TicketCardsInColumn(int columnId) =>
            Db.Fetch<DevOpsTicketEntity>(
                    CardSelect().Where<DevOpsTicketEntity>(ticket => ticket.ColumnId == columnId)
                        .OrderBy<DevOpsTicketEntity>(ticket => ticket.Position, ticket => ticket.Id))
                .Select(ToCard).ToList();

        public DevOpsTicketCard? TicketCard(int id) =>
            Db.FirstOrDefault<DevOpsTicketEntity>(CardSelect().Where<DevOpsTicketEntity>(ticket => ticket.Id == id)) is { } found
                ? ToCard(found)
                : null;

        public void SetPlacement(int ticketId, int columnId, int position)
        {
            var rows = Db.Execute(
                scope.SqlContext.Sql()
                    .Update<DevOpsTicketEntity>(update => update.Set(ticket => ticket.ColumnId, columnId).Set(ticket => ticket.Position, position))
                    .Where<DevOpsTicketEntity>(ticket => ticket.Id == ticketId));
            if (rows == 0)
                throw new InvalidOperationException($"{nameof(DevOpsTicketEntity)} {ticketId} is not in the database.");
        }

        // Only the columns a card shows: the description and acceptance criteria can hold pictures and are never read here.
        private Sql<ISqlContext> CardSelect() =>
            scope.SqlContext.Sql()
                .Select<DevOpsTicketEntity>(
                    ticket => ticket.Id, ticket => ticket.ColumnId, ticket => ticket.Position, ticket => ticket.Title,
                    ticket => ticket.AssigneeKey, ticket => ticket.TagsJson, ticket => ticket.Status, ticket => ticket.Effort, ticket => ticket.Priority)
                .From<DevOpsTicketEntity>();

        private static DevOpsTicketCard ToCard(DevOpsTicketEntity ticket) =>
            new(ticket.Id, ticket.ColumnId, ticket.Position, ticket.Title, ticket.AssigneeKey, ticket.TagsJson, ticket.Status, ticket.Effort, ticket.Priority);

        public DevOpsTicketEntity? Ticket(int id) =>
            Db.FirstOrDefault<DevOpsTicketEntity>(
                    scope.SqlContext.Sql().Select<DevOpsTicketEntity>().From<DevOpsTicketEntity>()
                        .Where<DevOpsTicketEntity>(ticket => ticket.Id == id)) is { } found
                ? AsUtc(found)
                : null;

        public int Insert(DevOpsTicketEntity ticket) => ticket.Id = InsertRow(ticket);

        public void Update(DevOpsTicketEntity ticket) => UpdateRow(ticket, ticket.Id);

        public void DeleteTicket(int id)
        {
            Db.Execute(
                scope.SqlContext.Sql().Delete<DevOpsCommentEntity>().Where<DevOpsCommentEntity>(comment => comment.TicketId == id));
            DeleteRow<DevOpsTicketEntity>(id);
        }

        public IReadOnlyList<DevOpsCommentEntity> Comments(int ticketId) =>
            Db.Fetch<DevOpsCommentEntity>(
                    scope.SqlContext.Sql().Select<DevOpsCommentEntity>().From<DevOpsCommentEntity>()
                        .Where<DevOpsCommentEntity>(comment => comment.TicketId == ticketId)
                        .OrderBy<DevOpsCommentEntity>(comment => comment.CreatedUtc, comment => comment.Id))
                .Select(AsUtc).ToList();

        public DevOpsCommentEntity? Comment(int id) =>
            Db.FirstOrDefault<DevOpsCommentEntity>(
                    scope.SqlContext.Sql().Select<DevOpsCommentEntity>().From<DevOpsCommentEntity>()
                        .Where<DevOpsCommentEntity>(comment => comment.Id == id)) is { } found
                ? AsUtc(found)
                : null;

        public int Insert(DevOpsCommentEntity comment) => comment.Id = InsertRow(comment);

        public void Update(DevOpsCommentEntity comment) => UpdateRow(comment, comment.Id);

        public void DeleteComment(int id) => DeleteRow<DevOpsCommentEntity>(id);

        private int InsertRow(object entity) => Convert.ToInt32(Db.Insert(entity));

        // Like the in-memory store the services are tested on: a write to a row that is not there is an error, not a no-op,
        // so a ticket deleted a moment ago by someone else rolls this request back instead of being quietly "saved".
        private void UpdateRow(object entity, int id)
        {
            if (Db.Update(entity) == 0)
                throw new InvalidOperationException($"{entity.GetType().Name} {id} is not in the database.");
        }

        private void DeleteRow<T>(int id)
        {
            if (Db.Delete<T>(id) == 0)
                throw new InvalidOperationException($"{typeof(T).Name} {id} is not in the database.");
        }

        // The columns hold UTC, but the database hands back DateTime with Kind=Unspecified, which JSON would serialise
        // without a "Z" and a browser would then read as local time.
        private static DevOpsTicketEntity AsUtc(DevOpsTicketEntity ticket)
        {
            ticket.CreatedUtc = DateTime.SpecifyKind(ticket.CreatedUtc, DateTimeKind.Utc);
            ticket.UpdatedUtc = DateTime.SpecifyKind(ticket.UpdatedUtc, DateTimeKind.Utc);
            return ticket;
        }

        private static DevOpsCommentEntity AsUtc(DevOpsCommentEntity comment)
        {
            comment.CreatedUtc = DateTime.SpecifyKind(comment.CreatedUtc, DateTimeKind.Utc);
            comment.UpdatedUtc = DateTime.SpecifyKind(comment.UpdatedUtc, DateTimeKind.Utc);
            return comment;
        }
    }
}
