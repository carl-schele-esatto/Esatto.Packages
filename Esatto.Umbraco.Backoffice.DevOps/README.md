# Esatto.Umbraco.Backoffice.DevOps

> **Preview.** The board, the notifications and the Tic-Tac link are in use on one site. The agent loop (below) is written and tested, but has not yet been run end to end on GitHub, so expect changes.

A **DevOps section** for the Umbraco 18 backoffice, so work for a client is raised, tracked and delivered from inside the client's own site:

- **Board**: a Kanban board with columns you name, add, sort and delete. Drag cards between columns. Each card has a title, a rich-text description and acceptance criteria, tags, effort, priority, an assignee and comments. Pictures can be pasted straight into the text.
- **Notifications**: an email for each kind of event on a card (created, moved, status, assignee, priority, comment, deleted), with the recipients set per event. The mail server is set in the backoffice; its password is stored encrypted.
- **Tic-Tac**: when a card is created, an activity named after it is created in your [Tic-Tac](https://www.tictac.se) project, so time can be booked on it. The board never waits for Tic-Tac.
- **Agent loop** (optional, Esatto users only): a ticket can be handed to an AI writer (Claude) that works in a GitHub Actions job and opens a pull request; a second AI from another vendor (OpenAI Codex) reviews it; the finished changes are rebuilt together on a Test environment, and the client gives the final OK in the board before the change is merged and deployed to Live. The board is the control panel; the GitHub half is a set of workflows you copy into the site's repository (see [`AgentKit`](https://github.com/carl-schele-esatto/Esatto.Packages/tree/main/Esatto.Umbraco.Backoffice.DevOps/AgentKit) in the source; it is not part of this package).
- **English and Swedish**, following each user's backoffice language. The texts a client sees in the agent loop are Swedish.

## Install

```
dotnet add package Esatto.Umbraco.Backoffice.DevOps --prerelease
```

Requires Umbraco 18 (net10.0). Nothing is registered by hand: the package adds itself to the site. On the first start it creates its own tables (`EsattoDevOpsTickets`, `EsattoDevOpsColumns`, `EsattoDevOpsComments` and a few more) through an Umbraco migration. That has been run on SQLite; try it on SQL Server before relying on it.

Then, in **Users → User groups**, give a group access to the **DevOps** section. Everything else is set in the backoffice: the board's columns in the board's settings, the mail server on the **Notifications** tab, the Tic-Tac code on the **TicTac** tab and the agent loop on the **Agent** tab. The only configuration key is which user group counts as "Esatto", the people who can start the agent and change its settings:

```json
{ "Esatto": { "DevOps": { "EsattoGroupAlias": "admin" } } }
```

The default is the built-in Administrators group.

## Things to know

- **The board lives on one environment.** The tables are not moved by Umbraco Deploy, so a ticket exists only where it was created. Run the board on one environment (Live, in the setup this was made for) and do not expect it on a Test copy of the site.
- **Passwords and keys are encrypted with ASP.NET Data Protection** (the mail password, the Tic-Tac code, the GitHub App key). Where the site runs on more than one instance, or on a host that rebuilds its containers, persist the Data Protection key ring, or a saved password cannot be read again.
- **Removing the package leaves its tables** in the database.
- The agent loop sends ticket text, and pictures pasted in a ticket, to the AI vendors you choose. Check their terms against your client agreement before turning it on.

## Source

[github.com/carl-schele-esatto/Esatto.Packages](https://github.com/carl-schele-esatto/Esatto.Packages/tree/main/Esatto.Umbraco.Backoffice.DevOps). MIT licence.
