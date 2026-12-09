// DevOps section → "TicTac" view. Registered as a sectionView in public/umbraco-package.json.
//
// Two boxes: the options (the Tic-Tac API code, the project the activities go in, the on/off switch) and the list of activities made
// for new cards. The API code only ever travels from here to the server: the server answers whether a code is saved, never the code,
// so the code field is empty after a save and stays empty whenever the tab is opened.
//
// The server makes the activities in the background a few seconds after a card is created, so while a row waits or is being made the
// list reloads itself every few seconds, and otherwise every so often (a card made by someone else shows up). Reloads are quiet: a
// failed one says nothing, the next one tries again.

import { css, customElement, html, nothing, repeat, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { umbConfirmModal } from '@umbraco-cms/backoffice/modal';
import {
  getTicTac,
  getTicTacProjects,
  removeTicTacCode,
  retryTicTacActivity,
  saveTicTacCode,
  saveTicTacOptions,
  testTicTac,
} from './api.js';
import { describeError, notify } from './notify.js';
import {
  canRetry,
  isCodeAcceptable,
  MAX_CODE_LENGTH,
  optionsAreChanged,
  refreshDelayMs,
  stateHue,
  stateTextKey,
} from './tictac.js';
import type { TicTacActivity, TicTacOverview, TicTacProjectOption, TicTacTestResult } from './tictac.js';

@customElement('esatto-devops-tictac-view')
export class EsattoDevOpsTicTacViewElement extends UmbLitElement {
  @state() private _overview?: TicTacOverview;
  @state() private _loadFailed = false;

  @state() private _projects: TicTacProjectOption[] = [];
  @state() private _projectsFailed = false;

  // What the form shows. `_enabled` and `_projectId` are the draft of the options; they follow the saved ones until the user changes them.
  @state() private _code = '';
  @state() private _enabled = false;
  @state() private _projectId = '';

  @state() private _testResult?: TicTacTestResult;
  /** One action at a time: every button waits while something is being sent. */
  @state() private _working = false;

  #timer?: number;
  #loadSequence = 0;
  #connected = false;

  override connectedCallback() {
    super.connectedCallback();
    this.#connected = true;
    document.addEventListener('visibilitychange', this.#onVisibility);
    window.addEventListener('focus', this.#onFocus);
    void this.#load();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.#connected = false;
    document.removeEventListener('visibilitychange', this.#onVisibility);
    window.removeEventListener('focus', this.#onFocus);
    window.clearTimeout(this.#timer);
  }

  // --- Loading --------------------------------------------------------------------------------------------------------------------

  /** Fetches the options and the list. `quiet` keeps a failure from showing a notification (reloads the user did not ask for). */
  async #load(quiet = false): Promise<void> {
    const sequence = ++this.#loadSequence;
    try {
      const overview = await getTicTac();
      if (sequence !== this.#loadSequence) return; // a newer load, or an answer to an action, got there first
      this.#take(overview);
      this._loadFailed = false;
    } catch {
      if (sequence !== this.#loadSequence) return;
      if (!this._overview) this._loadFailed = true;
      else if (!quiet) void notify(this, 'danger', this.localize.term('esattoDevOps_tictacLoadFailed'));
      this.#scheduleRefresh();
    }
  }

  /**
   * Shows an overview the server sent (from a load or from an action). The draft of the options follows the saved ones, unless the user
   * has changed it and not saved yet: a refresh while the list is waiting must not undo what is being typed. `replaceDraft` is for an
   * answer to saving the options (or removing the code), which is the new truth whatever the form showed.
   */
  #take(overview: TicTacOverview, { replaceDraft = false }: { replaceDraft?: boolean } = {}) {
    const before = this._overview;
    const draftWasChanged =
      before !== undefined && optionsAreChanged({ enabled: before.enabled, projectId: before.projectId }, { enabled: this._enabled, projectId: this._projectId });

    this.#loadSequence++; // anything still on its way is older than this
    this._overview = overview;
    // The projects are the account's: asked for whenever a code appears (opening the tab with one saved, or another admin saving one).
    if (overview.codeIsSet && !before?.codeIsSet) void this.#loadProjects();
    if (replaceDraft || !draftWasChanged) {
      this._enabled = overview.enabled;
      this._projectId = overview.projectId ?? '';
    }

    if (!overview.codeIsSet) {
      this._projects = [];
      this._projectsFailed = false;
      this._testResult = undefined;
    }
    this.#scheduleRefresh();
  }

  #projectsSequence = 0;

  async #loadProjects() {
    const sequence = ++this.#projectsSequence;
    this._projectsFailed = false;
    try {
      const projects = await getTicTacProjects();
      if (sequence === this.#projectsSequence) this._projects = projects; // not an older answer over a newer one
    } catch {
      if (sequence !== this.#projectsSequence) return;
      this._projects = [];
      this._projectsFailed = true;
    }
  }

  #scheduleRefresh() {
    window.clearTimeout(this.#timer);
    if (!this.#connected || !this._overview) return;
    this.#timer = window.setTimeout(() => {
      // A hidden tab does not poll: coming back to it loads the list (the visibility and focus handlers).
      if (document.visibilityState === 'hidden') this.#scheduleRefresh();
      else void this.#load(true);
    }, refreshDelayMs(this._overview.activities));
  }

  #onVisibility = () => {
    if (document.visibilityState === 'visible') void this.#load(true);
  };

  #onFocus = () => void this.#load(true);

  // --- Actions --------------------------------------------------------------------------------------------------------------------

  /**
   * Runs one action with the buttons held. A failure says why, with the server's own sentence when it sent one, and the list is loaded
   * again (what was tried may have changed under us).
   */
  async #act(failure: string, action: () => Promise<void>): Promise<void> {
    if (this._working) return;
    this._working = true;
    try {
      await action();
    } catch (error) {
      void notify(this, 'danger', describeError(failure, error));
      await this.#load(true);
    } finally {
      this._working = false;
    }
  }

  #saveCode() {
    const code = this._code.trim();
    if (!isCodeAcceptable(code)) return;

    return this.#act(this.localize.term('esattoDevOps_tictacCodeSaveFailed'), async () => {
      const wasSet = this._overview?.codeIsSet === true;
      const overview = await saveTicTacCode(code);
      this._code = ''; // it was sent; it is not kept here
      this._testResult = undefined;
      this.#take(overview); // asks for the projects when this is the first code
      if (wasSet) void this.#loadProjects(); // a replaced code may be another account's
      void notify(this, 'positive', this.localize.term('esattoDevOps_tictacCodeSaved'));
    });
  }

  async #removeCode() {
    try {
      await umbConfirmModal(this, {
        headline: this.localize.term('esattoDevOps_tictacRemoveCodeHeadline'),
        content: this.localize.term('esattoDevOps_tictacRemoveCodeBody'),
        color: 'danger',
        confirmLabel: this.localize.term('esattoDevOps_tictacRemoveCodeConfirm'),
        cancelLabel: this.localize.term('esattoDevOps_cancel'),
      });
    } catch {
      return; // not confirmed
    }

    await this.#act(this.localize.term('esattoDevOps_tictacCodeRemoveFailed'), async () => {
      this.#take(await removeTicTacCode(), { replaceDraft: true });
      void notify(this, 'positive', this.localize.term('esattoDevOps_tictacCodeRemoved'));
    });
  }

  #test() {
    return this.#act(this.localize.term('esattoDevOps_tictacTestFailed'), async () => {
      this._testResult = undefined;
      this._testResult = await testTicTac();
    });
  }

  #saveOptions() {
    return this.#act(this.localize.term('esattoDevOps_tictacOptionsSaveFailed'), async () => {
      this.#take(await saveTicTacOptions({ enabled: this._enabled, projectId: this._projectId === '' ? null : this._projectId }), { replaceDraft: true });
      void notify(this, 'positive', this.localize.term('esattoDevOps_tictacOptionsSaved'));
    });
  }

  #retry(row: TicTacActivity) {
    return this.#act(this.localize.term('esattoDevOps_tictacRetryFailed'), async () => {
      this.#take(await retryTicTacActivity(row.id));
    });
  }

  #onProjectChange = (event: Event) => {
    this._projectId = (event.target as HTMLSelectElement).value;
    if (this._projectId === '') this._enabled = false; // the switch cannot be on without a project
  };

  #onEnabledChange = (event: Event) => {
    this._enabled = (event.target as HTMLInputElement).checked;
  };

  // --- Rendering ------------------------------------------------------------------------------------------------------------------

  #time(utc: string): string {
    return this.localize.date(new Date(utc), { dateStyle: 'medium', timeStyle: 'short' });
  }

  #optionsKey = '';
  #optionsCache: { name: string; value: string; selected: boolean }[] = [];

  /**
   * The project choices: the placeholder, the account's projects, and the saved project when Tic-Tac no longer lists it. The same array
   * comes back while nothing in it changed: handing the select a new one on every render (every keystroke in the code field, every
   * refresh of the list) would rebuild its options, and close the dropdown if it is open.
   */
  #projectOptions(overview: TicTacOverview) {
    const options = [
      { name: this.localize.term('esattoDevOps_tictacProjectChoose'), value: '', selected: this._projectId === '' },
      ...this._projects.map((project) => ({ name: project.name, value: project.id, selected: project.id === this._projectId })),
    ];

    if (overview.projectId && !this._projects.some((project) => project.id === overview.projectId)) {
      options.push({ name: overview.projectName ?? overview.projectId, value: overview.projectId, selected: overview.projectId === this._projectId });
    }

    const key = JSON.stringify(options);
    if (key !== this.#optionsKey) {
      this.#optionsKey = key;
      this.#optionsCache = options;
    }
    return this.#optionsCache;
  }

  #renderCode(overview: TicTacOverview) {
    return html`<umb-property-layout
      label=${this.localize.term('esattoDevOps_tictacCodeLabel')}
      description=${this.localize.term('esattoDevOps_tictacCodeDescription')}>
      <div slot="editor" class="stack">
        <div class="row">
          <uui-input
            id="code"
            type="password"
            autocomplete="new-password"
            maxlength=${MAX_CODE_LENGTH}
            label=${this.localize.term('esattoDevOps_tictacCodeLabel')}
            placeholder=${this.localize.term('esattoDevOps_tictacCodePlaceholder')}
            .value=${this._code}
            ?disabled=${this._working}
            @input=${(event: Event) => (this._code = (event.target as HTMLInputElement).value)}
            @keydown=${(event: KeyboardEvent) => {
              if (event.key === 'Enter') void this.#saveCode();
            }}></uui-input>
          <uui-button
            id="save-code"
            look="primary"
            label=${this.localize.term('esattoDevOps_tictacSaveCode')}
            ?disabled=${this._working || !isCodeAcceptable(this._code)}
            @click=${() => this.#saveCode()}></uui-button>
        </div>

        <div class="row">
          <span id="code-state" class=${overview.codeIsSet ? 'ok' : 'muted'}>
            ${this.localize.term(overview.codeIsSet ? 'esattoDevOps_tictacCodeSet' : 'esattoDevOps_tictacCodeNotSet')}
          </span>
          ${overview.codeIsSet
            ? html`<uui-button
                  id="test"
                  look="secondary"
                  label=${this.localize.term('esattoDevOps_tictacTest')}
                  ?disabled=${this._working}
                  @click=${() => this.#test()}></uui-button>
                <uui-button
                  id="remove-code"
                  look="secondary"
                  color="danger"
                  label=${this.localize.term('esattoDevOps_tictacRemoveCode')}
                  ?disabled=${this._working}
                  @click=${() => this.#removeCode()}></uui-button>`
            : nothing}
        </div>

        ${this._testResult
          ? html`<div id="test-result" class=${this._testResult.ok ? 'result ok' : 'result bad'} role="status">${this._testResult.message}</div>`
          : nothing}
      </div>
    </umb-property-layout>`;
  }

  #renderProject(overview: TicTacOverview) {
    if (!overview.codeIsSet && !overview.projectId) {
      return html`<umb-property-layout label=${this.localize.term('esattoDevOps_tictacProjectLabel')}>
        <p slot="editor" id="project-needs-code" class="muted">${this.localize.term('esattoDevOps_tictacProjectNeedsCode')}</p>
      </umb-property-layout>`;
    }

    return html`<umb-property-layout
      label=${this.localize.term('esattoDevOps_tictacProjectLabel')}
      description=${this.localize.term('esattoDevOps_tictacProjectDescription')}>
      <div slot="editor" class="stack">
        <uui-select
          id="project"
          label=${this.localize.term('esattoDevOps_tictacProjectLabel')}
          .options=${this.#projectOptions(overview)}
          ?disabled=${this._working}
          @change=${this.#onProjectChange}></uui-select>
        ${this._projectsFailed
          ? html`<div class="row">
              <span id="projects-failed" class="bad-text">${this.localize.term('esattoDevOps_tictacProjectsFailed')}</span>
              <uui-button
                look="secondary"
                label=${this.localize.term('esattoDevOps_tryAgain')}
                @click=${() => this.#loadProjects()}></uui-button>
            </div>`
          : nothing}
      </div>
    </umb-property-layout>`;
  }

  #renderOptions(overview: TicTacOverview) {
    const changed = optionsAreChanged({ enabled: overview.enabled, projectId: overview.projectId }, { enabled: this._enabled, projectId: this._projectId });
    const canEnable = overview.codeIsSet && this._projectId !== '';
    const needs = overview.codeIsSet ? 'esattoDevOps_tictacEnabledNeedsProject' : 'esattoDevOps_tictacEnabledNeedsCode';

    return html`<uui-box headline=${this.localize.term('esattoDevOps_tictacOptionsHeadline')}>
      ${this.#renderCode(overview)}${this.#renderProject(overview)}
      <umb-property-layout
        label=${this.localize.term('esattoDevOps_tictacEnabledHeading')}
        description=${canEnable ? '' : this.localize.term(needs)}>
        <div slot="editor" class="row">
          <uui-toggle
            id="enabled"
            label=${this.localize.term('esattoDevOps_tictacEnabledLabel')}
            .checked=${this._enabled}
            ?disabled=${this._working || !canEnable}
            @change=${this.#onEnabledChange}></uui-toggle>
        </div>
      </umb-property-layout>
      <div class="actions">
        <uui-button
          id="save-options"
          look="primary"
          label=${this.localize.term('esattoDevOps_tictacSaveOptions')}
          ?disabled=${this._working || !changed}
          @click=${() => this.#saveOptions()}></uui-button>
      </div>
    </uui-box>`;
  }

  #renderRow(row: TicTacActivity) {
    return html`<uui-table-row data-activity-id=${row.id} data-state=${row.state}>
      <uui-table-cell class="card-cell"><span class="card-id">#${row.ticketId}</span> ${row.ticketTitle}</uui-table-cell>
      <uui-table-cell>${row.name}</uui-table-cell>
      <uui-table-cell>${row.projectName}</uui-table-cell>
      <uui-table-cell>
        <span class="chip" style="--h: ${stateHue(row.state)}">${this.localize.term(stateTextKey(row.state))}</span>
        ${row.error ? html`<div class="error-text">${row.error}</div>` : nothing}
      </uui-table-cell>
      <uui-table-cell class="time">${this.#time(row.changedUtc)}</uui-table-cell>
      <uui-table-cell class="row-actions">
        ${canRetry(row)
          ? html`<uui-button
              class="retry"
              look="secondary"
              compact
              label=${this.localize.term('esattoDevOps_tictacRetry')}
              ?disabled=${this._working}
              @click=${() => this.#retry(row)}></uui-button>`
          : nothing}
      </uui-table-cell>
    </uui-table-row>`;
  }

  #renderActivities(overview: TicTacOverview) {
    return html`<uui-box headline=${this.localize.term('esattoDevOps_tictacActivitiesHeadline')}>
      ${overview.activities.length === 0
        ? html`<p id="no-activities" class="muted">${this.localize.term('esattoDevOps_tictacNoActivities')}</p>`
        : html`<div class="table-scroll">
            <uui-table aria-label=${this.localize.term('esattoDevOps_tictacActivitiesHeadline')}>
              <uui-table-head>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_tictacColumnCard')}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_tictacColumnActivity')}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_tictacColumnProject')}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_tictacColumnState')}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_tictacColumnChanged')}</uui-table-head-cell>
                <uui-table-head-cell></uui-table-head-cell>
              </uui-table-head>
              ${repeat(overview.activities, (row) => row.id, (row) => this.#renderRow(row))}
            </uui-table>
          </div>`}
    </uui-box>`;
  }

  override render() {
    if (!this._overview) {
      return this._loadFailed
        ? html`<div class="state">
            <p>${this.localize.term('esattoDevOps_tictacLoadFailed')}</p>
            <uui-button look="primary" label=${this.localize.term('esattoDevOps_tryAgain')} @click=${() => this.#load()}></uui-button>
          </div>`
        : html`<div class="state"><uui-loader aria-label=${this.localize.term('esattoDevOps_tictacLoading')}></uui-loader></div>`;
    }

    return html`<p class="intro">${this.localize.term('esattoDevOps_tictacIntro')}</p>
      ${this.#renderOptions(this._overview)}${this.#renderActivities(this._overview)}`;
  }

  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      height: 100%;
      overflow: auto;
      padding: var(--uui-size-layout-1);
      gap: var(--uui-size-space-5);
      background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--uui-color-selected) 7%, var(--uui-color-background)) 0,
        var(--uui-color-background) 320px
      );
    }

    .intro {
      margin: 0;
      max-width: 70ch;
      color: var(--uui-color-text-alt);
    }

    .state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--uui-size-space-4);
      padding: var(--uui-size-layout-2);
    }

    .stack {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      align-items: flex-start;
    }

    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
    }

    #code {
      width: 420px;
      max-width: 100%;
    }

    #project {
      min-width: 280px;
    }

    .actions {
      display: flex;
      justify-content: flex-end;
      padding-top: var(--uui-size-space-3);
    }

    .muted {
      margin: 0;
      color: var(--uui-color-text-alt);
    }

    .ok {
      color: var(--uui-color-positive-standalone);
      font-weight: 600;
    }

    .bad-text {
      color: var(--uui-color-danger-standalone);
    }

    .result {
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border-radius: var(--uui-border-radius);
      border: 1px solid transparent;
      max-width: 70ch;
      overflow-wrap: anywhere;
    }

    .result.ok {
      font-weight: 400;
      color: var(--uui-color-text);
      background: color-mix(in srgb, var(--uui-color-positive) 14%, var(--uui-color-surface));
      border-color: color-mix(in srgb, var(--uui-color-positive) 40%, transparent);
    }

    .result.bad {
      color: var(--uui-color-text);
      background: color-mix(in srgb, var(--uui-color-danger) 14%, var(--uui-color-surface));
      border-color: color-mix(in srgb, var(--uui-color-danger) 40%, transparent);
    }

    .table-scroll {
      overflow-x: auto;
    }

    uui-table-cell {
      vertical-align: top;
      overflow-wrap: anywhere;
    }

    .card-id {
      color: var(--uui-color-text-alt);
      font-variant-numeric: tabular-nums;
    }

    .time {
      white-space: nowrap;
    }

    /* the state chip: the same recipe as a card's status label */
    .chip {
      display: inline-block;
      padding: 1px var(--uui-size-space-3);
      border-radius: 999px;
      font-size: var(--uui-type-small-size);
      font-weight: 600;
      border: 1px solid hsl(var(--h) 80% 50% / 35%);
      background: hsl(var(--h) 80% 50% / 14%);
      color: color-mix(in srgb, hsl(var(--h) 80% 48%) 45%, var(--uui-color-text));
    }

    .error-text {
      margin-top: var(--uui-size-space-2);
      color: var(--uui-color-danger-standalone);
      font-size: var(--uui-type-small-size);
    }

    .row-actions {
      white-space: nowrap;
      text-align: right;
    }
  `;
}

export default EsattoDevOpsTicTacViewElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-tictac-view': EsattoDevOpsTicTacViewElement;
  }
}
