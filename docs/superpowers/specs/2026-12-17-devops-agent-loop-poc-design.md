# Esatto DevOps — the agent loop PoC (ticket → agent → Test → client OK → Live) — design

**Status:** draft for approval · **Date:** 2026-12-17 · **Owner:** Carl Schéle
**Package:** `Esatto.Umbraco.Backoffice.DevOps` (PoC, not published) · **Pilot site:** Lindahls (`c:\src\Lindahls`, Umbraco 18.4.0 on Umbraco Cloud, environments Live and Test)
**Builds on:** `2026-12-09-devops-board-design.md` (the board, whose non-goals deferred "the engine, GitHub, test content, client approval, promotion to Test and Live"), `2026-12-10-devops-notifications-design.md` (email), `2026-12-16-devops-mail-settings-design.md` (mail server).
**Precedent to read, not to copy:** Esatto Automate, `c:\src\Esatto.Maintenance\devops\automate\README.md` (Azure DevOps cards, Claude Code in Azure Pipelines, pull request, Swedish card comments, Test deploy, Tic-Tac time).

## Intent

Carl wants an Umbraco site to carry its own lightweight DevOps tooling so work for a client is tracked, fixed and delivered from inside that site's backoffice (board design, 2026-12-09: get off Azure DevOps for cost, and keep control over when tickets and time entries are created). The board exists. This slice is the loop the board design deferred, as a **proof of concept on Lindahls with no Azure anywhere**:

> A client who is **not a programmer** raises a ticket on the board in their own backoffice. An AI agent (Claude) writes the change. A second agent from another vendor (OpenAI) reviews it. Several finished changes are shown together on the Test site. The client approves each one in the board. An approved change goes to Live.

The client only ever sees the board, Test and emails. GitHub, pull requests and workflows are Esatto's.

What would count as proof (my reading; Carl has not stated a success test): one real ticket from the client goes through the whole loop on Lindahls, with at least two tickets on Test at once, and a site restart in the middle loses nothing.

How this differs from Automate: Automate's control plane is a **separate** site (Esatto.Maintenance) that is never the thing being deployed. Here the board, the run tracking and the code the agent changes are **one site**. That drives the "nothing a restart can lose" rule below.

## Goals

1. A client user creates a ticket. An Esatto user starts the agent from the ticket with one action ("Hand to Claude").
2. Claude Code, in a GitHub Actions job, works on its own branch from `main` and opens a pull request.
3. A separate OpenAI Codex job reviews the change independently. Findings go back to the writer for one fix pass; unresolved findings go to an Esatto person.
4. Changes that passed review are put on Test **together**, as one combined build.
5. The client sees each ticket's state in the board, gets the Test link and a plain-language summary, and approves in the board. Approval merges that one change to `main` and the existing flow deploys it to Live.
6. Nothing reaches Live without the client's OK, and (default mode) an Esatto review of the diff.
7. A site restart, a deploy or a GitHub outage never loses a ticket's state; the site catches up from GitHub.
8. No Azure DevOps, Azure Repos or Azure Pipelines in the loop.

## Non-goals

- Screenshots after the merge, test content made on Test, Tic-Tac time logging, follow-up runs started from comments, automatic conflict resolution, deploy windows or scheduled deploys.
- More than one repository, more than one site (Lindahls only), importing from or syncing with Azure DevOps (still deferred).
- Per-ticket preview URLs, a cost dashboard (cost is only recorded per ticket), translating the whole backoffice (only client-facing texts are Swedish).
- Anything that makes the board a general CI/CD UI.

## Anti-goals (failure even if it "works")

- **Client text steering the agent unattended.** A run starts only when an Esatto user presses the button. Ticket text is untrusted input for both agents.
- **An unreviewed or unapproved change on Live.**
- **Losing a ticket's state on a restart**, or a ticket stuck "Working" with no way out. Every failure (agent error, cap hit, reviewer unreachable, GitHub down, deploy failed) is visible on the ticket and mailed to Esatto.
- **The agent touching schema, configuration, pipelines or dependencies.**
- **A client user being able to start runs, change agent settings, change the review mode or change the mail server.** (Today the mail settings are gated only by DevOps section access; once clients have that access this must change.)
- **Secrets on the site that need not be there.** The Anthropic and OpenAI keys live only as GitHub secrets.
- **A reviewer that fails open.** An unavailable or malformed review is "escalate to a human", never "approve".
- **A restart storm on Test** while the client is looking at it.

## Constraints

