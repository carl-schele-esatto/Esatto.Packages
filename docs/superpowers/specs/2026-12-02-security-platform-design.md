# Security platform (SAST, DAST, evidence and spårbarhet) — Overall design

**Date:** 2026-12-02
**Status:** Overall design, agreed in conversation. Carl's requirements list (Dizparc's DevSecOps overview) has been
folded in. Six questions are still open (see *Open*).
**First client:** LRF Samköp (Bondens El, Samköp, MTK Hankinnat), Azure DevOps org `esatto`, project `LRF`.
**Reuse target:** every Esatto client, Umbraco or not, on Azure DevOps first and GitHub later.
**This document covers:** the whole platform and how its parts fit. Each part gets its own design and plan later;
this document is what those designs must agree with.

## Summary

Carl wants security testing that runs by itself whenever Esatto builds and deploys, **and** that leaves a trail:
for any release, show which scans ran, what they found, and what happened to each finding. Carl's word for the
trail is **spårbarhet**. It has to be visible as a **dashboard and reports** to three audiences: Esatto, the
client (LRF) and the client's reviewer.

The trigger is LRF Samköp. Through Bondens El, LRF Samköp sells electricity, which puts it in an energy sector that
NIS2 rates highly critical. In Sweden NIS2 is implemented by the Cybersecurity Act (*cybersäkerhetslagen*), in
force since January 2026. LRF may be reviewed by a supervisory authority. A review looks at the client's risk
management, which explicitly includes secure development, **vulnerability handling and disclosure** (NIS2 art.
21(2)(e)) and **supply-chain security** (21(2)(d)). Esatto is that supply chain for LRF's web platform. Whether LRF is
formally covered depends on its size and activities. That's a legal question, not answered here.

Carl does **not want to depend on third-party tools**. The platform therefore owns everything that can realistically
be owned, builds its own DAST scanner, and talks only through open standards (SARIF, CycloneDX, OWASP ASVS/WSTG/Top
10). The only outside dependencies are ones Esatto already has: Microsoft (.NET SDK, Azure DevOps, Azure, Playwright,
Bicep) and public vulnerability data. ZAP serves only as a measuring stick for the in-house scanner, at onboarding and
quarterly, and never sits in the pipeline or the evidence chain.

## Goals

1. **Every push** runs static checks: code (SAST), dependencies, secrets, infrastructure code, and repo hygiene.
   New serious findings stop the merge.
2. **Every night** a DAST scan tests the running applications in a safe environment.
3. **Every finding is traceable**: the build and commit it was found in, who handled it, and how it ended (fixed in
   which commit and confirmed by which scan, accepted with reason, approver and expiry, or false positive with
   reason).
4. **One hub** shows this to Esatto (triage), the client (read-only portal) and the reviewer (read-only access or
   exported report), and produces reports mapped to OWASP Top 10, ASVS and CWE.
5. **The controls are watched too**: a scan that didn't run, failed, or whose scanner failed its self-test is
   itself a finding.
6. **Reusable**: onboarding the next client takes about a day.
7. **Prevention as well as detection**: secure defaults that remove whole classes of findings.

## Non-goals

- **Nova** (`LRF.Samkop.Nova`) is a test/prototype and is out of scope.
- **Replacing independent penetration tests.** Pentests are run by someone independent of the developers. The
  platform takes their findings in and tracks them, but doesn't do the pentest itself.
- **The rest of NIS2 for the client**: continuity, governance and contracts. This platform covers secure
  development, vulnerability handling and disclosure, and Esatto's part as a supplier. Incident response is open
  (see *Open*, question 5).
- **The mobile apps at runtime**, for now. Their code is scanned. Testing the apps themselves is open (see *Open*,
  question 4).

## Anti-goals (would make this a failure even if it technically works)

- **A scan nobody watches.** `LRF.Samkop.Ui.Tests` has run twice a day and failed every run since 2025-10-15.
  Security scans must not end up the same way. A year of red security runs looks worse to a reviewer than none.
- **Evidence that could have been edited** after the fact.
- **Blocking every release on day one** because years of existing findings surface at once. The backlog gets
  triaged with deadlines; only *new* serious findings block.
- **Active scans that hit production**, or that push attack payloads through LRF's API into third parties'
  production systems.
