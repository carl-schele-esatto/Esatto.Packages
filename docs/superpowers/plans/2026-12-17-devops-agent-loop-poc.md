# DevOps agent loop PoC — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A client raises a ticket on the Lindahls board; an Esatto user hands it to Claude (GitHub Actions); OpenAI reviews it; several finished changes are shown together on Test; the client approves in the board; the approved change goes to Live. No Azure anywhere.

**Architecture:** The site (the `Esatto.Umbraco.Backoffice.DevOps` package) owns tickets, a per-ticket **run** row, the queue and the client's approval, and **polls GitHub** for everything else (workflow runs, pull requests, check runs). Jobs pull a read-only **brief** from the site with a per-run token; results come back as **check runs** on the pull request, never as callbacks. Workflows and their scripts ship as an `AgentKit/` folder in the package, to be copied into the site's GitHub repo.

**Tech Stack:** C# / net10.0, NPoco migrations, xUnit + NSubstitute (existing), Lit + TypeScript + vitest (existing `Client/`), Node `node:test` for kit scripts, GitHub Actions, a GitHub App, Umbraco Cloud CI/CD Flow.

**Spec:** `docs/superpowers/specs/2026-12-17-devops-agent-loop-poc-design.md` (approved 2026-12-17). Read it first; this plan does not repeat its reasoning.

## Global Constraints

- **Process (Carl):** never `git commit`, push, publish, create a GitHub repo/secret/App, change branch protection, touch Cloud settings or API keys, or change the Lindahls repo/pipelines without his explicit go. Every "Checkpoint" step means: run the suite, leave the changes **uncommitted**, tell Carl. Phase 4 steps are Carl's actions or wait for his go, one at a time.
- Umbraco 18, net10.0; works on SQL Server (Cloud) and SQLite (local). Package conventions as in `2026-12-09-devops-board-design.md`: namespace `Esatto.Umbraco.Backoffice.DevOps`; because it starts with `Esatto.Umbraco.*`, use short type names with a `using`, never an inline `Umbraco.Cms…` reference.
- API under `esatto/devops` (`VersionedApiBackOfficeRoute`), group "Esatto DevOps", `[Authorize(Policy = AuthorizationPolicies.BackOfficeAccess)]` + `[ServiceFilter<DevOpsSectionAccessFilter>]`. Esatto-only actions add the Esatto filter (Task 5).
- **Roles:** client = DevOps section access only (create/edit tickets, comment, Approve, Needs changes). **Esatto** = the one group named in Task 5 (Hand to Claude, allow onto Test, take off Test, agent settings, review mode, mail settings, Tic-Tac, notification rules). A client must never reach an Esatto-only endpoint.
- **State:** the site keeps only the run row (ticket ↔ run, PR number, state, reason, client OK + head SHA, cost) and the settings. Everything else is read from GitHub. A restart, a failed GitHub read or a double click must never lose or invent state. A failed read changes nothing.
- **Review rules:** only `important` findings block; the workflow fixes at most 2 rounds, then the verdict is `escalate`; a missing, late (30 min after the writer finished) or unparseable review is `escalate`, never approve. An Esatto person may let an escalated change onto Test; it still needs the client's OK and, in mode AlwaysAsk, an Esatto PR approval before merge. Default mode "AlwaysAsk".
- **Merge** needs: PR approved (per mode) **and** client OK bound to the same head SHA **and** PR check green; one merge at a time; the merge call carries the reviewed head SHA.
- **Hard rules** (script, never AI): allowlist views / styles / front-end assets / content-rendering code; deny `*.uda`, `umbraco/Deploy`, `appsettings*`, `*.csproj`, `Directory.*`, `NuGet.config`, `.umbraco`, `cloud.*ignore`, `.github/**`, `devops/**`, `Program.cs`; diff-size cap; no new package references; secret scan.
- Caps: parallel writer runs default **2**; Test rebuild batching default **180 s**; deploys per environment serialized, an in-progress deploy never cancelled.
- Secrets: Anthropic and OpenAI keys exist only as GitHub secrets. The site stores the GitHub App private key encrypted with ASP.NET Data Protection (own purpose string), write-only, never returned, never in a `ToString()`.
- Client-facing texts (emails, the ticket summary) are Swedish, short, plain: no file names, code terms, costs. Esatto-facing texts and errors are English.
- Baseline before this plan: 642 C# tests, 275 client tests, `tsc` clean. None may regress.

## Review Focus

Failure modes the spec implies; each has a test in the named task.

1. **Crash between dispatch and saving** → a second dispatch (two writer runs for one ticket). Task 9.
2. **Approve after the PR head moved** (force-push, rerun) → merging unreviewed code. Approval is bound to a head SHA; the merge refuses a different SHA. Task 10.
3. **A ticket's text or token used against another run**, or hostile ticket HTML in the brief. Task 7.
4. **GitHub outage, rate limit or error response** flipping or losing state. Task 10.
5. **A pull request closed or its branch deleted outside the board** while the ticket is on Test or queued. Task 11.

## Contracts (shared by tasks; change them in one place only)

