// DevOps section → "Agent" view (Esatto only). Registered as a sectionView in public/umbraco-package.json.
//
// Two boxes: the status of the loop (can the site reach GitHub, is Test stuck, a button to rebuild Test) and the settings (the repository, the
// GitHub App, the workflows, the sites, the limits). The private key only ever travels from here to the server: the server answers whether
// one is saved, never the key, so the box is empty after a save and whenever the tab is opened (an empty box on save keeps the saved key).
// The form is a draft (`_form`) over what the server last said (`_saved`); it is replaced by the server's answer after a save, and never by
// anything else, so nothing that is being typed is overwritten behind the person's back. The status reloads on its own; the form does not.

import { css, customElement, html, nothing, state } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { AutoRefresh } from './auto-refresh.js';
import type { AgentStatus } from './agent.js';
import { REVIEW_MODES, canSave, formFrom, isDirty, keyIsUnreadable, problemsOf, requestFrom, reviewModeTextKey } from './agent-settings.js';
import type { AgentForm, AgentFormField, AgentSettings } from './agent-settings.js';
import { getAgentSettings, getAgentStatus, rebuildTest, saveAgentSettings } from './api.js';
import { accentFor } from './board-style.js';
import { describeError, notify } from './notify.js';
import { panelHeader, sectionStyles } from './section-style.js';

@customElement('esatto-devops-agent-view')
export class EsattoDevOpsAgentViewElement extends UmbLitElement {
  /** What the server last said about the settings. */
  @state() private _saved?: AgentSettings;
  @state() private _loadFailed = false;
  /** What the form holds. */
  @state() private _form?: AgentForm;
  @state() private _working = false;
  /** Why the last save was refused. Gone when the form is edited. */
  @state() private _error?: string;

  @state() private _status?: AgentStatus;
  @state() private _statusFailed = false;
  @state() private _rebuilding = false;

