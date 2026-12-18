// The "Mail server" card of the Notifications tab (<esatto-devops-mail-settings>): the server, port, security, user name, password and
// sender the emails are sent through. Saved in the database; when nothing is saved the site's own mail settings are used.
//
// The password only ever travels from here to the server: the server answers whether one is saved, never the password, so the box is empty
// after a save and whenever the tab is opened (an empty box on save keeps the saved password). The form is a draft (`_form`) over what the
// server last said (`_saved`); it is replaced by the server's answer after a save or a removal, and never by anything else, so nothing the
// person is typing is overwritten behind their back. After a save or a removal the card tells its tab (`mail-settings-change`), which
// reloads its overview (whether mail is set up, and the sender shown at the top).

import { css, customElement, html, nothing, property, state } from '@umbraco-cms/backoffice/external/lit';
import type { TemplateResult } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { umbConfirmModal } from '@umbraco-cms/backoffice/modal';
import { getMailSettings, removeMailSettings, saveMailSettings } from './api.js';
import { accentFor } from './board-style.js';
import {
  MAIL_SECURITIES,
  canSave,
  changeSecurity,
  formFrom,
  isDirty,
  needsPassword,
  passwordIsUnreadable,
  requestFrom,
  securityTextKey,
} from './mail-settings.js';
import type { MailForm, MailSettings } from './mail-settings.js';
import { describeError, notify } from './notify.js';
import { panelHeader, sectionStyles } from './section-style.js';

/** Fired (bubbling) after the mail server was saved or removed: the tab reloads what it shows about the mail setup. */
export const MAIL_SETTINGS_CHANGE = 'mail-settings-change';

@customElement('esatto-devops-mail-settings')
export class EsattoDevOpsMailSettingsElement extends UmbLitElement {
  /** Whether mail can be sent at all (the tab's overview). With no server saved here it says whether the site's own settings are set up. */
  @property({ type: Boolean, attribute: 'email-configured' })
  emailConfigured = false;

  /** What the server last said. */
  @state() private _saved?: MailSettings;
  @state() private _loadFailed = false;

  /** What the form holds. */
  @state() private _form?: MailForm;
  @state() private _working = false;
  /** Why the last save or removal was refused. Gone when the form is edited. */
  @state() private _error?: string;

  override connectedCallback() {
    super.connectedCallback();
    void this.#load();
  }

  // --- Loading and acting ---------------------------------------------------------------------------------------------------------