- **The hub becoming the weakest link.** It will hold a list of an energy company's weaknesses.
- **Homemade tools that can't be defended.** Every check must be documented, mapped to a recognized standard, and
  proven to work.

## What exists today (LRF Samköp)

| Part | Repo | Stack | Build / release |
|---|---|---|---|
| GraphQL API, BankID login, Bondens El electricity contracts and signing | `LRF.Samkop.Api` | .NET (mostly `net10.0`, one `netcoreapp3.1`, `netstandard2.x` libraries), no `Directory.Build.props` | YAML build `build-api.yml` (windows), classic release |
| Three Piranha CMSs (Samköp, Bondens El, MTK) | same repo, `LRF.Samkop.Cms.*` | ASP.NET Core + Piranha | `build-cms.*.yml`, classic releases |
| Next.js sites (Samköp, Bondens El, MTK) | `LRF.Samkop.Ui` | Next.js, Yarn + Lerna monorepo, Sentry | Classic releases |
| Corporate web | `LRF.Samkop.CorporateWeb.UI`, `.CorporateWeb.Api` | | Classic releases (Front, CMS, API) |
| Mobile apps | `LRF.Samkop.App`, `.App.Flutter`, `.App.Signing` | Flutter | |
| Azure Functions (push notifications), Lime/Roten pre-caching | various | .NET | Classic releases |
| Shared business code | `LRF.Samkop.Business` | .NET | |

- **Environments:** Devtest, Test, Staging (some parts), Production, and **Automation Tests**
  (`*automationtests.azurewebsites.net`: its own API, three CMSs and three sites). Hosting is Azure App Service.
  **Automation Tests is stale.** The last release deployed there was 2025-08-29 for the API, the Samköp CMS and the
  fronts, and 2024-07 for the Bondens El CMS. Every release since has left that stage *not started*. That likely
  explains why `LRF.Samkop.Ui.Tests` has failed since October 2025.
- **Login is BankID** (`appapi2.test.bankid.com` outside production). It can't be automated without the app.
- **The base `appsettings.json` points at third-party *production* services** that every environment inherits,
  including D&B (`plus.dnb.com`), Mellanskog's API, `elprisetjustnu.se` and an AWS API Gateway. Gasell (Zavann) and
  Lime use sandbox or stage hosts.
- **No security scanning anywhere** today. GitHub Advanced Security isn't enabled.
- **Committed secrets:** Azure Function access keys sit in `appsettings.{Production,Test,Devtest,AutomationTests}.json`
  (`AzureFunctionUrl`). Fixing that is a separate task (removal plus rotation), proposed elsewhere.
- **No infrastructure as code** in any LRF repo. The Azure setup appears to be hand-built.
- **LRF staff already have accounts** in the `LRF` Azure DevOps project (three `lrfsamkop.se` users).
- **Precedent:** `Esatto.Umbraco.Backoffice.Build` (this repo) is a NuGet package plus a CI script that writes a
  `build-info.json` stamp. The platform reuses that idea for "which build is deployed where".

## Approaches considered

### Where findings, dashboard and reports live

| Option | Trade-off | Outcome |
|---|---|---|
| **A. DefectDojo** (OWASP, open source, self-hosted) | Built for exactly this job: lifecycle, risk acceptance with expiry, deduplication, reports, per-product access. But it's a third-party product to host and patch, and its open-source version has no Azure Boards link. | Recommended first, then set aside when Carl ruled out third-party dependencies. |
| **B. GitHub Advanced Security for Azure DevOps** ($30 + $19 per active committer per month) | Least to build and run, with native links to commits and PRs. But no DAST, no handover report, outside audiences need repo access, and it only works on Azure DevOps. | Set aside. |
| **C. SonarQube Cloud** | Good code-scanning dashboard, but DAST findings don't fit it, so spårbarhet would be split. | Dropped. |
| **D. Esatto's own hub** | Full control, no vendor. Ingests open formats, works for any client and any CI. It's a product Esatto builds and maintains. | **Chosen** (Carl: no third-party dependencies). |

### DAST engine

