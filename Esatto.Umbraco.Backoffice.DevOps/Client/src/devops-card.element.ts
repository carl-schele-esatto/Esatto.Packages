// One card on the board: id (and the status, unless it is the default, the priority and the story points, when it has them), title, assignee (initials in a coloured circle, then the name) and tags (each a chip in its own colour).
// Clicking it (or Enter / Space) announces `card-open` with the ticket id. The coloured edge is the accent of the column the card is in
// (`--accent`, set by the column element and inherited here, so it follows the card when it is dragged to another column).

import { css, customElement, html, nothing, property, repeat } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { stateLabelKey, stateTone } from './agent.js';
import { deliveryPillStyles } from './agent-style.js';
import type { AgentRun } from './agent.js';
import type { Card } from './api.js';
import { hueOf, initialsOf } from './board-style.js';
import { showsEffortOnCard } from './effort.js';
import { priorityHue, priorityTextKey, showsPriorityOnCard } from './priority.js';
import { showsStatusOnCard, statusHue, statusTextKey } from './status.js';

@customElement('esatto-devops-card')
export class EsattoDevOpsCardElement extends UmbLitElement {
  @property({ attribute: false })
  card?: Card;

  /** Where the ticket is in the agent loop, when it has been handed to it (set by the column). */
  @property({ attribute: false })
  run?: AgentRun;

