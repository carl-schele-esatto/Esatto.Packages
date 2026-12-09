// The discussion on a ticket: the comments with author, time and "edited"; an add box; and, on the user's own comments only
// (`canModify`, decided by the server), Edit (in place, Save / Cancel) and Delete (after a confirmation).
//
// Comment text is plain text: it is always rendered as text, never as HTML.
//
// Events (bubble):
//   changed { comments }   a comment was added, edited or deleted
//   gone                   the server said 404: the ticket or the comment no longer exists

import { css, customElement, html, nothing, property, repeat, state } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';
import { umbConfirmModal } from '@umbraco-cms/backoffice/modal';
import { addComment, deleteComment, editComment } from './api.js';
import type { Comment } from './api.js';
import { describeError, isGone } from './notify.js';

const MAX_LENGTH = 4000;

@customElement('esatto-devops-comments')
export class EsattoDevOpsCommentsElement extends UmbLitElement {
  @property({ type: Number })
  ticketId = 0;

  @property({ attribute: false })
  comments: Comment[] = [];

  @state() private _newText = '';
  @state() private _editingId?: number;
  @state() private _editText = '';
  @state() private _busy = false;
  @state() private _error?: string;

  // --- Actions --------------------------------------------------------------------------------------------------------------------

  /** Runs one server call; a 404 is announced as `gone`, any other failure is shown under the discussion. */
  async #run(failureText: string, work: () => Promise<Comment[]>): Promise<boolean> {
    if (this._busy) return false;
    this._busy = true;
    this._error = undefined;
    try {
      this.comments = await work();
      this.dispatchEvent(new CustomEvent<{ comments: Comment[] }>('changed', { detail: { comments: this.comments }, bubbles: true, composed: true }));
      return true;
    } catch (error) {
      if (isGone(error)) this.dispatchEvent(new CustomEvent('gone', { bubbles: true, composed: true }));
      else this._error = describeError(failureText, error);
      return false;
    } finally {
      this._busy = false;
    }
  }

  async #add() {
    const text = this._newText.trim();
    if (text === '') return;
    const added = await this.#run(this.localize.term('esattoDevOps_commentFailed'), async () => [...this.comments, await addComment(this.ticketId, text)]);
    if (added) this._newText = '';
  }

  #startEdit(comment: Comment) {
    this._editingId = comment.id;
    this._editText = comment.text;
    this._error = undefined;
  }

  async #saveEdit(comment: Comment) {
    const text = this._editText.trim();
    if (text === '') return;
    const saved = await this.#run(this.localize.term('esattoDevOps_commentFailed'), async () => {
      const edited = await editComment(comment.id, text);
      return this.comments.map((existing) => (existing.id === comment.id ? edited : existing));
    });
    if (saved) this._editingId = undefined;
  }

  async #delete(comment: Comment) {
    try {
      await umbConfirmModal(this, {
        headline: this.localize.term('esattoDevOps_deleteCommentHeadline'),
        content: this.localize.term('esattoDevOps_deleteCommentBody'),
        color: 'danger',
        confirmLabel: this.localize.term('esattoDevOps_deleteCommentConfirm'),
        cancelLabel: this.localize.term('esattoDevOps_cancel'),
      });
    } catch {
      return; // not confirmed
    }

    await this.#run(this.localize.term('esattoDevOps_commentDeleteFailed'), async () => {
      await deleteComment(comment.id);
      return this.comments.filter((existing) => existing.id !== comment.id);
    });
  }

  // --- Rendering ------------------------------------------------------------------------------------------------------------------

  #time(utc: string): string {
    return this.localize.date(new Date(utc), { dateStyle: 'medium', timeStyle: 'short' });
  }

  #renderComment(comment: Comment) {
    const editing = this._editingId === comment.id;

    return html`<div class="comment" data-comment-id=${comment.id}>
      <div class="meta">
        <strong class="author">${comment.authorName}</strong>
        <span class="time">${this.#time(comment.createdUtc)}</span>
        ${comment.isEdited
          ? html`<uui-tag class="edited" look="secondary" size="s" title=${this.#time(comment.updatedUtc)}>${this.localize.term('esattoDevOps_commentEdited')}</uui-tag>`
          : nothing}
      </div>
      ${editing
        ? html`<uui-textarea
              class="edit-box"
              label=${this.localize.term('esattoDevOps_editComment')}
              maxlength=${MAX_LENGTH}
              .value=${this._editText}
              @input=${(event: InputEvent) => (this._editText = (event.target as HTMLTextAreaElement).value)}></uui-textarea>
            <div class="actions">
              <uui-button class="save-edit" look="primary" color="positive" compact ?disabled=${this._busy || this._editText.trim() === ''} label=${this.localize.term('esattoDevOps_save')} @click=${() => this.#saveEdit(comment)}></uui-button>
              <uui-button class="cancel-edit" look="secondary" compact label=${this.localize.term('esattoDevOps_cancel')} @click=${() => (this._editingId = undefined)}></uui-button>
            </div>`
        : html`<div class="text">${comment.text}</div>
            ${comment.canModify
              ? html`<div class="actions">
                  <uui-button class="edit" look="secondary" compact label=${this.localize.term('esattoDevOps_editComment')} @click=${() => this.#startEdit(comment)}></uui-button>
                  <uui-button class="delete" look="secondary" color="danger" compact label=${this.localize.term('esattoDevOps_deleteComment')} @click=${() => this.#delete(comment)}></uui-button>
                </div>`
              : nothing}`}
    </div>`;
  }

  override render() {
    return html`
      <h3>${this.localize.term('esattoDevOps_commentsHeadline')} · ${this.comments.length}</h3>
      ${this.comments.length === 0
        ? html`<p class="none">${this.localize.term('esattoDevOps_noComments')}</p>`
        : repeat(this.comments, (comment) => comment.id, (comment) => this.#renderComment(comment))}
      <div class="add">
        <uui-textarea
          id="new-comment"
          label=${this.localize.term('esattoDevOps_commentPlaceholder')}
          placeholder=${this.localize.term('esattoDevOps_commentPlaceholder')}
          maxlength=${MAX_LENGTH}
          .value=${this._newText}
          @input=${(event: InputEvent) => (this._newText = (event.target as HTMLTextAreaElement).value)}></uui-textarea>
        <uui-button
          id="add-comment"
          look="primary"
          label=${this.localize.term('esattoDevOps_addComment')}
          ?disabled=${this._busy || this._newText.trim() === ''}
          @click=${() => this.#add()}></uui-button>
      </div>
      ${this._error ? html`<p class="error" role="alert">${this._error}</p>` : nothing}
    `;
  }

  static override styles = css`
    :host {
      display: block;
    }

    h3 {
      margin: 0 0 var(--uui-size-space-4);
    }

    .none {
      color: var(--uui-color-text-alt);
    }

    .comment {
      padding: var(--uui-size-space-4);
      margin-bottom: var(--uui-size-space-3);
      background: var(--uui-color-surface-alt);
      border-radius: var(--uui-border-radius);
    }

    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-3);
      align-items: center;
    }

    .time {
      font-size: var(--uui-type-small-size);
      color: var(--uui-color-text-alt);
    }

    .text {
      margin-top: var(--uui-size-space-2);
      white-space: pre-wrap; /* comments are plain text: keep their line breaks */
      overflow-wrap: anywhere;
    }

    .actions {
      display: flex;
      gap: var(--uui-size-space-2);
      margin-top: var(--uui-size-space-3);
    }

    .add {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--uui-size-space-3);
      margin-top: var(--uui-size-space-4);
    }

    uui-textarea {
      width: 100%;
    }

    .error {
      color: var(--uui-color-danger);
    }
  `;
}

export default EsattoDevOpsCommentsElement;

declare global {
  interface HTMLElementTagNameMap {
    'esatto-devops-comments': EsattoDevOpsCommentsElement;
  }
}
