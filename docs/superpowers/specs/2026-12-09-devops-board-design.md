# Esatto DevOps — package and Board (slice 1) — design

**Status:** draft for approval · **Date:** 2026-12-09 · **Owner:** Carl Schéle
**Package:** `Esatto.Umbraco.Backoffice.DevOps` (new; PoC, not published)
**Repo dir:** `Esatto.Umbraco.Backoffice.DevOps/` + `Esatto.Umbraco.Backoffice.DevOps.Tests/`
**Closest siblings to mirror:** `Esatto.Umbraco.Backoffice.AICosts` (Razor SDK csproj, Vite/Lit/TypeScript `Client/`, controller, composer, hand-written `api.ts`) and `Esatto.Umbraco.Backoffice.ScheduledTasks` (own database tables, migrations, store classes). The Automate section in `c:\src\Esatto.Maintenance` (`src/UmbracoProject/Client/src/automate/manifests.ts`, `Automate/Api/AutomateSectionAccessFilter.cs`) is the precedent for registering a section and gating it by section permission.
**Pilot site:** Lindahls (`c:\src\Lindahls`, Umbraco 18.3.3 on Umbraco Cloud, one small client).

## Intent

Carl wants an Umbraco site to carry its own lightweight DevOps tooling, so work on a client's site is tracked, fixed and delivered from inside that site's backoffice instead of in Azure DevOps. Two reasons, in his words: he wants to get rid of Azure DevOps (cost; the first five users are free, extra users and extra parallel pipeline jobs are not), and he wants freedom and control over when a ticket is created and a TicTac activity is created from it. Today an Azure Logic App does the TicTac part and does not work reliably.

The long-term loop, which this design does **not** cover but must not block:

```
DEV      create ticket -> TicTac activity -> engine fixes it (PR) -> test content created
         -> client approves
TEST     deployed to Test
LIVE     deployed to Live
```

Carl chose to build this as a package installed **in every client site** (each site holds its own tickets and its own engine), as a PoC/demo on one small client. Esatto.Maintenance's existing "Automate" feature (Azure DevOps cards, agent on Azure Pipelines, TicTac time logging) is the precedent for the later engine slice; it is not touched here.

**This slice:** create the package and a **DevOps section** in the backoffice with a **Board** view, "very much alike the one in Azure DevOps": columns, cards, drag between columns, open a card, and manage the columns (add, name, update, sort).

## Goals