- Umbraco 18, net10.0, Umbraco Cloud (SQL Server) and local SQLite. Package conventions as in the board design.
- Custom tables are not moved by Umbraco Deploy: a ticket and its run state exist only on the environment where they were created. The board therefore lives on **one** environment (see the first "My calls" row).
- Umbraco Cloud cannot clone, build or run an agent. The work happens in GitHub Actions.
- Today Lindahls deploys through Cloud's CI/CD Flow from **Azure Repos**: `main` → Live only, using Umbraco's V2 samples (`c:\src\Lindahls\devops\`); "Deploy to any target" is on. `cloud-sync` commits changes made on Cloud (the 9 December commit brought back a template and two document types edited on Live) back to `main` before each deploy. Cloud replaces the repo contents with the build artifact on every deployment.
- `Lindahls.csproj` references this package through a **local** `ProjectReference`, and the package is `IsPackable=false`. A GitHub build cannot restore it. Publishing the package is therefore a **prerequisite**, and it reverses the 2026-12-09 decision "no Cloud deploy, no feed". Decided 2026-12-18 (Carl, "go"): to **nuget.org**, as a preview, like the other `Esatto.Umbraco.Backoffice.*` packages; a private feed would not do, because Umbraco Cloud builds the sources itself and can only restore from nuget.org.
- Two vendors receive the client's code and ticket text (including pasted pictures). Carl checks both vendors' data terms against the client agreement before the PoC touches real tickets.
- Views are **not compiled at build**: `RazorCompileOnBuild` and `RazorCompileOnPublish` are false and models are built at runtime (`InMemoryAuto`). Lindahls is one project with no tests. `dotnet build` therefore says almost nothing about a changed `.cshtml`; the real check is the smoke check on Test.
- The repo will live in Esatto's GitHub organisation (Carl, 2026-12-17). The organisation is on the Team plan, which as I understand it includes protected branches and required reviews on private repos, and the PoC depends on them (a spike confirms).
- This is a new deploy pipeline on an existing Cloud project. Before the first GitHub-driven deploy, check Cloud's rules for the deployment repo and `umbraco-cloud.json`: CI/CD Flow replaces the repo contents, and the existing "keep Cloud's own `umbraco-cloud.json`" step (whose `ClientSecret` cannot be reconstructed) must carry over unchanged.
- **Process:** never `git commit`, push, publish, create a GitHub repo or secret, change branch protection, or touch Cloud settings, API keys or the Lindahls pipelines without Carl's explicit go. Moving Lindahls to GitHub is Carl's action or needs his explicit approval.

## Approaches considered

| Question | Options | Verdict |
|---|---|---|
| Repo host | **GitHub** · Azure Repos (what Lindahls uses) · Umbraco Cloud's built-in git | **GitHub.** Carl: no Azure. Cloud's git is only a deployment target under CI/CD Flow (wiped on each deploy) and, as far as I know, has no pull requests or branch policies. |
| Where the agent runs | **GitHub Actions** · inside the Umbraco site · a separate orchestrator site like Maintenance | **Actions.** The site cannot build. A separate orchestrator site avoids the self-deploy problem but is another site to run and keep, against the "package in every client site" decision. |
| Test vs branches | one change at a time on Test · a shared `test` branch that only grows · **a `test` branch rebuilt as `main` + every pending change** | **Rebuilt.** One at a time lets a slow client block everything (Carl wants several). A growing `test` means approving one change ships them all. Costs: conflicts, "tested together, shipped alone", Test restarts. |
| Review | Claude writes and Claude reviews · human only · **Claude writes, OpenAI reviews** (Gemini as the alternative) | **Cross-vendor.** Different training, different blind spots. Human review stays the default mode. OpenAI chosen by Carl on my recommendation (official `openai/codex-action`, headless CLI, one API key); not measured. |
| How the site learns progress | callbacks from workflows into the site · **the site polls GitHub** | **Polling.** The site restarts on deploys; GitHub holds the truth; no inbound endpoint or per-run token. |

## Decided by Carl

| Topic | Decision |
|---|---|
| The loop | A client creates a ticket on the board and it is handled "pretty much like Esatto Automate" (2026-12-17) |
| No Azure | "For this client I want to build a poc where we don't use azure at all" (2026-12-17) |
| Client | Not a programmer: their side must be the board, Test and email only |
| Deploy safety | Worried that a deploy while someone works on the site can lose data; the design must address it |
| Environments | Lindahls has exactly two Cloud environments, **Test and Live**, and no Dev ("we have a test and live server", 2026-12-17). The comment in `devops/azure-release-pipeline.yaml` ("the project only has Live") predates Test |
| Board home | **Live** ("Board on Live", 2026-12-17) |
| GitHub owner | **Esatto owns the GitHub organisation** that will hold the Lindahls repo (2026-12-17) |
| GitHub plan and App | The organisation is on the **Team** plan, and Carl can create a **GitHub App** (2026-12-17) |
| Final OK | **The client** gives the final OK from Test to Live (2026-12-17) |
| Test | **Several** changes on Test at the same time (2026-12-17) |
| Agents | One agent from Claude writes, one from another vendor reviews; **OpenAI** is fine (2026-12-17) |

## My calls (flagged: Carl may overrule)

| Topic | Call |
|---|---|
| Board on Live: consequence | Decided by Carl. The control plane is the site being deployed to Live; the mitigations are the polling rule, the read-only retried brief and the smoke check on Test. A Dev environment as the board's home (agent changes never deployed to Dev) would remove the cost but means a separate login for the client and possibly a Cloud charge (unchecked); tickets do not move between environments, so a later switch means recreating them. |
| Roles | Two groups. **Client:** create and edit tickets, comment, see Test links, Approve / Needs changes. **Esatto:** everything else (Hand to Claude, take off Test, agent settings, review mode, mail settings). The mechanism is the builder's; the requirement is not negotiable. |
| Start | A "Hand to Claude" action on a ticket, Esatto only. Dragging a card never starts anything. |
| Brief | The dispatch carries only the ticket id and a per-run token: a dispatch payload is capped at about 65,000 characters and pictures are up to 2 MB each. The job fetches the brief (text and pictures) from a narrow, **read-only** endpoint on the site with that token. The reviewer job does the same with its own token. The token is derived per run (as in Automate), checked in constant time, and stops working when the run ends. Pictures are never committed to git. Cost if wrong: one public endpoint to harden and rate-limit. Rejected: committing the brief to the branch (client screenshots in git history, and an exemption from the hard rules); text only (clients describe changes with screenshots). |
| Concurrent runs | Writer runs are independent (each has its own branch from `main`) and may run in parallel. A setting caps them, starting at **2**. Further tickets show `Queued: waiting for a free agent`; that queue is a table in the site and the poll dispatches the next ticket when a slot frees, so a restart cannot lose it. A second "Hand to Claude" on a ticket that is already queued or working does nothing, also when two people click at once. |
| Nothing a restart can lose | The site stores only: ticket ↔ run mapping, PR number, delivery state, client OK, cost. Workflow runs, PRs, deployments and reviews are read from GitHub by a background poll that resumes after any restart. Results never come back through a callback. The one thing a job pulls **from** the site is its brief (next rows), which is read-only and retried, so a restart only delays a run. |
| Delivery state | A new engine-owned field beside column and status: `Working`, `In review`, `On Test` (shown as "Waiting for your OK"), `Queued` (with a reason, e.g. "conflicts with #3"), `Needs changes`, `Deploying`, `Live`, `Failed`. Moved by the engine only. Settings map states to columns (like Automate's in-progress and review columns). |
| Branches | Ticket branch `automate/ticket-<id>` from `main`; pull request to `main`. Branch `test` is owned by a workflow: rebuilt from scratch as `main` plus each pending ticket branch, in the order they joined, and force-pushed. |
| Joining Test | A ticket joins Test when its pull request is open, the build check against `main` alone is green and the reviewer passed it (or an Esatto person overrode). The build check proves little for views (see Constraints), so the real gate is the **smoke check**. |
| Smoke check | After each Test deploy the workflow requests a configured list of pages (the home page, plus the pages each ticket's writer named) and requires HTTP 200 and no error page. Only then are tickets announced as "Waiting for your OK". On a failure nothing is announced, the tickets that joined in that rebuild are taken off and retried one at a time to find the culprit (how is the builder's call), and the culprit becomes `Failed` ("broke Test") with the failing URL and a mail to Esatto. |
| Test content and links | Test's database is separate and Deploy does not copy content. Esatto refreshes Test's content from Live (Cloud's content restore) before the pilot; the PoC does not automate it. The writer names the page(s) a change affects in its result; the ticket links to those on Test, falling back to the Test home page. |
| Re-check before a Live deploy | Second layer for the worry about a deploy while someone works: right before the Live deployment starts, the workflow asks Cloud (the calls `cloud-sync` already uses) whether Live changed since the sync. If it did, it syncs again and retries (bounded, for example 3 times); then `Failed (deploy)` with the reason. Content is never overwritten by a deploy; this protects template and document-type edits made on Live during the build window. A window of seconds remains. Whether the API supports this is a spike. |
| Test rebuilds | Changes arriving within a few minutes are batched into one rebuild. Deploys per environment are **serialized** (a later one waits; an in-progress deploy is never cancelled). |
| Conflicts | A ticket that does not merge cleanly into `test` is `Queued` with the reason and left out. When the blocker is approved or rejected and the conflict remains, an Esatto person reruns it on the new `main`. No automatic resolution. |
| Tested together, shipped alone | Accepted for the PoC. The per-pull-request build against `main` alone catches code that no longer compiles; it does not catch a visual dependence. |
| Edits on Test | Templates and document types edited directly on Test are overwritten by the next rebuild; content is not (it lives in the database). Setup notes say: nobody edits schema on Test. |
| Hard rules (scripts, not AI) | The writer's diff may touch only an allowlist (views, styles, front-end assets, content-rendering code) and never: `*.uda`, `umbraco/Deploy`, `appsettings*`, `*.csproj`, `Directory.*`, `NuGet.config`, `.umbraco`, `cloud.*ignore`, `.github/**`, `devops/**`, `Program.cs`. Also: a diff-size cap, no new package references, a secret scan. The builder proposes the lists; Carl approves them. |
| Writer caps | Maximum run time and maximum cost per run, in settings, enforced by the workflow. The builder proposes defaults. |
| Reviewer contract | Input: the ticket (text, and pictures if the action supports it), the diff, the repo's rules, and the build and test results. Output (JSON): `verdict` (`approve` \| `changes` \| `escalate`), findings (`severity` `important` \| `minor`, file, line, problem, concrete failure scenario) and a summary. Only `important` findings block. At most two fix rounds, then escalate to Esatto with the findings. Reviewer unavailable or output unparseable ⇒ `escalate`. The reviewer is read-only and receives the ticket as data. |
| Review mode | A setting. Default **"Always ask Esatto"**: Esatto's approval of the pull request (on GitHub) is required before merge. Alternative **"Ask only when risky"**: a clean `approve` verdict plus passing hard rules counts as the approval. Flipping the default is Carl's decision after seeing real runs. |
| Merge condition | Pull request approved (see Review mode) **and** the client's OK recorded **and** the build check green. The site merges one pull request at a time through the GitHub API; `main` is protected so nothing else can reach it. |
| Needs changes | The client must write a comment. The ticket leaves Test, the card says so, Esatto gets an email and reruns; the rerun's brief includes the feedback. |
| Pictures | Clients paste screenshots into tickets, so the writer's brief includes them. |
| Language | Client-facing texts (summary on the ticket, "ready on Test", "now live" emails) are Swedish, short and plain (Automate's rule: no file names, code terms or costs). Esatto-facing texts and errors are English. |
| Cost | Recorded per ticket (writer and reviewer), visible to Esatto only, never to the client. |
| Credentials | The site holds one GitHub credential for the one repository, stored encrypted like the mail password, never returned to the browser. Anthropic and OpenAI keys exist only as GitHub secrets. That identity is neither the pull request's author nor its approver. |
| GitHub identity and protection | Opening pull requests with the default Actions token does not trigger other workflows (the build check), and the site's identity must not be the person approving. So: a **GitHub App** owned by Esatto's organisation (Carl creates it), used by the workflows and the site. It opens pull requests and merges; Esatto approves with a personal account. `main` is protected: pull request required, build check required, approval required, and a bypass **only** for the deploy workflow's identity so `cloud-sync` can still commit Cloud-side changes to `main`. Package feed: **nuget.org** (decided 2026-12-18; Cloud cannot read a private feed), not GitHub Packages or the Azure feed. Carl approves each. |
| Order and fallback | (1) Spikes run against Test only, never Live. (2) The Azure pipeline stays enabled as the fallback until the GitHub pipeline has deployed to Test and then to Live once; then Carl disables it. (3) Every outward step (create the repo, secrets, protection, use of the Cloud API key, the feed, the first deploy) is done by Carl or waits for his explicit go; nothing is pre-approved. |
| Emails | Reuse the notification mechanism and the mail server settings. |

## How it works

### Parts

- **Package (the site):** the delivery state and the actions (Hand to Claude, Approve, Needs changes, take off Test); a settings card for the agent (repository, token, workflow names, Test URL, review mode, caps); a GitHub client (dispatch, read runs and PRs and reviews and deployments, merge); a background poll job; a table for the ticket ↔ run mapping.
- **Lindahls repository on GitHub:** workflows for the writer (`workflow_dispatch` with ticket id and text), the reviewer, the pull request build check, the `test` rebuild and deploy to Test, and the deploy of `main` to Live (adapted from the existing Azure pipelines and Umbraco's samples, `cloud-sync` per target environment). Branch protection on `main`.
- **Umbraco Cloud:** the Test environment as a second deploy target.

### One ticket, two tickets on Test

```
Client: New ──► Esatto: Hand to Claude ──► Working
   writer job: automate/ticket-N → PR → build check
   reviewer job (OpenAI): approve / changes (one fix round) / escalate ──► In review
   joins `test` ( = main + #1 + #2, batched ) ──► deploy to Test ──► Waiting for your OK  (email, Swedish)
Client: Approve on #1 ──► [Esatto approval too, default mode] ──► site merges PR #1 into main
   deploy to Live (cloud-sync, build, deploy) ──► Deploying ──► Live (email)
   `test` rebuilt as main(+#1) + #2
Client: Needs changes on #2 (comment) ──► off Test ──► Esatto reruns
```

### Failure handling

| What | Behaviour |
|---|---|
| Writer fails, hits a cap or times out | `Failed` with the reason on the ticket; email to Esatto; rerun is manual |
| Job cannot fetch its brief (site restarting) | The job retries with backoff for a few minutes, then fails as above |
| Smoke check fails on Test | Nothing is announced; culprit isolated as in "Smoke check" |
| Reviewer unreachable or unparseable | `escalate`; never approve |
| GitHub unreachable | Board shows "cannot reach GitHub"; the poll retries; no state is changed by guessing |
| Site restarted mid-run | The poll resumes from stored run ids and GitHub's truth |
| Pull request no longer merges into `main` (for example a `cloud-sync` commit touched the same template) | `Queued: conflicts with main`; Esatto reruns |
| Live deploy fails after the merge | `Failed` (deploy) on the ticket and a mail to Esatto; the change is already in `main`, so the fix is a pipeline rerun, not a re-approval |
| Approve pressed twice or by two people | Idempotent: the second finds the PR merged or the OK recorded |

## Verify first (spikes before any plan is final)

1. A GitHub Actions build can restore the package from nuget.org and build `Lindahls.slnx`.
2. Cloud's CI/CD Flow works from GitHub Actions for this project (Umbraco's samples take a pipeline-vendor parameter; not yet checked), and the Test environment's alias can be targeted from a branch build.
3. `cloud-sync` behaves on `test` when the branch is rebuilt and force-pushed (it patches Cloud-side changes onto a branch; the plan may need to skip it for Test).
4. Claude Code in a GitHub Actions job can build and run the .NET 10 solution within sensible time and cost caps.
5. `openai/codex-action` (or the headless CLI) can run on the runner, read the diff and ticket, build, and write a verdict in the contract's shape; and whether it can see pictures.
6. Prices for both vendors, and their data terms against the client agreement.
7. How long a Live deploy restarts the site, and whether Cloud's API can be asked "has Live changed since the sync" right before a deployment starts (the re-check).
8. Whether changed `.cshtml` can be compile-checked cheaply on a runner (it likely cannot without the runtime models); otherwise the smoke check is the gate.
9. GitHub: that the Team plan's protection supports a bypass for the deploy identity alone, and that App-opened pull requests trigger the build check.
10. The brief endpoint end to end: per-run token, read-only, retried, with pictures up to 2 MB.

## Open for Carl

1. **Done means:** my reading is one real client ticket through the whole loop, two tickets on Test at once, a restart mid-run losing nothing. Confirm or replace it (for example: the client unaided, or a fixed cost or time per ticket).
2. **Data terms:** Carl checks Anthropic's and OpenAI's terms against the client agreement before real tickets, including pictures.

## Left to the builder

Table, endpoint and workflow file names; the exact state labels and card layout; the poll interval; how an Esatto approval on GitHub is detected and how the reviewer's approval is recorded in "ask only when risky" mode; how roles are implemented (Umbraco user groups, granular permissions or a separate section); the proposed allowlist and deny-list; the model choices and cap defaults; how the writer's brief is assembled; local development against a fake GitHub.
