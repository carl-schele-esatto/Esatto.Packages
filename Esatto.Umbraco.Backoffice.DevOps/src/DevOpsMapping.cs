namespace Esatto.Umbraco.Backoffice.DevOps;

internal static class DevOpsMapping
{
    /// <param name="names">Display names by user key; an author missing from it shows as <see cref="DevOpsConstants.UnknownUser"/>.</param>
    /// <param name="current">The signed-in user, the only one who may edit or delete the comment.</param>
    public static CommentView ToView(this DevOpsCommentEntity comment, IReadOnlyDictionary<Guid, string> names, Guid? current) =>
        new(
            comment.Id,
            comment.Text,
            comment.AuthorKey,
            names.GetValueOrDefault(comment.AuthorKey, DevOpsConstants.UnknownUser),
            comment.CreatedUtc,
            comment.UpdatedUtc,
            comment.UpdatedUtc > comment.CreatedUtc,
            current is { } me && comment.AuthorKey == me);
}
