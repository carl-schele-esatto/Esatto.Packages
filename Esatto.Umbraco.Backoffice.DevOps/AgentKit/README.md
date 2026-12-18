# The agent kit

The GitHub half of the agent loop. The board in `Esatto.Umbraco.Backoffice.DevOps` decides *what* happens to a ticket; these workflows and
scripts do it on GitHub, and tell the board what happened by posting check runs. The design is in
`docs/superpowers/specs/2026-12-17-devops-agent-loop-poc-design.md`; the names the two halves agree on are contracts C1–C5 in the plan.

**Status: written and linted, never run.** Every workflow here has been checked against the package's C# and against its own scripts
(`scripts/test/workflows.test.mjs`), and has not been run on GitHub. What a run will show is the job of `SPIKES.md`. Do not enable anything on a
live site before the spikes it names have passed.

## What happens

```
"Hand to Claude" on the board
   └─ agent.yml ─ round 1 ─ write (Claude) → publish (rules, push, pull request) → review (Codex) → report (verdict)
                └ round 2 ─ the same, only if the reviewer asked for changes
pull request into main      └─ pr-check.yml        builds the change on its own against main
changes approved for Test   └─ test-rebuild.yml    makes `test` from main + the changes, deploys it to Test, looks at the pages
client's OK, squash merge   └─ deploy-live.yml     on the push to main: takes in what editors changed on Live, deploys main to Live
```

## Who holds what

The jobs that run a model hold nothing that can write to GitHub, and the jobs that write run no model. Whatever a ticket, a picture or the code
tells a model to do, a model has no token that can push, merge or post a result, and no shell to look for one with. That is not the same as "cannot do
harm": see "What a model can still do" below.

| Job | Runs | Holds |
|---|---|---|
| `agent-round` / `write` | Claude Code, with no shell | `ANTHROPIC_API_KEY` (that one step only), a read-only token. No GitHub write, no .NET, no package feed. Claude reads the work and edits what the rules allow, and runs nothing. |
| `agent-round` / `publish` | no model | the App's token. Applies the writer's patch to a clean checkout with hooks off, holds it to the hard rules, and only then pushes and opens the pull request. |
| `agent-round` / `review` | Codex | `OPENAI_API_KEY`, given to the action's input and nowhere else. A read-only token. |
| `agent-round` / `report` | no model | the App's token (checks only). Turns what the reviewer said into a verdict that fails closed, and posts it. |
| `pr-check` | nothing | read-only. |
| `test-rebuild` / `build` | no model | the App's token (contents), made *after* the build and the pack. |
| `test-rebuild` / `deploy` | Umbraco's scripts | `UMBRACO_CLOUD_API_KEY`. |
| `deploy-live` / `deploy` | Umbraco's scripts | `UMBRACO_CLOUD_API_KEY`, and the App's token, to push what was taken in from Live to `main`. |

Every job that holds the App's token runs the kit from `main` (copied aside before anything of the change is in the tree), never the change's
own copy. `.github/**` and `devops/**` are on the deny list of the hard rules, so no agent change can alter a workflow or a script.

### What a model can still do

