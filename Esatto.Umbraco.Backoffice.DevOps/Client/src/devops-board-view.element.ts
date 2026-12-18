// DevOps section → "Board" view. Registered as a sectionView in public/umbraco-package.json.
//
// The board is held here as one value (`_board`). Dragging goes through the sorter in each column: the sorter moves the card on screen
// as the pointer moves and reports every change, which we copy into `_board`, so the screen and the state never disagree. When the
// drag ends we compare where the card is with where it started; if it moved we tell the server, and if the server says no we put the
// board back as it was before the drag, say so, and reload.

import { css, customElement, html, nothing, repeat, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal';
import type { UmbModalToken } from '@umbraco-cms/backoffice/modal';
import { indexRuns } from './agent.js';
import type { AgentRun } from './agent.js';
import { createTicket, getAgentRuns, getBoard, moveTicket } from './api.js';
import type { Board } from './api.js';
import { AutoRefresh } from './auto-refresh.js';
import { applyMove, boardsEqual, filterBoard, locateCard, matchesMoveResult } from './board-model.js';
import type { CardPlace } from './board-model.js';
import type { CardsChangeDetail } from './devops-column.element.js';
import './devops-column.element.js';
import { DEVOPS_BOARD_SETTINGS_MODAL, DEVOPS_TICKET_MODAL } from './modals.js';
import { describeError, notify } from './notify.js';

interface Drag {
  ticketId: number;
  /** The board as it was when the drag began — what we go back to if the server refuses. */
  before: Board;
  from: CardPlace;
  ending: boolean;
}

@customElement('esatto-devops-board-view')
export class EsattoDevOpsBoardViewElement extends UmbLitElement {
  @state() private _board?: Board;
  /** Where each ticket on the board is in the agent loop, by ticket id. Tickets that were never handed over are not in it. */
  @state() private _runs: Record<number, AgentRun> = {};
  @state() private _loadFailed = false;
  @state() private _query = '';
  @state() private _composing = false;
  @state() private _creating = false;

  #drag?: Drag;
  #movesInFlight = 0;
  #reloadWanted = false;
  #loadSequence = 0;

  /** Every few seconds, while this tab is the one being looked at and nobody is dragging a card. */
  #autoRefresh = new AutoRefresh(
    () => this.#load(true, true),
    () => document.visibilityState === 'visible' && !this.#drag && this.#movesInFlight === 0,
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

  /**
   * Fetches the board. While a card is being dragged or moved the answer is held back (it would replace what the user is moving), and
   * is fetched when the drag ends. `quiet` keeps a failure from showing a notification (used for reloads the user did not ask for).
   * `keepIfSame` leaves the screen untouched when the server's board is the one already shown (used by the automatic refresh, so a
   * quiet minute causes no redraw).
   */
  async #load(quiet = false, keepIfSame = false): Promise<void> {
    if (this.#drag || this.#movesInFlight > 0) {
      this.#reloadWanted = true;
      return;
    }

    const sequence = ++this.#loadSequence;
    try {
      const board = await getBoard();
      if (sequence !== this.#loadSequence || this.#drag || this.#movesInFlight > 0) return; // a newer load, or the user started dragging
      if (!(keepIfSame && this._board && boardsEqual(this._board, board))) this._board = board;
      this._loadFailed = false;
      await this.#loadRuns(board, sequence);
    } catch {
      if (sequence !== this.#loadSequence) return;
      if (!this._board) this._loadFailed = true; // nothing to show: say so on the page
      else if (!quiet) await this.#notify(this.localize.term('esattoDevOps_loadFailed'));
    }
  }

  /** The state of every card's delivery, in one call. A failure leaves what was shown: the cards are the board, the state is an extra. */
  async #loadRuns(board: Board, sequence: number): Promise<void> {
    try {
      const runs = indexRuns(await getAgentRuns(board.columns.flatMap((column) => column.cards.map((card) => card.id))));
      if (sequence !== this.#loadSequence || JSON.stringify(runs) === JSON.stringify(this._runs)) return;
      this._runs = runs;
    } catch {
      // the next refresh tries again
    }
  }

  #runPendingReload() {
    if (!this.#reloadWanted) return;
    this.#reloadWanted = false;
    void this.#load(true);
  }

  #onVisibility = () => {
    if (document.visibilityState === 'visible') void this.#load(true);
  };

  #onFocus = () => void this.#load(true);

  // --- Notifications and modals -----------------------------------------------------------------------------------------------------

  #notify(message: string) {
    return notify(this, 'danger', message);
  }

  /** Opens a modal and waits for it to close; resolves with its value, or undefined when it was dismissed. */
  async #openModal<D extends object, V>(token: UmbModalToken<D, V>, data: D): Promise<V | undefined> {
    const manager = await this.getContext(UMB_MODAL_MANAGER_CONTEXT);
    if (!manager) return undefined;
    try {
      return await manager.open(this, token, { data }).onSubmit();
    } catch {
      return undefined; // dismissed
    }
  }

  async #openTicket(ticketId: number) {
    await this.#openModal(DEVOPS_TICKET_MODAL, { ticketId });
    // Whether the modal was submitted or dismissed, something may have been saved in it: reloading is cheap and never wrong.
    await this.#load();
  }

  async #openSettings() {
    if (!this._board) return;
    const columns = this._board.columns.map((column) => ({ id: column.id, name: column.name, cardCount: column.cards.length }));
    const result = await this.#openModal(DEVOPS_BOARD_SETTINGS_MODAL, { columns });
    if (result?.saved) await this.#load();
  }

  // --- New item -------------------------------------------------------------------------------------------------------------------

  async #startComposing() {
    this._composing = true;
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>('#new-item')?.focus();
  }

  #onNewItemKey = async (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      this._composing = false;
      return;
    }
    if (event.key !== 'Enter' || this._creating) return;

    const input = event.target as HTMLInputElement;
    const title = input.value.trim();
    if (title === '') return;

    this._creating = true;
    try {
      await createTicket(title);
      this._composing = false;
      await this.#load();
    } catch (error) {
      await this.#notify(describeError(this.localize.term('esattoDevOps_createFailed'), error));
    } finally {
      this._creating = false;
    }
  };

  // --- Dragging -------------------------------------------------------------------------------------------------------------------

  #onDragStart = (event: CustomEvent<{ ticketId: number }>) => {
    if (!this._board) return;
    const from = locateCard(this._board, event.detail.ticketId);
    if (!from) return;
    this.#drag = { ticketId: event.detail.ticketId, before: this._board, from, ending: false };
  };

  #onCardsChange = (event: CustomEvent<CardsChangeDetail>) => {
    if (!this._board) return;
    const { columnId, cards } = event.detail;
    this._board = { columns: this._board.columns.map((column) => (column.id === columnId ? { ...column, cards } : column)) };
  };

  #onDragEnd = async () => {
    const drag = this.#drag;
    if (!drag || drag.ending) return;
    drag.ending = true;

    // A cancelled drag (Esc, or released outside) is put back by the sorter a moment after it reports the end: look after that.
    await new Promise((resolve) => setTimeout(resolve));

    this.#drag = undefined;
    const to = this._board ? locateCard(this._board, drag.ticketId) : undefined;
    if (!this._board || !to || (to.columnId === drag.from.columnId && to.index === drag.from.index)) {
      this.#runPendingReload();
      return;
    }

    // The sorter has already shown the move; this makes the state exactly "the board before, with that one move applied".
    const expected = applyMove(drag.before, drag.ticketId, to.columnId, to.index);
    this._board = expected;

    this.#movesInFlight++;
    try {
      const result = await moveTicket(drag.ticketId, to.columnId, to.index);
      // The server counted the drop in its own list, which is not ours when someone else changed that column meanwhile.
      if (!matchesMoveResult(expected, result)) this.#reloadWanted = true;
    } catch (error) {
      this._board = drag.before;
      this.#reloadWanted = true;
      await this.#notify(describeError(this.localize.term('esattoDevOps_moveFailed'), error));
    } finally {
      this.#movesInFlight--;
      if (this.#movesInFlight === 0) this.#runPendingReload();
    }
  };

  // --- Rendering ------------------------------------------------------------------------------------------------------------------

  #renderToolbar() {
    return html`
      <div class="toolbar">
        <uui-input
          id="search"
          type="search"
          label=${this.localize.term('esattoDevOps_searchLabel')}
          placeholder=${this.localize.term('esattoDevOps_searchPlaceholder')}
          .value=${this._query}
          @input=${(event: InputEvent) => (this._query = (event.target as HTMLInputElement).value)}>
          <uui-icon name="icon-search" slot="prepend"></uui-icon>
        </uui-input>
        <uui-button
          id="settings"
          look="secondary"
          compact
          label=${this.localize.term('esattoDevOps_settings')}
          ?disabled=${!this._board}
          @click=${() => this.#openSettings()}>
          <uui-icon name="icon-settings"></uui-icon>
        </uui-button>
        <uui-button
          id="new-item-button"
          look="primary"
          label=${this.localize.term('esattoDevOps_newItem')}
          ?disabled=${!this._board}
          @click=${() => this.#startComposing()}></uui-button>
      </div>
    `;
  }

  #renderNewItemInput() {
    return html`<uui-input
      id="new-item"
      slot="compose"
      label=${this.localize.term('esattoDevOps_newItemLabel')}
      placeholder=${this.localize.term('esattoDevOps_newItemPlaceholder')}
      maxlength="200"
      ?disabled=${this._creating}
      @keydown=${this.#onNewItemKey}></uui-input>`;
  }

  #renderBoard(board: Board) {
    if (board.columns.length === 0) return html`<p class="state">${this.localize.term('esattoDevOps_noColumns')}</p>`;

    const filtering = this._query.trim() !== '';
    const visible = filterBoard(board, this._query);

    return html`<div class="columns" @card-open=${(event: CustomEvent<{ ticketId: number }>) => this.#openTicket(event.detail.ticketId)}>
      ${repeat(
        visible.columns,
        (column) => column.id,
        (column, index) => html`<esatto-devops-column
          .column=${column}
          .runs=${this._runs}
          .accent=${index}
          .sortable=${!filtering}
          @card-drag-start=${this.#onDragStart}
          @cards-change=${this.#onCardsChange}
          @card-drag-end=${this.#onDragEnd}>
          ${index === 0 && this._composing ? this.#renderNewItemInput() : nothing}
        </esatto-devops-column>`,
      )}
    </div>`;
  }

  override render() {
    let body;
    if (this._board) body = this.#renderBoard(this._board);
    else if (this._loadFailed)
      body = html`<div class="state">
        <p>${this.localize.term('esattoDevOps_loadFailed')}</p>
        <uui-button look="primary" label=${this.localize.term('esattoDevOps_tryAgain')} @click=${() => this.#load()}></uui-button>
      </div>`;
    else body = html`<div class="state"><uui-loader aria-label=${this.localize.term('esattoDevOps_loading')}></uui-loader></div>`;

    return html`${this.#renderToolbar()}${body}`;
  }

  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      height: 100%;
      padding: var(--uui-size-layout-1);
      gap: var(--uui-size-space-5);
      /* a soft wash of Umbraco's own selection colour at the top fades into the page background */
      background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--uui-color-selected) 7%, var(--uui-color-background)) 0,
        var(--uui-color-background) 320px
      );
    }

    .toolbar {
      display: flex;
      flex-wrap: wrap; /* a narrow window: the search keeps its width and the buttons go to the next line */
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      background: var(--uui-color-surface);
      border: 1px solid var(--uui-color-border);
      border-radius: 12px;
      box-shadow:
        0 1px 2px rgb(16 24 40 / 5%),
        0 2px 8px rgb(16 24 40 / 4%);
    }

    #search {
      flex: 1 1 220px;
      max-width: 420px;
    }

    /* uui-input puts the prepend slot flush against its border; give the magnifier the same breathing room the text has */
    #search uui-icon {
      margin-left: var(--uui-size-space-3);
    }

    #new-item-button {
      margin-left: auto; /* the primary action sits at the far end of the bar */
    }

    .columns {
      display: grid;
      grid-auto-flow: column;
      /* five columns fit from about 1350 px of window; with less (or more columns) the board scrolls sideways, with each column still readable */
      grid-auto-columns: minmax(240px, 1fr);
      gap: var(--uui-size-space-5);
      align-items: stretch; /* every column is as tall as the tallest, so a card can be dropped anywhere in it */
      flex: 1;
      overflow: auto;
      padding: 2px 2px var(--uui-size-space-4); /* room for the cards' shadows, which overflow would otherwise cut off */
    }

    .state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-layout-2);
    }

    /* a narrower window: the same board with less air around it, so more of it is on the screen */
    @media (max-width: 1100px) {
      :host {
        padding: var(--uui-size-space-5);
        gap: var(--uui-size-space-4);
      }

      .columns {
        gap: var(--uui-size-space-4);
      }
    }
  `;
}

export default EsattoDevOpsBoardViewElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-board-view': EsattoDevOpsBoardViewElement;
  }
}
