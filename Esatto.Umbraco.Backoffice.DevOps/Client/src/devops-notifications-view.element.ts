// DevOps section → "Notifications" view. Registered as a sectionView in public/umbraco-package.json.
//
// Which card events send an email, and to whom: one row per event with a switch, the addresses and its own Save button. Below that, a
// button that sends one test email at once, and the log of the latest emails (with a Retry for a failed one).
//
// Two kinds of state are kept apart on purpose. `_overview` is what the server last said (the rows, the log, whether email is set up).
// `_drafts` is what the user has typed in a row and not saved. A refresh, every 15 seconds while the tab is visible, replaces the
// overview and leaves a row with a real change in it as it is, so it never overwrites what is being typed (reconcileDrafts in
// notifications.ts says exactly when a draft follows the server instead). Refreshes are quiet: a failed one says nothing, the next
// one tries again.

import { css, customElement, html, nothing, repeat, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { getNotifications, retryNotificationMail, saveNotificationEvent, sendTestMail } from './api.js';
import type { NotificationEvent, NotificationMail, NotificationsOverview } from './api.js';
import { AutoRefresh } from './auto-refresh.js';
import { describeError, notify } from './notify.js';
import {
  MAX_RECIPIENTS,
  canRetryMail,
  eventHintKey,
  eventTextKey,
  formatRecipients,
  isEventDirty,
  isKnownEvent,
  parseRecipients,
  reconcileDrafts,
  stateTagColor,
  stateTextKey,
} from './notifications.js';
import type { EventDraft, EventDrafts } from './notifications.js';

@customElement('esatto-devops-notifications-view')
export class EsattoDevOpsNotificationsViewElement extends UmbLitElement {
  /** What the server last said. */
  @state() private _overview?: NotificationsOverview;
  @state() private _loadFailed = false;

  /** The rows being edited, by event key; a row with no entry shows what the server says. */
  @state() private _drafts: EventDrafts = {};
  /** Why a row's last save was refused, by event key. Gone when the row is edited again or saved. */
  @state() private _rowErrors: Record<string, string> = {};
  @state() private _saving: ReadonlySet<string> = new Set();

  @state() private _testAddress = '';
  @state() private _testSending = false;
  @state() private _testResult?: { ok: boolean; text: string };

  @state() private _retrying: ReadonlySet<number> = new Set();

  #loadSequence = 0;

  /** Every 15 seconds, while this tab is the one being looked at. */
  #autoRefresh = new AutoRefresh(
    () => this.#load(true),
    () => document.visibilityState === 'visible',
  );

  override connectedCallback() {
    super.connectedCallback();
    document.addEventListener('visibilitychange', this.#onVisibility);
    window.addEventListener('focus', this.#onFocus);
    this.#autoRefresh.start();
    void this.#load();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('visibilitychange', this.#onVisibility);
    window.removeEventListener('focus', this.#onFocus);
    this.#autoRefresh.stop();
  }

  // --- Loading --------------------------------------------------------------------------------------------------------------------

  /** Fetches the overview. `quiet` keeps a failure from showing a notification (reloads the user did not ask for). */
  async #load(quiet = false): Promise<void> {
    const sequence = ++this.#loadSequence;
    try {
      const overview = await getNotifications();
      if (sequence !== this.#loadSequence) return; // a newer load, or an answer to an action, got there first
      this.#take(overview);
      this._loadFailed = false;
    } catch {
      if (sequence !== this.#loadSequence) return;
      if (!this._overview) this._loadFailed = true; // nothing to show: say so on the page
      else if (!quiet) void notify(this, 'danger', this.localize.term('esattoDevOps_notificationsLoadFailed'));
    }
  }

  /** Shows an overview the server sent (from a load or from an action). The rows being edited are reconciled with it, not replaced. */
  #take(overview: NotificationsOverview) {
    this.#loadSequence++; // anything still on its way is older than this
    if (this._overview) this._drafts = reconcileDrafts(this._overview.events, overview.events, this._drafts);
    this._overview = overview;
  }

  #onVisibility = () => {
    if (document.visibilityState === 'visible') void this.#load(true);
  };

  #onFocus = () => void this.#load(true);

  #tryLoadAgain() {
    this._loadFailed = false;
    void this.#load();
  }

  // --- Editing a row --------------------------------------------------------------------------------------------------------------

  /** The draft of a row as the screen shows it: what was typed, or what the server holds when nothing was. */
  #shown(event: NotificationEvent): EventDraft {
    return this._drafts[event.key] ?? { enabled: event.enabled, text: formatRecipients(event.recipients) };
  }

  #edit(event: NotificationEvent, change: Partial<EventDraft>) {
    this._drafts = { ...this._drafts, [event.key]: { ...this.#shown(event), ...change } };
    this.#setRowError(event.key, undefined);
  }

  #setRowError(key: string, message: string | undefined) {
    if (message === undefined && !(key in this._rowErrors)) return;
    const errors = { ...this._rowErrors };
    if (message === undefined) delete errors[key];
    else errors[key] = message;
    this._rowErrors = errors;
  }

  #setSaving(key: string, saving: boolean) {
    const keys = new Set(this._saving);
    if (saving) keys.add(key);
    else keys.delete(key);
    this._saving = keys;
  }

  /** Saves one row. On success the answer is the new truth and the row's draft goes; on a refusal the draft stays, with the server's reason under the row. */
  async #save(event: NotificationEvent) {
    const draft = this._drafts[event.key];
    if (!draft || this._saving.has(event.key) || !isEventDirty(event, draft)) return;

    this.#setSaving(event.key, true);
    this.#setRowError(event.key, undefined);
    try {
      this.#take(await saveNotificationEvent(event.key, draft.enabled, parseRecipients(draft.text)));

      // Typed on while it was being sent? Then what is on the screen is newer than what was saved: keep it.
      const now = this._drafts[event.key];
      if (now && now.enabled === draft.enabled && now.text === draft.text) {
        const drafts = { ...this._drafts };
        delete drafts[event.key];
        this._drafts = drafts;
      }
      void notify(this, 'positive', this.localize.term('esattoDevOps_notificationSaved'));
    } catch (error) {
      this.#setRowError(event.key, describeError(this.localize.term('esattoDevOps_notificationSaveFailed'), error));
    } finally {
      this.#setSaving(event.key, false);
    }
  }

  // --- Test email and retry -------------------------------------------------------------------------------------------------------

  async #sendTest() {
    const address = this._testAddress.trim();
    if (address === '' || this._testSending) return;

    this._testSending = true;
    this._testResult = undefined;
    try {
      const result = await sendTestMail(address);
      this._testResult = result.sent
        ? { ok: true, text: this.localize.term('esattoDevOps_notificationTestSent', address) }
        : { ok: false, text: result.error || this.localize.term('esattoDevOps_notificationTestFailed') };
    } catch (error) {
      this._testResult = { ok: false, text: describeError(this.localize.term('esattoDevOps_notificationTestFailed'), error) };
    } finally {
      this._testSending = false;
    }
  }

  async #retry(mail: NotificationMail) {
    if (this._retrying.has(mail.id)) return;

    this._retrying = new Set(this._retrying).add(mail.id);
    try {
      this.#take(await retryNotificationMail(mail.id));
    } catch (error) {
      void notify(this, 'danger', describeError(this.localize.term('esattoDevOps_notificationRetryFailed'), error));
      await this.#load(true); // what was tried may have changed under us
    } finally {
      const keys = new Set(this._retrying);
      keys.delete(mail.id);
      this._retrying = keys;
    }
  }

  // --- Rendering ------------------------------------------------------------------------------------------------------------------

  #eventName(key: string): string {
    return isKnownEvent(key) ? this.localize.term(eventTextKey(key)) : key;
  }

  #renderBanner(overview: NotificationsOverview) {
    if (!overview.emailConfigured) {
      return html`<div id="email-not-set" class="warning" role="alert">${this.localize.term('esattoDevOps_notificationEmailNotSet')}</div>`;
    }
    return overview.fromAddress
      ? html`<p id="email-from" class="muted">${this.localize.term('esattoDevOps_notificationEmailFrom', overview.fromAddress)}</p>`
      : nothing;
  }

  #renderEvent(event: NotificationEvent) {
    const shown = this.#shown(event);
    const dirty = isEventDirty(event, shown);
    const saving = this._saving.has(event.key);
    const name = this.#eventName(event.key);
    const error = this._rowErrors[event.key];

    return html`<div class="event" data-event-key=${event.key}>
      <uui-toggle class="enabled" label=${name} .checked=${shown.enabled} @change=${(e: Event) => this.#edit(event, { enabled: (e.target as HTMLInputElement).checked })}>
        <span class="event-text">
          <span class="event-name">${name}</span>
          ${isKnownEvent(event.key) ? html`<span class="event-hint">${this.localize.term(eventHintKey(event.key))}</span>` : nothing}
        </span>
      </uui-toggle>
      <uui-textarea
        class="recipients"
        rows="3"
        label=${this.localize.term('esattoDevOps_notificationRecipientsLabel', name)}
        placeholder=${this.localize.term('esattoDevOps_notificationRecipientsPlaceholder')}
        .value=${shown.text}
        @input=${(e: Event) => this.#edit(event, { text: (e.target as HTMLTextAreaElement).value })}></uui-textarea>
      <uui-button
        class="save"
        look="primary"
        label=${this.localize.term('esattoDevOps_notificationSave')}
        state=${saving ? 'waiting' : nothing}
        ?disabled=${!dirty || saving}
        @click=${() => this.#save(event)}></uui-button>
      ${error ? html`<div class="row-error" role="alert">${error}</div>` : nothing}
    </div>`;
  }

  #renderEvents(overview: NotificationsOverview) {
    return html`<uui-box headline=${this.localize.term('esattoDevOps_notificationEventsHeadline')}>
      ${repeat(overview.events, (event) => event.key, (event) => this.#renderEvent(event))}
    </uui-box>`;
  }

  #renderTest() {
    return html`<uui-box headline=${this.localize.term('esattoDevOps_notificationTestHeadline')}>
      <p class="muted">${this.localize.term('esattoDevOps_notificationTestDescription')}</p>
      <div class="row test-row">
        <uui-input
          id="test-address"
          type="email"
          autocomplete="off"
          label=${this.localize.term('esattoDevOps_notificationTestAddressLabel')}
          placeholder=${this.localize.term('esattoDevOps_notificationTestAddressPlaceholder')}
          .value=${this._testAddress}
          @input=${(e: Event) => {
            this._testAddress = (e.target as HTMLInputElement).value;
            this._testResult = undefined; // it was about the address that was there
          }}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === 'Enter') void this.#sendTest();
          }}></uui-input>
        <uui-button
          id="send-test"
          look="primary"
          label=${this.localize.term('esattoDevOps_notificationTestSend')}
          state=${this._testSending ? 'waiting' : nothing}
          ?disabled=${this._testSending || this._testAddress.trim() === ''}
          @click=${() => this.#sendTest()}></uui-button>
        ${this._testResult
          ? html`<span id="test-result" class=${this._testResult.ok ? 'result ok' : 'result bad'} role="status">${this._testResult.text}</span>`
          : nothing}
      </div>
    </uui-box>`;
  }

  #renderMail(mail: NotificationMail) {
    const color = stateTagColor(mail.state);

    return html`<uui-table-row data-mail-id=${mail.id} data-state=${mail.state}>
      <uui-table-cell class="time">${new Date(mail.createdUtc).toLocaleString()}</uui-table-cell>
      <uui-table-cell>${this.#eventName(mail.eventKey)}</uui-table-cell>
      <uui-table-cell class="card-cell"><span class="card-id">#${mail.ticketId}</span> ${mail.ticketTitle}</uui-table-cell>
      <uui-table-cell class="to">${mail.recipient}</uui-table-cell>
      <uui-table-cell>
        <uui-tag color=${color} look=${color === 'default' ? 'secondary' : 'primary'} size="s" title=${mail.error ?? nothing}>
          ${this.localize.term(stateTextKey(mail.state))}
        </uui-tag>
        ${mail.state === 'Failed' && mail.error ? html`<div class="error-text">${mail.error}</div>` : nothing}
      </uui-table-cell>
      <uui-table-cell class="row-actions">
        ${canRetryMail(mail)
          ? html`<uui-button
              class="retry"
              look="secondary"
              compact
              label=${this.localize.term('esattoDevOps_notificationRetry')}
              ?disabled=${this._retrying.has(mail.id)}
              @click=${() => this.#retry(mail)}></uui-button>`
          : nothing}
      </uui-table-cell>
    </uui-table-row>`;
  }

  #renderMails(overview: NotificationsOverview) {
    return html`<uui-box headline=${this.localize.term('esattoDevOps_notificationMailsHeadline')}>
      ${overview.mails.length === 0
        ? html`<p id="no-mails" class="muted">${this.localize.term('esattoDevOps_notificationNoMails')}</p>`
        : html`<div class="table-scroll">
            <uui-table aria-label=${this.localize.term('esattoDevOps_notificationMailsHeadline')}>
              <uui-table-head>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_notificationColumnWhen')}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_notificationColumnEvent')}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_notificationColumnCard')}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_notificationColumnTo')}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term('esattoDevOps_notificationColumnState')}</uui-table-head-cell>
                <uui-table-head-cell></uui-table-head-cell>
              </uui-table-head>
              ${repeat(overview.mails, (mail) => mail.id, (mail) => this.#renderMail(mail))}
            </uui-table>
          </div>`}
    </uui-box>`;
  }

  override render() {
    if (!this._overview) {
      return this._loadFailed
        ? html`<div class="state">
            <p>${this.localize.term('esattoDevOps_notificationsLoadFailed')}</p>
            <uui-button look="primary" label=${this.localize.term('esattoDevOps_tryAgain')} @click=${() => this.#tryLoadAgain()}></uui-button>
          </div>`
        : html`<div class="state"><uui-loader aria-label=${this.localize.term('esattoDevOps_notificationsLoading')}></uui-loader></div>`;
    }

    return html`<p class="intro">${this.localize.term('esattoDevOps_notificationsIntro', MAX_RECIPIENTS)}</p>
      ${this.#renderBanner(this._overview)}${this.#renderEvents(this._overview)}${this.#renderTest()}${this.#renderMails(this._overview)}`;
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

    .muted {
      margin: 0;
      color: var(--uui-color-text-alt);
    }

    uui-box .muted {
      margin-bottom: var(--uui-size-space-3);
    }

    .warning {
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border-radius: var(--uui-border-radius);
      border: 1px solid color-mix(in srgb, var(--uui-color-warning) 55%, transparent);
      background: color-mix(in srgb, var(--uui-color-warning) 16%, var(--uui-color-surface));
      color: var(--uui-color-text);
      max-width: 90ch;
    }

    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
    }

    /* one event: the switch with its name and hint, the addresses, Save; a refusal goes under the addresses */
    .event {
      display: grid;
      grid-template-columns: minmax(220px, 1fr) minmax(260px, 1.6fr) auto;
      gap: var(--uui-size-space-2) var(--uui-size-space-4);
      align-items: start;
      padding: var(--uui-size-space-4) 0;
      border-top: 1px solid var(--uui-color-border);
    }

    .event:first-child {
      border-top: none;
      padding-top: 0;
    }

    .event:last-child {
      padding-bottom: 0;
    }

    .event-text {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .event-name {
      font-weight: 600;
    }

    .event-hint {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }

    .recipients {
      width: 100%;
    }

    .row-error {
      grid-column: 2 / -1;
      color: var(--uui-color-danger-standalone);
      font-size: var(--uui-type-small-size);
      overflow-wrap: anywhere;
    }

    @media (max-width: 900px) {
      .event {
        grid-template-columns: minmax(0, 1fr);
        justify-items: start;
      }

      .recipients {
        justify-self: stretch;
      }

      .row-error {
        grid-column: 1;
      }
    }

    #test-address {
      width: 340px;
      max-width: 100%;
    }

    .result {
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border-radius: var(--uui-border-radius);
      border: 1px solid transparent;
      overflow-wrap: anywhere;
      color: var(--uui-color-text);
    }

    .result.ok {
      background: color-mix(in srgb, var(--uui-color-positive) 14%, var(--uui-color-surface));
      border-color: color-mix(in srgb, var(--uui-color-positive) 40%, transparent);
    }

    .result.bad {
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

    .time,
    .to {
      white-space: nowrap;
      overflow-wrap: normal; /* an address is never broken in the middle; a long one scrolls with the table */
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

export default EsattoDevOpsNotificationsViewElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-notifications-view': EsattoDevOpsNotificationsViewElement;
  }
}
