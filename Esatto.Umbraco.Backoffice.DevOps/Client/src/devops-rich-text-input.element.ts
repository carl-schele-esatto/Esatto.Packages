// Rich text input for ticket descriptions and acceptance criteria.
//
// Route shipped: 1 — Umbraco's own <umb-input-tiptap>, hosted directly with a hand-built
// configuration (see the spec's "Editor fallback" row: route 2 is <umb-property> with the Tiptap
// property editor UI, route 3 a plain textarea; no other editor is acceptable).
//
// The editor offers headings, bold, italic, bullet and numbered lists, link, blockquote and code
// block. No media picker or embeds. Pictures are pasted or dropped in (picture-paste.tiptap-api.ts) and kept inside the text.
// The value is HTML; the server sanitizes it on save.

import { css, customElement, html, property } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbPropertyEditorConfigCollection } from '@umbraco-cms/backoffice/property-editor';
// Side-effect import: registers <umb-input-tiptap> (and its toolbar) with the browser.
import '@umbraco-cms/backoffice/tiptap';
import { notify } from './notify.js';
import { MAX_PICTURES_PER_FIELD, PICTURE_PROBLEM_EVENT, pictureProblemTextKey } from './pictures.js';
import type { PictureProblem } from './pictures.js';
import { RICH_TEXT_EXTENSIONS, RICH_TEXT_TOOLBAR } from './rich-text-config.js';

@customElement('esatto-devops-rich-text-input')
export class EsattoDevOpsRichTextInputElement extends UmbLitElement {
  /** The HTML shown in the editor. */
  @property({ type: String })
  value = '';

  /** The accessible name of the editor. */
  @property({ type: String })
  label = '';

  readonly #configuration = new UmbPropertyEditorConfigCollection([
    { alias: 'extensions', value: RICH_TEXT_EXTENSIONS },
    { alias: 'toolbar', value: RICH_TEXT_TOOLBAR },
    { alias: 'statusbar', value: [] },
  ]);

  #onChange(event: Event) {
    // The inner editor's own `change` event stays inside this element; we re-announce the new HTML.
    event.stopPropagation();
    const html = (event.target as HTMLElement & { value: string }).value;
    this.value = html;
    this.dispatchEvent(new CustomEvent<string>('change', { detail: html, bubbles: true, composed: true }));
  }

  /** The picture extension could not add a picture (not a supported kind, the field is full, too large, unreadable). */
  #onPictureProblem = (event: Event) => {
    event.stopPropagation();
    const problem = (event as CustomEvent<PictureProblem>).detail;
    void notify(this, 'danger', this.localize.term(pictureProblemTextKey(problem), MAX_PICTURES_PER_FIELD));
  };

  override connectedCallback() {
    super.connectedCallback();
    this.addEventListener(PICTURE_PROBLEM_EVENT, this.#onPictureProblem);
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener(PICTURE_PROBLEM_EVENT, this.#onPictureProblem);
  }

  override render() {
    return html`<umb-input-tiptap
        .configuration=${this.#configuration}
        .value=${this.value}
        .label=${this.label}
        @change=${this.#onChange}></umb-input-tiptap>
      <small class="hint">${this.localize.term('esattoDevOps_pictureHint', MAX_PICTURES_PER_FIELD)}</small>`;
  }

  static override styles = css`
    :host {
      display: block;
    }

    .hint {
      display: block;
      margin-top: var(--uui-size-space-2);
      color: var(--uui-color-text-alt);
    }
  `;
}

export default EsattoDevOpsRichTextInputElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-rich-text-input': EsattoDevOpsRichTextInputElement;
  }
}
