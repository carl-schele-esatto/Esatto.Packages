// The board settings dialog: add, rename, reorder and delete the board's columns.
//
// Rows are edited as a list (see column-draft.ts); Save sends the whole list: rows with an id are kept (and renamed), rows without one
// are new, positions follow the order, and a column left out is deleted (the server refuses that while it holds cards, and so does
// the delete button). The modal's value is { saved }: true after a successful save, so the board reloads.

import { css, customElement, html, nothing, repeat, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbModalBaseElement } from '@umbraco-cms/backoffice/modal';
import { UmbSorterController } from '@umbraco-cms/backoffice/sorter';
import { saveColumns } from './api.js';
import { canDelete, isChanged, moveRow, toDrafts, validateRows } from './column-draft.js';
import type { ColumnProblem, ColumnRow } from './column-draft.js';
import type { DevOpsBoardSettingsModalData, DevOpsBoardSettingsModalValue } from './modals.js';
import { describeError, isGone, notify } from './notify.js';

/** A row plus a client-side key, so a row keeps its identity while its name changes or it is dragged (new rows have no id yet). */
interface Row extends ColumnRow {
  key: number;
}

@customElement('esatto-devops-board-settings-modal')
export class EsattoDevOpsBoardSettingsModalElement extends UmbModalBaseElement<DevOpsBoardSettingsModalData, DevOpsBoardSettingsModalValue> {
  @state() private _rows: Row[] = [];
  @state() private _saving = false;
  @state() private _error?: string;

  /** The rows as the dialog opened, to tell whether anything changed. */
  #original: Row[] = [];
  #initialised = false;
  #nextKey = 1;