- **Its key is in its own process.** `ANTHROPIC_API_KEY` is in the environment of the Claude Code process. What keeps the model from reading it is that it has
  no shell, and that its file reads are limited to the work (`Read(./**)`, with `/proc`, `/etc`, the runner's temp folder and the like denied). Whether those rules
  hold is what spike 4 tries (ask it to read `/proc/self/environ`). A proxy that holds the key outside the process is the follow-up if they do not.
- **It writes words that people read.** The summary, the reason and the pages it names go to the board and to the pull request. They are made one line of plain text: a link,
  an image, a tag or a string that looks like a key is taken out, and a key makes the whole change a "cannot" (`agent-text.mjs`). That stops what is written down, not what could
  be hidden in a clever encoding, which is why the first thing above matters.
- **The runner has an open network.** No tool the model has can use it (no shell, no web tools), but nothing here filters it (see "not settled").
- **A view runs on the server.** `.cs`, `.razor`, project files and the like are denied; a `.cshtml` is scanned for what it calls (the disk, the network, other processes,
  reflection, injected services, the configuration). That is a list of known things, not a proof: a view that gets past it runs with the site's rights on Test. Whether a change to a view
  needs a person at Esatto to look before it goes to Test is a decision for Esatto, not for the kit.
- **Whoever can push a branch can read the secrets.** The secrets are the repository's, and a workflow on any branch runs with them. So "bypass for the App alone" on `main` protects `main`, not
  `AGENT_APP_PRIVATE_KEY` or `UMBRACO_CLOUD_API_KEY`: anyone who can push a branch (anyone with write access) can add a workflow that prints them. The way to narrow it is **GitHub Environments**:
  keep those two as Environment secrets, in environments that only `main` may deploy to, and give the jobs that use them `environment:`. That is not done yet: whether the secrets of an
  environment reach the jobs of a called workflow (`agent-round.yml`) is tried in spike 9 before it is changed.

## What is in the kit, and where it goes in the site's repository

| In the kit | Goes to | What it is |
|---|---|---|
| `workflows/agent.yml`, `agent-round.yml` | `.github/workflows/` | the writer and reviewer loop (C1) |
| `workflows/pr-check.yml` | `.github/workflows/` | the check every pull request into `main` must pass |
| `workflows/test-rebuild.yml` | `.github/workflows/` | rebuild and deploy Test (C4) |
| `workflows/deploy-live.yml` | `.github/workflows/` | deploy `main` to Live (C5), ported from the Azure pipeline |
| `actions/restore/` | `.github/actions/restore/` | `dotnet restore` with the Esatto feed, leaving no credential behind |
| `scripts/*.mjs` (not `scripts/test/`) | `.github/agent/scripts/` | `hard-rules`, `build-test-branch`, `smoke-check`, `results`, `agent-text`, `check-inputs`, `assemble-test-result`, `live-changed` |
| `prompts/writer.md`, `reviewer.md` | `.github/agent/prompts/` | the two prompts |
| `claude-settings.json` | `.github/agent/` | what Claude Code may do: read the work, edit what the rules allow, nothing else (generated from the rules) |
| `default-rules.json` | `.github/agent/` | the rules, for `pr-check` |
| `review-output.schema.json` | `.github/agent/` | the form the reviewer answers in |

Not copied: `results.schema.json` and `results.examples.json` (the contract, kept in step with the package's C# by tests there) and
`scripts/test/` (the tests of the kit).

```bash
KIT=/path/to/Esatto.Packages/Esatto.Umbraco.Backoffice.DevOps/AgentKit   # the package is not published yet: install from its repository
cd /path/to/the/site/repository
mkdir -p .github/workflows .github/actions .github/agent/scripts
for workflow in agent agent-round pr-check test-rebuild; do cp "$KIT/workflows/$workflow.yml" .github/workflows/; done
cp -r "$KIT"/actions/restore .github/actions/
cp "$KIT"/scripts/*.mjs .github/agent/scripts/
cp -r "$KIT"/prompts .github/agent/
cp "$KIT"/claude-settings.json "$KIT"/default-rules.json "$KIT"/review-output.schema.json .github/agent/
```

**`deploy-live.yml` is left out of that on purpose.** It runs on every push to `main` and deploys to Live, so it is copied in last, by hand, only once Test has been
proven (SPIKES.md, "After the spikes"), and only on your say-so. Until then the Azure pipeline is the way to Live. `agent.yml` and `test-rebuild.yml` start only when the
board starts them, and `pr-check.yml` only checks.

The paths are fixed: the workflows read `.github/agent/...`, `./.github/actions/restore` and `./.github/workflows/agent-round.yml`.

## What the site's repository has to have

The kit is general; these are the site's own, and the workflows need them:

- `Lindahls.slnx`, or the site's solution: set `SOLUTION` (and `SITE_DIR`, the folder of the web project) in the `env:` block at the top of each workflow.
- `NuGet.config` at the root, with the Esatto feed as a source named **`esatto`** (the restore action fills in the credential for that name).
- **A package Umbraco Cloud can restore.** The runner restores from the private feed, but the artifact sent to Cloud is the *sources*, and Cloud builds them itself
  (`-NoBuildAndRestore $false`). Cloud has no credential for a private GitHub Packages feed, and the site's `NuGet.config` says Cloud can only restore from nuget.org. So the package has to
  reach Cloud some other way: publish it to nuget.org, keep a local feed in the repository, or send a built artifact (`-NoBuildAndRestore $true`, packing the publish output). Decide this before spike 2.
- `RazorCompileOnBuild` is `false` in the site's project, so a build on the runner does **not** compile the views (they are compiled when the site starts). A green build says little about a `.cshtml`.
- `cloud.zipignore`, `cloud.gitignore`, and `devops/write-build-info.mjs` + `devops/powershell/*.ps1` (Umbraco Cloud's scripts, as the Azure pipeline used them).
- `PROJECT_ID` (the Umbraco Cloud project) in `test-rebuild.yml` and `deploy-live.yml`, and `TARGET_ENVIRONMENT_ALIAS: live` in `deploy-live.yml`.
- `BRANCH_PREFIX` in `agent-round.yml` is **`automate/ticket-`**, the same as the package's `AgentConstants.BranchPrefix`. A test in the kit keeps them equal; change both or neither.

## Settings on GitHub

**Secrets** (Settings → Secrets and variables → Actions → Secrets)

| Name | What | Used by |
|---|---|---|
| `ANTHROPIC_API_KEY` | Claude Code | the writer, one step |
| `OPENAI_API_KEY` | Codex | the reviewer, one step |
| `AGENT_APP_PRIVATE_KEY` | the GitHub App's private key (PEM) | the steps that make the App's token |
| `UMBRACO_CLOUD_API_KEY` | the Cloud project's API key | the two deploy jobs |

Two more names appear in the workflows and are **not set by anyone**: `BRIEF_TOKEN` and `REVIEWER_TOKEN`. They are the run's own short-lived tokens for the brief, which `agent.yml` hands to
`agent-round.yml` from the inputs of the run, as secrets: a secret is hidden in the log from the first line of a step, an input is not. (The inputs of a dispatch still show on the run's
page, to anyone who can read it; they stop working when the run's time is up.)

**Variables**

| Name | What |
|---|---|
| `AGENT_APP_ID` | the GitHub App's id |
| `CLAUDE_CODE_VERSION` | the version of Claude Code to install, like `2.1.217` (pinned on purpose; spike 4 says which) |
| `TEST_ENVIRONMENT_ALIAS` | the alias of the Test environment on Umbraco Cloud |
| `TEST_SITE_URL` | the address of Test, without a slash at the end. **Must be the same as the TestUrl in the board's agent settings**: the site tells people to look there, and the smoke check looks there. |

**The GitHub App** (one for the loop; install it on this repository only). Repository permissions: **Contents** read and write,
**Pull requests** read and write, **Checks** read and write, **Actions** read and write, **Metadata** read. The same App is what the board's
agent settings are given (App id, installation id, private key): the board uses it to start workflows, read pull requests and checks, and
merge; the workflows use it to push, open pull requests and post results. The check runs the board trusts are the ones made by *this* App.

**Rules on `main`** (a ruleset): require a pull request; require the status check **`pr-check`**; one approval; allow squash merges only;
**bypass for the App alone**. The bypass is what lets `deploy-live` push the changes taken from Live, and the board merge. Also recommended: a
CODEOWNERS entry for `.github/` and `devops/`, so that a person has to look at a change to how the kit works, and **Require review from Code Owners** in the ruleset, so that the entry means something.

**The App's bypass means GitHub does not enforce `pr-check` or the approval on the board's merge.** What the ruleset asks of everyone else, the App is let past: when the board merges, it is the board's own
check (that the change's checks are green and the client has said yes) that stands in for them, not GitHub's. Keep that check in the board; do not read the ruleset as a second lock on that path.
No protection on `test` (it is thrown away and force-pushed at every rebuild) or on `automate/*` (round one force-pushes it).

**Actions → General**: workflow permissions "Read repository contents and packages"; leave "Allow GitHub Actions to create and approve pull requests" **off** (the App
opens them, and that is what makes `pr-check` run: a pull request opened with the job's own token would not start it).

## Before the first deploy to Umbraco Cloud from this pipeline

Clone the Cloud deployment git repository first (the URL is in the umbraco.io portal). The CI/CD flow deletes the repository's contents and copies the
artifact in, so a project scaffolded locally overwrites Cloud's own scaffold, including `umbraco-cloud.json`, whose `ClientSecret` is the one
thing that cannot be rebuilt. With a root-level layout, `umbraco-cloud.json` has to be at the repository root before the first deploy; the
"preserve umbraco-cloud.json" step (`-SkipPreserveUmbracoCloudJson $false`, kept as it was in the Azure pipeline) appears to look for it relative to `.umbraco`'s `base`.
Taking the Cloud project offline is not needed: ordering is the whole fix. If it has been overwritten, nothing is lost: find it in the Cloud repository's
history with `git log --oneline --all -- <path>` and `git show <commit>:<path>`.

## Rules the agent works under

`default-rules.json` is the list the site's board shows and enforces (`AgentRules` in the package): the writer may change `**/Views/**` and `**/wwwroot/**`, nothing on
the deny list (`*.uda`, `umbraco/Deploy`, `appsettings*`, `*.csproj`, `Directory.*`, `NuGet.config`, `.umbraco`, `cloud.*ignore`, `.github/**`, `devops/**`,
`Program.cs`, `umbraco-cloud.json`, `*.props`, `*.targets`; and, because an allowed folder is no licence for them: `*.cs`, `*.razor`, `*.*proj`, `*.rsp`, `*.sln`, `*.slnx`,
`.editorconfig`, `*.globalconfig`, `global.json`, `web.config`, `App_Plugins`, `umbraco-package.json`, `wwwroot/umbraco`, `.gitattributes`), and at most 400 changed lines.
A change that breaks them is turned into "cannot" by `publish` before anything is pushed, and is stopped again by `pr-check`, with rules taken from `main`.
A ticket's brief may only add to the deny list, lower the cap and narrow the allowed folders: it cannot allow anything the kit does not.
Beyond the paths, the check reads what was added: a secret, a new package, and (in a view) what a view has no business with. A file git reads as binary is refused unless it is a picture or a font,
because none of those checks can read it, and a very long line counts for the characters it has, not as one line.
`claude-settings.json` is the same list in Claude Code's own syntax, so that the model is told no before the check says it; a test keeps the three in step.

## Nobody edits schema on Test

Test is thrown away and made again at every rebuild: `main` plus the changes that are on it, in the order they joined. What lives in the repository is what the rebuild
puts back: templates, views, the Deploy files (`.uda`) and with them the document types. A change made to those on Test by hand is overwritten at the next rebuild, and can make the deployment
refuse because Test and the repository no longer agree. Content edits stay in Test's database (a rebuild is a deployment of code, not of data), but they are also not a way to try a schema.
Document types and the like go through the repository (a ticket for Esatto), not through Test's backoffice.

## What is not settled, and what is known to be missing

- **Never run.** The kit is checked against its contracts and itself, not on GitHub. `SPIKES.md` lists what must be tried, in order, on Test only.
- **Claude Code's flags and permission syntax** (`claude-settings.json`; `claude -p --bare --max-budget-usd … --permission-mode dontAsk --settings …`; `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`)
  and **the inputs of `openai/codex-action`** are as documented, not as tried. `workflows.test.mjs` pins the exact set, so that spikes 4 and 5 have a list to tick off.
- **Third-party actions are pinned by tag** (`# pin-after-spike`): `actions/create-github-app-token` and `openai/codex-action`. Pin each to a reviewed commit once its spike has passed.
- **Open network for the model jobs.** Claude Code's settings deny web tools and every shell command (it has none), but the runner itself is open. Egress filtering (for example `step-security/harden-runner`) is a follow-up.
- **The key is not behind a wall.** It is in the Claude process, and what keeps the model from reading it is Claude Code's permission rules (spike 4 tries them), not the operating system. A local proxy that holds the key is the follow-up.
- **`test-rebuild` makes the App's token in the job that built the merged tree.** It is made after the build and the push has no hooks, and the merged tree can only hold what the rules allow in a view, but the build still runs
  code from a branch before the token exists in the same job. The follow-up is a separate push job that builds the tree again from a clean checkout.
- **A `deploy-live` run that was replaced or cancelled** shows on the board as "Deploying: the deploy failed", although a later run may have deployed `main` including it. Look at the runs before telling the client it failed.
- **The cost of the review is not known:** the Codex action reports none, so `costUsd` of `agent-review` is 0.
- **A writer that says "cannot", with no pull request to say it on,** fails the run: the board shows "run ended with failure", and the reason is in the run's log and summary.
- **GitHub keeps one waiting run per concurrency group.** Of several merges to `main` in a row the middle `deploy-live` runs are replaced by the last, which deploys `main` as it is then (so it
  holds them all), but the board, which looks for the run of a merge by its commit, may not find the replaced ones. Rebuilds of Test queue the same way.
- **`pr-check` on a pull request runs the pull request's own copy of `pr-check.yml`.** That is why `.github/**` is on the deny list, and why `.github/` wants an owner.
- **The smoke check looks at pages, not views:** it asks for the pages the ticket names and looks for an error marker. A `.cshtml` is not compile-checked on the runner (spike 8).

## Tests of the kit

In the package's repository, in `Esatto.Umbraco.Backoffice.DevOps`: `node --test "AgentKit/scripts/test/*.test.mjs"` (Node 24; `workflows.test.mjs` reads the YAML with `js-yaml` from
`Client/node_modules`, so run `npm install` in `Client/` first). The C# suite checks the other half of the contracts, including `results.examples.json`.