| Option | Trade-off | Outcome |
|---|---|---|
| ZAP as is (open source, maintained by Checkmarx since 2024) | Mature and recognized by reviewers, but it's a third-party tool. | Set aside. |
| **Own scanner, porting ZAP rules** (Apache 2.0) | No dependency, and it can be tailored to GraphQL and BankID-era authorization. Starts with less coverage than ZAP and needs upkeep. Defended with standard mapping and a test bench. | **Chosen** (Carl). |
| Commercial scanners, or reverse engineering them | Licenses forbid decompiling. | Excluded. |

### How .NET static analysis reaches projects

A **NuGet package** (Carl's idea) is chosen over pipeline-only checks: it runs on developer machines too and is one
line in `Directory.Build.props`. It only covers .NET builds, so everything else lives in pipeline templates.

## The platform

Seven parts. P1 to P4 are the core, P5 to P7 come from the added ideas and Carl's list. Each gets its own design.

```
 every push / PR                      every night (and after each release to Automation Tests)
 ┌──────────────┐ ┌──────────────────┐ ┌──────────────┐
 │ P1 Rules pkg │ │ P2 Pipeline      │ │ P4 DAST      │
 │ .NET SAST,   │ │ secrets, JS deps,│ │ scanner      │
 │ dependencies │ │ SBOM, IaC, hygiene│ │ sites + API  │
 └──────┬───────┘ └────────┬─────────┘ └──────┬───────┘
        └──── SARIF / CycloneDX + build stamp ┘
                           ▼
              ┌──────────────────────────┐
              │ P3 Security hub          │  ← pentest findings, threat models
              │ findings, lifecycle,     │
              │ evidence, scan health    │
              └──┬──────────┬─────────┬──┘
           Esatto triage  Client portal  Reports (OWASP/ASVS/CWE)
```

### Shared contracts (every part must follow these)

- **Results format:** SARIF 2.1.0 for findings (SAST, secrets, IaC, DAST, hygiene). Each result carries
  `partialFingerprints` so the hub can recognize the same finding across runs, plus CWE and, where known, OWASP Top
  10 / ASVS / WSTG references. Component inventory uses **CycloneDX** (OWASP standard) JSON.
- **Build stamp:** each build writes a stamp (build number, commit, branch, pipeline, time; same idea as
  `build-info.json`) into the artifact. Deployed applications expose it (e.g. `/.well-known/build-info.json` or a
  header; the builder decides the exact route). Scans record which stamp they ran against. Releases report "build X
  deployed to environment Y at time Z" to the hub.
- **Identity of things:** client → product → component (one deployable: repo plus project) → environment. All parts
  use the hub's ids for these.
- **Severity:** critical / high / medium / low / info, mapped from each source's own scale in one documented table.

### P1 — Rules package (NuGet)

- **Name (my call):** `Esatto.Security.Rules`, in this repo (`Esatto.Packages`), published to the internal
  `esatto-packages` feed rather than nuget.org, because it encodes what Esatto chooses to suppress.
- **Turns on:** the .NET SDK's security analyzers (`AnalysisModeSecurity` and the CA2100/CA3xxx/CA5xxx family) at
  agreed severities; NuGet's vulnerability audit (`NuGetAudit`, transitive, level and warnings-as-errors per policy);
  SARIF output per project (`ErrorLog`, version 2.1) into a known folder the pipeline collects.
- **Adoption:** one `PackageReference` in a `Directory.Build.props`. Builds must keep working on the oldest LRF
  target (`netcoreapp3.1`), since analyzers depend on the SDK, not the target framework.
- **Local first:** a developer sees the same warnings in the IDE as the pipeline enforces.

### P2 — Pipeline templates

- **Where (my call):** a new repo `Esatto.Security.Pipelines` in the `esatto` org, referenced from client pipelines
  through `resources: repositories`. A GitHub Actions version comes later (Tosito-style clients).
- **Steps:**
  - collect P1's SARIF;
  - **secret scanning** with Esatto's own patterns (full history on the first run, changes after that). Secrets always
    block;
  - **JavaScript dependency audit** using the package manager's own audit (Yarn/npm), converted to SARIF;
  - **code rules for non-.NET code (my call):** Esatto-owned security rule sets for the linters the projects already
    use: ESLint in the Next.js repos, the Dart analyzer in the Flutter apps. Output is converted to SARIF. Dart (pub)
    dependencies are checked through the SBOM re-check, since OSV covers pub. Whatever isn't covered is listed in the
    coverage statement in every report;
  - **SBOM** per build in CycloneDX. Generate it from the SDK and lockfile outputs (`dotnet list package
    --include-transitive --format json`, the lockfiles) rather than a third-party generator, unless that proves
    unreasonable;
  - **IaC checks** on Bicep, once infrastructure code exists (P5);
  - **repo hygiene checks** through the Azure DevOps API: `main`/`develop` protected, PR reviewer required, build
    validation, YAML rather than classic pipelines, agent pipelines' permissions listed;
  - write the **build stamp**;
  - **upload** everything to the hub with the stamp;
  - **gate**: fail on *new* critical/high findings and on any secret, but not on findings already triaged in the
    hub. If the hub is unreachable, the build still keeps its evidence as artifacts and the gate falls back to local
    results only.
- **Classic releases** (LRF) can't include YAML templates. They get one small task per release that reports the
  deployment to the hub and triggers the DAST pipeline when the target is Automation Tests.
- **Until the hub exists (Phase 1):** results stay as pipeline artifacts with retention long enough for a review
  (builder sets it, at least 12 months).

### P3 — Security hub

- **Stack (my call):** ASP.NET Core on .NET 10, Azure SQL, Azure App Service in Sweden Central, Entra ID sign-in with
  MFA for Esatto, Entra B2B guests for client and reviewer accounts. All Microsoft.
- **Instances and tenancy:** open, see *Open* below. The proposal is one instance per client.
- **Ingest:** SARIF, CycloneDX, deployment events, scan-run events, pentest findings (manual entry plus a simple
  JSON/CSV import), threat models, the ZAP rule catalogue, and stack profiles (see P4).
- **Scanner coverage:** per client, the rules that apply to its stack, which are ported, the gap list, and the latest
  yardstick comparison.
- **Finding lifecycle:** new → triaged → in progress → **fixed** (only when a later scan of a build containing the fix
  no longer finds it) | **accepted** (reason, named approver, expiry; reopens automatically at expiry) | **false
  positive** (reason, named person). Every change is an append-only event with who and when.
- **Links:** first-seen and last-seen build, fix commit/PR, Azure Boards work item (created by the hub for
  critical/high), deployment history ("is this in production right now?").
- **Deadlines (my call, configurable per client):** critical 7 days, high 30, medium 90, low none. Breaches show on
  the dashboard and notify. The dashboard shows time-to-fix per severity.
- **Scan health:** each component must have a static scan at least every 7 days and on every release, and every DAST
  target a nightly scan. A missing, failed or self-test-failed scan becomes a finding of its own and notifies.
- **Evidence:** every raw result and every generated report is stored write-once (Azure Blob immutable storage), with
  its hash recorded in the hub.
- **Component inventory (SBOM):** stored per build. Every night all stored inventories of builds currently deployed
  are re-checked against public vulnerability data (GitHub Advisory Database / OSV), answering "which clients and
  releases are affected?" within minutes of a new advisory.
- **Threat models:** a STRIDE model per product kept in the client repo (e.g. `security/threat-model.yml`, format left
  to the P3/P2 designs), imported by the hub. Threats link to the checks that test them and to their findings.
- **AI-assisted fixes (optional per client):** for a finding, the hub can ask an agent (like the existing Claude
  work-item agent in `Esatto.Web.Nova`) to open a fix PR. The hub records the PR, its human reviewer and approval.
  AI-made changes are never merged without a recorded human approval.
- **Views:**
  - **Esatto:** triage across clients, assign, accept, link.
  - **Client portal:** read-only, its own products only. Current status, trend, accepted risks with reasons, deadlines.
  - **Reviewer:** the reviewer is a Swedish supervisory authority (via LRF). By default they get exported reports
    from LRF. A read-only, time-limited login is available if asked for.
- **Reports:** per release and per period, mapped to OWASP Top 10 (2025), ASVS 5.0 and CWE. Each includes which scans
  ran, the scanner coverage statement and test-bench result (P4), and every finding's history. Rendered as HTML and
  printed to PDF with Playwright.
- **Verifiable without the hub (my call):** each exported report is signed and comes with a manifest of the hashes of
  the raw evidence it is built on. A reviewer can then check it without access to the hub.
- **Language (my call):** Swedish by default for Swedish clients and authorities, English available. Standard
  names (OWASP, ASVS, CWE) stay in English.
- **Notifications:** critical findings, secrets, deadline breaches and scan-health findings go to Teams/e-mail.
- **The hub's own security:** it is scanned by the platform itself (P1, P2, P4), its access is logged, and it is in
  every review's scope.

### P4 — DAST scanner

- **Form (my call):** a .NET 10 command-line tool (repo `Esatto.Security.Scanner`), shipped as a container image to
  the internal registry. It runs in an Azure DevOps job and outputs SARIF.
- **Parts:**
  - **crawler** that renders pages with Playwright (Next.js needs a real browser);
  - **passive checks**: headers, cookies, CORS, information leaks, outdated JS libraries, `security.txt` presence and
    expiry;
  - **active checks**: SQL injection, XSS, path traversal, SSRF and others, **ported from ZAP's rules** under Apache
    2.0, keeping their license and NOTICE and marking changes;
  - **GraphQL module**, driven by the API schema: attacks queries and mutations, and runs **authorization checks with
    two test members** (one member must never reach another's data);
  - **auth providers**: none, API client credentials, test-member token.
- **Defensible:** every check has an id mapped to a WSTG test case and/or ASVS requirement. A **test bench** (a
  deliberately vulnerable app the repo owns) runs in the scanner's own CI. Each check must find its planted
  vulnerability, and the result goes into every report.
- **Safety, enforced by the tool and not just by configuration:**
  - targets come from an allowlist held in the hub, and production hosts are refused;
  - per-target exclusions;
  - request-rate throttling;
  - runs outside office hours.
- **LRF target:** the Automation Tests environment.
  - Passive scan of the three sites after each release there.
  - Active scan of the GraphQL API nightly.
  - Active scan of the three sites weekly.
  - Excluded from active scans: BankID start/collect, contract signing, push notifications, logout, and every operation
    that calls a third-party production service (until those are stubbed in Automation Tests).
- **Order of growth:** passive checks and app-specific checks first, then active injection, then GraphQL
  authorization.
- **What we port and what we leave:** ZAP's headless scanning only: its scan rules (payloads *and* the detection
  logic that keeps false positives down) and its technology model. Not ported: the desktop app, intercepting proxy,
  manual tools (fuzzer, HUD, scripting), the add-on marketplace, or ZAP's spider (Playwright replaces it).
- **Knowing what's missing, per client (Carl's decision, all three):**
  1. **Rule catalogue.** ZAP's full published rule catalogue (rule id, CWE, technologies it targets) is imported into
     the hub. Each rule is marked *ported*, *not yet ported* or *not relevant*. Esatto always knows the whole of
     what ZAP can do, not just what has been ported.
  2. **Stack profiles.** Each client component gets a profile of its technologies (e.g. ASP.NET Core, SQL Server,
     Next.js, GraphQL, IIS/Kestrel), using the same technology model as ZAP's rules. The hub derives which rules
     apply and lists the ones not yet ported. That gap list goes into the client's coverage statement in every
     report.
  3. **ZAP as a yardstick.** Full ZAP (every rule) runs against the client's test environment at onboarding and
     quarterly after that, under the same safety rules as P4 (allowlist, exclusions, throttling, never production).
     Anything ZAP finds that the scanner misses goes onto the porting list. ZAP is never part of the pipeline, the
     gate or the evidence chain, so the platform keeps working if ZAP disappears. One exception: a real
     vulnerability that only ZAP found is still a vulnerability. It is entered in the hub as a finding (source:
     yardstick run) and handled like any other.
  4. **Upstream watch.** New ZAP releases are reviewed. New rules are added to the catalogue and ported when a
     client's stack profile needs them. This is the standing maintenance cost of owning a port.

