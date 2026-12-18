// The ticket side panel: one ticket's fields, its column, and its discussion.
//
// Fields (title, status, priority, effort, assignee, tags, description, acceptance criteria) are edited as a draft (see ticket-form.ts); Save is enabled only while the draft differs from what was last loaded or saved.
// Changing the Column dropdown moves the ticket at once (to the top of that column). Delete and closing with unsaved edits both ask first.
// The modal's value is { changed }: true once anything that shows on the board was saved, moved or deleted. A 404 from anywhere (the
// ticket, column or a comment is gone) shows a notification and closes the modal as changed, so the board reloads.

import { css, customElement, html, nothing, repeat, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbModalBaseElement, umbConfirmModal } from '@umbraco-cms/backoffice/modal';
import {
  NEEDS_CHANGES_MAX_LENGTH,
  availableActions,
  handLabelKey,
  isWebAddress,
  needsChangesValid,
  runForRole,
  showsDeliverySection,
  stateLabelKey,
  stateTone,
  testLinksOf,
} from './agent.js';
import type { AgentAction, AgentRun } from './agent.js';
import { deliveryPillStyles } from './agent-style.js';
import {
  allowOnTest,
  approveChange,
  deleteTicket,
  getAgentMe,
  getAgentRun,
  getBoard,
  getTicket,
  getUsers,
  handToClaude,
  moveTicket,
  sendBackForChanges,
  takeOffTest,
  updateTicket,
} from './api.js';
import type { Comment, DevOpsUser, Ticket } from './api.js';
import { hueOf } from './board-style.js';
import { knownTags, normalizeTags, suggestTags } from './board-model.js';
import './devops-comments.element.js';
import './devops-rich-text-input.element.js';
import type { DevOpsTicketModalData, DevOpsTicketModalValue } from './modals.js';
import { describeError, isGone, notify } from './notify.js';
import { EFFORT_POINTS, NO_EFFORT, isEffortPoints } from './effort.js';
import { NO_PRIORITY, PRIORITIES, isPriority, priorityTextKey } from './priority.js';
import { STATUSES, isStatus, statusTextKey } from './status.js';
import { MAX_PICTURES_PER_FIELD } from './pictures.js';
import { exceedsPictureLimit, isDirty, toDraft, toEdit, withKnownAssignee } from './ticket-form.js';
import type { TicketDraft } from './ticket-form.js';

/** uui-modal asks to close (Esc, backdrop, its own close button) by dispatching this cancelable event on its own element. */
const UUI_MODAL_CLOSE = 'uui:modal-close';

/** What each action that needs no words from the person calls. "Needs changes" has its own path: it sends what the client wrote. */
const ACTION_CALLS: Record<Exclude<AgentAction, 'needsChanges'>, (ticketId: number) => Promise<AgentRun>> = {
  hand: handToClaude,
  approve: approveChange,
  allowTest: allowOnTest,
  takeOff: takeOffTest,
};

interface ColumnOption {
  id: number;
  name: string;
}

@customElement('esatto-devops-ticket-modal')
export class EsattoDevOpsTicketModalElement extends UmbModalBaseElement<DevOpsTicketModalData, DevOpsTicketModalValue> {
  @state() private _ticket?: Ticket;
  /** What the form showed when it was last loaded or saved. */
  @state() private _original?: TicketDraft;
  @state() private _draft?: TicketDraft;
  @state() private _users: DevOpsUser[] = [];
  @state() private _columns: ColumnOption[] = [];
  @state() private _loadFailed = false;
  @state() private _saving = false;
  @state() private _orphanAssignee = false;
  @state() private _error?: string;
  @state() private _tagText = '';
  /** Every tag on the board, most used first: what the tag box suggests from. */
  @state() private _knownTags: string[] = [];
  /** Whether the suggestion list is showing: it opens when the tag box gets focus or text is typed, and closes once a tag is added. */
  @state() private _suggestionsOpen = false;
  /** The highlighted suggestion (moved with the arrow keys), or -1 when none is. */
  @state() private _suggestion = -1;

  // Delivery: where the change is in the agent loop, and what this person can do about it.
  @state() private _isEsatto = false;
  /** undefined: not read yet; null: the ticket has no run. */
  @state() private _run?: AgentRun | null;
  @state() private _deliveryFailed = false;
  @state() private _acting?: AgentAction;
  @state() private _deliveryError?: string;
  @state() private _sendBackOpen = false;
  @state() private _sendBackText = '';