  #sorter = new UmbSorterController<Row, HTMLElement>(this, {
    getUniqueOfElement: (element) => element.dataset.key,
    getUniqueOfModel: (row) => String(row.key),
    identifier: 'Esatto.DevOps.ColumnRows',
    itemSelector: '.row',
    containerSelector: '.rows',
    handleSelector: '.handle',
    onChange: ({ model }) => (this._rows = model),
  });

  override willUpdate() {
    if (this.#initialised || !this.data) return;
    this.#initialised = true;
    this.#original = this.data.columns.map((column) => ({ key: this.#nextKey++, id: column.id, name: column.name, cardCount: column.cardCount }));
    this.#setRows(this.#original);
  }

  #setRows(rows: Row[]) {
    this._rows = rows;
    this.#sorter.setModel(rows);
  }

  // --- Editing --------------------------------------------------------------------------------------------------------------------

  #rename(key: number, name: string) {
    this.#setRows(this._rows.map((row) => (row.key === key ? { ...row, name } : row)));
  }

  #move(index: number, to: number) {
    this.#setRows(moveRow(this._rows, index, to));
  }

  #remove(key: number) {
    this.#setRows(this._rows.filter((row) => row.key !== key));
  }

  async #add() {
    const key = this.#nextKey++;
    this.#setRows([...this._rows, { key, id: null, name: '', cardCount: 0 }]);
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>(`.row[data-key="${key}"] .name`)?.focus();
  }

  async #save() {
    if (this._saving) return;
    this._saving = true;
    this._error = undefined;
    try {
      await saveColumns(toDrafts(this._rows));
      this.updateValue({ saved: true });
      this._submitModal();
    } catch (error) {
      if (isGone(error)) {
        // A column was removed by someone else while this dialog was open: close, and let the board show how it really is.
        await notify(this, 'danger', this.localize.term('esattoDevOps_columnGone'));
        this.updateValue({ saved: true });
        this._submitModal();
      } else {
        this._error = describeError(this.localize.term('esattoDevOps_saveColumnsFailed'), error);
      }
    } finally {
      this._saving = false;
    }
  }

  // --- Rendering ------------------------------------------------------------------------------------------------------------------

  #problemText(code: ColumnProblem): string {
    return this.localize.term(`esattoDevOps_problem${code}`);
  }

  #renderRow(row: Row, index: number, problem: ColumnProblem | undefined) {
    const deletable = canDelete(row, this._rows);
    const whyNot = row.cardCount > 0 ? this.localize.term('esattoDevOps_moveCardsFirst') : this.localize.term('esattoDevOps_lastColumn');

    return html`<div class="row" data-key=${row.key}>
      <uui-icon class="handle" name="icon-navigation" title=${this.localize.term('esattoDevOps_dragHandle')}></uui-icon>
      <div class="field">
        <uui-input
          class="name"
          label=${this.localize.term('esattoDevOps_columnName')}
          .value=${row.name}
          .error=${problem !== undefined}
          @input=${(event: InputEvent) => this.#rename(row.key, (event.target as HTMLInputElement).value)}></uui-input>
        ${problem ? html`<div class="problem" role="alert">${this.#problemText(problem)}</div>` : nothing}
      </div>
      <span class="count">${this.localize.term('esattoDevOps_cardsInColumn', row.cardCount)}</span>
      <uui-button class="up" compact look="secondary" label=${this.localize.term('esattoDevOps_moveUp')} ?disabled=${index === 0} @click=${() => this.#move(index, index - 1)}>
        <uui-icon name="icon-arrow-up"></uui-icon>
      </uui-button>
      <uui-button class="down" compact look="secondary" label=${this.localize.term('esattoDevOps_moveDown')} ?disabled=${index === this._rows.length - 1} @click=${() => this.#move(index, index + 1)}>
        <uui-icon name="icon-arrow-down"></uui-icon>
      </uui-button>
      <span class="delete-wrap" title=${deletable ? '' : whyNot}>
        <uui-button class="delete" compact look="secondary" color="danger" label=${this.localize.term('esattoDevOps_deleteColumn')} ?disabled=${!deletable} @click=${() => this.#remove(row.key)}>
          <uui-icon name="icon-trash"></uui-icon>
        </uui-button>
      </span>
    </div>`;
  }

  override render() {
    const problems = validateRows(this._rows);
    const problemAt = new Map(problems.map((found) => [found.index, found.code]));
    const canSave = problems.length === 0 && isChanged(this.#original, this._rows) && !this._saving;

    return html`<umb-body-layout headline=${this.localize.term('esattoDevOps_settingsHeadline')}>
      <p class="hint">${this.localize.term('esattoDevOps_settingsHint')}</p>
      ${this._error ? html`<uui-form-validation-message class="form-error" role="alert">${this._error}</uui-form-validation-message>` : nothing}
      <div class="rows">${repeat(this._rows, (row) => row.key, (row, index) => this.#renderRow(row, index, problemAt.get(index)))}</div>
      <uui-button id="add" look="placeholder" label=${this.localize.term('esattoDevOps_addColumn')} @click=${() => this.#add()}></uui-button>
      <div slot="actions">
        <uui-button id="cancel" look="secondary" label=${this.localize.term('esattoDevOps_cancel')} @click=${this._rejectModal}></uui-button>
        <uui-button
          id="save"
          look="primary"
          color="positive"
          label=${this.localize.term('esattoDevOps_save')}
          ?disabled=${!canSave}
          .state=${this._saving ? 'waiting' : undefined}
          @click=${() => this.#save()}></uui-button>
      </div>
    </umb-body-layout>`;
  }

  static override styles = css`
    :host {
      display: block;
    }

    .hint {
      margin-top: 0;
      color: var(--uui-color-text-alt);
    }

    .form-error {
      display: block;
      margin-bottom: var(--uui-size-space-4);
    }

    .rows {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      margin-bottom: var(--uui-size-space-4);
    }

    .row {
      display: flex;
      align-items: flex-start;
      gap: var(--uui-size-space-3);
    }

    .handle {
      margin-top: var(--uui-size-space-3);
      cursor: grab;
      color: var(--uui-color-text-alt);
    }

    .field {
      flex: 1;
      min-width: 0;
    }

    .name {
      width: 100%;
    }

    .problem {
      margin-top: var(--uui-size-space-1);
      font-size: var(--uui-type-small-size);
      color: var(--uui-color-danger);
    }

    .count {
      margin-top: var(--uui-size-space-3);
      min-width: 70px;
      font-size: var(--uui-type-small-size);
      color: var(--uui-color-text-alt);
    }

    #add {
      width: 100%;
    }
  `;
}

export default EsattoDevOpsBoardSettingsModalElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-board-settings-modal': EsattoDevOpsBoardSettingsModalElement;
  }
}