1. A **DevOps** section appears in the backoffice for user groups that have been given it. Its first (and only) view is the **Board**.
2. The board shows columns left to right, each with its cards, with a count per column.
3. **New item:** a "+ New item" action creates a ticket (title required) at the top of the first column.
4. **Move cards:** drag a card to another column or to another position in its column. The result persists, including the order inside each column.
5. **Open a card** in a side panel: title, description and acceptance criteria (rich text, in Umbraco's own Tiptap editor), assignee, tags, column, and a discussion (comments you can add, edit and delete). Edits persist. The panel has a Column dropdown, so a card can be moved without dragging (keyboard and touch). A ticket can be **deleted** from the panel, after a confirmation.
6. **Manage columns** in a Board settings dialog: add, rename, reorder, delete (rules below). Carl's words: "add, name, update, sort columns."
7. On first use the board creates four default columns: **New, Active, Review, Done**.
8. A text filter on the board narrows the cards by title, `#id` or tag.

## Non-goals

- Backlog, sprints/iterations, queries, swimlanes, WIP limits, work item types, links or parent/child hierarchy, attachments and images, @mentions, notifications, a history/audit view, effort fields, column colours, several boards per site.
- Archiving or soft-delete of tickets. A deleted ticket is gone.
- Images, media, embeds or blocks in the rich text editors (the toolbar has none of them in this slice); rich text or images in comments; replies or threads on comments; an edit history for tickets or comments (an edited comment only shows that it was edited).
- Instant multi-user updates (push). Others' changes arrive by polling, within about 15 seconds (see Refresh in the decisions table). Last write wins.
- Anything from the loop beyond the board: TicTac activities, the engine, GitHub, test content, client approval, promotion to Test and Live. Each is its own later slice with its own brainstorm.
- Importing from, or syncing with, Azure DevOps or GitHub. Tickets here are native.
- Deploying to Umbraco Cloud, in any form: no change to the Lindahls pipelines, `NuGet.config`, `Directory.Packages.props` or committed csproj, and no private feed or vendored `.nupkg`.
- Publishing to nuget.org, icon, README screenshots and Marketplace work. This is a PoC; the package workflow's publishing steps come later if Carl keeps it.

## Anti-goals (failure even if it "works")

- **Losing tickets:** a ticket disappears or becomes unreachable because a column was deleted or reordered. Deleting a column never deletes cards.
- **Script injection:** rich text saved by one user runs script in another user's backoffice. The editor's toolbar is not a safeguard, because the API accepts whatever a client sends; the server must sanitize.
- **A board that lies:** after a drop the screen shows one order and a reload shows another. A failed save reverts the card and says so.
- **Looking foreign:** a UI that doesn't feel like the Umbraco backoffice. Use the Umbraco UI library and its conventions.
- **Becoming an Azure DevOps clone:** every feature must earn its place in the loop above. Resist adding backlog, sprint and query features.
- **Billing talk on the board:** no hours, rates or prices on tickets. The board may be shown to clients later; Esatto's TicTac design already lists client-facing billing talk as an anti-goal.

## Constraints

- **Umbraco 18, net10.0**, hosted on Umbraco Cloud (SQL Server) and run locally on SQLite. The package must work on both.
- **Esatto.Packages conventions:** folder = csproj = PackageId = RootNamespace = AssemblyName = `Esatto.Umbraco.Backoffice.DevOps`; Razor SDK with `StaticWebAssetBasePath` `/` so `wwwroot/App_Plugins/<PackageId>/` is served literally; the client is built by an MSBuild target running `npm run build`; MinVer versioning; sibling xUnit project `<PackageId>.Tests` (net10.0, NSubstitute, characterization tests over the public surface, no `InternalsVisibleTo`). Because the namespace starts with `Esatto.Umbraco.*`, an inline `Umbraco.Cms...` reference binds to `Esatto.Umbraco` and fails to compile; use the short type name with a `using`.
- **Own tables, created by an Umbraco migration plan with NPoco**, like ScheduledTasks. Custom tables are not moved by Umbraco Deploy, so a ticket exists only on the environment where it was created (in the target flow that is Dev). Accepted for the PoC.
- **Access:** the section is gated by section permission, like Automate (`Umb.Condition.SectionUserPermission` in the manifest, and the same check in the API). Users who lack the section get no section and a 403 from the API.
- **Process:** never `git commit`, push or publish without Carl's explicit approval. Any change to the Lindahls repo is for Carl to approve.
- **Umbraco backoffice skills** (`umbraco-cms-backoffice-skills:*`) are available; run the version guard first, and use the sections, sectionView, modal, sorter and localization skills.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **Own tables + a Lit client** (own section, board, panel, dialog) | Full control over ordering, columns and later TicTac/engine hooks. Tickets don't travel with Deploy. More code than reusing Umbraco's content features. | **Chosen** |
| Tickets as **content nodes** (document types in the content tree) | Gets Deploy, versioning and permissions for free. But tickets would deploy to Test and Live, fill the content tree, need publishing to be visible, and a board over content nodes is awkward. | Rejected |
| **Embed GitHub Projects** (iframe or API) | No custom board to build. But it can't be embedded cleanly, ties the board to GitHub, and the board must be native so it can drive TicTac and the engine. | Rejected |
| A **third-party kanban/drag-and-drop JS library** | Faster drag-and-drop. But an extra dependency and a foreign look. | Rejected; use Umbraco's sorter (`UmbSorterController`). The builder may revisit if the sorter can't do cross-column moves with a precise drop position. |

Carl chose the overall shape (a package in every client site, PoC). The implementation calls in the table below are Claude's.

## Decided by Carl

| Topic | Decision |
|---|---|
| Where it lives | A package installed in every client site (not a central hub); built as a PoC on one small client |
| Name | "Esatto DevOps" |
| First thing | A DevOps section with a board very much alike Azure DevOps |
| Columns | The user can add, name, update and sort columns |
| Rich text | Description and acceptance criteria use **Umbraco's own Tiptap editor** (Carl, 2026-12-09: "tiptap Umbracos own should fit fine") |
| Comments | Comments can be **added, edited and deleted** (Carl, 2026-12-09) |
| Pilot scope | **Local only:** the package runs in Lindahls on Carl's machine. No Cloud deploy in this slice, and no change to the Lindahls pipeline, feeds or `NuGet.config`. Delivering it to Cloud is a later, separate decision (Carl, 2026-12-09, after the builder check found that the Lindahls pipeline cannot restore an unpublished package) |

## My calls (flagged — Carl may overrule)

| Topic | Call |
|---|---|
| Package id, section | `Esatto.Umbraco.Backoffice.DevOps`; section alias `Esatto.DevOps`, label "DevOps", pathname `devops`; Board is a section view (`Esatto.DevOps.Board`) |
| One board per site | A single board. No teams or multiple boards |
| Column fields | Name and position only. Name is required, trimmed, 1–50 characters, unique ignoring case |
| Board settings dialog | A gear button on the board header opens a modal (as in Azure DevOps, where columns are board settings). Rows with a drag handle, a name field, **Move up / Move down** buttons (keyboard-accessible), and delete. **Add column** appends a row. Nothing is saved until **Save**; **Cancel** discards |
| Deleting a column | Allowed only when it holds no cards. Otherwise the delete button is disabled and says to move the cards first. At least one column must remain |
| First-use seeding | If there are no columns when the board loads, create New, Active, Review, Done once. Since the last column can't be deleted, this only ever happens on first use |
| Ticket fields | `#id` (a number per site, sequential, never reused), title (required, up to 255 characters), description and acceptance criteria (rich text; see the Rich text row), assignee (one backoffice user, optional), tags (free-text labels, compared ignoring case), column, position, created by, created and updated times |
| Deleting a ticket | Allowed from the ticket panel after a confirmation. Hard delete: the ticket and its comments are removed. No archive in this slice, so the board always loads all tickets. The `#id` is never reused, even after a delete (the builder picks the mechanism; a plain SQLite rowid can reuse the highest id). Reason: a PoC needs a way to clean up test tickets |
| Rich text | Basic toolbar only: headings, bold, italic, lists, links, quote, code. No media picker, embeds or blocks, so a ticket never pulls files into the client's media library (images stay a later slice). Stored as HTML. The server **sanitizes the HTML on save** against an allow-list, and the client renders only sanitized content. The card on the board shows no description |
| Editor fallback | Try in order: (1) `<umb-input-tiptap>` used directly, with a configuration collection for the basic toolbar, a `value` and a `change` listener; (2) `<umb-property>` with `property-editor-ui-alias="Umb.PropertyEditorUi.Tiptap"` inside `<umb-property-dataset>`. Both are shown in Umbraco community forum posts for Umbraco 17, not in official docs, and neither is confirmed on 18. If neither works on the installed version, fall back to a plain multi-line text field for this slice (no other editor library and no home-made editor) and tell Carl which route shipped. Either way the value is stored as sanitized HTML (plain text is saved as paragraphs), so swapping Tiptap in later needs no data migration |
| Discussion | Comments are plain text with author (a backoffice user) and times. The **author can edit and delete their own comments; nobody else can**, not even other users with the section (my call: simplest rule that needs no admin logic; an administrator override is easy to add). Delete is a hard delete after a confirmation. An edited comment shows "edited" with the time and no history is kept. Each comment keeps a created and an updated time, so a later engine can tell a new comment from an edited one |
| People | Assignees, creators and comment authors are Umbraco backoffice users (picked from a user list). No Azure or Entra identities |
| Card order | Stored as a position within the column. A move is one API call (ticket, target column, target index); the server owns the order, renumbers the affected columns in one transaction, and returns the result |
| Failed move | The UI puts the card back and shows a notification |
| Filter | One search box, client-side, over title, `#id` and tags |
| Refresh | The board refreshes itself every 15 seconds while the tab is visible and nobody is dragging a card (`auto-refresh.ts`); a refresh that finds the same board redraws nothing, and one that fails says nothing. It also reloads when the tab or window regains focus and after a card dialog closes. There is no Reload button (removed: the automatic refresh replaced it) |
| API | Under the Management API with its versioned route, group "Esatto DevOps", route prefix `esatto/devops`; all endpoints require the section permission |
| Language | UI strings are English localization keys in `Client/src/lang/en.ts` registered as a `localization` extension. A Swedish file is one extra file if the demo needs it |
| Later column meaning | Not designed now. The later engine will need to know which column means "engine working" or "waiting for client approval" (Automate does this with per-board column names). Columns being data keeps that open |
| Tests | xUnit over the services: column rules (unique names, last column, delete only when empty), move and reorder, seeding, HTML sanitizing, comment ownership (edit and delete own only). Vitest over pure client functions (reorder, filter). Seams for the database and the user list |

## How it works

### Parts

- **Backend (C#, Razor class library):** a composer that registers services, the migration plan and the controllers; stores for columns, tickets and comments; a board service that owns ordering and the column rules; controllers for board load, ticket create/update/move, comments, and column management.
- **Client (Lit + TypeScript + Vite, built into `wwwroot/App_Plugins/<PackageId>/`):** the `umbraco-package.json` manifest (section, section view, modals, localization); the Board element with column and card elements; the ticket side panel; the Board settings dialog; `api.ts`; helper modules with Vitest tests.
- **Data (own tables, created by migrations):** columns, tickets, comments. Names, keys and indexes are the builder's, following ScheduledTasks. The ticket `#id` must be stable and never reused.

### Sketches

```
DevOps ▸ Board            [ search... ]     [ ⟳ ]  [ ⚙ ]   [ + New item ]
┌ New · 3 ────────┐ ┌ Active · 2 ─────┐ ┌ Review · 1 ─────┐ ┌ Done · 4 ───────┐
│▌#12 Fix footer  │ │▌#9 Add dropdown │ │▌#7 Update logo  │ │ #3 ...          │
│  link on mobile │ │  to top nav     │ │                 │ │                 │
│  Anna   bug     │ │  Carl   nav     │ │  Carl           │ │                 │
└─────────────────┘ └─────────────────┘ └─────────────────┘ └─────────────────┘
```

```
Board settings                                          ✕
Columns
  ⋮⋮  [ New     ]   ▲ ▼  🗑
  ⋮⋮  [ Active  ]   ▲ ▼  🗑
  ⋮⋮  [ Review  ]   ▲ ▼  🗑
  ⋮⋮  [ Done    ]   ▲ ▼  🗑 (disabled: holds 4 tickets)
  [ + Add column ]
                                  [ Cancel ]  [ Save ]
```

## Needs setting up (outside the code)

- A user group with the DevOps section granted, on the pilot site, to see it.
- Where to try it: Lindahls, on Carl's machine, through a local reference to the package project. **Nothing about it may reach the Lindahls repo:** the Lindahls pipeline runs a plain `dotnet restore` with no feed login and `NuGet.config` resolves `Esatto.Umbraco.Backoffice.*` from nuget.org only, so a committed reference to this unpublished package would break the Lindahls build and its deploy to Live. How the reference is kept local (for example an uncommitted or git-ignored file) is the builder's call; any change to the Lindahls repo is for Carl to approve.
- A local SQL Server (LocalDB or a Docker container) to test the migrations and queries against SQL Server as well as SQLite.

## Success criteria

- Installed in Lindahls, the DevOps section shows for a user in a group that has it, with the four default columns.
- Create a ticket, drag it across columns and within a column, open it and edit every field, add a comment, filter by text. After a reload everything is as left, including the order.
- Delete a ticket: after a confirmation it is gone together with its comments, and the next new ticket gets a number that was never used.
- Format text in the description and acceptance criteria (headings, bold, lists, links): it persists and renders the same after a reload (if the plain-text fallback shipped, the same holds for line breaks). Saving content with a script tag or an event-handler attribute stores it with those removed.
- Add a comment, edit it (it shows as edited), delete it after a confirmation. Another user cannot edit or delete it, and the API refuses the attempt.
- In Board settings: add a column, rename one, reorder (by dragging and by the arrow buttons), delete an empty one. Deleting a column with cards is refused with a clear message, and the last column can't be deleted.
- A user without the section sees no DevOps section, and the API returns 403 to them.
- Works on SQLite and on a local SQL Server (LocalDB or Docker), with the tables created by migration on first start. Cloud is not exercised in this slice; the package must still be correct for Cloud's SQL Server, which is why SQL Server is tested locally.
- The xUnit and Vitest tests pass.

## After this slice (context only)

1. **TicTac activity on ticket creation** (replaces the Logic App), reusing the exactly-once and retry approach of Esatto.Maintenance's `TicTacClient`. TicTac's API documents `POST /v1/activities`; the docs page is dated, so verify.
2. **Engine:** a port of Automate that reads tickets from this board, uses GitHub for repositories and PRs, and runs the agent on GitHub Actions (Umbraco Cloud can't run git or the agent).
3. **Test content, client approval, promotion to Test and Live.**

Parked: who approves and where; whether the package becomes public on nuget.org (the engine's prompts would be public); a cross-client overview, if wanted; column roles for the engine.

## Left to the builder

- Table and column names, indexes, the id strategy and the transaction approach for renumbering.
- The API shape (DTOs, endpoints), and hand-written client versus generated client (AICosts is hand-written).
- Component structure, styling within the sketches, and how the sorter is wired across columns.
- Which sanitizer to use on the server, and the details of hosting the editor. The order of routes to try, and the fallback, are fixed in the "Editor fallback" row; the builder does not choose another editor.
- Test seams.
- Whether the section view and the dialogs need extra Umbraco extension types beyond those named here.