### P5 — Infrastructure as code (scope set by Carl's list)

- Describe LRF's Azure resources in **Bicep** (Microsoft): App Services and their settings, access restrictions, Key
  Vault, storage, Functions. Changes then go through PRs.
- Check it for misconfigurations (HTTPS-only, TLS version, public storage, managed identity, secrets in settings) with
  Esatto-owned rules or Microsoft's PSRule for Azure. Results go out as SARIF through P2.
- **Until Bicep exists:** the same checks run against the live configuration (Azure Resource Graph queries) and report
  to the hub.

### P6 — Secure defaults

- **`Esatto.Security.Defaults` (NuGet):** ASP.NET Core middleware for security headers, HSTS, cookie policy, CSP with
  sensible defaults and per-site overrides, and removal of version-revealing headers. Fits the Piranha CMSs, the API
  and Umbraco sites.
- **A Next.js equivalent:** a shared headers/config package on the internal npm feed.
- **`security.txt`** (RFC 9116) on every client site, pointing to a disclosure contact, plus a short disclosure
  process document per client.

### P7 — Built into how Esatto starts projects

- `esatto.umbraco.template` gets P1 and P6 in `Directory.Build.props` and P2 in its pipelines.
- `Esatto.ProjectGenerator` registers the new project in the hub.

