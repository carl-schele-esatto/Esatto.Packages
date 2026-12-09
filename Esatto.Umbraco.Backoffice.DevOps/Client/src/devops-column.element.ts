// One board column: its name, the number of cards, and the cards in order. Each column owns one UmbSorterController (a sorter needs
// a host element per container); all columns share one identifier, so a card can be dragged from any column into any other.
//
// Events (all bubble, so the board view can listen on the column it renders):
//   card-drag-start { ticketId }   a drag began in this column
//   cards-change { columnId, cards }   the sorter changed this column's list (a card moved inside it, left it, or arrived)
//   card-drag-end { ticketId }     the drag finished (dropped, cancelled or released elsewhere)

import { css, customElement, html, property, repeat } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UmbSorterController } from '@umbraco-cms/backoffice/sorter';
import type { Card, Column } from './api.js';
import { accentFor } from './board-style.js';
import './devops-card.element.js';
import type { EsattoDevOpsCardElement } from './devops-card.element.js';

/** Shared by every column's sorter: same identifier = cards can cross between columns. */
export const BOARD_SORTER_IDENTIFIER = 'Esatto.DevOps.Board';

export interface CardsChangeDetail {
  columnId: number;
  cards: Card[];
}

@customElement('esatto-devops-column')
export class EsattoDevOpsColumnElement extends UmbLitElement {
  @property({ attribute: false })
  column?: Column;

  /** The column's place from the left; picks its colour (see board-style.ts). */
  @property({ type: Number })
  accent = 0;

  /** False while a filter is active: a filtered list must not be reordered. */
  @property({ type: Boolean })
  sortable = true;

  #sorter = new UmbSorterController<Card, EsattoDevOpsCardElement>(this, {
    // Both sides as strings, so the sorter's identity checks never trip over number vs string.
    getUniqueOfElement: (element) => element.dataset.id,
    getUniqueOfModel: (card) => String(card.id),
    identifier: BOARD_SORTER_IDENTIFIER,
    itemSelector: 'esatto-devops-card',
    containerSelector: '.cards',
    onStart: ({ item }) => this.#announce('card-drag-start', { ticketId: item.id }),
    onChange: ({ model }) => {
      if (this.column) this.#announce<CardsChangeDetail>('cards-change', { columnId: this.column.id, cards: model });
    },
    onEnd: ({ item }) => this.#announce('card-drag-end', { ticketId: item.id }),
  });

  #announce<T>(type: string, detail: T) {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }));
  }

  override willUpdate(changed: Map<string, unknown>) {
    if (changed.has('accent')) this.style.setProperty('--accent', accentFor(this.accent));
    if (changed.has('column')) this.#sorter.setModel(this.column?.cards ?? []);
    if (changed.has('sortable')) {
      if (this.sortable) this.#sorter.enable();
      else this.#sorter.disable();
    }
  }

  override render() {
    const column = this.column;
    if (!column) return html``;

    return html`
      <div class="header">
        <span class="dot" aria-hidden="true"></span>
        <span class="name">${column.name}</span>
        <span class="count">${column.cards.length}</span>
      </div>
      <slot name="compose"></slot>
      <div class=${column.cards.length === 0 ? 'cards empty' : 'cards'}>
        ${repeat(
          column.cards,
          (card) => card.id,
          (card) => html`<esatto-devops-card data-id=${card.id} .card=${card}></esatto-devops-card>`,
        )}
      </div>
    `;
  }

  static override styles = css`
    :host {
      --accent: #4f7cff; /* replaced by the accent property */
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      min-width: 0;
      padding: var(--uui-size-space-4) var(--uui-size-space-4) var(--uui-size-space-5);
      background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--accent) 12%, var(--uui-color-surface-alt)) 0,
        color-mix(in srgb, var(--accent) 5%, var(--uui-color-surface-alt)) 140px
      );
      border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--uui-color-border));
      border-top: 4px solid var(--accent);
      border-radius: 12px;
      box-shadow: 0 1px 2px rgb(16 24 40 / 4%);
    }

    .header {
      display: flex;
      gap: var(--uui-size-space-3);
      align-items: center;
      margin-bottom: var(--uui-size-space-4);
      padding: 0 var(--uui-size-space-1);
    }

    .dot {
      flex: none;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent);
    }

    .name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: -0.005em;
      color: var(--uui-color-text);
    }

    .count {
      margin-left: auto;
      flex: none;
      min-width: 22px;
      padding: 1px 8px;
      box-sizing: border-box;
      border-radius: 999px;
      background: color-mix(in srgb, var(--accent) 16%, transparent);
      color: color-mix(in srgb, var(--accent) 70%, var(--uui-color-text));
      font-size: 12px;
      font-weight: 700;
      line-height: 1.6;
      text-align: center;
    }

    ::slotted([slot='compose']) {
      margin-bottom: var(--uui-size-space-3);
    }

    .cards {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      flex: 1;
      min-height: 80px; /* an empty column must still be a place a card can be dropped */
      border-radius: 8px;
    }

    .cards.empty {
      border: 1.5px dashed color-mix(in srgb, var(--accent) 38%, transparent);
      background: color-mix(in srgb, var(--accent) 4%, transparent);
    }
  `;
}

export default EsattoDevOpsColumnElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-column': EsattoDevOpsColumnElement;
  }
}