  /** Every few seconds while this tab is the one being looked at. The status only: the form is never refreshed under the person's hands. */
  #autoRefresh = new AutoRefresh(
    () => this.#loadStatus(),
    () => document.visibilityState === 'visible',
  );

  override connectedCallback() {
    super.connectedCallback();
    this.#autoRefresh.start();
    void this.#load();
    void this.#loadStatus();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.#autoRefresh.stop();
  }

  // --- Loading and acting ---------------------------------------------------------------------------------------------------------

  async #load() {
    this._loadFailed = false;
    try {
      this.#take(await getAgentSettings());
    } catch {
      this._loadFailed = true;
    }
  }

  async #loadStatus() {
    try {
      this._status = await getAgentStatus();
      this._statusFailed = false;
    } catch {
      this._statusFailed = true;
    }
  }

  /** The server's answer is the truth: the form starts again from it (and the key box is empty). */
  #take(settings: AgentSettings) {
    this._saved = settings;
    this._form = formFrom(settings);
    this._error = undefined;
  }

  async #save() {
    const saved = this._saved;
    const form = this._form;
    if (!saved || !form || this._working || !canSave(form, saved)) return;

    this._working = true;
    this._error = undefined;
    try {
      this.#take(await saveAgentSettings(requestFrom(form)));
      void notify(this, 'positive', this.localize.term('esattoDevOps_agentSettingsSaved'));
      void this.#loadStatus(); // saving is what sets the loop up: say so at once
    } catch (error) {
      this._error = describeError(this.localize.term('esattoDevOps_agentSettingsSaveFailed'), error);
    } finally {
      this._working = false;
    }
  }

  async #rebuild() {
    if (this._rebuilding) return;

    this._rebuilding = true;
    try {
      await rebuildTest();
      void notify(this, 'positive', this.localize.term('esattoDevOps_agentStatusRebuildAsked'));
    } catch (error) {
      void notify(this, 'danger', describeError(this.localize.term('esattoDevOps_agentStatusRebuildFailed'), error));
    } finally {
      this._rebuilding = false;
    }
  }

  // --- Editing --------------------------------------------------------------------------------------------------------------------

  #set(key: AgentFormField, value: string) {
    if (!this._form) return;
    this._form = { ...this._form, [key]: value };
    this._error = undefined;
  }

  #onKey(event: KeyboardEvent) {
    // Enter in a one-line box saves, as in a form (not in the select, where Enter opens the list, nor in a text area)
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'UUI-INPUT') void this.#save();
  }

  // --- Rendering ------------------------------------------------------------------------------------------------------------------

  /** A field is called wrong only once it has been touched: a form that has just been opened does not shout. */
  #isWrong(field: AgentFormField, saved: AgentSettings, form: AgentForm): boolean {
    const touched = field === 'privateKey' ? form.privateKey.trim() !== '' : form[field].trim() !== formFrom(saved)[field].trim();
    // a form that has never been saved has nothing to be "touched" against, but a key that is missing is still missing when the rest is filled in
    const needed = field === 'privateKey' && !saved.hasKey && isDirty(form, saved);
    return (touched || needed) && problemsOf(form, saved).includes(field);
  }

  #field(field: AgentFormField, control: TemplateResult, saved: AgentSettings, form: AgentForm, wide = false) {
    const t = (key: string) => this.localize.term(`esattoDevOps_${key}`);
    const wrong = this.#isWrong(field, saved, form);
    return html`<div class=${wide ? 'field wide' : 'field'}>
      <label class="field-label" for=${`agent-${field}`}>${t(`agentSettingsLabel_${field}`)}</label>
      ${control}
      ${wrong
        ? html`<span id=${`problem-${field}`} class="field-problem" role="alert">${t(`agentSettingsProblem_${field}`)}</span>`
        : field === 'reviewMode'
          ? html`<span class="field-hint">${this.localize.term(`${reviewModeTextKey(form.reviewMode)}Hint`)}</span>`
          : html`<span class="field-hint">${t(`agentSettingsHint_${field}`)}</span>`}
    </div>`;
  }

  #input(field: AgentFormField, form: AgentForm, options: { placeholder?: string; type?: string } = {}) {
    return html`<uui-input
      id=${`agent-${field}`}
      type=${options.type ?? 'text'}
      autocomplete="off"
      spellcheck="false"
      label=${this.localize.term(`esattoDevOps_agentSettingsLabel_${field}`)}
      placeholder=${options.placeholder ?? nothing}
      .value=${form[field]}
      ?disabled=${this._working}
      @input=${(event: Event) => this.#set(field, (event.target as HTMLInputElement).value)}></uui-input>`;
  }

  #textarea(field: AgentFormField, form: AgentForm, options: { placeholder?: string; rows?: number } = {}) {
    return html`<uui-textarea
      id=${`agent-${field}`}
      autocomplete="off"
      spellcheck="false"
      label=${this.localize.term(`esattoDevOps_agentSettingsLabel_${field}`)}
      placeholder=${options.placeholder ?? nothing}
      rows=${options.rows ?? 4}
      .value=${form[field]}
      ?disabled=${this._working}
      @input=${(event: Event) => this.#set(field, (event.target as HTMLTextAreaElement).value)}></uui-textarea>`;
  }

  #renderStatus() {
    const t = (key: string, ...args: unknown[]) => this.localize.term(`esattoDevOps_${key}`, ...args);
    const status = this._status;

    if (!status) {
      return html`<section class="panel" style="--accent: ${accentFor(0)}">
        ${panelHeader(t('agentStatusHeadline'))}
        ${this._statusFailed
          ? html`<div class="row"><span id="status-failed" class="muted">${t('agentStatusLoadFailed')}</span>
              <uui-button look="secondary" label=${t('tryAgain')} @click=${() => this.#loadStatus()}></uui-button></div>`
          : html`<uui-loader-bar></uui-loader-bar>`}
      </section>`;
    }

    const ready = status.configured && status.problem === null;
    return html`<section class="panel" style="--accent: ${accentFor(0)}">
      ${panelHeader(t('agentStatusHeadline'))}
      <div class="status-line">
        ${ready
          ? html`<span id="agent-status" class="pill ok">${t('agentStatusReady')}</span>`
          : html`<span id="agent-status" class="pill off">${t(status.configured ? 'agentStatusNeedsAttention' : 'agentStatusNotSetUp')}</span>`}
      </div>
      ${status.configured && status.problem ? html`<div id="agent-problem" class="warning" role="alert">${t('agentStatusProblem', status.problem)}</div>` : nothing}
      ${!status.configured && status.problem
        ? html`<div id="agent-key-problem" class="warning" role="alert">${t('agentStatusKeyProblem', status.problem)}</div>`
        : nothing}
      ${!status.configured && !status.problem ? html`<p class="muted">${t('agentStatusNotSetUpHint')}</p>` : nothing}
      ${status.configured
        ? html`<p id="last-read" class="muted">${status.lastReadUtc ? t('agentStatusLastRead', new Date(status.lastReadUtc).toLocaleString()) : t('agentStatusNeverRead')}</p>`
        : nothing}
      ${status.testProblem ? html`<div id="test-problem" class="warning" role="alert">${t('agentStatusTestStuck', status.testProblem)}</div>` : nothing}
      ${status.configured
        ? html`<div class="row actions">
            <uui-button
              id="rebuild-test"
              look="secondary"
              label=${t('agentStatusRebuild')}
              state=${this._rebuilding ? 'waiting' : nothing}
              ?disabled=${this._rebuilding}
              @click=${() => this.#rebuild()}></uui-button>
          </div>`
        : nothing}
    </section>`;
  }

  #renderSettings(saved: AgentSettings, form: AgentForm) {
    const t = (key: string, ...args: unknown[]) => this.localize.term(`esattoDevOps_${key}`, ...args);
    const dirty = isDirty(form, saved);
    const incomplete = dirty && !canSave(form, saved);

    return html`<section class="panel" style="--accent: ${accentFor(2)}">
      ${panelHeader(t('agentSettingsHeadline'))}
      ${keyIsUnreadable(saved) ? html`<div id="key-unreadable" class="warning" role="alert">${t('agentSettingsKeyUnreadable')}</div>` : nothing}

      <div @keydown=${(event: KeyboardEvent) => this.#onKey(event)}>
        <h4 class="group">${t('agentSettingsGroupGitHub')}</h4>
        <div class="fields">
          ${this.#field('repository', this.#input('repository', form, { placeholder: 'esatto-ab/lindahls' }), saved, form, true)}
          ${this.#field('appId', this.#input('appId', form), saved, form)}
          ${this.#field('installationId', this.#input('installationId', form), saved, form)}
          ${this.#field('privateKey', this.#textarea('privateKey', form, { placeholder: saved.hasKey ? t('agentSettingsKeySaved') : t('agentSettingsKeyNone'), rows: 5 }), saved, form, true)}
        </div>

        <h4 class="group">${t('agentSettingsGroupSites')}</h4>
        <div class="fields">
          ${this.#field('writerWorkflow', this.#input('writerWorkflow', form), saved, form)}
          ${this.#field('testRebuildWorkflow', this.#input('testRebuildWorkflow', form), saved, form)}
          ${this.#field('testUrl', this.#input('testUrl', form, { placeholder: 'https://' }), saved, form)}
          ${this.#field('siteUrl', this.#input('siteUrl', form, { placeholder: 'https://' }), saved, form)}
        </div>

        <h4 class="group">${t('agentSettingsGroupBehaviour')}</h4>
        <div class="fields">
          ${this.#field(
            'reviewMode',
            html`<uui-select
              id="agent-reviewMode"
              label=${t('agentSettingsLabel_reviewMode')}
              .options=${REVIEW_MODES.map((mode) => ({ name: this.localize.term(reviewModeTextKey(mode)), value: mode, selected: mode === form.reviewMode }))}
              ?disabled=${this._working}
              @change=${(event: Event) => this.#set('reviewMode', (event.target as HTMLSelectElement).value)}></uui-select>`,
            saved,
            form,
            true,
          )}
          ${this.#field('maxParallel', this.#input('maxParallel', form, { type: 'number' }), saved, form)}
          ${this.#field('maxMinutes', this.#input('maxMinutes', form, { type: 'number' }), saved, form)}
          ${this.#field('maxUsd', this.#input('maxUsd', form), saved, form)}
          ${this.#field('rebuildBatchSeconds', this.#input('rebuildBatchSeconds', form, { type: 'number' }), saved, form)}
          ${this.#field('smokePages', this.#textarea('smokePages', form, { rows: 4 }), saved, form, true)}
        </div>
      </div>

      ${this._error ? html`<div id="agent-error" class="row-error" role="alert">${this._error}</div>` : nothing}
      ${incomplete ? html`<p id="agent-incomplete" class="muted hint">${t('agentSettingsIncomplete')}</p>` : nothing}

      <div class="row actions">
        <uui-button
          id="save-agent"
          look="primary"
          label=${t('agentSettingsSave')}
          state=${this._working ? 'waiting' : nothing}
          ?disabled=${this._working || !dirty || !canSave(form, saved)}
          @click=${() => this.#save()}></uui-button>
      </div>
    </section>`;
  }

  override render() {
    const t = (key: string) => this.localize.term(`esattoDevOps_${key}`);
    const hero = html`<div class="hero" style="--accent: ${accentFor(0)}">
      <span class="hero-icon" aria-hidden="true"><uui-icon name="icon-wand"></uui-icon></span>
      <div class="hero-text">
        <h2 class="hero-title">${t('agentSettingsTab')}</h2>
        <p class="hero-intro">${t('agentSettingsIntro')}</p>
      </div>
    </div>`;

    if (!this._saved || !this._form) {
      return html`${hero}${this.#renderStatus()}${this._loadFailed
        ? html`<div class="state">
            <p>${t('agentSettingsLoadFailed')}</p>
            <uui-button look="primary" label=${t('tryAgain')} @click=${() => this.#load()}></uui-button>
          </div>`
        : html`<div class="state"><uui-loader aria-label=${t('loading')}></uui-loader></div>`}`;
    }

    return html`${hero}${this.#renderStatus()}${this.#renderSettings(this._saved, this._form)}`;
  }

  static override styles = [
    sectionStyles,
    css`
      .status-line {
        margin-bottom: var(--uui-size-space-4);
      }

      .warning {
        margin-bottom: var(--uui-size-space-4);
      }

      /* the card is the container: two boxes side by side, one under the other when it is too narrow for two */
      .panel {
        container-type: inline-size;
      }

      .group {
        margin: var(--uui-size-space-5) 0 var(--uui-size-space-3);
        font-size: var(--uui-type-small-size);
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--uui-color-text-alt);
      }

      .group:first-of-type {
        margin-top: 0;
      }

      .fields {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--uui-size-space-4);
      }

      @container (max-width: 520px) {
        .fields {
          grid-template-columns: minmax(0, 1fr);
        }
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-1);
        min-width: 0;
      }

      .field.wide {
        grid-column: 1 / -1;
      }

      .field-label {
        font-size: var(--uui-type-small-size);
        font-weight: 600;
      }

      .field-hint,
      .field-problem {
        font-size: 12px;
        overflow-wrap: anywhere;
      }

      .field-hint {
        color: var(--uui-color-text-alt);
      }

      .field-problem {
        color: var(--uui-color-danger-standalone);
      }

      uui-input,
      uui-select,
      uui-textarea {
        width: 100%;
      }

      .hint {
        margin: var(--uui-size-space-4) 0 0;
        font-size: var(--uui-type-small-size);
      }

      .row-error {
        margin-top: var(--uui-size-space-4);
        color: var(--uui-color-danger-standalone);
        font-size: var(--uui-type-small-size);
        overflow-wrap: anywhere;
      }

      .actions {
        margin-top: var(--uui-size-space-5);
      }

      .state {
        text-align: center;
      }
    `,
  ];
}

export default EsattoDevOpsAgentViewElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-agent-view': EsattoDevOpsAgentViewElement;
  }
}