### Penetration tests

Run by an independent party on a schedule the client agrees. Findings are entered into or imported to the hub and
follow the same lifecycle. The DAST scanner retests fixes where its checks cover the finding.

## Checked against Dizparc's DevSecOps overview

Carl's list is Dizparc's slide *Urval komponenter i DevSecOps*, marked as an example. It organizes components by
lifecycle phase plus governance. Its legend sorts them into three kinds: ways of working, frameworks/references and
technical tools. The platform is mostly the *technical* part, and it produces evidence for many of the
*ways-of-working* items. Governance stays a process (see the playbook below).

| Phase | Item on the list | Kind | Where it lands | Status |
|---|---|---|---|---|
| Prototype and planning | Threat modeling; STRIDE; OWASP Threat Modeling Cheat Sheet | Way of working, frameworks | Threat models in repo, imported to P3 | Covered |
| | Security requirements (laws, regulations, client requirements) | Way of working | **New: requirements profile per client** in P3 (below) | Added |
| | OWASP ASVS | Framework | Mapping on every check and finding | Covered |
| Design and architecture | Infrastructure as code (Azure) | Way of working | P5 | Covered |
| | Security components in CI/CD for later phases | Way of working | P2 | Covered |
| | OWASP Mobile App Specific Weaknesses | Framework | Mobile apps | **Open (mobile, below)** |
| Development | Security-aware development, competence | Way of working | Playbook: training | Process |
| | Automated SAST (in code review) | Tool | P1 + P2, PR gate | Covered |
| | Security-focused unit tests | Way of working | **New: security test convention** (below) | Added |
| | OWASP Top 10; OWASP Developer Guide | Framework | Mapping; guide in the playbook | Covered |
| Testing and security audit | Continuous DAST | Tool | P4 | Covered |
| | Penetration test before release | Way of working | Pentest import exists. The *policy* is open | **Open (pentest policy)** |
| | OWASP WSTG | Framework | Every P4 check mapped | Covered |
| | OWASP MASTG / Mobile Application Security | Framework | Mobile apps | **Open (mobile)** |
| Deployment | Automated security gates in CI/CD | Tool | P2 gate | Covered |
| | Immutable infrastructure and continuous patching (IaC) | Way of working | P5, plus **new: end-of-life runtime check** (below) | Added |
| | Secure rollback | Way of working | **New: rollback readiness** (below) | Added |
| | OWASP Top 10 CI/CD Security Risks | Framework | **New: repo-hygiene checks mapped to it** (below) | Added |
| Monitoring and incident response | Monitoring third-party libraries (SCA) | Tool | P2 SBOM + P3 nightly re-check | Covered |
| | Automated incident response | Tool | Not in the design | **Open (incident response)** |
| | Feedback loops (learning from incidents) | Way of working | **New: post-incident step** (below) | Added (depends on incident response) |
| Maintenance | Vulnerabilities and patching over time | Way of working | SBOM re-check, deadlines | Covered |
| | Regular reviews and compliance | Way of working | **New: quarterly review with sign-off** (below) | Added |
| | Continuous training and awareness | Way of working | Playbook | Process |
| | Ongoing penetration tests | Way of working | Pentest import | Covered (cadence open) |
| | OWASP Dependency-Track | Tool | P3's SBOM re-check does its job in-house. It could serve as a yardstick like ZAP | Covered |
| Governance | Roles and resources, documentation, horizon scanning, project management, training, technology choices, partners | Way of working | Playbook. P3 records roles (risk owner, approvers) and the upstream watch covers part of horizon scanning | Process |

