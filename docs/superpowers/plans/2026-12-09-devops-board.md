# Esatto DevOps — package and Board (slice 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new package `Esatto.Umbraco.Backoffice.DevOps` that adds a DevOps section with a Kanban Board (tickets, columns you can add/rename/reorder/delete, rich-text description and acceptance criteria, comments) to an Umbraco 18 site, tried locally in Lindahls.

**Architecture:** A Razor class library (C#) owns three tables, a transactional store, four small services that hold every rule (columns, ordering, ownership, sanitizing) and one Management API controller gated by section permission. A Lit/TypeScript/Vite client registers the section, a Board section view, a ticket side panel and a board-settings dialog through a static `umbraco-package.json`. Logic lives in services and pure client modules so it is unit-tested; the screens are verified by hand in Lindahls.

**Tech Stack:** net10.0, Umbraco 18 (Api.Management 18.0.0 floor), NPoco + Umbraco migration plans, `HtmlSanitizer` (Ganss.Xss), xUnit 2.9.2 + NSubstitute 5.3.0, Lit + TypeScript 5.9 + Vite 7 + Vitest 2, `@umbraco-cms/backoffice` ^18.0.0.

**Spec:** [docs/superpowers/specs/2026-12-09-devops-board-design.md](../specs/2026-12-09-devops-board-design.md) — read it first; this plan only records what the spec leaves to decisions.

## Global Constraints

Repo root for all paths: `c:\src\Esatto.Packages`. Package folder `P` = `Esatto.Umbraco.Backoffice.DevOps/`, tests folder `T` = `Esatto.Umbraco.Backoffice.DevOps.Tests/`, client folder `C` = `P` + `Client/`.

- Umbraco 18, net10.0. Folder = csproj = PackageId = RootNamespace = AssemblyName = `Esatto.Umbraco.Backoffice.DevOps`. Razor SDK with `StaticWebAssetBasePath` `/`; the client is built by an MSBuild target running `npm run build`; MinVer versioning (inherited); sibling xUnit project `Esatto.Umbraco.Backoffice.DevOps.Tests` (net10.0, NSubstitute, characterization tests over the public surface, **no `InternalsVisibleTo`**, so every interface and service the tests touch is `public`).
- Namespace gotcha: inside `Esatto.Umbraco.*` an inline `Umbraco.Cms...` reference binds to `Esatto.Umbraco` and fails. Use short type names with `using` directives.
- Own tables created by an Umbraco migration plan with NPoco; must work on SQLite (local default) and SQL Server (Cloud, tested locally).
- Section alias `Esatto.DevOps`, label "DevOps", pathname `devops`. API route prefix `esatto/devops` under the Management API, group "Esatto DevOps". Access = section permission (`Umb.Condition.SectionUserPermission` in the manifest **and** a 403 filter in the API).
- UI strings are English localization keys `esattoDevOps_<key>` in `C/src/lang/en.ts`, registered as a `localization` extension for `en`. No Swedish file.
- **Never `git commit`, push or publish without Carl's explicit approval.** Every task ends with a Checkpoint step that reports and asks; it never commits by itself. Built client output under `P/wwwroot/App_Plugins/...` is committed in sibling packages, so it is part of what a commit would include.
- **Nothing may reach the Lindahls repo.** Lindahls' pipeline cannot restore an unpublished package. The only Lindahls changes allowed are the two untracked local files in Task 2, and only after Carl says yes.
- The package is a PoC: `IsPackable` false, no icon, no README, no Marketplace work.
- No hours, rates or prices anywhere on tickets.
- Limits and values (spec values verbatim; ones marked *plan* are this plan's decisions, flagged for Carl): column name trimmed, 1–50 characters, unique ignoring case; default columns **New, Active, Review, Done**; ticket title required, up to 255 characters; description and acceptance criteria up to 100,000 characters each after sanitizing (*plan*); tags up to 20 per ticket, each up to 30 characters, trimmed, unique ignoring case (*plan*); comment text 1–4,000 characters (*plan*); positions are dense integers 0..n-1 inside a column (*plan*); a move does not change a ticket's `UpdatedUtc` (*plan*); the Column dropdown in the ticket panel moves the ticket to the **top** of the chosen column (*plan*); dragging is disabled while the board filter is active (*plan*); closing the ticket panel with unsaved edits asks for confirmation (*plan*).

## Review Focus

The five inputs the spec implies but never states, most likely to bite first. Each has a named test in the task that owns the code.

1. **Hostile HTML in description / acceptance criteria** (`<script>`, `onerror=`, `javascript:` and `data:` links, `<iframe>`, unclosed tags) must be stored sanitized. Task 6: `Sanitizer_*` tests.
2. **Stale actions:** moving a ticket into a column someone just deleted, or opening, editing or deleting a ticket that is already gone, answers "not found" (404) and the client reloads the board instead of failing silently. Tasks 5 and 8: `*_throws_NotFound` / `Maps_NotFound_to_404`; Task 11 manual check.
3. **People who no longer exist:** an assignee or author key with no backoffice user shows as "Unknown user", never crashes the board; saving an unknown assignee is refused. Tasks 4 and 5: `*Unknown_user*`, `Update_rejects_an_unknown_assignee`.
4. **Column-name edge cases:** whitespace-only, 51 characters, names differing only by case or surrounding spaces, Swedish letters (`Åtgärd` vs `åtgärd`). Task 4: `Save_rejects_*`.
5. **Filter text with special characters or `#`:** `(`, `[`, `.*` must not throw; `#12` matches ticket 12 only, not 112 or a title containing "12". Task 9: `filterBoard` tests.

---

### Task 1: Scaffold the package, test project and client build

**Files:**
- Create: `P/Esatto.Umbraco.Backoffice.DevOps.csproj`, `P/src/DevOpsConstants.cs`, `P/src/DevOpsComposer.cs`
- Create: `C/package.json`, `C/tsconfig.json`, `C/vite.config.ts`, `C/public/umbraco-package.json`, `C/src/devops-board-view.element.ts`, `C/src/lang/en.ts`, `C/test/manifest.test.ts`
- Create: `T/Esatto.Umbraco.Backoffice.DevOps.Tests.csproj`, `T/ManifestContractTests.cs`

**Interfaces:**
- Produces: `public static class DevOpsConstants` with `const string SectionAlias = "Esatto.DevOps"`, `SectionPath = "devops"`, `ApiRoute = "esatto/devops"`, `ApiGroupName = "Esatto DevOps"`, `ColumnNameMaxLength = 50`, `TitleMaxLength = 255`, `RichTextMaxLength = 100_000`, `MaxTags = 20`, `TagMaxLength = 30`, `CommentMaxLength = 4_000`, `static readonly string[] DefaultColumns = ["New", "Active", "Review", "Done"]`.
- Produces: `public sealed class DevOpsComposer : IComposer` (empty `Compose` for now).

- [ ] **Step 1: Run the version guard.** Invoke skill `umbraco-cms-backoffice-skills:umbraco-version-guard` and confirm the target is Umbraco 18 (Lindahls runs 18.3.3). Stop and tell Carl if it says otherwise.
- [ ] **Step 2: Write the failing tests.**
  - `T/ManifestContractTests.cs`: `Manifest_registers_the_section_with_the_constant_alias` (reads `C/public/umbraco-package.json`, finds the extension of `type` `section`, asserts `alias == DevOpsConstants.SectionAlias` and `meta.pathname == DevOpsConstants.SectionPath`). Locate `C` by walking up from `AppContext.BaseDirectory` to the folder that contains `Esatto.Umbraco.Backoffice.DevOps/Client`.
  - `C/test/manifest.test.ts`: `section view is registered for the DevOps section` (a `sectionView` with `conditions[0].match === 'Esatto.DevOps'`); `every element or js path is under the package folder and ends in .js` (`/App_Plugins/Esatto.Umbraco.Backoffice.DevOps/...`); `every element path has a matching entry in vite.config.ts` (read the file as text, compare entry names).
- [ ] **Step 3: Run them and see them fail** — `dotnet test Esatto.Umbraco.Backoffice.DevOps.Tests` (compile error: no project) and `npm test` in `C` (no package.json).
- [ ] **Step 4: Create the package csproj** by copying `Esatto.Umbraco.Backoffice.AICosts/Esatto.Umbraco.Backoffice.AICosts.csproj` and changing: ids/namespace/assembly to `...DevOps`; `IsPackable` `false` with a comment "PoC, not published"; Description "A DevOps section with a Kanban board for an Umbraco site"; `PackageProjectUrl` `https://github.com/carl-schele-esatto/Esatto.Packages/tree/main/Esatto.Umbraco.Backoffice.DevOps`, `RepositoryUrl` and `RepositoryType` as in AICosts; remove `PackageReadmeFile`, `PackageIcon`, the README/icon `None` items and the AutoPush group; keep the `Client\**` content removal, the `BuildBackofficeClient` target, the Security-overrides group and the ImageSharp `NuGetAuditSuppress` group verbatim; package references: only `Umbraco.Cms.Api.Management` 18.0.0 plus the framework reference. Add `PackageReference Include="HtmlSanitizer"`: first run the read-only `dotnet list c:\src\Lindahls\Lindahls\Lindahls.csproj package --include-transitive` (restore first if it asks) and look for `HtmlSanitizer`; if Umbraco already brings it, reference that exact version, otherwise run `dotnet add` for the package project and keep the version it resolves.
- [ ] **Step 5: Create the test csproj** by copying `Esatto.Umbraco.Backoffice.AICosts.Tests/*.csproj` with the project reference changed, and add `Microsoft.Extensions.TimeProvider.Testing` 9.10.0.
- [ ] **Step 6: Create the client scaffold.** `C/package.json` and `C/tsconfig.json` copied from AICosts' client (name `esatto-umbraco-backoffice-devops`). `C/vite.config.ts`: lib mode, `formats: ['es']`, entries `devops-board-view` → `src/devops-board-view.element.ts` and `lang/en` → `src/lang/en.ts`, `outDir` `../wwwroot/App_Plugins/Esatto.Umbraco.Backoffice.DevOps`, `emptyOutDir: true`, `sourcemap: true`, `rollupOptions: { external: [/^@umbraco/], output: { chunkFileNames: '[name].js' } }` (no hashed chunk names, as SeoReport does). `C/public/umbraco-package.json`: `id` `Esatto.Umbraco.Backoffice.DevOps`; extensions: a `localization` (culture `en`, js `lang/en.js`); a `section` (alias `Esatto.DevOps`, `meta.label` `#esattoDevOps_sectionLabel`, `meta.pathname` `devops`, condition `Umb.Condition.SectionUserPermission` matching `Esatto.DevOps`); a `sectionView` (alias `Esatto.DevOps.Board`, element `/App_Plugins/Esatto.Umbraco.Backoffice.DevOps/devops-board-view.js`, `elementName` `esatto-devops-board-view`, label `#esattoDevOps_boardTab`, pathname `board`, an icon from Umbraco's set, condition `Umb.Condition.SectionAlias` matching `Esatto.DevOps`). `lang/en.ts` exports the `esattoDevOps_sectionLabel` ("DevOps") and `esattoDevOps_boardTab` ("Board") keys in the same shape as `Esatto.Umbraco.Backoffice.SeoReport/Client/src/lang/en.ts`. The board view is a placeholder `<uui-box headline="Board">` element.
- [ ] **Step 7: Run the tests and the build** — `dotnet test Esatto.Umbraco.Backoffice.DevOps.Tests` and, in `C`, `npm install`, `npm test`, `npm run build`. Expected: all pass; `P/wwwroot/App_Plugins/Esatto.Umbraco.Backoffice.DevOps/` contains `devops-board-view.js`, `lang/en.js`, `umbraco-package.json`.
- [ ] **Step 8: Checkpoint.** Report to Carl and ask whether to commit (suggested message: `Scaffold Esatto.Umbraco.Backoffice.DevOps package`). Do not commit unasked.

---

### Task 2: Try it in Lindahls, locally, without touching the Lindahls repo

**Files (outside this repo, untracked, only with Carl's approval):**
- Create: `c:\src\Lindahls\Lindahls\Directory.Build.targets`
- Modify: `c:\src\Lindahls\.git\info\exclude` (local-only ignore list, not part of the repo's content)

**Interfaces:** none.

- [ ] **Step 1: Ask Carl.** Say exactly which two files will be created or changed and why (Lindahls has no `Directory.Build.targets`, so MSBuild picks this one up next to the csproj with no tracked file changing). Wait for a yes.
- [ ] **Step 2: Create `Directory.Build.targets`** containing one `ItemGroup` with `<ProjectReference Include="..\..\Esatto.Packages\Esatto.Umbraco.Backoffice.DevOps\Esatto.Umbraco.Backoffice.DevOps.csproj" />`, and append the line `Lindahls/Directory.Build.targets` to `.git/info/exclude`.
- [ ] **Step 3: Verify the repo stays clean.** Run `git -C c:\src\Lindahls status --porcelain`. Expected: no output.
- [ ] **Step 4: Build Lindahls** — `dotnet build c:\src\Lindahls\Lindahls\Lindahls.csproj`. Expected: success. If restore fails on package versions, report to Carl; do not edit tracked Lindahls files.
- [ ] **Step 5: Run Lindahls** (`dotnet run --project c:\src\Lindahls\Lindahls\Lindahls.csproj`), sign in (complete the Umbraco installer on SQLite if there is no local database), open Users ▸ User Groups ▸ Administrators ▸ Sections and add **DevOps**, reload.
- [ ] **Step 6: Verify.** Expected: a **DevOps** section appears in the top bar and its **Board** tab shows the placeholder box.
- [ ] **Step 7: Checkpoint.** Nothing to commit in either repo. Report to Carl.

---

### Task 3: Domain contracts and the in-memory test store

**Files:**
- Create: `P/src/DevOpsModels.cs`, `P/src/DevOpsErrors.cs`, `P/src/DevOpsStoreContracts.cs`, `P/src/DevOpsEntities.cs`
- Create: `T/TestSupport/InMemoryDevOpsStore.cs`, `T/TestSupport/FakeUsers.cs`, `T/InMemoryDevOpsStoreTests.cs`

**Interfaces — Produces (all `public`, namespace `Esatto.Umbraco.Backoffice.DevOps`):**

```csharp
// DevOpsEntities.cs — NPoco; names fixed here so no later task renames a column
[TableName("EsattoDevOpsColumns")] [PrimaryKey("id", AutoIncrement = true)] [ExplicitColumns]
class DevOpsColumnEntity { int Id; string Name /*"name", Length 50*/; int Position /*"position"*/; }
[TableName("EsattoDevOpsTickets")] [PrimaryKey("id", AutoIncrement = true)] [ExplicitColumns]
class DevOpsTicketEntity { int Id; int ColumnId /*"columnId", indexed*/; int Position; string Title /*255*/;
  string? Description /*nvarchar(max)*/; string? AcceptanceCriteria /*nvarchar(max)*/; Guid? AssigneeKey;
  string? TagsJson /*"tags", JSON array, Length 1000*/; Guid CreatedByKey; DateTime CreatedUtc; DateTime UpdatedUtc; }
[TableName("EsattoDevOpsComments")] [PrimaryKey("id", AutoIncrement = true)] [ExplicitColumns]
class DevOpsCommentEntity { int Id; int TicketId /*"ticketId", indexed*/; Guid AuthorKey; string Text /*nvarchar(max)*/; DateTime CreatedUtc; DateTime UpdatedUtc; }

// DevOpsStoreContracts.cs
record DevOpsUser(Guid Key, string Name);
interface IDevOpsUsers { Guid? CurrentKey { get; } IReadOnlyList<DevOpsUser> All(); IReadOnlyDictionary<Guid,string> Names(IEnumerable<Guid> keys) /*unknown keys omitted*/; bool Exists(Guid key); }
interface IRichTextSanitizer { string Sanitize(string? html); }          // null/empty -> ""
interface IDevOpsStore { T InTransaction<T>(Func<IDevOpsData, T> work); } // commits only if work returns; any exception rolls everything back
interface IDevOpsData {
  IReadOnlyList<DevOpsColumnEntity> Columns();                  // by Position
  DevOpsColumnEntity? Column(int id);  int Insert(DevOpsColumnEntity c);  void Update(DevOpsColumnEntity c);  void DeleteColumn(int id);
  IReadOnlyList<DevOpsTicketEntity> Tickets();                  // by ColumnId, Position
  IReadOnlyList<DevOpsTicketEntity> TicketsInColumn(int columnId);  // by Position
  DevOpsTicketEntity? Ticket(int id);  int Insert(DevOpsTicketEntity t);  void Update(DevOpsTicketEntity t);
  void DeleteTicket(int id);                                    // also deletes its comments
  IReadOnlyList<DevOpsCommentEntity> Comments(int ticketId);    // by CreatedUtc, Id
  DevOpsCommentEntity? Comment(int id);  int Insert(DevOpsCommentEntity c);  void Update(DevOpsCommentEntity c);  void DeleteComment(int id);
}
```

```csharp
// DevOpsErrors.cs
enum DevOpsError { NameRequired, NameTooLong, NameNotUnique, ColumnNotEmpty, LastColumn, ColumnNotFound, TicketNotFound,
  CommentNotFound, TitleRequired, TitleTooLong, ContentTooLong, TextRequired, TextTooLong, TooManyTags, TagTooLong,
  AssigneeNotFound, Forbidden }
sealed class DevOpsException(DevOpsError error, string message) : Exception(message) { DevOpsError Error { get; } }

// DevOpsModels.cs — API shapes (System.Text.Json camelCase)
record BoardView(IReadOnlyList<ColumnView> Columns);
record ColumnView(int Id, string Name, IReadOnlyList<CardView> Cards);
record CardView(int Id, string Title, Guid? AssigneeKey, string? AssigneeName, IReadOnlyList<string> Tags);
record TicketView(int Id, string Title, string Description, string AcceptanceCriteria, int ColumnId, Guid? AssigneeKey,
  string? AssigneeName, IReadOnlyList<string> Tags, Guid CreatedByKey, string CreatedByName, DateTime CreatedUtc,
  DateTime UpdatedUtc, IReadOnlyList<CommentView> Comments);
record CommentView(int Id, string Text, Guid AuthorKey, string AuthorName, DateTime CreatedUtc, DateTime UpdatedUtc, bool IsEdited, bool CanModify);
record ColumnDraft(int? Id, string Name);
record TicketEdit(string Title, string? Description, string? AcceptanceCriteria, Guid? AssigneeKey, IReadOnlyList<string> Tags);
record ColumnOrder(int ColumnId, IReadOnlyList<int> TicketIds);
record MoveResult(IReadOnlyList<ColumnOrder> Columns);
```

Unknown-user display name: `DevOpsConstants.UnknownUser = "Unknown user"` (add to constants).

- [ ] **Step 1: Write the failing tests** in `T/InMemoryDevOpsStoreTests.cs` (the fake carries every later service test, so its promises are pinned): `Ids_increase_and_are_never_reused_after_a_delete` (insert two tickets, delete the second, insert a third → id 3); `A_transaction_that_throws_leaves_nothing_changed` (insert a column inside `InTransaction`, throw, assert `Columns()` unchanged); `DeleteTicket_also_deletes_its_comments`; `Lists_come_back_in_the_documented_order`.
- [ ] **Step 2: Run to see them fail** — `dotnet test Esatto.Umbraco.Backoffice.DevOps.Tests --filter InMemoryDevOpsStoreTests`. Expected: compile errors / failures.
- [ ] **Step 3: Add the contracts, entities, models and errors above** in the `P/src` files, and `DevOpsConstants.UnknownUser`.
- [ ] **Step 4: Implement `InMemoryDevOpsStore : IDevOpsStore`** in `T/TestSupport/` (lists plus per-table id counters that only go up; `InTransaction` snapshots the lists and counters and restores them when the work throws) and `FakeUsers : IDevOpsUsers` (settable `CurrentKey`, a dictionary of users).
- [ ] **Step 5: Run the tests** — same filter. Expected: PASS.
- [ ] **Step 6: Checkpoint.** Run `dotnet test Esatto.Umbraco.Backoffice.DevOps.Tests`; report; ask about a commit (suggested: `DevOps: domain contracts and in-memory test store`).

---

### Task 4: `BoardService` — columns, seeding, board load

**Files:**
- Create: `P/src/BoardService.cs`
- Test: `T/BoardServiceTests.cs`

**Interfaces:**
- Consumes: `IDevOpsStore`, `IDevOpsUsers`, `DevOpsConstants` (Task 3).
- Produces: `public sealed class BoardService(IDevOpsStore store, IDevOpsUsers users)` with `BoardView Get()` and `BoardView SaveColumns(IReadOnlyList<ColumnDraft> drafts)`.

Rules: `Get` creates New/Active/Review/Done (positions 0–3) when the store has no columns, then returns columns in position order with cards in position order; assignee names come from `users.Names`, a card whose `AssigneeKey` has no user shows `AssigneeName = DevOpsConstants.UnknownUser`. `SaveColumns` runs in one transaction: names trimmed; each 1–50 characters; unique with `StringComparison.OrdinalIgnoreCase` after trimming; a draft with an `Id` updates that column, a draft without creates one; positions become 0..n-1 in draft order; existing columns missing from the drafts are deleted, and only if they hold no tickets (`ColumnNotEmpty`); an empty draft list is refused (`LastColumn`); a draft `Id` that doesn't exist is `ColumnNotFound`. Any failure leaves the store unchanged.

- [ ] **Step 1: Write the failing tests** (names; assertions are the rules above with these concrete values): `Get_seeds_New_Active_Review_Done_when_there_are_no_columns`; `Get_does_not_reseed_when_columns_exist`; `Get_returns_cards_in_position_order`; `Get_shows_Unknown_user_for_an_assignee_with_no_user`; `Save_adds_renames_and_reorders_in_one_call` (start New/Active/Review/Done; drafts `[Review→"Granskning", Done, new "Blocked", New]` → names/positions as drafted); `Save_trims_names`; `Save_rejects_a_blank_name` (`NameRequired` for `"   "`); `Save_rejects_a_51_character_name` (`NameTooLong`) and accepts 50; `Save_rejects_names_that_differ_only_by_case_or_spaces` (`"Review"` vs `" review "`, and `"Åtgärd"` vs `"åtgärd"`, both `NameNotUnique`); `Save_deletes_an_empty_column_left_out_of_the_drafts`; `Save_refuses_to_delete_a_column_that_holds_tickets_and_changes_nothing` (`ColumnNotEmpty`, an earlier rename in the same call is rolled back); `Save_refuses_an_empty_list` (`LastColumn`); `Save_rejects_an_unknown_column_id` (`ColumnNotFound`).
- [ ] **Step 2: Run to see them fail** — `dotnet test Esatto.Umbraco.Backoffice.DevOps.Tests --filter BoardServiceTests`.
- [ ] **Step 3: Implement `BoardService`** per the rules. Use `InTransaction` for both methods. Throw `DevOpsException` with the matching `DevOpsError`.
- [ ] **Step 4: Run the tests** — same filter. Expected: PASS.
- [ ] **Step 5: Checkpoint.** Full test run, report, ask about a commit (suggested: `DevOps: board service with column rules`).

---

### Task 5: `TicketService` — create, update, move, delete

**Files:**
- Create: `P/src/TicketService.cs`, `P/src/TagList.cs`
- Test: `T/TicketServiceTests.cs`, `T/TagListTests.cs`

**Interfaces:**
- Consumes: `IDevOpsStore`, `IDevOpsUsers`, `IRichTextSanitizer`, `TimeProvider`.
- Produces: `public sealed class TicketService(IDevOpsStore store, IDevOpsUsers users, IRichTextSanitizer sanitizer, TimeProvider time)` with `TicketView Create(string title)`, `TicketView Get(int id)`, `TicketView Update(int id, TicketEdit edit)`, `MoveResult Move(int id, int columnId, int index)`, `void Delete(int id)`.

Rules: `Create` needs `users.CurrentKey` (else `Forbidden`), trims the title (required, ≤255), inserts at index 0 of the column with the lowest position and renumbers it (with no columns at all it throws `ColumnNotFound`); `CreatedByKey` is the current user; `CreatedUtc == UpdatedUtc == time.GetUtcNow()`. `Update` validates the title, the assignee (`users.Exists`, else `AssigneeNotFound`; null clears), tags (trim, drop empties, drop case-insensitive duplicates keeping the first spelling, more than 20 → `TooManyTags`, one over 30 → `TagTooLong`; stored as a JSON string array), runs description and acceptance criteria through `sanitizer.Sanitize` and refuses results over 100,000 characters (`ContentTooLong`); sets `UpdatedUtc`; never changes column or position. `Move` clamps `index` into `[0, targetCount]`, renumbers source and target columns densely, returns the new id order of each affected column (one entry when source = target), does not touch `UpdatedUtc`; a missing ticket is `TicketNotFound`, a missing column `ColumnNotFound`. `Delete` removes the ticket (and comments) and renumbers its column. `Get` fills `Comments` ordered by creation with `CanModify` = author is the current user, `IsEdited` = `UpdatedUtc > CreatedUtc`, and shows `DevOpsConstants.UnknownUser` for missing users.

- [ ] **Step 1: Write the failing tests:** `Create_puts_the_ticket_first_in_the_first_column_and_pushes_the_rest_down`; `Create_needs_a_signed_in_user` (`Forbidden`); `Create_without_any_columns_throws_ColumnNotFound`; `Create_rejects_a_blank_title` / `_a_256_character_title`; `Create_numbers_are_never_reused_after_a_delete`; `Update_trims_and_dedupes_tags_ignoring_case`; `Update_rejects_21_tags` / `_a_31_character_tag`; `Update_rejects_an_unknown_assignee` (`AssigneeNotFound`); `Update_stores_the_sanitizer_output_for_description_and_acceptance_criteria` (a substitute sanitizer returning `"[clean]" + input`); `Update_rejects_content_over_100000_characters`; `Update_sets_UpdatedUtc_but_not_column_or_position`; `Move_between_columns_renumbers_both_columns_and_returns_both_orders`; `Move_within_a_column_reorders_and_returns_one_order`; `Move_clamps_a_too_large_or_negative_index`; `Move_does_not_change_UpdatedUtc`; `Move_to_a_column_that_no_longer_exists_throws_ColumnNotFound_and_changes_nothing`; `Move_of_a_deleted_ticket_throws_TicketNotFound`; `Get_and_Delete_of_a_missing_ticket_throw_TicketNotFound`; `Delete_removes_comments_and_closes_the_gap_in_positions`; `Get_marks_only_the_current_users_comments_as_modifiable_and_shows_Unknown_user_for_missing_authors`.
- [ ] **Step 2: Run to see them fail** — `--filter TicketServiceTests`.
- [ ] **Step 3: Implement `TicketService`** per the rules, all writes inside `InTransaction`. Tag helpers (`TagList.Parse/Format` over a JSON array, invalid JSON → empty list) go in `P/src/TagList.cs` as `public static class TagList`; add `T/TagListTests.cs` (`Round_trips_a_list`, `Invalid_json_reads_as_no_tags`).
- [ ] **Step 4: Run the tests** — `--filter "TicketServiceTests|TagListTests"`. Expected: PASS.
- [ ] **Step 5: Checkpoint.** Full test run, report, ask about a commit (suggested: `DevOps: ticket service with ordering and validation`).

---

### Task 6: HTML sanitizer and `CommentService`

**Files:**
- Create: `P/src/HtmlRichTextSanitizer.cs`, `P/src/CommentService.cs`
- Test: `T/HtmlRichTextSanitizerTests.cs`, `T/CommentServiceTests.cs`

**Interfaces:**
- Consumes: `IRichTextSanitizer`, `IDevOpsStore`, `IDevOpsUsers`, `TimeProvider` (Task 3).
- Produces: `public sealed class HtmlRichTextSanitizer : IRichTextSanitizer` (Ganss.Xss `HtmlSanitizer` configured with an allow-list); `public sealed class CommentService(IDevOpsStore store, IDevOpsUsers users, TimeProvider time)` with `CommentView Add(int ticketId, string text)`, `CommentView Edit(int commentId, string text)`, `void Delete(int commentId)`.

Sanitizer config: allowed tags `p, br, h1, h2, h3, h4, strong, b, em, i, s, ul, ol, li, blockquote, code, pre, a`; allowed attributes `href` only; allowed schemes `http, https, mailto`; links get `rel="noopener noreferrer"`; disallowed wrappers keep their text (`KeepChildNodes = true`). Comment rules: text trimmed, 1–4,000 characters (`TextRequired`, `TextTooLong`); `Add` needs a current user (`Forbidden`) and an existing ticket (`TicketNotFound`); `Edit` and `Delete` only by the author (`Forbidden`), missing comment `CommentNotFound`; `Edit` with unchanged trimmed text changes nothing; an edit sets `UpdatedUtc` so `IsEdited` is true.

- [ ] **Step 1: Write the failing tests.** Sanitizer: `Sanitizer_removes_script_elements`; `Sanitizer_removes_event_handler_attributes` (`<p onclick="x()">hi</p>` → `<p>hi</p>`); `Sanitizer_removes_javascript_and_data_links` (`<a href="javascript:alert(1)">x</a>`, `<a href="data:text/html,...">x</a>` → no `href`); `Sanitizer_removes_iframes_images_and_style`; `Sanitizer_keeps_the_allowed_formatting` (headings, strong, em, lists, blockquote, code, a with https); `Sanitizer_adds_rel_noopener_to_links`; `Sanitizer_keeps_the_text_of_a_removed_wrapper` (`<div>hello</div>` contains "hello"); `Sanitizer_survives_unclosed_and_nested_garbage`; `Sanitizer_turns_null_and_empty_into_empty_string`; `Sanitizer_is_idempotent`. Comments: `Add_stores_trimmed_text_with_the_current_user_and_time`; `Add_rejects_blank_and_4001_character_text`; `Add_to_a_missing_ticket_throws_TicketNotFound`; `Add_needs_a_signed_in_user`; `Edit_by_the_author_updates_text_and_marks_it_edited`; `Edit_with_unchanged_text_does_not_mark_it_edited`; `Edit_and_Delete_by_someone_else_throw_Forbidden`; `Edit_and_Delete_of_a_missing_comment_throw_CommentNotFound`; `Delete_by_the_author_removes_it`.
- [ ] **Step 2: Run to see them fail** — `--filter "HtmlRichTextSanitizerTests|CommentServiceTests"`.
- [ ] **Step 3: Implement the sanitizer and the service** per the rules (sanitizer built once, thread-safe reuse; service writes inside `InTransaction`).
- [ ] **Step 4: Run the tests** — same filter. Expected: PASS.
- [ ] **Step 5: Checkpoint.** Full test run, report, ask about a commit (suggested: `DevOps: HTML sanitizer and comment service`).

---

### Task 7: Persistence, migration, users and composer wiring

**Files:**
- Create: `P/src/DevOpsStore.cs`, `P/src/DevOpsMigrations.cs`, `P/src/UmbracoDevOpsUsers.cs`
- Modify: `P/src/DevOpsComposer.cs`
- Test: `T/DevOpsEntityGuardTests.cs`, `T/DevOpsMigrationPlanTests.cs`, `T/DevOpsComposerTests.cs`

**Interfaces:**
- Consumes: entities and contracts (Task 3).
- Produces: `public sealed class DevOpsStore(IScopeProvider scopeProvider) : IDevOpsStore` (one scope per `InTransaction`, `scope.Complete()` only when the work returned; NPoco through `scope.Database`, patterned on `ScheduledTaskSettingsStore`); `public sealed class DevOpsMigrationPlan : MigrationPlan` (key `"Esatto.Umbraco.Backoffice.DevOps"`, `From(string.Empty).To<CreateDevOpsTablesMigration>("create-devops-tables")`); `public sealed class CreateDevOpsTablesMigration : AsyncMigrationBase` (creates each of the three tables only if `TableExists` is false); `public sealed class RunDevOpsMigration : INotificationAsyncHandler<UmbracoApplicationStartingNotification>` (same shape as `RunScheduledTasksMigration`, minus the schema-state object); `public sealed class UmbracoDevOpsUsers : IDevOpsUsers` (over `IUserService` and `IBackOfficeSecurityAccessor`; `CurrentKey` is `BackOfficeSecurity.CurrentUser?.Key`).
- `DevOpsComposer.Compose` registers (all singletons unless noted) `IDevOpsStore → DevOpsStore`, `IDevOpsUsers → UmbracoDevOpsUsers`, `IRichTextSanitizer → HtmlRichTextSanitizer`, `TimeProvider.System` (TryAdd), `BoardService`, `TicketService`, `CommentService`, `DevOpsSectionAccessFilter` (scoped, Task 8), and `builder.AddNotificationAsyncHandler<UmbracoApplicationStartingNotification, RunDevOpsMigration>()`.

- [ ] **Step 1: Write the failing tests.** `Entities_keep_their_table_and_column_names` (reflection over the three entities: table names `EsattoDevOpsColumns`/`EsattoDevOpsTickets`/`EsattoDevOpsComments`; column names exactly `id, name, position` / `id, columnId, position, title, description, acceptanceCriteria, assigneeKey, tags, createdByKey, createdUtc, updatedUtc` / `id, ticketId, authorKey, text, createdUtc, updatedUtc`; guards against a rename that would orphan data); `Migration_plan_has_the_single_create_step` (the plan's transitions contain exactly one step, to the state `create-devops-tables`; use whichever `MigrationPlan` members expose this); `Composer_registers_the_services_the_controller_needs` (a mocked `IUmbracoBuilder` whose `Services` is a real `ServiceCollection`; descriptors exist for `IDevOpsStore`, `IDevOpsUsers`, `BoardService`, `TicketService`, `CommentService`, `DevOpsSectionAccessFilter`); `Composer_wires_the_HTML_sanitizer` (the `IRichTextSanitizer` descriptor's implementation is `HtmlRichTextSanitizer`, so ticket content can never be stored unsanitized by a wiring slip).
- [ ] **Step 2: Run to see them fail** — `--filter "DevOpsEntityGuardTests|DevOpsMigrationPlanTests|DevOpsComposerTests"`.
- [ ] **Step 3: Implement** the store (ticket/comment/column queries per the `IDevOpsData` doc comments; `DeleteTicket` deletes comments first; indexes on `columnId` and `ticketId`), the migration, the migration handler, the users adapter and the composer registrations. Annotate entities like `ScheduledTaskSettingEntity` (`[Column]`, `[PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]`, `[Length]`, `[NullSetting]`, `[SpecialDbType(SpecialDbTypes.NVARCHARMAX)]` for the long text columns, `[Index]` for the two lookup columns).
- [ ] **Step 4: Run the tests and a full build** — `dotnet test Esatto.Umbraco.Backoffice.DevOps.Tests`. Expected: PASS.
- [ ] **Step 5: Start Lindahls** and confirm the three `EsattoDevOps*` tables exist (for example `sqlite3 c:\src\Lindahls\Lindahls\umbraco\Data\Umbraco.sqlite.db ".tables"`). If there is no `sqlite3` CLI, skip: Task 14 proves persistence through the UI.
- [ ] **Step 6: Checkpoint.** Report; ask about a commit (suggested: `DevOps: tables, migration, store and users adapter`).

---

### Task 8: API controller and section access filter

**Files:**
- Create: `P/src/DevOpsController.cs`, `P/src/DevOpsSectionAccessFilter.cs`, `P/src/DevOpsRequests.cs`
- Test: `T/DevOpsSectionAccessFilterTests.cs`, `T/DevOpsControllerTests.cs`

**Interfaces:**
- Consumes: the three services (Tasks 4–6), `IDevOpsUsers`.
- Produces: `public sealed class DevOpsSectionAccessFilter(IBackOfficeSecurityAccessor accessor) : IAsyncActionFilter` (403 `StatusCodeResult` unless `CurrentUser.AllowedSections` contains `DevOpsConstants.SectionAlias`, ignoring case; same shape as Automate's `AutomateSectionAccessFilter`). Request records in `DevOpsRequests.cs`: `CreateTicketRequest(string Title)`, `SaveColumnsRequest(IReadOnlyList<ColumnDraft> Columns)`, `MoveTicketRequest(int ColumnId, int Index)`, `CommentRequest(string Text)`; the ticket update body is `TicketEdit`.
- `DevOpsController : ManagementApiControllerBase` with `[ApiController]`, `[VersionedApiBackOfficeRoute(DevOpsConstants.ApiRoute)]`, `[ApiExplorerSettings(GroupName = DevOpsConstants.ApiGroupName)]`, `[Authorize(Policy = AuthorizationPolicies.BackOfficeAccess)]`, `[ServiceFilter<DevOpsSectionAccessFilter>]`. Endpoints (pattern: `Esatto.Umbraco.Backoffice.AICosts/src/AICostsController.cs`):
  - `GET board` → `BoardView`
  - `PUT board/columns` (`SaveColumnsRequest`) → `BoardView`
  - `POST tickets` (`CreateTicketRequest`) → `TicketView`
  - `GET tickets/{id:int}` → `TicketView`
  - `PUT tickets/{id:int}` (`TicketEdit`) → `TicketView`
  - `POST tickets/{id:int}/move` (`MoveTicketRequest`) → `MoveResult`
  - `DELETE tickets/{id:int}` → 204
  - `POST tickets/{id:int}/comments` (`CommentRequest`) → `CommentView`
  - `PUT comments/{id:int}` (`CommentRequest`) → `CommentView`
  - `DELETE comments/{id:int}` → 204
  - `GET users` → `IReadOnlyList<DevOpsUser>`
- Error mapping: `DevOpsException` with `*NotFound` → 404; `Forbidden` → 403; every other error → 400 with body `{ "error": "<DevOpsError name>", "message": "<message>" }`.

- [ ] **Step 1: Write the failing tests.** Filter: `Filter_answers_403_when_the_user_lacks_the_section`; `Filter_answers_403_when_nobody_is_signed_in`; `Filter_lets_the_request_through_for_a_user_with_the_section` (any casing). Controller: `Controller_keeps_its_route_group_and_both_gates` (reflection: route attribute text `esatto/devops`, group `Esatto DevOps`, `ServiceFilter` of the access filter, `Authorize` with `BackOfficeAccess`); `Maps_NotFound_errors_to_404` (each of the three `*NotFound` values); `Maps_Forbidden_to_403`; `Maps_validation_errors_to_400_with_the_error_name_and_message` (`NameNotUnique`); `Board_view_serialises_in_camelCase` (`JsonSerializerDefaults.Web`: `columns`, `cards`, `assigneeName`).
- [ ] **Step 2: Run to see them fail** — `--filter "DevOpsSectionAccessFilterTests|DevOpsControllerTests"`.
- [ ] **Step 3: Implement** the filter, request records and controller; one private helper turns a `Func<IActionResult>` into the mapped result so the error mapping exists once.
- [ ] **Step 4: Run the tests** — same filter, then the full suite. Expected: PASS.
- [ ] **Step 5: Checkpoint.** Report; ask about a commit (suggested: `DevOps: management API controller and section access filter`).

---

### Task 9: Client foundation — API module, board model, texts

**Files:**
- Create: `C/src/api.ts`, `C/src/board-model.ts`, `C/src/lang/en.ts` (extend)
- Test: `C/test/board-model.test.ts`, `C/test/api.test.ts`

**Interfaces — Produces:**

```ts
// api.ts — camelCase mirrors of the C# views; call style and security() as in Esatto.Umbraco.Backoffice.AICosts/Client/src/api.ts
export interface Card { id: number; title: string; assigneeKey: string | null; assigneeName: string | null; tags: string[] }
export interface Column { id: number; name: string; cards: Card[] }
export interface Board { columns: Column[] }
export interface Comment { id: number; text: string; authorKey: string; authorName: string; createdUtc: string; updatedUtc: string; isEdited: boolean; canModify: boolean }
export interface Ticket { id: number; title: string; description: string; acceptanceCriteria: string; columnId: number; assigneeKey: string | null; assigneeName: string | null; tags: string[]; createdByKey: string; createdByName: string; createdUtc: string; updatedUtc: string; comments: Comment[] }
export interface TicketEdit { title: string; description: string; acceptanceCriteria: string; assigneeKey: string | null; tags: string[] }
export interface ColumnDraft { id: number | null; name: string }
export interface MoveResult { columns: { columnId: number; ticketIds: number[] }[] }
export interface DevOpsUser { key: string; name: string }
export class DevOpsApiError extends Error { status: number; code: string | null }   // code = server "error" name when present
export const getBoard, saveColumns, createTicket, getTicket, updateTicket, moveTicket, deleteTicket,
  addComment, editComment, deleteComment, getUsers  // one function per endpoint in Task 8, returning the typed body
// board-model.ts — pure
export function applyMove(board: Board, ticketId: number, toColumnId: number, toIndex: number): Board   // new object; unknown ids -> same board; index clamped
export function filterBoard(board: Board, query: string): Board                                          // empty query -> board unchanged
export function normalizeTags(input: string[]): string[]                                                 // trim, drop empties, dedupe ignoring case (first spelling wins), cap 20, each cut to 30
export function cardCount(board: Board): number
```

`filterBoard` rule: query trimmed; `#<digits>` matches the card with that exact id only; anything else is a case-insensitive **substring** (no regex) over title and tags. `lang/en.ts` gains every key later tasks use (listed there as they are needed: add keys in the task that uses them, same file).

- [ ] **Step 1: Write the failing tests.** `board-model.test.ts`: `applyMove moves a card to another column at an index`; `applyMove reorders within a column (down and up)`; `applyMove clamps the index`; `applyMove ignores unknown ids and returns the same board`; `applyMove does not mutate its input`; `filterBoard returns everything for an empty or blank query`; `filterBoard matches title and tags ignoring case`; `filterBoard #12 matches ticket 12 only, not 112 or a title containing 12`; `filterBoard treats ( [ .* as plain text and does not throw`; `normalizeTags trims, dedupes ignoring case and caps at 20 tags of 30 characters`. `api.test.ts` (mock `umbHttpClient` as `Esatto.Umbraco.Backoffice.SeoReport/Client/src/api.test.ts` does): `getBoard calls the board URL under /umbraco/management/api/v1/esatto/devops`; `moveTicket posts columnId and index`; `a 400 response becomes a DevOpsApiError carrying the server's error name`; `a 404 response becomes a DevOpsApiError with status 404`.
- [ ] **Step 2: Run to see them fail** — `npm test` in `C`.
- [ ] **Step 3: Implement** `api.ts` and `board-model.ts` per the signatures.
- [ ] **Step 4: Run the tests and `npm run build`.** Expected: PASS, build OK.
- [ ] **Step 5: Checkpoint.** Report; ask about a commit (suggested: `DevOps: client API module and board model`).

---

### Task 10: Rich text input (Umbraco's Tiptap) — the riskiest piece, so it comes first

**Files:**
- Create: `C/src/devops-rich-text-input.element.ts`
- Modify: `C/src/devops-board-view.element.ts` (temporary mount, removed in Task 11), `C/src/lang/en.ts`
- Create only if the fallback ships: `C/src/rich-text.ts`, `C/test/rich-text.test.ts`

**Interfaces — Produces:** custom element `esatto-devops-rich-text-input` with `value: string` (HTML), `label: string`, and a `change` event whose `detail` is the new HTML string. It is imported by the ticket modal (Task 12) as a side-effect import.

Order of routes (spec's "Editor fallback" row — do not pick another editor):
1. `<umb-input-tiptap>` used directly: a configuration collection for the basic toolbar, a `value`, a `change` listener.
2. `<umb-property>` with `property-editor-ui-alias="Umb.PropertyEditorUi.Tiptap"` inside `<umb-property-dataset>`.
3. Plain multi-line `<uui-textarea>`; value stored as sanitized HTML, the textarea shows text and saves paragraphs.

Toolbar and extensions: headings, bold, italic, bullet and numbered lists, link, blockquote, code. **No media picker, embeds or blocks.** Take the exact `Umb.Tiptap.*` extension and `Umb.Tiptap.Toolbar.*` aliases from the Umbraco 18 Tiptap extension list.

- [ ] **Step 1: Implement route 1** and mount two instances temporarily in the placeholder board view (one with a value of `<p>Hello <strong>world</strong></p>`).
- [ ] **Step 2: Build and verify in Lindahls** (`npm run build` in `C`, reload the backoffice): the editor renders, the toolbar shows exactly the items above and nothing for media, typing fires `change` (log it), the initial value renders bold.
- [ ] **Step 3: If route 1 fails,** implement route 2 and repeat Step 2. **If route 2 also fails,** implement route 3 with `rich-text.ts` exporting `textToHtml(text: string): string` (escape `& < >`, each non-empty line to `<p>`) and `htmlToText(html: string): string`, with `rich-text.test.ts`: `textToHtml escapes markup`, `textToHtml turns each line into a paragraph`, `htmlToText round-trips textToHtml`. Record which route shipped in a comment at the top of the element file.
- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.
- [ ] **Step 5: Checkpoint.** Tell Carl **which route shipped** and ask about a commit (suggested: `DevOps: rich text input`).

---

### Task 11: The Board view

**Files:**
- Modify: `C/src/devops-board-view.element.ts` (replaces the placeholder and the temporary mounts), `C/src/lang/en.ts`
- Create: `C/src/devops-card.element.ts`, `C/src/modals.ts`, and stub elements `C/src/devops-ticket-modal.element.ts` and `C/src/devops-board-settings-modal.element.ts`

**Interfaces:**
- Consumes: `api.ts`, `board-model.ts` (Task 9). Opens modals defined in Tasks 12 and 13 through their tokens (Task 11 declares the two tokens in `C/src/modals.ts`: `DEVOPS_TICKET_MODAL` and `DEVOPS_BOARD_SETTINGS_MODAL`, `UmbModalToken`s with the aliases `Esatto.DevOps.Modal.Ticket` (sidebar, size large) and `Esatto.DevOps.Modal.BoardSettings` (dialog), plus their `*Data`/`*Value` types: ticket modal data `{ ticketId: number }`, value `{ changed: boolean }`; settings modal data `{ columns: { id: number; name: string; cardCount: number }[] }`, value `{ saved: boolean }`).
- Produces: `esatto-devops-board-view` (section view) and `esatto-devops-card`.

Behaviour (spec goals 2–4, 8): header with search box, reload button, gear (opens the settings modal) and **+ New item**; one column per `Column` with its name and `· <count>`, cards listed in order; **+ New item** shows an input at the top of the first column, Enter creates the ticket through `createTicket(title)` and reloads, Esc cancels; dragging uses Umbraco's sorter (`UmbSorterController`, see skill `umbraco-cms-backoffice-skills:umbraco-sorter`) with one shared identifier across columns: on drop, call `applyMove` for the instant update, then `moveTicket`; on any failure restore the previous board, show an error notification and reload. The board reloads when the tab regains focus and on the reload button. Clicking a card opens the ticket modal; when it returns `changed`, reload. The filter shows only matching cards (`filterBoard`) and disables dragging while a filter is active.

- [ ] **Step 1: Register** the two modals in `C/public/umbraco-package.json` (type `modal`, elements `devops-ticket-modal.js` and `devops-board-settings-modal.js`) and add both entries to `vite.config.ts` and stub elements so the build passes (the real ones arrive in Tasks 12–13). `manifest.test.ts` from Task 1 must still pass.
- [ ] **Step 2: Implement** the board view, the card (id, title, assignee name, tags) and the texts.
- [ ] **Step 3: Build and verify in Lindahls** (use skill `umbraco-cms-backoffice-skills:umbraco-chrome-navigation` if driving the browser). Expected, each by hand: the four default columns appear with counts; **+ New item** creates `#1` at the top of New and keeps it after a reload; creating `#2` puts it above `#1`; dragging `#1` to Active and back, and reordering within a column, survives a reload; typing `#2` in the search box shows only `#2`; stopping the Lindahls process and dragging a card puts the card back and shows an error; in a second browser tab delete a ticket then drag it in the first tab: the board reloads without it and shows an error, not a blank screen.
- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.
- [ ] **Step 5: Checkpoint.** Report; ask about a commit (suggested: `DevOps: board view with drag and drop, filter and new item`).

---

### Task 12: The ticket side panel

**Files:**
- Modify: `C/src/devops-ticket-modal.element.ts` (replaces the stub), `C/src/lang/en.ts`
- Create: `C/src/devops-comments.element.ts`, `C/src/ticket-form.ts`
- Test: `C/test/ticket-form.test.ts`

**Interfaces:**
- Consumes: `api.ts`, `board-model.ts` (`normalizeTags`), `esatto-devops-rich-text-input` (Task 10), `DEVOPS_TICKET_MODAL` (Task 11).
- Produces: `ticket-form.ts` — `export interface TicketDraft { title: string; description: string; acceptanceCriteria: string; assigneeKey: string | null; tags: string[] }`, `export function toDraft(t: Ticket): TicketDraft`, `export function isDirty(original: TicketDraft, draft: TicketDraft): boolean` (tags compared as a normalized list), `export function toEdit(d: TicketDraft): TicketEdit` (tags run through `normalizeTags`, title trimmed). `esatto-devops-comments` (props: `ticketId`, `comments`; fires `changed`).

Behaviour (spec goal 5): the sidebar modal loads `getTicket`; fields: title (required), description and acceptance criteria (rich text input), assignee (dropdown filled from `getUsers`, plus "Unassigned"), tags (type, Enter or comma adds, click removes), a **Column** dropdown (changing it calls `moveTicket(id, newColumnId, 0)` at once and marks the result `changed`), **Save** (disabled until `isDirty`; on a 400 shows the server message next to the form), **Delete** (confirm dialog, then `deleteTicket`, closes with `changed`), and closing with unsaved edits asks for confirmation. Comments: a list with author, time and "edited"; an add box; the author's own comments (`canModify`) show Edit (inline, Save/Cancel) and Delete (confirm); other people's comments show neither. A 404 anywhere closes the modal with `changed` and shows a notification (Review Focus 2).

- [ ] **Step 1: Write the failing tests** in `ticket-form.test.ts`: `isDirty is false for an untouched draft`; `isDirty is true after changing any field`; `isDirty ignores tag case and order-preserving duplicates`; `toEdit trims the title and normalizes tags`; `toDraft maps a null assignee to null`.
- [ ] **Step 2: Run to see them fail** — `npm test`.
- [ ] **Step 3: Implement** `ticket-form.ts`, the modal and the comments element.
- [ ] **Step 4: Build and verify in Lindahls.** Expected, each by hand: opening a card shows its fields; editing the title, formatting the description (bold, list, link) and acceptance criteria, choosing an assignee and adding two tags then **Save** persists after closing and reopening, and the card on the board shows the new title, assignee and tags; changing Column moves the card to the top of that column; adding a comment shows it with your name; editing it shows "edited"; deleting it asks first; Delete ticket asks first and removes the card, and the next new ticket gets a number that was never used; a second backoffice user can see your comment but has no Edit or Delete on it.
- [ ] **Step 5: Run** `npm test` and `npm run build`. Expected: PASS.
- [ ] **Step 6: Checkpoint.** Report; ask about a commit (suggested: `DevOps: ticket side panel with rich text, tags, comments`).

---

### Task 13: The board settings dialog

**Files:**
- Modify: `C/src/devops-board-settings-modal.element.ts` (replaces the stub), `C/src/lang/en.ts`
- Create: `C/src/column-draft.ts`
- Test: `C/test/column-draft.test.ts`

**Interfaces:**
- Consumes: `api.ts` (`saveColumns`), `DEVOPS_BOARD_SETTINGS_MODAL` (Task 11).
- Produces: `column-draft.ts` — `export interface ColumnRow { id: number | null; name: string; cardCount: number }`, `export function moveRow(rows: ColumnRow[], from: number, to: number): ColumnRow[]`, `export function canDelete(row: ColumnRow, rows: ColumnRow[]): boolean` (false when `cardCount > 0` or it is the only row), `export function validateRows(rows: ColumnRow[]): { index: number; code: 'NameRequired' | 'NameTooLong' | 'NameNotUnique' }[]` (same rules as the server: trimmed, 1–50, unique ignoring case), `export function toDrafts(rows: ColumnRow[]): ColumnDraft[]` (names trimmed).

Behaviour (spec "Board settings dialog"): the modal receives the board's columns as data; each row has a drag handle (the sorter), a name field, **Move up** and **Move down** buttons and a delete button (disabled with a tooltip "Move the cards first" when `canDelete` is false); **Add column** appends an empty row; inline errors from `validateRows`; **Save** is disabled while there are errors or nothing changed, calls `saveColumns(toDrafts(rows))` and closes with `saved`; **Cancel** discards. A server error is shown in the dialog.

- [ ] **Step 1: Write the failing tests:** `moveRow moves up and down and clamps at the ends`; `canDelete is false for a row with cards`; `canDelete is false for the only row`; `validateRows flags a blank name, a 51-character name and a duplicate ignoring case and spaces`; `validateRows treats Åtgärd and åtgärd as duplicates`; `toDrafts trims names and keeps null ids for new rows`.
- [ ] **Step 2: Run to see them fail** — `npm test`.
- [ ] **Step 3: Implement** `column-draft.ts` and the modal; the board view refreshes when the modal returns `saved`.
- [ ] **Step 4: Build and verify in Lindahls.** Expected, each by hand: add a column "Blocked" and it appears on the board after Save; rename Review to "Granskning"; reorder by dragging and by the arrow buttons and the order persists; deleting an empty column works; the delete button of a column holding cards is disabled; a second column named "new" is flagged; Cancel discards everything.
- [ ] **Step 5: Run** `npm test` and `npm run build`. Expected: PASS.
- [ ] **Step 6: Checkpoint.** Report; ask about a commit (suggested: `DevOps: board settings dialog for columns`).

---

### Task 14: Acceptance on SQLite and SQL Server

**Files:** none created; Lindahls is only run.

**Interfaces:** none.

- [ ] **Step 1: Full suites.** `dotnet test Esatto.Umbraco.Backoffice.DevOps.Tests`, then in `C`: `npm test` and `npm run build`. Expected: all green, build output up to date under `P/wwwroot/App_Plugins/Esatto.Umbraco.Backoffice.DevOps/`.
- [ ] **Step 2: Walk the spec's success criteria on SQLite** (Lindahls' default local database), in order: the section shows for an Administrators user with four default columns; create a ticket, drag across columns and within a column, open it and edit every field (including bold, list and link in the description), add a comment, filter by text; reload and confirm everything, including order, is as left; in Board settings add, rename, reorder (by dragging and by the arrows) and delete an empty column; deleting a column with cards is refused with a clear message and the last column cannot be deleted; delete a ticket after the confirmation; **ticket numbers never reused:** create `#a` and `#b`, delete `#b`, create another and confirm it is `#b + 1`; add a comment, edit it (shows edited), delete it; a second backoffice user cannot edit or delete the first user's comment.
- [ ] **Step 3: A user without the section.** Create a backoffice user in a group that does not have **DevOps**. Expected: no DevOps section for them. (The 403 itself is proven by `DevOpsSectionAccessFilterTests` and `Controller_keeps_its_route_group_and_both_gates`.)
- [ ] **Step 4: Repeat Step 2 on a local SQL Server.** Start LocalDB (`sqllocaldb start MSSQLLocalDB`) or a Docker `mcr.microsoft.com/mssql/server` container and point Lindahls at a **fresh, empty database** with environment variables only: `ConnectionStrings__umbracoDbDSN` (the SQL Server connection string) and `ConnectionStrings__umbracoDbDSN_ProviderName=Microsoft.Data.SqlClient` (no file in Lindahls changes). Complete the Umbraco installer, grant yourself the DevOps section, and walk Step 2 again, including the never-reused-number check. Expected: the three tables are created by the migration on first start and every check passes.
- [ ] **Step 5: Leave Lindahls clean.** `git -C c:\src\Lindahls status --porcelain` prints nothing. Keep the two untracked local files until Carl says to remove them.
- [ ] **Step 6: Final report to Carl.** State: which Tiptap route shipped; the *plan* decisions he may overrule (limits, "move to top" from the Column dropdown, moves not changing `UpdatedUtc`); that nothing is committed and nothing is published; then ask whether to commit this branch of work, in which commits (suggested: one per task, messages as listed).