  async #load() {
    this._loadFailed = false;
    try {
      this.#take(await getMailSettings());
    } catch {
      this._loadFailed = true;
    }
  }

  /** The server's answer is the truth: the form starts again from it (and the password box is empty). */
  #take(settings: MailSettings) {
    this._saved = settings;
    this._form = formFrom(settings);
    this._error = undefined;
  }

  #changed() {
    this.dispatchEvent(new CustomEvent(MAIL_SETTINGS_CHANGE, { bubbles: true, composed: true }));
  }

  async #save() {
    const saved = this._saved;
    const form = this._form;
    if (!saved || !form || this._working || !canSave(form, saved)) return;

    this._working = true;
    this._error = undefined;
    try {
      this.#take(await saveMailSettings(requestFrom(form)));
      this.#changed();
      void notify(this, 'positive', this.localize.term('esattoDevOps_mailSaved'));
    } catch (error) {
      this._error = describeError(this.localize.term('esattoDevOps_mailSaveFailed'), error);
    } finally {
      this._working = false;
    }
  }

  async #useSiteSettings() {
    if (this._working) return;

    try {
      await umbConfirmModal(this, {
        headline: this.localize.term('esattoDevOps_mailUseSiteHeadline'),
        content: this.localize.term('esattoDevOps_mailUseSiteBody'),
        color: 'danger',
        confirmLabel: this.localize.term('esattoDevOps_mailUseSiteConfirm'),
        cancelLabel: this.localize.term('esattoDevOps_cancel'),
      });
    } catch {
      return; // not confirmed
    }

    this._working = true;
    this._error = undefined;
    try {
      this.#take(await removeMailSettings());
      this.#changed();
      void notify(this, 'positive', this.localize.term('esattoDevOps_mailRemoved'));
    } catch (error) {
      this._error = describeError(this.localize.term('esattoDevOps_mailRemoveFailed'), error);
    } finally {
      this._working = false;
    }
  }

  // --- Editing --------------------------------------------------------------------------------------------------------------------

  #set(key: keyof MailForm, value: string) {
    if (!this._form) return;
    this._form = { ...this._form, [key]: value };
    this._error = undefined;
  }

  #onSecurity(value: string) {
    if (!this._form) return;
    this._form = changeSecurity(this._form, value); // the port follows, unless it was typed by hand
    this._error = undefined;
  }

  #onKey(event: KeyboardEvent) {
    // Enter in a box saves, as in a form (not in the select, where Enter opens the list)
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'UUI-INPUT') void this.#save();
  }

  // --- Rendering ------------------------------------------------------------------------------------------------------------------

  #field(id: string, label: string, control: TemplateResult, wide = false) {
    return html`<div class=${wide ? 'field wide' : 'field'}>
      <label class="field-label" for=${id}>${label}</label>
      ${control}
    </div>`;
  }

  #input(key: keyof MailForm, id: string, label: string, options: { placeholder?: string; type?: string; autocomplete?: string } = {}) {
    return html`<uui-input
      id=${id}
      type=${options.type ?? 'text'}
      autocomplete=${options.autocomplete ?? 'off'}
      spellcheck="false"
      label=${label}
      placeholder=${options.placeholder ?? nothing}
      .value=${this._form?.[key] ?? ''}
      ?disabled=${this._working}
      @input=${(event: Event) => this.#set(key, (event.target as HTMLInputElement).value)}></uui-input>`;
  }

  /** Which mail is in use: this server, the site's own settings, or none (a warning). A saved server whose password is lost says nothing here: its warning does. */
  #renderStatus(saved: MailSettings) {
    if (saved.saved) {
      return passwordIsUnreadable(saved)
        ? nothing
        : html`<span id="mail-status" class="pill ok">${this.localize.term('esattoDevOps_mailStatusSaved')}</span>`;
    }
    return this.emailConfigured
      ? html`<span id="mail-status" class="pill off">${this.localize.term('esattoDevOps_mailStatusSite')}</span>`
      : html`<div id="email-not-set" class="warning" role="alert">${this.localize.term('esattoDevOps_notificationEmailNotSet')}</div>`;
  }

  override render() {
    const header = panelHeader(this.localize.term('esattoDevOps_mailHeadline'));
    const saved = this._saved;
    const form = this._form;

    if (!saved || !form) {
      return html`<section class="panel" style="--accent: ${accentFor(3)}">
        ${header}
        ${this._loadFailed
          ? html`<div class="row">
              <span id="mail-load-failed" class="muted">${this.localize.term('esattoDevOps_mailLoadFailed')}</span>
              <uui-button look="secondary" label=${this.localize.term('esattoDevOps_tryAgain')} @click=${() => this.#load()}></uui-button>
            </div>`
          : html`<uui-loader-bar></uui-loader-bar>`}
      </section>`;
    }

    const t = (key: string) => this.localize.term(`esattoDevOps_${key}`);
    const passwordMissing = needsPassword(form, saved);

    return html`<section class="panel" style="--accent: ${accentFor(3)}">
      ${header}
      <p class="muted intro">${t('mailIntro')}</p>
      <div class="status">${this.#renderStatus(saved)}</div>
      ${passwordIsUnreadable(saved) ? html`<div id="password-unreadable" class="warning" role="alert">${t('mailPasswordUnreadable')}</div>` : nothing}

      <div class="fields" @keydown=${(event: KeyboardEvent) => this.#onKey(event)}>
        ${this.#field('mail-host', t('mailHostLabel'), this.#input('host', 'mail-host', t('mailHostLabel'), { placeholder: t('mailHostPlaceholder') }), true)}
        ${this.#field(
          'mail-security',
          t('mailSecurityLabel'),
          html`<uui-select
            id="mail-security"
            label=${t('mailSecurityLabel')}
            .options=${MAIL_SECURITIES.map((value) => ({ name: this.localize.term(securityTextKey(value)), value, selected: value === form.security }))}
            ?disabled=${this._working}
            @change=${(event: Event) => this.#onSecurity((event.target as HTMLSelectElement).value)}></uui-select>`,
        )}
        ${this.#field('mail-port', t('mailPortLabel'), this.#input('port', 'mail-port', t('mailPortLabel'), { type: 'number' }))}
        ${this.#field('mail-username', t('mailUsernameLabel'), this.#input('username', 'mail-username', t('mailUsernameLabel'), { placeholder: t('mailUsernamePlaceholder'), autocomplete: 'off' }))}
        ${this.#field(
          'mail-password',
          t('mailPasswordLabel'),
          this.#input('password', 'mail-password', t('mailPasswordLabel'), {
            type: 'password',
            autocomplete: 'new-password',
            placeholder: saved.hasPassword ? t('mailPasswordSavedPlaceholder') : t('mailPasswordPlaceholder'),
          }),
        )}
        ${this.#field('mail-from-address', t('mailFromAddressLabel'), this.#input('fromAddress', 'mail-from-address', t('mailFromAddressLabel'), { placeholder: t('mailFromAddressPlaceholder'), type: 'email' }))}
        ${this.#field('mail-from-name', t('mailFromNameLabel'), this.#input('fromName', 'mail-from-name', t('mailFromNameLabel'), { placeholder: t('mailFromNamePlaceholder') }))}
      </div>

      ${passwordMissing ? html`<p id="password-needed" class="hint">${t('mailPasswordNeeded')}</p>` : nothing}
      ${this._error ? html`<div id="mail-error" class="row-error" role="alert">${this._error}</div>` : nothing}

      <div class="row actions">
        <uui-button
          id="save-mail"
          look="primary"
          label=${t('mailSave')}
          state=${this._working ? 'waiting' : nothing}
          ?disabled=${this._working || !isDirty(form, saved) || !canSave(form, saved)}
          @click=${() => this.#save()}></uui-button>
        ${saved.saved
          ? html`<uui-button id="use-site" look="secondary" label=${t('mailUseSite')} ?disabled=${this._working} @click=${() => this.#useSiteSettings()}></uui-button>`
          : nothing}
      </div>

      <p class="muted hint one-com">${t('mailOneComHint')}</p>
    </section>`;
  }

  static override styles = [
    sectionStyles,
    css`
      /* a part of the tab, not a page: the page rules of the shared styles (scrolling, padding, the wash) do not apply */
      :host {
        display: block;
        height: auto;
        overflow: visible;
        padding: 0;
        background: none;
      }

      .intro {
        margin-bottom: var(--uui-size-space-4);
      }

      .status {
        margin-bottom: var(--uui-size-space-4);
      }

      .warning {
        margin-bottom: var(--uui-size-space-4);
      }

      /* the card is the container: two boxes side by side (the server on a row of its own, then security and port, user name and
         password, sender and its name), one under the other when the card is too narrow for two */
      .panel {
        container-type: inline-size;
      }

      .fields {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--uui-size-space-4);
      }

      @container (max-width: 380px) {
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

      uui-input,
      uui-select {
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
    `,
  ];
}

export default EsattoDevOpsMailSettingsElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-mail-settings': EsattoDevOpsMailSettingsElement;
  }
}