### Additions from the list (my calls, folded into the parts above)

- **Requirements profile per client (P3).** Which laws and contracts apply (NIS2, GDPR, client requirements), which
  ASVS level is targeted, and which requirements each check covers. Reports then show coverage against the client's
  own requirements, not just generic standards.
- **Security test convention (P2).** Security unit and integration tests are tagged (e.g. `[Trait("Security",
  "ASVS-V8")]` in .NET, a naming tag in JS). P2 counts them per component and maps them to ASVS. Authorization tests
  with two users are the first to write.
- **End-of-life runtime check (P2, SBOM).** Flags frameworks and runtimes past end of support. LRF has one today:
  `LRF.Samkop.Keygen` targets `netcoreapp3.1`, out of support since December 2022. That's probably a tool rather
  than something deployed, but the check should say so either way.
- **OWASP Top 10 CI/CD Security Risks (P2).** The repo-hygiene checks are organized by that list:
  - credential hygiene (the committed Function keys are an example);
  - pipeline permissions, including the agent pipelines;
  - branch protection, third-party pipeline tasks, artifact integrity.
- **Rollback readiness.** The hub already knows which build runs where. Add a documented rollback per component
  (redeploy the previous build or swap App Service slots), plus a rollback drill once a quarter, recorded as
  evidence.