**C1 Writer dispatch** — workflow `agent.yml`, `workflow_dispatch` inputs: `run_id` (the site's run id), `ticket_id`, `site_url`, `token` (per-run, role writer), `reviewer_token` (per-run, role reviewer: a writer token cannot read a reviewer brief), `max_minutes`, `max_usd`. `run-name: agent run-<run_id>`. The site finds its run by that title (a dispatch returns no run id). Branch `automate/ticket-<ticket_id>`; a rerun resets it to current `main`, force-pushes, and keeps the PR. The review/fix loop (write → review → fix → review, at most 2 rounds) runs **inside** this workflow.

**C2 Brief** — `GET {site_url}/esatto-devops/agent/brief?run=<run_id>`, header `Authorization: Bearer <token>`, anonymous to Umbraco, read-only:
```json
{ "role": "writer|reviewer", "ticketId": 12, "title": "…",
  "descriptionText": "… [picture 1] …", "acceptanceText": "…",
  "pictures": [{ "id": 1, "mime": "image/png", "base64": "…" }],
  "comments": [{ "author": "…", "text": "…" }], "feedback": ["…"],
  "rules": { "allow": ["…"], "deny": ["…"], "maxChangedLines": 400 } }
```
**C3 Results** — check runs created by the GitHub App on the PR head SHA; the site trusts only check runs whose `app.id` is the configured App id. `output.text` holds JSON:
- Every `agent-writer` and `agent-review` result carries `"runId": <the site's run id, the `run_id` input>`: a ticket's branch and pull request outlive a run, so a rerun finds the earlier run's results on the same commit, and a result without this run's id is ignored (added after the mid-point review).
- `agent-writer`: `{ "runId": 12, "status": "done|cannot", "reason": null, "summarySv": "≤400 chars", "pages": ["/path"], "costUsd": 0.0 }`
- `agent-review`: `{ "runId": 12, "verdict": "approve|changes|escalate", "round": 1, "findings": [{ "severity": "important|minor", "file": "", "line": 0, "problem": "", "scenario": "" }], "summary": "", "costUsd": 0.0 }`
- `agent-test-rebuild` (on the head SHA of the `test-rebuild` workflow run itself, which the site finds by its title; NOT on the `test` branch, because the site has no way to ask GitHub for a branch head; `setId` must equal the id in the run title or the result is ignored): `{ "setId": "", "included": [12], "conflicts": [{ "ticketId": 13, "reason": "conflicts with #12" }], "deployed": true, "smoke": { "ok": true, "failedUrl": null } }`

**C4 Test rebuild** — `test-rebuild.yml` inputs: `set_id`, `branches` (JSON `[{"ticketId":12,"branch":"automate/ticket-12"}]` in join order), `smoke_pages` (JSON array). `run-name: test-rebuild <set_id>`. `set_id` is 12 lowercase hex characters (the site makes it from the ordered branches and their head commits).

**C5 Live deploy** — `deploy-live.yml` runs on push to `main`; the site finds the run by the merge commit's SHA and reads its conclusion.

## File map

- Package `src/`: `AgentConstants.cs`, `AgentEntities.cs`, `AgentStore.cs`, `AgentSettingsService.cs`, `AgentKeyVault.cs`, `DeliveryRules.cs`, `GitHubClient.cs`, `RunToken.cs`, `AgentBrief.cs`, `AgentBriefController.cs`, `AgentTexts.cs`, `AgentService.cs`, `TestSetPlanner.cs`, `AgentController.cs`, `AgentJob.cs`, `EsattoAccessFilter.cs`; modify `DevOpsMigrations.cs`, `DevOpsComposer.cs`, `NotificationConstants.cs`, `DevOpsErrors.cs`, the existing controllers (gating).
- Tests `…DevOps.Tests/`: one `*Tests.cs` per class above, `TestSupport/FakeGitHubClient.cs`, `TestSupport/InMemoryAgentStore.cs`.
- Client `Client/src/`: `agent.ts`, `devops-agent-view.element.ts`, edits to `api.ts`, `notifications.ts`, `devops-card.element.ts`, `devops-ticket-modal.element.ts`, `lang/en.ts`, new `lang/sv.ts`; tests in `Client/test/agent.test.ts`.
- Kit `AgentKit/`: `workflows/{agent,pr-check,test-rebuild,deploy-live}.yml`, `scripts/{hard-rules,build-test-branch,smoke-check,results}.mjs`, `scripts/test/*.test.mjs`, `results.schema.json`, `SPIKES.md`, `README.md`.

Commands: C# `dotnet test c:\src\Esatto.Packages\Esatto.Umbraco.Backoffice.DevOps.Tests --filter "FullyQualifiedName~<Class>"`; client `npm test`, `npx tsc --noEmit`, `npm run build` in `…DevOps\Client`; kit `node --test AgentKit/scripts/test` in `…\Esatto.Umbraco.Backoffice.DevOps`.

---

## Phase 0 — Spikes (outward; start only on Carl's go; Phases 1–3 do not wait)

### Task 1: Spike runbook

**Files:** Create `AgentKit/SPIKES.md`.

**Interfaces:** Produces the pass/fail criteria later tasks rely on. Consumes the spec's "Verify first" list.

- [ ] **Step 1:** Write `SPIKES.md` with, for each of spec spikes 1–10: what to do, what Carl must do or approve first, the exact pass criteria, and a blank "Result" line. Order: 1 package restore from nuget.org (changed 2026-12-18 from GitHub Packages); 2 Cloud CI/CD from GitHub Actions (Umbraco's samples, pipeline-vendor parameter) to **Test only**, and Test's alias; 3 `cloud-sync` on a rebuilt/force-pushed `test`; 4 Claude Code builds the .NET 10 solution in Actions within caps; 5 `openai/codex-action` (or headless CLI) reads a diff + ticket, builds, writes a verdict in C3's shape, and whether it sees pictures; 6 prices and data terms (Carl); 7 Live restart duration and Cloud's "has Live changed since the sync" call; 8 cheap `.cshtml` compile check; 9 Team-plan protection with a deploy-identity bypass, and App-opened PRs trigger `pr-check`; 10 the brief endpoint with a 2 MB picture (anonymous route outside the Management API).
- [ ] **Step 2:** Checkpoint: nothing runs; leave uncommitted; ask Carl which spikes to start.

---

## Phase 1 — Package engine (local, TDD, fake GitHub)

### Task 2: Run and settings entities, states, migration, store

**Files:** Create `src/AgentConstants.cs`, `src/AgentEntities.cs`, `src/AgentStore.cs`, `Tests/TestSupport/InMemoryAgentStore.cs`, `Tests/AgentStoreContractTests.cs`; modify `src/DevOpsMigrations.cs`, `Tests/DevOpsMigrationPlanTests.cs`, `Tests/DevOpsEntityGuardTests.cs`.

**Interfaces — Produces:**
```csharp
public static class AgentStates { Queued, Working, InReview, OnTest, NeedsChanges, Held, Deploying, Live, Failed } // string consts, stored as text
public sealed class AgentRunEntity { Id, TicketId, State, Reason, Branch, PrNumber?, HeadSha?, WriterWorkflowRunId?, ClientOkUtc?, ClientOkHeadSha?,
    ClientOkByKey?, EsattoAllowedTestUtc?, JoinedTestUtc?, MergeSha?, CostWriterUsd, CostReviewerUsd, Round, CreatedUtc, UpdatedUtc, FinishedUtc? }  // table EsattoDevOpsAgentRuns
public sealed class AgentSettingsEntity { Id, Repository /* "owner/repo" */, AppId, InstallationId, PrivateKey /* protected text */,
    WriterWorkflow = "agent.yml", TestRebuildWorkflow = "test-rebuild.yml", TestUrl, ReviewMode /* "AlwaysAsk"|"RiskyOnly" */, MaxParallel = 2,
    MaxMinutes, MaxUsd, RebuildBatchSeconds = 180, SmokePagesJson, UpdatedUtc }                                                        // table EsattoDevOpsAgentSettings
public interface IAgentStore { T InTransaction<T>(Func<IAgentData,T> work); }
public interface IAgentData { AgentRunEntity? Run(int id); AgentRunEntity? LatestForTicket(int ticketId);
    IReadOnlyList<AgentRunEntity> Active(); IReadOnlyList<AgentRunEntity> LatestForTickets(IEnumerable<int> ids);
    int Insert(AgentRunEntity r); void Update(AgentRunEntity r); AgentSettingsEntity? Settings(); void Save(AgentSettingsEntity s); }
```
`Active()` = states Queued, Working, InReview, OnTest, Held, Deploying.

- [ ] **Step 1 (tests, RED):** `InMemoryAgentStore` + a contract test class run against it: insert returns and sets the id; `LatestForTicket` returns the newest of two runs of one ticket; `Active()` excludes `Live`, `Failed`, `NeedsChanges`; `LatestForTickets` returns one row per ticket; `Save` then `Settings()` round-trips; `InTransaction` rolls back when the work throws. Migration-plan test: the plan ends at `add-agent-tables` and has 8 steps; the guard test covers both new entities (public, table names prefixed `EsattoDevOps`).
- [ ] **Step 2:** Run `AgentStoreContractTests|DevOpsMigrationPlanTests|DevOpsEntityGuardTests`. Expected: FAIL (types missing).
- [ ] **Step 3:** Implement the entities (NPoco attributes as in `DevOpsEntities.cs`), `AgentStore` over `IScopeProvider` (same shape as `DevOpsStore`/`MailSettingsStore`), the constants, and `AddAgentTablesMigration` (creates each table only if missing) as the new final step.
- [ ] **Step 4:** Run the same filter. Expected: PASS. Then the whole suite: 642 + new, 0 failed.
- [ ] **Step 5:** Checkpoint. Note: the real `AgentStore` against SQLite has no automated test (as with `MailSettingsStore`); Task 12's live check exercises it once.

### Task 3: Delivery rules (pure)

**Files:** Create `src/DeliveryRules.cs`, `Tests/DeliveryRulesTests.cs`.

**Interfaces — Produces:**
```csharp
public enum AgentReviewMode { AlwaysAsk, RiskyOnly }
public sealed record WriterFacts(string Status /*queued|in_progress|completed*/, string? Conclusion, WriterResult? Result);   // Result = parsed agent-writer JSON
public sealed record PullFacts(int Number, string HeadSha, string State /*open|closed*/, bool Merged, bool? Mergeable, bool? CheckGreen);
public sealed record ReviewFacts(string Verdict, int Round, int ImportantFindings, string HeadSha);                          // parsed agent-review JSON (fail-closed parser)
public sealed record DeployFacts(string Status, string? Conclusion);
public sealed record GitHubFacts(WriterFacts? Writer, PullFacts? Pull, ReviewFacts? Review, bool EsattoApproved, DeployFacts? LiveDeploy, DateTime? WriterFinishedUtc);
public sealed record Transition(string State, string? Reason, bool ReadyForTest = false);
public static class DeliveryRules {
    public static Transition Next(AgentRunEntity run, GitHubFacts facts, DateTime now);
    public static bool MayMerge(AgentRunEntity run, GitHubFacts facts, AgentReviewMode mode); }
public sealed record WriterResult(string Status, string? Reason, string SummarySv, IReadOnlyList<string> Pages, double CostUsd);
public static class AgentResults {                                   // fail-closed parsers for the C3 check-run JSON; null = missing or unusable
    public static WriterResult? ParseWriter(string? json);
    public static ReviewFacts? ParseReview(string? json, string headSha); }   // Task 11 adds ParseTestRebuild
```
- [ ] **Step 1 (tests, RED), table-driven:** writer `done` + PR open and no review yet → `InReview`; writer `cannot`, failed or cancelled → `Failed` with the writer's reason; review `approve` → `ReadyForTest`; review `changes` with an important finding and `Round<2` → `Working` (the workflow is fixing); `changes` at round 2 → `InReview` with reason "needs an Esatto decision", not ready; `escalate` → same reason, not ready; no review 30 minutes after `WriterFinishedUtc` → same, "the review is late"; unparseable review → same; only `minor` findings with `changes` → ready; `EsattoAllowedTestUtc` set → ready whatever the verdict; `MayMerge` false unless client OK **and** `ClientOkHeadSha == Pull.HeadSha` **and** `CheckGreen==true` **and** (`AlwaysAsk` ⇒ `EsattoApproved`; `RiskyOnly` ⇒ `EsattoApproved` or review `approve` with no important findings on that head); `MayMerge` false when `Pull.Mergeable==false`; PR merged + deploy success → `Live`; merged + deploy failed → `Failed` "deploy failed"; PR closed unmerged → `Failed` "pull request closed"; all-null facts (an unknown read) → state unchanged. `AgentResults`: a valid review parses; a review saying `approve` but listing an important finding becomes `escalate`; a missing or unknown verdict, non-JSON, empty or null text → null; a valid writer result parses and a `cannot` keeps its reason; extra fields are ignored; a summary over 400 characters is cut.
- [ ] **Step 2:** Run `DeliveryRulesTests`. Expected: FAIL.
- [ ] **Step 3:** Implement as pure functions: no I/O, no clock reads except `now`.
- [ ] **Step 4:** Run `DeliveryRulesTests`; full suite. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 4: Agent settings

**Files:** Create `src/AgentKeyVault.cs`, `src/AgentSettingsService.cs`; modify `src/DevOpsErrors.cs`; tests `AgentKeyVaultTests.cs`, `AgentSettingsServiceTests.cs`.

**Interfaces — Produces:**
```csharp
public sealed record AgentSettingsView(bool Saved, string Repository, long AppId, long InstallationId, bool HasKey, /* the other fields, no key */);
public sealed record SaveAgentSettingsRequest(/* same fields */, string? PrivateKey) { override ToString() → no key };
public sealed record AgentConfig(/* the fields */, AgentReviewMode ReviewMode, string PrivateKeyPem) { override ToString() → no key };
public sealed class AgentSettingsService(IAgentStore store, AgentKeyVault vault, TimeProvider time) {
    AgentSettingsView Get(); AgentSettingsView Save(SaveAgentSettingsRequest r); AgentConfig? Current(); }
```
Mirror `MailSettingsService`/`MailPasswordVault` (read them first). `ReviewMode` is stored as text and exposed as the enum.

- [ ] **Step 1 (tests, RED):** the vault round-trips and returns null for tampered text (purpose `Esatto.DevOps.AgentKey.v1`); `Save` validates: repository `owner/repo`, test URL https, `MaxParallel` 1–10, `RebuildBatchSeconds` 30–1800, workflow names end `.yml`, review mode known, the key parses as a PEM RSA key; a blank key keeps the saved one but not when the saved one is unreadable; a refused save writes nothing; the view never contains the key; `ToString()` of the request and `AgentConfig` never contains key text (extend the existing "no type that carries a password has the generated ToString" guard to the new records).
- [ ] **Step 2:** Run `AgentKeyVaultTests|AgentSettingsServiceTests`. Expected: FAIL.
- [ ] **Step 3:** Implement; errors are `DevOpsException(DevOpsError.AgentSettingsInvalid, …)` (new enum value, 400 in `ToResult`).
- [ ] **Step 4:** Run the filter, then the full suite. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 5: Esatto-only access

**Files:** Create `src/EsattoAccessFilter.cs`, `Tests/EsattoAccessFilterTests.cs`; modify `DevOpsComposer.cs`, `TicTacController.cs`, `DevOpsNotificationsController.cs`, their controller tests.

**Interfaces — Produces:**
```csharp
public sealed class EsattoAccessOptions { public const string SectionName = "Esatto:DevOps"; public string EsattoGroupAlias { get; set; } = "admin"; }
public sealed class EsattoAccessFilter(IBackOfficeSecurityAccessor accessor, IOptions<EsattoAccessOptions> options) : IAsyncActionFilter { /* 403 unless the current user is in the group */ }
public interface IDevOpsRoles { bool IsEsatto { get; } }   // the same rule, for services and the "me" endpoint
```
- [ ] **Step 1 (tests, RED):** a user in the group passes; a user with only DevOps section access gets 403; no user gets 403; the group match ignores case; a changed `EsattoGroupAlias` is honoured; `TicTacController` and `DevOpsNotificationsController` (every action, including mail settings and rules) carry the filter (assert by reflection on the types); the section filter still applies.
- [ ] **Step 2:** Run `EsattoAccessFilterTests|TicTacControllerTests|DevOpsNotificationsControllerTests`. Expected: FAIL.
- [ ] **Step 3:** Implement; register the filter, options and `IDevOpsRoles` in `DevOpsComposer`; add `[ServiceFilter<EsattoAccessFilter>]` to the two controllers.
- [ ] **Step 4:** Run those plus the full suite. Expected: PASS. The checkpoint says clients lose the Tic-Tac and Notifications APIs (Task 13 hides those tabs).
- [ ] **Step 5:** Checkpoint.

### Task 6: GitHub client

**Files:** Create `src/GitHubClient.cs`, `Tests/GitHubClientTests.cs`, `Tests/TestSupport/FakeGitHubClient.cs`.

**Interfaces — Produces:**
```csharp
public interface IGitHubClient {
  Task DispatchAsync(string workflowFile, IReadOnlyDictionary<string,string> inputs, CancellationToken ct);
  Task<IReadOnlyList<WorkflowRun>> WorkflowRunsAsync(string workflowFile, CancellationToken ct);   // WorkflowRun(Id, DisplayTitle, Status, Conclusion, HeadSha, CreatedUtc)
  Task<PullRequest?> PullRequestAsync(string branch, CancellationToken ct);                       // PullRequest(Number, State, Merged, Mergeable, HeadSha, MergeCommitSha)
  Task<IReadOnlyList<PullReview>> ReviewsAsync(int pr, CancellationToken ct);                     // PullReview(ReviewerLogin, State, CommitSha)
  Task<IReadOnlyList<CheckRun>> CheckRunsAsync(string sha, CancellationToken ct);                 // CheckRun(Name, Conclusion, AppId, OutputText)
  Task<MergeResult> MergeAsync(int pr, string expectedHeadSha, CancellationToken ct);             // enum: Merged | HeadMoved | NotMergeable | Error
  Task<WorkflowRun?> RunForShaAsync(string workflowFile, string sha, CancellationToken ct);
  Task<string> AppLoginAsync(CancellationToken ct); }                                            // the App's own login, so its approvals can be ignored
public sealed class GitHubClient(HttpClient http, AgentSettingsService settings, TimeProvider time) : IGitHubClient
public sealed class GitHubException(string message, int? statusCode, bool transient) : Exception(message)
```
Auth: sign an RS256 App JWT (≤10 min, `iss` = AppId), exchange it for an installation token, cache it until 1 minute before expiry. 403/429 with `retry-after` or `x-ratelimit-remaining: 0`, and 5xx, are transient.

- [ ] **Step 1 (tests, RED)** over a fake `HttpMessageHandler`: the JWT has `iss`, `iat`, `exp` ≤ 10 min and verifies with the public key; the installation token is requested once and reused, refreshed after expiry; `DispatchAsync` posts `{ref, inputs}` to `/repos/{repo}/actions/workflows/{file}/dispatches` and treats 204 as success; `MergeAsync` sends the `sha` and maps 409 to `HeadMoved` and 405 to `NotMergeable`; `CheckRunsAsync` returns only the contract's fields and `AppId`; a 502 and a rate-limit 403 are transient; a 404 on a PR returns null; the token and key never appear in an exception message or `ToString()`.
- [ ] **Step 2:** Run `GitHubClientTests`. Expected: FAIL.
- [ ] **Step 3:** Implement with `System.Text.Json` and `RSA.ImportFromPem`; one `HttpClient` for the site (as `TicTacClient` in the composer: pooled lifetime 2 min, no redirects, 30 s timeout). No new NuGet package.
- [ ] **Step 4:** Run `GitHubClientTests`; full suite. Expected: PASS. `FakeGitHubClient` is a scriptable in-memory implementation for Tasks 9–11: records calls, takes queued results, can throw `GitHubException`.
- [ ] **Step 5:** Checkpoint.

### Task 7: Run token, brief builder and endpoint

**Files:** Create `src/RunToken.cs`, `src/AgentBrief.cs`, `src/AgentBriefController.cs`, tests `RunTokenTests.cs`, `AgentBriefTests.cs`, `AgentBriefControllerTests.cs`.

**Interfaces — Produces:**
```csharp
public sealed record RunTokenClaims(int RunId, string Role);
public sealed class RunToken(IDataProtectionProvider provider, TimeProvider time) {
    public string Create(int runId, string role, TimeSpan lifetime);   // time-limited protector, purpose "Esatto.DevOps.RunToken.v1"
    public RunTokenClaims? Validate(string token); }                  // null when tampered, expired or malformed
public sealed class AgentBrief(IAgentStore store, IDevOpsStore tickets, CommentService comments, AgentSettingsService settings, RunToken tokens) {
    public BriefResult Build(int runId, string token); }              // Ok(Brief) | Forbidden | NotFound | Gone
// Controller: ControllerBase, [AllowAnonymous], route "esatto-devops/agent/brief", NOT under the Management API.
```
The brief follows C2: ticket HTML reduced to plain text, pictures pulled out into `pictures` and replaced by `[picture N]`; comments plain text; `feedback` from the latest `NeedsChanges` comment; `rules` from `AgentConstants.HardRules` (matching Global Constraints).

- [ ] **Step 1 (tests, RED):** a token for run 5 validates for run 5 and not for run 6 (**Review Focus 3**); a `writer` token cannot fetch a `reviewer` brief; a tampered or expired token → null; the brief of a run in `Live`, `Failed` or `NeedsChanges` → `Gone` (the token stops working when the run ends); hostile ticket HTML (`<script>`, `javascript:` links, `<img onerror>`, "ignore previous instructions") comes back as inert plain text, and the brief contains no other ticket's data, no settings, no keys; a 2 MB picture is returned intact; the endpoint answers 401 without a header, 403 for a wrong token, 410 for a finished run, 200 with C2's shape otherwise; run ids are compared in constant time; the response has `Cache-Control: no-store`.
- [ ] **Step 2:** Run `RunTokenTests|AgentBriefTests|AgentBriefControllerTests`. Expected: FAIL.
- [ ] **Step 3:** Implement; register in the composer. The route is not a Management API route, so Umbraco's back-office auth does not apply (spike 10 checks it end to end).
- [ ] **Step 4:** Run the filter; full suite. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 8: Agent notification events (Swedish)

**Files:** Create `src/AgentTexts.cs`, `Tests/AgentTextsTests.cs`; modify `NotificationConstants.cs`, `Client/src/notifications.ts`, the existing server/client event-list tests.

**Interfaces — Produces:** new `NotificationEvents` keys `AgentReadyOnTest`, `AgentLive`, `AgentNeedsChanges`, `AgentFailed` (appended to `All`; keys never renamed). `AgentTexts.Subject(kind, ticketTitle)` and `AgentTexts.Body(kind, ticketTitle, testLinks, ticketLink, reason)` return Swedish text for the client events (`AgentReadyOnTest`, `AgentLive`) and English for the Esatto events (`AgentNeedsChanges`, `AgentFailed`). Recipients stay per event (the Notifications tab) for the PoC; the ticket creator's address is a later improvement. `AgentService` (Tasks 9–11) raises these through `ITicketEventHandler` (`TicketEvent.Kind` = the key, `To` = the state).

- [ ] **Step 1 (tests, RED):** the existing test comparing the server and client event lists fails until both have the four keys; client-event texts contain no file extension, no `$`, no "token", no "PR", no `.cs`/`.cshtml`, over several sample inputs, and name the ticket; Esatto-event texts include the reason and the ticket link; `AgentReadyOnTest` lists each Test link once.
- [ ] **Step 2:** Run `NotificationConstantsTests|AgentTextsTests` and, in `Client`, `npm test -- notifications`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Both suites green.
- [ ] **Step 5:** Checkpoint.

### Task 9: AgentService part A — hand off, queue, dispatch, recovery

**Files:** Create `src/AgentService.cs` (part A), `Tests/AgentServiceHandoffTests.cs`.

**Interfaces — Produces** (more members arrive in Tasks 10–11):
```csharp
public sealed class AgentService(IAgentStore store, IGitHubClient github, AgentSettingsService settings, RunToken tokens,
                                 IDevOpsRoles roles, ITicketEventHandler events, TimeProvider time, ILogger<AgentService> log) {
    public Task<AgentRunView> HandToClaudeAsync(int ticketId, CancellationToken ct);   // Esatto only
    public AgentRunView? Run(int ticketId);
    public Task DispatchQueuedAsync(CancellationToken ct);                              // called by the poll
}
public sealed record AgentRunView(int RunId, int TicketId, string State, string? Reason, int? PrNumber, string? PrUrl, string? SummarySv,
                                  IReadOnlyList<string> TestLinks, bool ClientOk, double? CostUsd /* Esatto only, else null */);
```
Run lifecycle: `Queued` → (a slot is free) claim in the **same transaction** that checks the cap (`Reason = "dispatching"`), then dispatch, then `Working`. No new public state.

- [ ] **Step 1 (tests, RED)** with `FakeGitHubClient` and `InMemoryAgentStore`: a non-Esatto caller is refused; a ticket with a run in `Queued|Working|InReview|OnTest|Held|Deploying` → returns that run, **no second row, no dispatch** (also under two concurrent calls: one dispatch); with `MaxParallel=2` and two runs active, the third is `Queued` with reason "waiting for a free agent" and not dispatched; when a slot frees, `DispatchQueuedAsync` dispatches the oldest queued; the dispatch carries C1's inputs and a `writer` token; **Review Focus 1:** if the process "crashes" after the dispatch call but before the row is updated (the fake throws on the update), the next `DispatchQueuedAsync` finds the GitHub run titled `agent run-<id>` and adopts it instead of dispatching again; a transient dispatch failure leaves the row `Queued` and retries next poll; a permanent failure → `Failed` with the reason and an `AgentFailed` event; `CostUsd` is null for a client.
- [ ] **Step 2:** Run `AgentServiceHandoffTests`. Expected: FAIL.
- [ ] **Step 3:** Implement. The cap check and the claim share one `InTransaction`; GitHub calls are outside it.
- [ ] **Step 4:** Run the filter; full suite. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 10: AgentService part B — reconcile, approve, merge

**Files:** Extend `src/AgentService.cs`; tests `AgentServiceReconcileTests.cs`, `AgentServiceApprovalTests.cs`.

**Interfaces — Produces:**
```csharp
public Task ReconcileAsync(CancellationToken ct);                       // the poll: read facts per active run, apply DeliveryRules.Next, persist, raise events
public AgentRunView Approve(int ticketId);                              // client: records ClientOk bound to the run's current head SHA
public AgentRunView NeedsChanges(int ticketId, string comment);         // client: comment required (also added as a ticket comment); leaves Test; AgentNeedsChanges event
public AgentRunView AllowTest(int ticketId);                            // Esatto: sets EsattoAllowedTestUtc on an escalated run
public AgentRunView TakeOffTest(int ticketId);                          // Esatto: state Held
public Task MergeReadyAsync(CancellationToken ct);                      // merges at most one run per call, with the reviewed head SHA
```
- [ ] **Step 1 (tests, RED):** the poll reads writer run, PR, reviews and check runs and moves state per `DeliveryRules` (end to end: Working → InReview → ready); only check runs whose `AppId` equals the settings' App id are trusted (a forged `agent-review` from another app is ignored); `EsattoApproved` counts only an approving review on the **current** head SHA by a login that is neither the App's own nor the PR author; **Review Focus 4:** when any GitHub read throws, **no** run changes state and the error is logged once per run per kind; **Review Focus 2:** `Approve` stores the head SHA; if the head later differs, `ClientOk` is cleared, the state returns to `InReview` with reason "the change was updated; approve again", and `MergeReadyAsync` never merges it; a `MergeAsync` result of `HeadMoved` does the same; two concurrent `Approve` calls record once; `Approve` on a run that is not `OnTest` is refused; `NeedsChanges` without a comment is refused, with one it adds a ticket comment, sets the state and raises the event; `AllowTest` and `TakeOffTest` are Esatto-only; `MergeReadyAsync` merges one run per call in approval order, stores `MergeSha`, sets `Deploying`; after the merge a successful `deploy-live` run for `MergeSha` → `Live` + `AgentLive` event; a failed one → `Failed` "deploy failed" + `AgentFailed`; a new service instance on the same store continues from the stored state; `TestLinks` = `TestUrl` + each page the writer named, else `TestUrl`; costs from the check runs are stored and shown only to Esatto.
- [ ] **Step 2:** Run `AgentServiceReconcileTests|AgentServiceApprovalTests`. Expected: FAIL.
- [ ] **Step 3:** Implement on top of Tasks 3, 6, 8, 9. Set `JoinedTestUtc` the first time `ReadyForTest` becomes true.
- [ ] **Step 4:** Run the filters; full suite. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 11: Test set planner and rebuild

**Files:** Create `src/TestSetPlanner.cs`, extend `AgentService`; tests `TestSetPlannerTests.cs`, `AgentServiceTestSetTests.cs`.

**Interfaces — Produces:**
```csharp
public static class TestSetPlanner {
    public static TestSetPlan Plan(IReadOnlyList<AgentRunEntity> candidates, TestSetResult? lastResult, bool rebuildRunning, DateTime now, TimeSpan batch); }
public sealed record TestSetPlan(string SetId, IReadOnlyList<(int TicketId, string Branch)> Branches, bool RebuildDue, IReadOnlyList<int> Excluded);
public sealed record TestSetResult(string SetId, IReadOnlyList<int> Included, IReadOnlyList<(int TicketId, string Reason)> Conflicts, bool Deployed, bool SmokeOk, string? FailedUrl);
```
Candidates are runs with `JoinedTestUtc` set in state `InReview` or `OnTest`, not closed; join order is `JoinedTestUtc`. Add `AgentResults.ParseTestRebuild(string? json) → TestSetResult?` (fail closed, same rules as Task 3's parsers) with tests: valid parses, malformed or missing → null, conflicts and smoke fields map.

- [ ] **Step 1 (tests, RED):** set order is join order; `SetId` is a stable hash of the ordered branches (same set → same id → no rebuild); a rebuild is due only after `batch` has passed since the newest join, and never while one is running; a conflict result marks the ticket `Queued` with reason "conflicts with #N" and excludes it from later plans until its blocker leaves the set; **Review Focus 5:** a run whose PR is closed unmerged or whose branch is gone drops out and the plan changes; a smoke failure with several newly joined tickets → the next plan is "last verified set + one new ticket", repeated in join order; a ticket whose single addition fails smoke becomes `Failed` ("broke Test", failing URL) and the others rejoin; an empty candidate list plans an empty set (a valid rebuild, so approved tickets leave Test); after a merge to `main` the merged ticket is no longer a candidate. Service level: the dispatch carries C4's inputs; `OnTest` and the `AgentReadyOnTest` event happen only after a result with `Deployed && SmokeOk`.
- [ ] **Step 2:** Run `TestSetPlannerTests|AgentServiceTestSetTests`. Expected: FAIL.
- [ ] **Step 3:** Implement `Plan` as a pure function; the service reads the `agent-test-rebuild` check run on the `test` head and applies the result.
- [ ] **Step 4:** Run the filters; full suite. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 12: Controller, poll job, composer, live check

**Files:** Create `src/AgentController.cs`, `src/AgentJob.cs`; modify `DevOpsComposer.cs`; tests `AgentControllerTests.cs`, `AgentJobTests.cs`; extend `DevOpsComposerTests.cs`.

**Interfaces — Produces:** under `esatto/devops/agent`, `[ServiceFilter<DevOpsSectionAccessFilter>]`: `GET me` → `{ isEsatto }` · `GET run/{ticketId}` · `POST run/{ticketId}/hand` (Esatto) · `POST run/{ticketId}/approve` · `POST run/{ticketId}/needs-changes` `{ comment }` · `POST run/{ticketId}/allow-test` (Esatto) · `POST run/{ticketId}/take-off` (Esatto) · `GET settings` / `PUT settings` (Esatto). `AgentJob : RecurringBackgroundJobBase`, period 30 s; each tick, if there are active runs: `DispatchQueuedAsync`, `ReconcileAsync`, `MergeReadyAsync`, the test-set rebuild; exceptions are logged, never thrown.

- [ ] **Step 1 (tests, RED):** each action maps `DevOpsException` to ProblemDetails like `DevOpsController.ToResult`; the Esatto-only actions carry `EsattoAccessFilter` (reflection); `me` reflects the role; the job makes no GitHub call without active runs and swallows exceptions; the composer registers everything as singletons and the container builds.
- [ ] **Step 2:** Run `AgentControllerTests|AgentJobTests|DevOpsComposerTests`. Expected: FAIL.
- [ ] **Step 3:** Implement and register (`AddRecurringBackgroundJob<AgentJob>()`, `RunToken`, `GitHubClient` with its single `HttpClient`, `AgentService`, `AgentBrief`).
- [ ] **Step 4:** Full C# suite green. Then the live check on Lindahls locally: build the site, restart the site task I started, confirm the migration created both agent tables, that `GET …/agent/me` answers 401 without credentials and the brief answers 401 by header (not by Umbraco), that the OpenAPI document has no duplicate operation ids and no key property, and that the log has no errors.
- [ ] **Step 5:** Checkpoint.

---

## Phase 2 — Client

### Task 13: Delivery state on the board, ticket actions

**Files:** Create `Client/src/agent.ts`, `Client/test/agent.test.ts`; modify `api.ts`, `devops-card.element.ts`, `devops-ticket-modal.element.ts`, `devops-board-view.element.ts` (hide the Tic-Tac and Notifications tabs unless Esatto), `lang/en.ts`, new `lang/sv.ts`, `test/api.test.ts`.

**Interfaces — Produces:** pure helpers in `agent.ts`: `stateLabelKey(state)`, `stateTone(state)`, `availableActions(run, isEsatto)` → a subset of `hand | approve | needsChanges | allowTest | takeOff`, `testLinks(run)`, `needsChangesValid(text)`; API functions mirroring Task 12. Cards show a pill for the delivery state; the ticket panel shows the state, the reason, the summary, Test links and the actions; PR link and cost only for Esatto.

- [ ] **Step 1 (tests, RED):** `availableActions`: a client gets only `approve` and `needsChanges`, only in `OnTest`; Esatto also gets `hand` when there is no active run, `takeOff` in `OnTest`, `allowTest` in `InReview` with an escalation reason; no action while `Deploying`; `needsChangesValid` rejects blank; every state has a label key in both `en.ts` and `sv.ts` (the test reads both files); a client's view model has no PR link and no cost; the API functions use the right method and path and surface the server's ProblemDetails message.
- [ ] **Step 2:** `npm test` in `Client`. Expected: FAIL.
- [ ] **Step 3:** Implement the helpers, API and elements (Umbraco UI components, as `devops-card` and the modal already do); register `lang/sv.ts` as a `localization` extension for `sv` with the same keys.
- [ ] **Step 4:** `npm test`, `npx tsc --noEmit`, `npm run build`. Expected: all green, build clean.
- [ ] **Step 5:** Real-browser check with the earlier harness pattern (esbuild bundle, shimmed `@umbraco-cms/backoffice/*`, fake API, headless Chrome over the DevTools protocol): Esatto vs client, every state, the Approve and Needs-changes flows, narrow width. Look at the screenshots. Report what was not seen in the real backoffice.
- [ ] **Step 6:** Checkpoint.

### Task 14: Agent settings view

**Files:** Create `Client/src/devops-agent-view.element.ts` (Esatto only); extend `agent.ts` (`canSaveSettings`, `settingsRequestFrom`), tests; register the view in `Client/public/umbraco-package.json` with the same section-permission condition as the others; extend `ManifestContractTests`.

- [ ] **Step 1 (tests, RED):** `canSaveSettings` mirrors the server's rules (repository `owner/repo`, https test URL, `MaxParallel` 1–10, batch 30–1800, workflow `.yml`); a blank key sends `null` (keep); the key field is never prefilled; a test compares the client's limits with the C# constants (as the mail settings test does).
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement the card (repository, App id, installation id, private key write-only, workflows, test URL, review mode, caps, smoke pages) after the mail settings card's pattern.
- [ ] **Step 4:** `npm test`, `npx tsc --noEmit`, `npm run build`, then the real-browser run: save sends the body, the key is absent from the DOM after save, a refused save shows the server's sentence.
- [ ] **Step 5:** Checkpoint.

---

## Phase 3 — Kit (scripts tested locally; workflows proven only in Phase 4)

### Task 15: `hard-rules.mjs` and `build-test-branch.mjs`

**Files:** Create `AgentKit/scripts/hard-rules.mjs`, `build-test-branch.mjs`, tests under `AgentKit/scripts/test/`.

**Interfaces — Produces:** `checkDiff({ files:[{path,status,added,removed}], rules, newDependencies }) → { ok, violations:[{rule,path,detail}] }`; `buildTestBranch({ repoDir, base:"main", branches:[{ticketId,branch}] }) → { included:[ids], conflicts:[{ticketId,reason}] }` (merges in order into a fresh `test`; a conflicting merge is aborted and recorded as "conflicts with #N", naming the earlier ticket that touched the same path).

- [ ] **Step 1 (tests, RED) with `node:test`:** a view change passes; each denied path fails (`Foo.uda`, `umbraco/Deploy/x`, `appsettings.Production.json`, `A.csproj`, `Directory.Build.props`, `.github/workflows/x.yml`, `devops/x.yml`, `Program.cs`); a path outside the allowlist fails; a diff over `maxChangedLines` fails; a rename into a denied path fails; an added `PackageReference` fails; a secret-looking added line (`ghp_…`, `sk-…`, a PEM header) fails and the output never echoes the match. `buildTestBranch` over temp git repos: two independent branches are both included in join order; two touching the same lines → the second excluded with "conflicts with #<first>"; an empty list leaves `test` equal to `main`; a missing branch → excluded with "branch not found"; the same input gives the same tree.
- [ ] **Step 2:** `node --test AgentKit/scripts/test`. Expected: FAIL.
- [ ] **Step 3:** Implement with Node built-ins only (`node:child_process` for git, `node:fs`); no npm dependencies.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 16: `smoke-check.mjs` and `results.mjs`

**Files:** Create `AgentKit/scripts/smoke-check.mjs`, `results.mjs`, tests, and `AgentKit/results.schema.json` plus a shared examples file (C3), read by both the Node and the C# tests.

**Interfaces — Produces:** `smoke({ baseUrl, pages, timeoutMs, retries }) → { ok, failedUrl|null }` (200 and no error-page marker; retries once after 15 s by default because Cloud restarts on deploy; only http/https); `parseVerdict(text) → Verdict | { verdict:"escalate", reason }` (fail closed); `checkRunPayload(name, conclusion, json)`.

- [ ] **Step 1 (tests, RED)** against a local `http.createServer`: all 200 → ok; a 500 on one page → `failedUrl` is that page; a 200 page containing the Umbraco error marker fails; a page that fails once then succeeds passes with `retries=1`; a non-http scheme is refused. `parseVerdict`: valid JSON passes; a missing or unknown `verdict`, non-JSON, an empty string, or `approve` with an important finding → `escalate`; extra fields are dropped. The C# parser used by Task 10 is tested on the **same** examples file, so the two sides agree.
- [ ] **Step 2:** `node --test AgentKit/scripts/test`. Expected: FAIL.
- [ ] **Step 3:** Implement (global `fetch`, Node 24); add the C# examples test.
- [ ] **Step 4:** Both commands. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 17: Workflows

**Files:** Create `AgentKit/workflows/agent.yml`, `pr-check.yml`, `test-rebuild.yml`, `deploy-live.yml`, `AgentKit/README.md`.

- [ ] **Step 1:** `agent.yml` (C1): jobs `write` → `review` → optional `fix` → `review`, at most 2 rounds. `write`: fetch the brief, run Claude Code with `max_minutes`/`max_usd`, run `hard-rules.mjs` on the diff before pushing, push `automate/ticket-N`, open or update the PR as the App, post `agent-writer`. `review`: a read-only token, fetch the reviewer brief, build and test, run the OpenAI Codex step, `parseVerdict`, post `agent-review` with the round. Secrets: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, the App id and key for minting tokens. No `concurrency` on writers (the site caps them).
- [ ] **Step 2:** `pr-check.yml` (build against `main` alone, on `pull_request` by the App); `test-rebuild.yml` (C4: `build-test-branch.mjs`, force-push `test`, deploy to Test through the CI/CD scripts, `smoke-check.mjs`, post `agent-test-rebuild`, `concurrency: { group: test-deploy, cancel-in-progress: false }`); `deploy-live.yml` (ported from `Lindahls\devops\*.yml`: sync → re-check "Live changed since the sync" (retry ≤3, then fail) → deploy; `concurrency: { group: live-deploy, cancel-in-progress: false }`).
- [ ] **Step 3:** Lint: `actionlint` if available, otherwise a Node test that parses every workflow as YAML and asserts the required inputs, `run-name`s and concurrency groups, and that no step prints a secret. Expected: PASS. **These are not proven to run until Task 18.**
- [ ] **Step 4:** `README.md`: how to copy the kit into the site repo, the secrets and the App's permissions (contents, pull requests, checks, actions, metadata), the protection rules, and "nobody edits schema on Test".
- [ ] **Step 5:** Checkpoint.

---

## Phase 4 — Rollout (Carl's actions or his explicit go, one step at a time)

### Task 18: Rollout on Test, then Live

- [ ] **Step 1:** Before anything else, say the Cloud caution again: CI/CD Flow replaces the deployment repo's contents; the existing "keep Cloud's `umbraco-cloud.json`" step must carry over verbatim; the `ClientSecret` cannot be rebuilt. Carl confirms.
- [ ] **Step 2:** Carl: create the repo in Esatto's org, the GitHub App (permissions per the README), secrets, and protection on `main` (PR, `pr-check`, one approval, bypass for the deploy identity only). Publish the package to nuget.org as a preview (Carl runs the push; decided 2026-12-18) and switch the site's `ProjectReference` to a `PackageReference` (version in `Directory.Packages.props`). Run spikes 1, 2, 9, 10 (Test only).
- [ ] **Step 3:** Run spikes 3–5, 7, 8 against Test; record results in `SPIKES.md`; amend the contracts if a spike says so, in one place, and re-run the affected tests.
- [ ] **Step 4:** Configure the site's agent settings (Task 14) and the Esatto group; refresh Test's content from Live; end-to-end on Test only: one ticket, then two at once, then a site restart mid-run. Pass criteria are the spec's: the whole loop for a real client ticket, two tickets on Test at once, a restart mid-run loses nothing.
- [ ] **Step 5:** Only after Test is proven and Carl says go: enable `deploy-live.yml`; keep the Azure pipeline enabled until one GitHub deploy to Live has succeeded, then Carl disables it.
- [ ] **Step 6:** Final whole-branch review (a fresh reviewer, most capable model) before Carl is asked to commit anything.