  override connectedCallback() {
    super.connectedCallback();
    this.setAttribute('role', 'button');
    this.tabIndex = 0;
    this.addEventListener('click', this.#open);
    this.addEventListener('keydown', this.#onKeyDown);
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener('click', this.#open);
    this.removeEventListener('keydown', this.#onKeyDown);
  }

  #open = () => {
    if (!this.card) return;
    this.dispatchEvent(new CustomEvent<{ ticketId: number }>('card-open', { detail: { ticketId: this.card.id }, bubbles: true, composed: true }));
  };

  #onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== this || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    this.#open();
  };

  override willUpdate() {
    if (this.card) this.setAttribute('aria-label', `#${this.card.id} ${this.card.title}`);
  }

  override render() {
    const card = this.card;
    if (!card) return nothing;

    return html`
      <div class="head">
        <span class="id">#${card.id}</span>
        <span class="badges">
          ${showsPriorityOnCard(card.priority)
            ? html`<span
                class=${priorityHue(card.priority) === null ? 'priority' : 'priority hot'}
                style="--h: ${priorityHue(card.priority) ?? 0}"
                title=${this.localize.term('esattoDevOps_priorityOnCard', this.localize.term(priorityTextKey(card.priority)))}
                >P${card.priority}</span
              >`
            : nothing}
          ${showsStatusOnCard(card.status)
            ? html`<span class="status" style="--h: ${statusHue(card.status)}">${this.localize.term(statusTextKey(card.status))}</span>`
            : nothing}
          ${showsEffortOnCard(card.effort)
            ? html`<span class="effort" title=${this.localize.term('esattoDevOps_effortOnCard', card.effort)}>${card.effort}</span>`
            : nothing}
        </span>
      </div>
      <div class="title">${card.title}</div>
      ${this.run
        ? html`<div class="delivery">
            <span class=${`delivery-pill ${stateTone(this.run.state)}`} title=${this.run.reason ?? ''}>
              <span class="dot" aria-hidden="true"></span>${this.localize.term(stateLabelKey(this.run.state))}
            </span>
          </div>`
        : nothing}
      ${card.assigneeName
        ? html`<div class="assignee">
            <span class="avatar" style="--h: ${hueOf(card.assigneeName)}" aria-hidden="true">${initialsOf(card.assigneeName)}</span>
            <span class="assignee-name">${card.assigneeName}</span>
          </div>`
        : nothing}
      ${card.tags.length > 0
        ? html`<div class="tags">
            ${repeat(card.tags, (tag) => tag, (tag) => html`<span class="tag" style="--h: ${hueOf(tag)}">${tag}</span>`)}
          </div>`
        : nothing}
    `;
  }

  static override styles = [
    deliveryPillStyles,
    css`
    :host {
      position: relative;
      display: block;
      box-sizing: border-box;
      overflow: hidden;
      padding: var(--uui-size-space-4) var(--uui-size-space-4) var(--uui-size-space-4) calc(var(--uui-size-space-4) + 4px);
      background: var(--uui-color-surface);
      border: 1px solid var(--uui-color-border);
      border-radius: 10px;
      box-shadow:
        0 1px 2px rgb(16 24 40 / 6%),
        0 1px 3px rgb(16 24 40 / 8%);
      cursor: pointer;
      user-select: none;
      transition:
        box-shadow 0.15s ease,
        border-color 0.15s ease;
    }

    /* the column's colour, as an edge on the left */
    :host::before {
      content: '';
      position: absolute;
      inset: 0 auto 0 0;
      width: 4px;
      background: var(--accent, var(--uui-color-border-emphasis));
    }

    :host(:hover) {
      border-color: color-mix(in srgb, var(--accent, var(--uui-color-border-emphasis)) 45%, var(--uui-color-border));
      box-shadow:
        0 6px 16px rgb(16 24 40 / 12%),
        0 2px 4px rgb(16 24 40 / 8%);
    }

    :host(:focus-visible) {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: 1px;
    }

    @media (prefers-reduced-motion: reduce) {
      :host {
        transition: none;
      }
    }

    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--uui-size-space-2);
    }

    .badges {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
    }

    /* the priority: P1 to P5, neutral; the two most urgent take a colour (red, orange) like a status label */
    .priority {
      padding: 0 7px;
      border: 1px solid var(--uui-color-border-emphasis);
      border-radius: 4px;
      background: var(--uui-color-surface-alt);
      color: var(--uui-color-text-alt);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.04em;
      line-height: 1.7;
    }

    .priority.hot {
      border-color: hsl(var(--h) 80% 50% / 40%);
      background: hsl(var(--h) 80% 50% / 16%);
      color: color-mix(in srgb, hsl(var(--h) 80% 48%) 45%, var(--uui-color-text));
    }

    /* the story points: a round neutral badge, so it reads as a size and not as a state */
    .effort {
      min-width: 20px;
      box-sizing: border-box;
      padding: 0 6px;
      border: 1px solid var(--uui-color-border-emphasis);
      border-radius: 999px;
      background: var(--uui-color-surface-alt);
      color: var(--uui-color-text);
      font-size: 11px;
      font-weight: 700;
      line-height: 1.6;
      text-align: center;
    }

    .status {
      padding: 0 8px;
      border: 1px solid hsl(var(--h) 80% 50% / 35%);
      border-radius: 4px;
      background: hsl(var(--h) 80% 50% / 14%);
      color: color-mix(in srgb, hsl(var(--h) 80% 48%) 45%, var(--uui-color-text));
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.04em;
      line-height: 1.7;
      text-transform: uppercase;
    }

    .id {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      color: color-mix(in srgb, var(--accent, var(--uui-color-text-alt)) 70%, var(--uui-color-text-alt));
    }

    .title {
      margin-top: 2px;
      font-weight: 600;
      line-height: 1.35;
      color: var(--uui-color-text);
      overflow-wrap: anywhere;
    }

    .delivery {
      margin-top: var(--uui-size-space-3);
    }

    .assignee {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      margin-top: var(--uui-size-space-3);
      font-size: var(--uui-type-small-size);
      color: var(--uui-color-text-alt);
    }

    .assignee-name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .avatar {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: linear-gradient(135deg, hsl(var(--h) 70% 55%), hsl(calc(var(--h) + 24) 70% 42%));
      color: #fff;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }

    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
      margin-top: var(--uui-size-space-3);
    }

    .tag {
      padding: 1px 9px;
      border: 1px solid hsl(var(--h) 80% 50% / 28%);
      border-radius: 999px;
      background: hsl(var(--h) 80% 50% / 14%);
      /* leans toward the theme's text colour (dark on the light theme, light on the dark one), so it reads on both */
      color: color-mix(in srgb, hsl(var(--h) 80% 48%) 45%, var(--uui-color-text));
      font-size: 11px;
      font-weight: 600;
      line-height: 1.6;
    }
  `,
  ];
}

export default EsattoDevOpsCardElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-card': EsattoDevOpsCardElement;
  }
}