  #modalElement?: HTMLElement;
  #closing = false;

  // --- Lifecycle ------------------------------------------------------------------------------------------------------------------

  override connectedCallback() {
    super.connectedCallback();
    // Esc and a click on the backdrop close the modal without going through our Close button. Listening first (capture) lets us hold
    // that close back, ask about the unsaved edits, and close ourselves if the answer is yes.
    this.#modalElement = this.#findModalElement();
    this.#modalElement?.addEventListener(UUI_MODAL_CLOSE, this.#onCloseRequested, { capture: true });
    void this.#load();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.#modalElement?.removeEventListener(UUI_MODAL_CLOSE, this.#onCloseRequested, { capture: true });
  }

  #findModalElement(): HTMLElement | undefined {
    let node: Node | null = this;
    while (node) {
      if (node instanceof HTMLElement && /^UUI-MODAL-(SIDEBAR|DIALOG)$/.test(node.tagName)) return node;
      node = node.parentNode ?? null;
      if (node instanceof ShadowRoot) node = node.host;
    }
    return undefined;
  }

  async #load() {
    const ticketId = this.data?.ticketId;
    if (ticketId === undefined) return;

    void this.#loadDelivery(ticketId); // beside the form: the form does not wait for it, and does not fail with it

    try {
      const [ticket, users, board] = await Promise.all([getTicket(ticketId), getUsers(), getBoard()]);
      this._users = users;
      this._columns = board.columns.map((column) => ({ id: column.id, name: column.name }));
      this._knownTags = knownTags(board);
      this.#apply(ticket);
    } catch (error) {
      if (isGone(error)) await this.#gone();
      else this._loadFailed = true;
    }
  }

  /** Who is asking and where the ticket is in the loop. A failure says so in the section; the form is not touched. */
  async #loadDelivery(ticketId: number) {
    try {
      const [me, run] = await Promise.all([getAgentMe(), getAgentRun(ticketId)]);
      this._isEsatto = me.isEsatto;
      this._run = run;
      this._deliveryFailed = false;
    } catch (error) {
      if (!isGone(error)) this._deliveryFailed = true; // a gone ticket is the form's to report
    }
  }

  /** Makes `ticket` the loaded state: the form shows it and nothing counts as edited. */
  #apply(ticket: Ticket) {
    const loaded = toDraft(ticket);
    const draft = withKnownAssignee(loaded, this._users.map((user) => user.key));
    this._orphanAssignee = draft.assigneeKey !== loaded.assigneeKey;
    this._ticket = ticket;
    // An assignee who is no longer a user is shown as unassigned from the start, so it is not an "edit" and saving clears it.
    this._original = draft;
    this._draft = { ...draft, tags: [...draft.tags] };
  }

  // --- Closing --------------------------------------------------------------------------------------------------------------------

  get #dirty(): boolean {
    return !!this._original && !!this._draft && isDirty(this._original, this._draft);
  }

  #onCloseRequested = (event: Event) => {
    if (this.#closing || !this.#dirty) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    void this.#requestClose();
  };

  /** Closes the modal; with unsaved edits, only after the user agrees to lose them. */
  async #requestClose() {
    if (this.#dirty) {
      try {
        await umbConfirmModal(this, {
          headline: this.localize.term('esattoDevOps_discardHeadline'),
          content: this.localize.term('esattoDevOps_discardBody'),
          color: 'warning',
          confirmLabel: this.localize.term('esattoDevOps_discardConfirm'),
          cancelLabel: this.localize.term('esattoDevOps_keepEditing'),
        });
      } catch {
        return; // keep editing
      }
    }
    this.#closing = true;
    this._submitModal();
  }

  /** The ticket, column or comment is gone: say so and close as changed so the board reloads. */
  async #gone() {
    if (this.#closing) return;
    this.#closing = true;
    this.updateValue({ changed: true });
    await notify(this, 'danger', this.localize.term('esattoDevOps_goneMessage'));
    this._submitModal();
  }

  // --- Editing --------------------------------------------------------------------------------------------------------------------

  #edit(change: Partial<TicketDraft>) {
    if (this._draft) this._draft = { ...this._draft, ...change };
  }

  #addTags(raw: string) {
    if (!this._draft) return;
    const parts = raw.split(',');
    this.#edit({ tags: normalizeTags([...this._draft.tags, ...parts]) });
    this._tagText = '';
    this._suggestion = -1;
    // The box keeps its focus after a tag is added; the list would stay and cover the fields below, so it waits for the next keystroke.
    this._suggestionsOpen = false;
  }

  /** The tags offered under the tag box: those on the board that this ticket does not have, matching what is typed. */
  get #suggestions(): string[] {
    return this._draft && this._suggestionsOpen ? suggestTags(this._knownTags, this._draft.tags, this._tagText) : [];
  }

  #removeTag(tag: string) {
    if (this._draft) this.#edit({ tags: this._draft.tags.filter((existing) => existing !== tag) });
  }

  #onTagKey(event: KeyboardEvent) {
    const suggestions = this.#suggestions;

    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !this._suggestionsOpen) {
      event.preventDefault();
      this._suggestionsOpen = true; // asking for the list shows it; the next arrow key moves through it
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (suggestions.length === 0) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this._suggestion = (this._suggestion + step + suggestions.length) % suggestions.length;
    } else if (event.key === 'Escape' && suggestions.length > 0) {
      // closes the list, not the panel
      event.preventDefault();
      event.stopPropagation();
      this._suggestionsOpen = false;
    } else if (event.key === 'Enter' && this._suggestion >= 0 && suggestions[this._suggestion] !== undefined) {
      event.preventDefault();
      this.#addTags(suggestions[this._suggestion]);
    } else if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      this.#addTags((event.target as HTMLInputElement).value);
    }
  }

  #onTagInput(event: InputEvent) {
    this._tagText = (event.target as HTMLInputElement).value;
    this._suggestion = -1;
    this._suggestionsOpen = true;
  }

  async #save() {
    const ticket = this._ticket;
    const draft = this._draft;
    if (!ticket || !draft || this._saving || !this.#dirty) return;

    if (draft.title.trim() === '') {
      this._error = this.localize.term('esattoDevOps_titleRequired');
      return;
    }

    if (exceedsPictureLimit(draft)) {
      this._error = this.localize.term('esattoDevOps_pictureTooMany', MAX_PICTURES_PER_FIELD);
      return;
    }

    this._saving = true;
    this._error = undefined;
    try {
      const saved = await updateTicket(ticket.id, toEdit(draft));
      this.#apply({ ...saved, comments: this._ticket?.comments ?? saved.comments });
      this.updateValue({ changed: true });
      await notify(this, 'positive', this.localize.term('esattoDevOps_saved'));
    } catch (error) {
      if (isGone(error)) await this.#gone();
      else this._error = describeError(this.localize.term('esattoDevOps_saveFailed'), error);
    } finally {
      this._saving = false;
    }
  }

  async #changeColumn(columnId: number) {
    const ticket = this._ticket;
    if (!ticket || columnId === ticket.columnId) return;

    this._error = undefined;
    try {
      await moveTicket(ticket.id, columnId, 0);
      this._ticket = { ...ticket, columnId };
      this.updateValue({ changed: true });
    } catch (error) {
      if (isGone(error)) await this.#gone();
      else this._error = describeError(this.localize.term('esattoDevOps_columnChangeFailed'), error);
    }
  }

  async #delete() {
    const ticket = this._ticket;
    if (!ticket) return;

    try {
      await umbConfirmModal(this, {
        headline: this.localize.term('esattoDevOps_deleteTicketHeadline', ticket.id),
        content: this.localize.term('esattoDevOps_deleteTicketBody', ticket.id),
        color: 'danger',
        confirmLabel: this.localize.term('esattoDevOps_deleteTicketConfirm'),
        cancelLabel: this.localize.term('esattoDevOps_cancel'),
      });
    } catch {
      return; // not confirmed
    }

    try {
      await deleteTicket(ticket.id);
      this.#closing = true;
      this.updateValue({ changed: true });
      this._submitModal();
    } catch (error) {
      if (isGone(error)) await this.#gone();
      else this._error = describeError(this.localize.term('esattoDevOps_deleteFailed'), error);
    }
  }

  // --- Delivery -------------------------------------------------------------------------------------------------------------------

  async #act(action: Exclude<AgentAction, 'needsChanges'>) {
    const ticket = this._ticket;
    if (!ticket || this._acting) return;
    if (action === 'approve' && !(await this.#confirmApprove())) return;

    await this.#perform(action, () => ACTION_CALLS[action](ticket.id));
  }

  /** The client's OK publishes the change on the live site, so it is asked for twice. */
  async #confirmApprove(): Promise<boolean> {
    try {
      await umbConfirmModal(this, {
        headline: this.localize.term('esattoDevOps_agentApproveHeadline'),
        content: this.localize.term('esattoDevOps_agentApproveBody'),
        color: 'positive',
        confirmLabel: this.localize.term('esattoDevOps_agentApproveConfirm'),
        cancelLabel: this.localize.term('esattoDevOps_agentCancel'),
      });
      return true;
    } catch {
      return false; // not confirmed
    }
  }

  async #sendBack() {
    const ticket = this._ticket;
    if (!ticket || this._acting || !needsChangesValid(this._sendBackText)) return;

    const text = this._sendBackText.trim();
    if (await this.#perform('needsChanges', () => sendBackForChanges(ticket.id, text))) {
      this._sendBackOpen = false;
      this._sendBackText = '';
      await this.#refreshComments(ticket.id); // what the client wrote is now a comment on the ticket
    }
  }

  /** Does one action, shows the run it answers with, and says what happened. Answers whether it went through. */
  async #perform(action: AgentAction, call: () => Promise<AgentRun>): Promise<boolean> {
    this._acting = action;
    this._deliveryError = undefined;
    try {
      this._run = await call();
      this.updateValue({ changed: true }); // the card on the board shows the state
      await notify(this, 'positive', this.localize.term(`esattoDevOps_agentActionDone_${action}`));
      return true;
    } catch (error) {
      if (isGone(error)) {
        await this.#gone();
      } else {
        this._deliveryError = describeError(this.localize.term('esattoDevOps_agentActionFailed'), error);
        if (this._ticket) await this.#loadDelivery(this._ticket.id); // someone else may have moved it: show how it is now
      }
      return false;
    } finally {
      this._acting = undefined;
    }
  }

  async #refreshComments(ticketId: number) {
    try {
      const fresh = await getTicket(ticketId);
      if (this._ticket) this._ticket = { ...this._ticket, comments: fresh.comments };
    } catch {
      // the comments show up the next time the ticket is opened
    }
  }

  #renderDelivery() {
    if (this._deliveryFailed) return html`<p class="delivery-failed" role="alert">${this.localize.term('esattoDevOps_agentLoadFailed')}</p>`;
    if (this._run === undefined) return nothing; // not read yet

    const run = this._run ? runForRole(this._run, this._isEsatto) : null;
    if (!showsDeliverySection(run, this._isEsatto)) return nothing;

    const actions = availableActions(run, this._isEsatto);
    const sendingBack = this._sendBackOpen && actions.includes('needsChanges'); // the box is the one thing to do while it is open
    const links = run ? testLinksOf(run) : [];
    const showsPullRequest = this._isEsatto && run !== null && run.prNumber !== null;
    const showsCost = this._isEsatto && run !== null && run.costUsd !== null;

    return html`<section class="delivery" aria-label=${this.localize.term('esattoDevOps_agentHeading')}>
      <div class="delivery-head">
        <span class="delivery-title">${this.localize.term('esattoDevOps_agentHeading')}</span>
        ${run
          ? html`<span id="delivery-state" class=${`delivery-pill ${stateTone(run.state)}`}>
              <span class="dot" aria-hidden="true"></span>${this.localize.term(stateLabelKey(run.state))}
            </span>`
          : nothing}
      </div>
      ${run === null ? html`<p class="delivery-note">${this.localize.term('esattoDevOps_agentNotHanded')}</p>` : nothing}
      ${run?.reason ? html`<p id="delivery-reason" class="delivery-note">${run.reason}</p>` : nothing}
      ${run?.summarySv
        ? html`<h4>${this.localize.term('esattoDevOps_agentSummaryHeading')}</h4><p id="delivery-summary" class="delivery-summary">${run.summarySv}</p>`
        : nothing}
      ${links.length > 0
        ? html`<h4>${this.localize.term('esattoDevOps_agentTestLinksHeading')}</h4>
            <ul class="delivery-links">
              ${repeat(links, (link) => link, (link) => html`<li><a href=${link} target="_blank" rel="noopener noreferrer">${link}</a></li>`)}
            </ul>`
        : nothing}
      ${run?.clientOk ? html`<p id="delivery-approved" class="delivery-ok">${this.localize.term('esattoDevOps_agentApproved')}</p>` : nothing}
      ${showsPullRequest || showsCost
        ? html`<p class="delivery-meta">
            ${showsPullRequest && run?.prUrl && isWebAddress(run.prUrl)
              ? html`<a href=${run.prUrl} target="_blank" rel="noopener noreferrer">${this.localize.term('esattoDevOps_agentPullRequest', run.prNumber ?? '')}</a>`
              : showsPullRequest
                ? this.localize.term('esattoDevOps_agentPullRequest', run?.prNumber ?? '')
                : nothing}
            ${showsCost && run?.costUsd !== null && run?.costUsd !== undefined ? html`<span>${this.localize.term('esattoDevOps_agentCost', run.costUsd.toFixed(2))}</span>` : nothing}
          </p>`
        : nothing}
      ${this._deliveryError ? html`<uui-form-validation-message class="delivery-error" role="alert">${this._deliveryError}</uui-form-validation-message>` : nothing}
      ${sendingBack ? this.#renderSendBack() : nothing}
      ${actions.length > 0 && !sendingBack ? html`<div class="delivery-actions">${repeat(actions, (action) => action, (action) => this.#renderAction(action, run))}</div>` : nothing}
    </section>`;
  }

  #renderSendBack() {
    return html`<div class="send-back">
      <label for="send-back-text">${this.localize.term('esattoDevOps_agentNeedsChangesLabel')}</label>
      <uui-textarea
        id="send-back-text"
        label=${this.localize.term('esattoDevOps_agentNeedsChangesLabel')}
        placeholder=${this.localize.term('esattoDevOps_agentNeedsChangesPlaceholder')}
        maxlength=${NEEDS_CHANGES_MAX_LENGTH}
        .value=${this._sendBackText}
        @input=${(event: InputEvent) => (this._sendBackText = (event.target as HTMLTextAreaElement).value)}></uui-textarea>
      <div class="send-back-buttons">
        <uui-button
          id="send-back"
          look="primary"
          label=${this.localize.term('esattoDevOps_agentSendBack')}
          ?disabled=${!needsChangesValid(this._sendBackText) || !!this._acting}
          .state=${this._acting === 'needsChanges' ? 'waiting' : undefined}
          @click=${() => this.#sendBack()}></uui-button>
        <uui-button
          id="send-back-cancel"
          look="outline"
          label=${this.localize.term('esattoDevOps_agentCancel')}
          ?disabled=${!!this._acting}
          @click=${() => {
            this._sendBackOpen = false;
            this._sendBackText = '';
          }}></uui-button>
      </div>
    </div>`;
  }

  #renderAction(action: AgentAction, run: AgentRun | null) {
    const busy = this._acting !== undefined;
    const waiting = this._acting === action ? 'waiting' : undefined;

    switch (action) {
      case 'approve':
        return html`<uui-button id="agent-approve" look="primary" color="positive" label=${this.localize.term('esattoDevOps_agentApprove')} ?disabled=${busy} .state=${waiting} @click=${() => this.#act('approve')}></uui-button>`;
      case 'needsChanges':
        return html`<uui-button id="agent-needs-changes" look="outline" label=${this.localize.term('esattoDevOps_agentNeedsChanges')} ?disabled=${busy || this._sendBackOpen} @click=${() => (this._sendBackOpen = true)}></uui-button>`;
      case 'hand':
        return html`<uui-button id="agent-hand" look="primary" label=${this.localize.term(handLabelKey(run))} ?disabled=${busy} .state=${waiting} @click=${() => this.#act('hand')}></uui-button>`;
      case 'allowTest':
        return html`<uui-button id="agent-allow-test" look="outline" label=${this.localize.term('esattoDevOps_agentAllowTest')} ?disabled=${busy} .state=${waiting} @click=${() => this.#act('allowTest')}></uui-button>`;
      case 'takeOff':
        return html`<uui-button id="agent-take-off" look="outline" color="danger" label=${this.localize.term('esattoDevOps_agentTakeOff')} ?disabled=${busy} .state=${waiting} @click=${() => this.#act('takeOff')}></uui-button>`;
    }
  }

  #onCommentsChanged(event: CustomEvent<{ comments: Comment[] }>) {
    // Comments are not shown on the board, so this keeps the panel's copy current without marking the board as changed.
    if (this._ticket) this._ticket = { ...this._ticket, comments: event.detail.comments };
  }

  // --- Rendering ------------------------------------------------------------------------------------------------------------------

  #renderTags(draft: TicketDraft) {
    return html`<div class="tags">
      ${repeat(
        draft.tags,
        (tag) => tag,
        (tag) => html`<uui-tag class="tag" look="secondary">
          ${tag}
          <button type="button" class="remove-tag" aria-label=${this.localize.term('esattoDevOps_removeTag', tag)} @click=${() => this.#removeTag(tag)}>×</button>
        </uui-tag>`,
      )}
      <div class="tag-entry">
        <uui-input
          id="tag-input"
          label=${this.localize.term('esattoDevOps_tagsLabel')}
          placeholder=${this.localize.term('esattoDevOps_tagsPlaceholder')}
          maxlength="30"
          .value=${this._tagText}
          @input=${this.#onTagInput}
          @focusin=${() => (this._suggestionsOpen = true)}
          @keydown=${this.#onTagKey}
          @blur=${() => {
            this._suggestionsOpen = false;
            if (this._tagText.trim() !== '') this.#addTags(this._tagText);
          }}></uui-input>
        ${this.#renderSuggestions()}
      </div>
    </div>`;
  }

  #renderSuggestions() {
    const suggestions = this.#suggestions;
    if (suggestions.length === 0) return nothing;

    // mousedown would move the focus out of the tag box, which adds what is typed as a tag before the click lands: keep the focus there
    return html`<div class="suggestions" role="listbox" aria-label=${this.localize.term('esattoDevOps_tagSuggestions')} @mousedown=${(event: Event) => event.preventDefault()}>
      ${repeat(
        suggestions,
        (tag) => tag,
        (tag, index) => html`<button type="button" role="option" class=${index === this._suggestion ? 'active' : ''} aria-selected=${index === this._suggestion} @click=${() => this.#addTags(tag)}>
          <span class="dot" style="--h: ${hueOf(tag)}"></span>${tag}
        </button>`,
      )}
    </div>`;
  }

  #renderForm(ticket: Ticket, draft: TicketDraft) {
    const assignees = [
      { name: this.localize.term('esattoDevOps_unassigned'), value: '', selected: draft.assigneeKey === null },
      ...this._users.map((user) => ({ name: user.name, value: user.key, selected: user.key === draft.assigneeKey })),
    ];
    const known = STATUSES.map((status) => ({ name: this.localize.term(statusTextKey(status)), value: status, selected: status === draft.status }));
    // A status this client does not know (set by a newer version) is shown as it is, so the box never claims another one.
    const statuses = isStatus(draft.status) ? known : [...known, { name: draft.status, value: draft.status, selected: true }];
    const efforts = [
      { name: this.localize.term('esattoDevOps_effortNone'), value: String(NO_EFFORT), selected: draft.effort === NO_EFFORT },
      ...EFFORT_POINTS.map((points) => ({ name: String(points), value: String(points), selected: points === draft.effort })),
    ];
    // A size this client does not know (from a newer scale) is shown as it is, so the box never claims another one.
    if (draft.effort !== NO_EFFORT && !isEffortPoints(draft.effort)) efforts.push({ name: String(draft.effort), value: String(draft.effort), selected: true });
    const priorities = [
      { name: this.localize.term('esattoDevOps_priorityNone'), value: String(NO_PRIORITY), selected: draft.priority === NO_PRIORITY },
      ...PRIORITIES.map((level) => ({ name: this.localize.term(priorityTextKey(level)), value: String(level), selected: level === draft.priority })),
    ];
    // A priority this client does not know (from a newer scale) is shown as it is, so the box never claims another one.
    if (draft.priority !== NO_PRIORITY && !isPriority(draft.priority)) priorities.push({ name: String(draft.priority), value: String(draft.priority), selected: true });
    const columns = this._columns.map((column) => ({ name: column.name, value: String(column.id), selected: column.id === ticket.columnId }));

    return html`
      ${this.#renderDelivery()}
      ${this._error ? html`<uui-form-validation-message class="form-error" role="alert">${this._error}</uui-form-validation-message>` : nothing}

      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_titleLabel')} mandatory>
        <uui-input
          id="title"
          slot="editor"
          label=${this.localize.term('esattoDevOps_titleLabel')}
          maxlength="255"
          .value=${draft.title}
          @input=${(event: InputEvent) => this.#edit({ title: (event.target as HTMLInputElement).value })}></uui-input>
      </umb-property-layout>

      <div class="field-grid">
      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_columnLabel')}>
        <uui-select
          id="column"
          slot="editor"
          label=${this.localize.term('esattoDevOps_columnLabel')}
          .options=${columns}
          @change=${(event: Event) => this.#changeColumn(Number((event.target as HTMLSelectElement).value))}></uui-select>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_statusLabel')}>
        <uui-select
          id="status"
          slot="editor"
          label=${this.localize.term('esattoDevOps_statusLabel')}
          .options=${statuses}
          @change=${(event: Event) => this.#edit({ status: (event.target as HTMLSelectElement).value })}></uui-select>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_priorityLabel')}>
        <uui-select
          id="priority"
          slot="editor"
          label=${this.localize.term('esattoDevOps_priorityLabel')}
          .options=${priorities}
          @change=${(event: Event) => this.#edit({ priority: Number((event.target as HTMLSelectElement).value) })}></uui-select>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_effortLabel')}>
        <uui-select
          id="effort"
          slot="editor"
          label=${this.localize.term('esattoDevOps_effortLabel')}
          .options=${efforts}
          @change=${(event: Event) => this.#edit({ effort: Number((event.target as HTMLSelectElement).value) })}></uui-select>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_assigneeLabel')} description=${this._orphanAssignee ? this.localize.term('esattoDevOps_orphanAssignee') : ''}>
        <uui-select
          id="assignee"
          slot="editor"
          label=${this.localize.term('esattoDevOps_assigneeLabel')}
          .options=${assignees}
          @change=${(event: Event) => this.#edit({ assigneeKey: (event.target as HTMLSelectElement).value || null })}></uui-select>
      </umb-property-layout>
      </div>

      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_tagsLabel')}>
        <div slot="editor">${this.#renderTags(draft)}</div>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_descriptionLabel')}>
        <esatto-devops-rich-text-input
          id="description"
          slot="editor"
          label=${this.localize.term('esattoDevOps_descriptionLabel')}
          .value=${draft.description}
          @change=${(event: CustomEvent<string>) => this.#edit({ description: event.detail })}></esatto-devops-rich-text-input>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term('esattoDevOps_acceptanceLabel')}>
        <esatto-devops-rich-text-input
          id="acceptance"
          slot="editor"
          label=${this.localize.term('esattoDevOps_acceptanceLabel')}
          .value=${draft.acceptanceCriteria}
          @change=${(event: CustomEvent<string>) => this.#edit({ acceptanceCriteria: event.detail })}></esatto-devops-rich-text-input>
      </umb-property-layout>

      <esatto-devops-comments
        .ticketId=${ticket.id}
        .comments=${ticket.comments}
        @changed=${this.#onCommentsChanged}
        @gone=${() => this.#gone()}></esatto-devops-comments>
    `;
  }

  override render() {
    const ticket = this._ticket;
    const draft = this._draft;
    const headline = this.localize.term('esattoDevOps_ticketHeadline', this.data?.ticketId ?? '');

    return html`<umb-body-layout headline=${headline}>
      ${ticket && draft
        ? this.#renderForm(ticket, draft)
        : this._loadFailed
          ? html`<p class="load-failed">${this.localize.term('esattoDevOps_ticketLoadFailed')}</p>`
          : html`<div class="loading"><uui-loader></uui-loader></div>`}
      <div slot="actions">
        <uui-button id="delete" look="secondary" color="danger" label=${this.localize.term('esattoDevOps_delete')} ?disabled=${!ticket} @click=${() => this.#delete()}></uui-button>
        <uui-button id="close" look="secondary" label=${this.localize.term('esattoDevOps_close')} @click=${() => this.#requestClose()}></uui-button>
        <uui-button
          id="save"
          look="primary"
          color="positive"
          label=${this.localize.term('esattoDevOps_save')}
          ?disabled=${!this.#dirty || this._saving}
          .state=${this._saving ? 'waiting' : undefined}
          @click=${() => this.#save()}></uui-button>
      </div>
    </umb-body-layout>`;
  }

  static override styles = [
    deliveryPillStyles,
    css`
    /* Fill the side panel. umb-body-layout is height:100% with its content in a scroll container, so it only scrolls when
       this host has a real height; with the auto height of a plain display:block the layout grew to the form's full height,
       nothing scrolled and the Save/Close buttons ended up below the visible panel. */
    :host {
      display: block;
      height: 100%;
    }

    .loading,
    .load-failed {
      padding: var(--uui-size-layout-1);
      text-align: center;
    }

    umb-property-layout {
      --uui-size-layout-1: var(--uui-size-space-5);
    }

    /* Column, Status, Priority, Effort and Assignee, two to a row. Each cell is narrower than umb-property-layout's 700px
       breakpoint, so its label sits above the field. minmax(0, 1fr) lets a cell shrink below its select's natural width. */
    .field-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: var(--uui-size-layout-2);
    }

    uui-input,
    uui-select {
      width: 100%;
    }

    /* Delivery: where the change is, and what to do about it; first in the panel, because for a client it is the reason to open it. */
    .delivery {
      display: grid;
      gap: var(--uui-size-space-3);
      margin-bottom: var(--uui-size-layout-1);
      padding: var(--uui-size-space-5);
      border: 1px solid var(--uui-color-border);
      border-radius: 10px;
      background: var(--uui-color-surface-alt);
    }

    .delivery-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--uui-size-space-3);
    }

    .delivery-title {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--uui-color-text-alt);
    }

    .delivery h4 {
      margin: var(--uui-size-space-2) 0 0;
      font-size: var(--uui-type-small-size);
      color: var(--uui-color-text-alt);
    }

    .delivery p,
    .delivery ul {
      margin: 0;
    }

    .delivery-links {
      padding-left: var(--uui-size-space-5);
      overflow-wrap: anywhere;
    }

    .delivery-summary,
    .delivery-note {
      overflow-wrap: anywhere;
    }

    .delivery-note {
      color: var(--uui-color-text-alt);
    }

    .delivery-ok {
      color: var(--uui-color-positive);
      font-weight: 600;
    }

    .delivery-meta {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-4);
      font-size: var(--uui-type-small-size);
      color: var(--uui-color-text-alt);
    }

    .delivery-actions,
    .send-back-buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-3);
    }

    .send-back {
      display: grid;
      gap: var(--uui-size-space-3);
    }

    .send-back label {
      font-weight: 600;
    }

    .delivery-failed {
      margin: 0 0 var(--uui-size-layout-1);
      color: var(--uui-color-danger);
    }

    .form-error {
      display: block;
      margin-bottom: var(--uui-size-space-4);
    }

    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
      align-items: center;
    }

    .tag-entry {
      position: relative;
      flex: 1;
      min-width: 160px;
    }

    .suggestions {
      position: absolute;
      z-index: 10;
      inset: calc(100% + 4px) 0 auto 0;
      display: flex;
      flex-direction: column;
      max-height: 240px;
      overflow-y: auto;
      padding: var(--uui-size-space-1);
      background: var(--uui-color-surface);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      box-shadow: 0 6px 16px rgb(16 24 40 / 16%);
    }

    .suggestions button {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border: 0;
      border-radius: var(--uui-border-radius);
      background: none;
      color: var(--uui-color-text);
      cursor: pointer;
      font: inherit;
      text-align: left;
    }

    .suggestions button:hover,
    .suggestions button.active {
      background: var(--uui-color-surface-emphasis);
    }

    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: hsl(var(--h) 75% 50%);
    }

    .remove-tag {
      margin-left: var(--uui-size-space-2);
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      cursor: pointer;
      font: inherit;
    }

    esatto-devops-comments {
      margin-top: var(--uui-size-layout-1);
    }
  `,
  ];
}

export default EsattoDevOpsTicketModalElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-ticket-modal': EsattoDevOpsTicketModalElement;
  }
}
