// DevOps section → "Notifications" view. Registered as a sectionView in public/umbraco-package.json.
//
// Which card events send an email, and to whom: one row per event with a switch, the addresses (one tag each, typed into a box after the
// tags, as the tags of a card are) and its own Save button. Below that, two columns: on the left the mail server the emails are sent
// through (its own element, <esatto-devops-mail-settings>) and a button that sends one test email at once; on the right the log of the
// latest emails (with a Retry for a failed one). The columns stack, left first, when the tab is narrow.
//
// Two kinds of state are kept apart on purpose. `_overview` is what the server last said (the rows, the log, whether email is set up).
// `_drafts` is what the user has changed in a row and not saved; `_typed` is what is in a row's entry box and is not yet a tag. A refresh, every 15 seconds while the tab is visible, replaces the
// overview and leaves a row with a real change in it as it is, so it never overwrites what is being typed (reconcileDrafts in
// notifications.ts says exactly when a draft follows the server instead). Refreshes are quiet: a failed one says nothing, the next
// one tries again.

import { css, customElement, html, nothing, repeat, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { getNotifications, retryNotificationMail, saveNotificationEvent, sendTestMail } from './api.js';
import type { NotificationEvent, NotificationMail, NotificationsOverview } from './api.js';
import { AutoRefresh } from './auto-refresh.js';
import { accentFor } from './board-style.js';
import './devops-mail-settings.element.js'; // registers <esatto-devops-mail-settings>; it fires `mail-settings-change`
import { describeError, notify } from './notify.js';
import {
  MAX_RECIPIENTS,
  addRecipients,
  canRetryMail,
  eventHintKey,
  eventTextKey,
  formatRecipients,
  isEventDirty,
  isKnownEvent,
  looksLikeAddress,
  mailStateHue,
  parseRecipients,
  reconcileDrafts,
  removeRecipient,
  stateTextKey,
} from './notifications.js';
import type { EventDraft, EventDrafts } from './notifications.js';
import { hueAccent, panelHeader, sectionStyles } from './section-style.js';

@customElement('esatto-devops-notifications-view')
export class EsattoDevOpsNotificationsViewElement extends UmbLitElement {
  /** What the server last said. */
  @state() private _overview?: NotificationsOverview;
  @state() private _loadFailed = false;

  /** The rows being edited, by event key; a row with no entry shows what the server says. */
  @state() private _drafts: EventDrafts = {};
  /** What is in a row's entry box and is not yet a tag, by event key. It becomes a tag on Enter, a separator, leaving the box or Save. */
  @state() private _typed: Record<string, string> = {};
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

  /** The row as it would be saved now: what is shown, with what is in the entry box added as tags. */
  #withTyped(event: NotificationEvent): EventDraft {
    const shown = this.#shown(event);
    const typed = this._typed[event.key] ?? '';
    return typed === '' ? shown : { ...shown, text: addRecipients(shown.text, typed) };
  }

  #setTyped(key: string, value: string) {
    if ((this._typed[key] ?? '') === value) return;
    const typed = { ...this._typed };
    if (value === '') delete typed[key];
    else typed[key] = value;
    this._typed = typed;
  }

  /** What is in the entry box becomes tags (nothing happens when it is empty). */
  #commitTyped(event: NotificationEvent) {
    const typed = this._typed[event.key] ?? '';
    if (typed === '') return;
    const merged = this.#withTyped(event);
    if (merged.text !== this.#shown(event).text) this.#edit(event, { text: merged.text });
    this.#setTyped(event.key, '');
  }

  #removeRecipient(event: NotificationEvent, address: string) {
    this.#edit(event, { text: removeRecipient(this.#shown(event).text, address) });
  }

  #onRecipientInput(event: NotificationEvent, e: Event) {
    const box = e.target as HTMLInputElement;
    // a comma, semicolon or space ends an address, and a pasted list holds several: they become tags at once and the box is emptied.
    // The box is emptied by hand too: when it was empty already (a paste), the bound value does not change and the browser would keep the text.
    if (/[\s,;]/.test(box.value)) {
      const text = addRecipients(this.#shown(event).text, box.value);
      if (text !== this.#shown(event).text) this.#edit(event, { text });
      box.value = '';
      this.#setTyped(event.key, '');
    } else {
      this.#setTyped(event.key, box.value);
    }
  }

  /**
   * A list pasted into the box (a column of addresses from a mail or a sheet) becomes one tag each. A single-line box would flatten the
   * line breaks of the pasted text, which would join two addresses into one, so the pasted text is read before the box sees it.
   */
  #onRecipientPaste(event: NotificationEvent, e: ClipboardEvent) {
    const pasted = e.clipboardData?.getData('text') ?? '';
    if (!/[\s,;]/.test(pasted.trim())) return; // one address: the box takes it as typed
    e.preventDefault();
    const box = e.target as HTMLInputElement;
    const text = addRecipients(addRecipients(this.#shown(event).text, box.value), pasted);
    if (text !== this.#shown(event).text) this.#edit(event, { text });
    box.value = '';
    this.#setTyped(event.key, '');
  }

  #onRecipientKey(event: NotificationEvent, e: KeyboardEvent) {
    const box = e.target as HTMLInputElement;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.#commitTyped(event);
    } else if (e.key === 'Backspace' && box.value === '') {
      const list = parseRecipients(this.#shown(event).text);
      if (list.length > 0) this.#removeRecipient(event, list[list.length - 1]); // Backspace in an empty box takes the last tag away
    }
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
    if (this._saving.has(event.key)) return;
    this.#commitTyped(event); // an address typed and not yet entered is part of what is saved
    const draft = this._drafts[event.key];
    if (!draft || !isEventDirty(event, draft)) return;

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

  /** The band at the top, as the Board's toolbar: what this tab is, and the sender when mail is set up (the warning that it is not is in the mail server card). */
  #renderHero(overview: NotificationsOverview) {
    return html`<div class="hero" style="--accent: ${accentFor(0)}">
      <span class="hero-icon" aria-hidden="true"><uui-icon name="icon-message"></uui-icon></span>
      <div class="hero-text">
        <h2 class="hero-title">${this.localize.term('esattoDevOps_notificationsTab')}</h2>
        <p class="hero-intro">${this.localize.term('esattoDevOps_notificationsIntro', MAX_RECIPIENTS)}</p>
      </div>
      ${overview.emailConfigured && overview.fromAddress
        ? html`<div class="hero-aside">
            <span id="email-from" class="pill ok">${this.localize.term('esattoDevOps_notificationEmailFrom', overview.fromAddress)}</span>
          </div>`
        : nothing}
    </div>`;
  }

  /** The mail server card. It tells this tab when the server was saved or removed, so the sender at the top and the warnings follow at once. */
  #renderMailSettings(overview: NotificationsOverview) {
    return html`<esatto-devops-mail-settings
      .emailConfigured=${overview.emailConfigured}
      @mail-settings-change=${() => void this.#load(true)}></esatto-devops-mail-settings>`;
  }

  /** One event as a card of the board: its colour on the left while it is on (grey while it is off), the switch, the addresses, Save. */
  #renderEvent(event: NotificationEvent, index: number) {
    const shown = this.#shown(event);
    const dirty = isEventDirty(event, this.#withTyped(event));
    const saving = this._saving.has(event.key);
    const name = this.#eventName(event.key);
    const error = this._rowErrors[event.key];

    return html`<div
      class="event item"
      data-event-key=${event.key}
      ?data-on=${shown.enabled}
      style="--accent: ${shown.enabled ? accentFor(index) : 'var(--uui-color-border-emphasis)'}">
      <uui-toggle class="enabled" label=${name} .checked=${shown.enabled} @change=${(e: Event) => this.#edit(event, { enabled: (e.target as HTMLInputElement).checked })}>
        <span class="event-text">
          <span class="event-name">${name}</span>
          ${isKnownEvent(event.key) ? html`<span class="event-hint">${this.localize.term(eventHintKey(event.key))}</span>` : nothing}
        </span>
      </uui-toggle>
      ${this.#renderRecipients(event, name, shown)}
      <div class="event-foot">
        ${error ? html`<div class="row-error" role="alert">${error}</div>` : nothing}
        <uui-button
          class="save"
          look="primary"
          label=${this.localize.term('esattoDevOps_notificationSave')}
          state=${saving ? 'waiting' : nothing}
          ?disabled=${!dirty || saving}
          @click=${() => this.#save(event)}></uui-button>
      </div>
    </div>`;
  }

  /** The addresses as tags with a cross each, and the box the next one is typed into (as the tags of a card). */
  #renderRecipients(event: NotificationEvent, name: string, shown: EventDraft) {
    return html`<div class="recipients" role="group" aria-label=${this.localize.term('esattoDevOps_notificationRecipientsLabel', name)}>
      ${repeat(
        parseRecipients(shown.text),
        (address) => address.toLowerCase(),
        (address) => {
          const fine = looksLikeAddress(address);
          return html`<uui-tag
            class=${fine ? 'recipient' : 'recipient invalid'}
            data-address=${address}
            color=${fine ? 'default' : 'danger'}
            look=${fine ? 'secondary' : 'primary'}
            title=${fine ? nothing : this.localize.term('esattoDevOps_notificationRecipientInvalid')}>
            ${address}
            <button type="button" class="remove-recipient" aria-label=${this.localize.term('esattoDevOps_notificationRemoveRecipient', address)} @click=${() => this.#removeRecipient(event, address)}>×</button>
          </uui-tag>`;
        },
      )}
      <uui-input
        class="recipient-input"
        label=${this.localize.term('esattoDevOps_notificationRecipientsLabel', name)}
        placeholder=${this.localize.term('esattoDevOps_notificationRecipientsPlaceholder')}
        autocomplete="off"
        .value=${this._typed[event.key] ?? ''}
        @input=${(e: Event) => this.#onRecipientInput(event, e)}
        @keydown=${(e: KeyboardEvent) => this.#onRecipientKey(event, e)}
        @paste=${(e: ClipboardEvent) => this.#onRecipientPaste(event, e)}
        @blur=${() => this.#commitTyped(event)}></uui-input>
    </div>`;
  }

  #renderEvents(overview: NotificationsOverview) {
    const on = overview.events.filter((event) => this.#shown(event).enabled).length;

    return html`<section class="panel" style="--accent: ${accentFor(0)}">
      ${panelHeader(this.localize.term('esattoDevOps_notificationEventsHeadline'), on, this.localize.term('esattoDevOps_notificationEventsOnCount', on))}
      <div class="grid events">${repeat(overview.events, (event) => event.key, (event, index) => this.#renderEvent(event, index))}</div>
    </section>`;
  }

  #renderTest() {
    return html`<section class="panel" style="--accent: ${accentFor(1)}">
      ${panelHeader(this.localize.term('esattoDevOps_notificationTestHeadline'))}
      <p class="muted test-description">${this.localize.term('esattoDevOps_notificationTestDescription')}</p>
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
    </section>`;
  }

  /** One email as a card: the colour of its state on the left, the card and the address, the state and the time on the right. */
  #renderMail(mail: NotificationMail) {
    const hue = mailStateHue(mail.state);

    return html`<div class="log-item item" role="listitem" data-mail-id=${mail.id} data-state=${mail.state} style="--accent: ${hueAccent(hue)}">
      <div class="log-main">
        <div class="log-title"><span class="card-id">#${mail.ticketId}</span> ${mail.ticketTitle}</div>
        <div class="log-meta">${this.#eventName(mail.eventKey)} · <span class="to">${mail.recipient}</span></div>
        ${mail.state === 'Failed' && mail.error ? html`<div class="error-text">${mail.error}</div>` : nothing}
      </div>
      <div class="log-side">
        <span class=${hue === null ? 'chip plain' : 'chip'} style=${hue === null ? nothing : `--h: ${hue}`} title=${mail.error ?? nothing}>
          ${this.localize.term(stateTextKey(mail.state))}
        </span>
        <span class="time">${new Date(mail.createdUtc).toLocaleString()}</span>
        ${canRetryMail(mail)
          ? html`<uui-button
              class="retry"
              look="secondary"
              compact
              label=${this.localize.term('esattoDevOps_notificationRetry')}
              ?disabled=${this._retrying.has(mail.id)}
              @click=${() => this.#retry(mail)}></uui-button>`
          : nothing}
      </div>
    </div>`;
  }

  #renderMails(overview: NotificationsOverview) {
    const headline = this.localize.term('esattoDevOps_notificationMailsHeadline');

    return html`<section class="panel" style="--accent: ${accentFor(2)}">
      ${panelHeader(headline, overview.mails.length)}
      ${overview.mails.length === 0
        ? html`<p id="no-mails" class="muted">${this.localize.term('esattoDevOps_notificationNoMails')}</p>`
        : html`<div class="log" role="list" aria-label=${headline}>${repeat(overview.mails, (mail) => mail.id, (mail) => this.#renderMail(mail))}</div>`}
    </section>`;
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

    // The events are full width; below them two columns: the mail server and the test on the left, the log of emails on the right.
    return html`${this.#renderHero(this._overview)}${this.#renderEvents(this._overview)}
      <div class="columns">
        <div class="column" id="column-setup">${this.#renderMailSettings(this._overview)}${this.#renderTest()}</div>
        <div class="column" id="column-log">${this.#renderMails(this._overview)}</div>
      </div>`;
  }

  static override styles = [
    sectionStyles,
    css`
      /* two columns while each has room for a form (about 460px), one under the other, the first column first, when it has not */
      .columns {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 460px), 1fr));
        gap: var(--uui-size-space-5);
        align-items: start;
      }

      .column {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-5);
        min-width: 0;
      }

      /* one event: a card with the switch and its name, the addresses, and Save at the bottom (a refusal beside it) */
      .events {
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr));
      }

      .event {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-3);
      }

      .event-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .event-name {
        font-weight: 600;
      }

      .event:not([data-on]) .event-name {
        color: var(--uui-color-text-alt);
      }

      .event-hint {
        color: var(--uui-color-text-alt);
        font-size: var(--uui-type-small-size);
      }

      /* the tags of the addresses and the box for the next one, wrapping like the tags of a card */
      .recipients {
        display: flex;
        flex-wrap: wrap;
        gap: var(--uui-size-space-2);
        align-items: center;
        width: 100%;
        min-width: 0;
      }

      .recipient {
        max-width: 100%;
        overflow-wrap: anywhere;
      }

      .recipient-input {
        flex: 1;
        min-width: 160px;
      }

      .remove-recipient {
        margin-left: var(--uui-size-space-2);
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        cursor: pointer;
        font: inherit;
      }

      .event-foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: var(--uui-size-space-3);
        margin-top: auto; /* the cards of a row are as tall as the tallest, and Save stays at the bottom of each */
      }

      .row-error {
        flex: 1 1 180px;
        color: var(--uui-color-danger-standalone);
        font-size: var(--uui-type-small-size);
        overflow-wrap: anywhere;
      }

      .test-description {
        margin-bottom: var(--uui-size-space-3);
      }

      #test-address {
        width: 340px;
        max-width: 100%;
      }

      .to {
        overflow-wrap: anywhere;
      }
    `,
  ];
}

export default EsattoDevOpsNotificationsViewElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-notifications-view': EsattoDevOpsNotificationsViewElement;
  }
}