- **Quarterly review with sign-off (P3).** Once a quarter Esatto and the client go through the open findings,
  accepted risks, coverage gaps and scan health. Both sign it in the hub, and the result goes into the next report.
- **Client co-approves accepted risks (P3).** The client is the risk owner under NIS2, so an accepted risk needs the
  client's approval as well as Esatto's technical assessment. That is the one action in the otherwise read-only
  client portal. (Shown in the mockups; flagged for Carl's confirmation.)

### Playbook (process, not platform)

Governance, competence and ways of working go into a short **DevSecOps playbook per client**, a document rather
than software:
- roles and a RACI (risk owner, approvers, who triages);
- training plan, with the OWASP Developer Guide as reading;
- secure coding guidelines and a PR checklist;
- pentest policy;
- incident routines (if in scope);
- horizon scanning, meaning who follows advisories and threat reports;
- partners;
- technology choices and the reasons for them.

The platform's reports refer to it. Writing it is a separate deliverable, not part of P1 to P7.

## LRF rollout prerequisites

1. Remove and rotate the committed Function keys (separate task).
2. **Bring Automation Tests back** (my call, over scanning Test, so scan junk stays away from manual testers): add
   it back to every release so it always runs what Test runs, then stub or exclude the third-party production
   integrations there. Without this, DAST would scan code from August 2025.
3. Add a **test-member token** mechanism to `LRF.Samkop.Api`. It's available only in Automation Tests, requires a
   secret, and is guarded so the app refuses to start in Production with it enabled. Create two test members.
4. Make sure Azure DevOps agents can reach Automation Tests, or use a self-hosted agent if App Service access
   restrictions block them.
5. Add the build stamp to API, CMS and site builds, and the deployment-report task to the classic releases.
6. Decide which LRF people get portal access.
7. Fix or retire `LRF.Samkop.Ui.Tests`, so the "controls run" story isn't contradicted by a pipeline that has been
   red for 14 months. Item 2 may fix it.

Items 2 to 4 change LRF's environments and API, so they need LRF's agreement and a decision on who pays.

## Order (my proposal; will be revisited when Carl's list arrives)

| Phase | Contents | Why this order |
|---|---|---|
| 0 | Function key fix, `security.txt` on LRF sites | Small, urgent or nearly free |
| 1 | P1 rules package + P2 templates (secrets, JS deps, SBOM, hygiene, gate) on LRF repos; evidence kept as artifacts | Starts producing evidence for LRF within weeks |
| 2 | P3 hub v1: ingest, lifecycle, deadlines, scan health, immutable evidence, Esatto view, LRF portal, first report | Gives the evidence a home and the audiences access |
| 3 | P4 scanner: passive and app-specific checks, then active, then GraphQL and authorization; test bench from day one | Biggest piece. Needs the hub and the LRF prerequisites |
| 4 | P5 IaC, P6 secure defaults, threat models, AI fix PRs, P7 template and generator, pentest import, GitHub Actions templates | Builds on everything above |

P6 is cheap and lowers P4's findings, so it may move into Phase 1.

## Decisions Carl made

- Scope: LRF Samköp's platform without Nova.
- Esatto, LRF and the reviewer all need to see the dashboard and reports. (Carl also asked how things change without
  the reviewer. With an own hub the reviewer costs little, so they stay in.)
- Spårbarhet is the core requirement.
- No dependency on third-party tools. Build an own DAST scanner (porting open-source rules is fine).
- Know what each client needs from ZAP through three mechanisms: a full ZAP rule catalogue in the hub, stack profiles
  per client with gap lists, and full ZAP runs as a yardstick at onboarding and quarterly. ZAP stays outside the
  evidence chain.
- A NuGet package as the reusable vehicle, alongside templates and the hub.
- Penetration tests and IaC are in scope. Carl's requirements list will follow.
- All ten added ideas are in: scan-health monitoring, immutable evidence, fix deadlines, threat models, secure
  defaults, template/generator integration, repo-hygiene checks, SBOM with nightly re-check, AI-assisted fixes with
  human approval, `security.txt` and disclosure.

## Calls made in writing this (check these)

- Package, repo and product names (`Esatto.Security.Rules`, `.Pipelines`, `.Scanner`, `.Defaults`, "security hub").
- The internal feed, not nuget.org, for the rules package.
- The hub's stack (ASP.NET Core, Azure SQL, App Service in Sweden Central, Entra ID / B2B) and one multi-client
  instance.
- Deadlines 7/30/90 days. Gate blocks only *new* critical/high findings and any secret.
- Static scan at least weekly per component. Evidence retention of at least 12 months.
- DAST schedule (passive after each release, API nightly, sites weekly) and the Automation Tests environment as
  target.
- SBOM generated from SDK and lockfile outputs instead of a third-party generator.
- Threat models live in client repos and are imported to the hub.
- Code rules for TypeScript and Dart as Esatto-owned rule sets on the linters those projects already use, with gaps
  named in the coverage statement.
- Exported reports are signed and carry a hash manifest, so they can be verified without the hub. Swedish by
  default.
- Bring the stale Automation Tests environment back rather than scanning Test.

## Left to the builder

Exact MSBuild properties and rule severities, SARIF conversion details, the build-stamp route, the hub's UI
technology, report layout, the scanner's internal architecture, the test-bench app, Teams vs e-mail wiring, and the
Bicep module structure. Each part's own design settles these.

## Open (to settle with Carl)

1. **Where the "no third-party" line goes.** Proposal:
   - No third-party *tools or services* in the chain.
   - Well-maintained open-source *libraries* inside Esatto's own code are fine, the way every Esatto project already
     uses NuGet and npm packages.
   - Tools a project already uses (ESLint, the Dart analyzer, Claude for agents) count as existing dependencies.

   This decides whether P3 and P4 reuse parsers and serializers or write their own (months of difference), and
   whether AI-assisted fixes stay in scope.
2. **One hub per client, or one for all, and who the evidence must be safe from.** Proposal: one instance per client
   in its own Azure subscription, hosted by Esatto now and deployable into the client's own tenant later. Evidence
   storage gets a *locked* immutability policy, so not even Esatto's admins can change or delete evidence during
   retention. Whether LRF accepts Esatto-hosted or wants it in its own tenant is LRF's call.
3. **Deadline and people.** Is a review date or contract milestone expected? Who builds this, and how much of their
   time? This sets whether Phase 1 must stand alone as a review-ready evidence pack, and how far to plan before
   Carl's list arrives.
4. **Mobile app security testing.** Dizparc's list includes OWASP's mobile standards (MASVS/MASTG). Today the design
   only scans the Flutter apps' code. Should the apps themselves be tested (binary analysis, storage, transport,
   tampering)? That would be a new part.
5. **Incident response.** The list has automated incident response and learning from incidents. The design left
   incidents to the client. In scope for Esatto would mean production monitoring and alerting rules, runbooks,
   automatic first actions (for example blocking a key, rolling back, notifying the client), and NIS2 reporting
   support. That would also be a new part.
6. **Pentest policy.** Before every release, before major releases only, or on a fixed cadence (e.g. yearly plus
   after major changes)? Who pays and who picks the independent tester?

Carl's requirements list (Dizparc's DevSecOps overview) has been folded in above.
