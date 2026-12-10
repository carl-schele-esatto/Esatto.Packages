import { css as X, property as U, state as c, customElement as G, nothing as D, html as n, repeat as V } from "@umbraco-cms/backoffice/external/lit";
import { umbConfirmModal as Y, UmbModalBaseElement as Et } from "@umbraco-cms/backoffice/modal";
import { f as Ct, i as E, d as I, h as Lt, j as Pt, n as J, k as St, l as Ut, g as It, u as Mt, o as At, m as Nt } from "./notify.js";
import { h as Rt } from "./board-style.js";
import { n as S, k as Kt, S as Ft, d as Bt, o as Ht, N, E as Wt, q as qt, r as R, P as Xt, a as Gt, t as Vt, u as Yt } from "./status.js";
import { UmbLitElement as at } from "@umbraco-cms/backoffice/lit-element";
import { UmbPropertyEditorConfigCollection as Jt } from "@umbraco-cms/backoffice/property-editor";
import "@umbraco-cms/backoffice/tiptap";
import { P as et, M as k, p as Qt, c as st } from "./pictures.js";
var Zt = Object.defineProperty, jt = Object.getOwnPropertyDescriptor, ot = (t) => {
  throw TypeError(t);
}, y = (t, e, s, l) => {
  for (var r = l > 1 ? void 0 : l ? jt(e, s) : e, p = t.length - 1, h; p >= 0; p--)
    (h = t[p]) && (r = (l ? h(e, s, r) : h(r)) || r);
  return l && r && Zt(e, s, r), r;
}, te = (t, e, s) => e.has(t) || ot("Cannot " + s), ee = (t, e, s) => e.has(t) ? ot("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, s), v = (t, e, s) => (te(t, e, "access private method"), s), _, M, rt, lt, nt, ct, B, ut;
const pt = 4e3;
let f = class extends at {
  constructor() {
    super(...arguments), ee(this, _), this.ticketId = 0, this.comments = [], this._newText = "", this._editText = "", this._busy = !1;
  }
  render() {
    return n`
      <h3>${this.localize.term("esattoDevOps_commentsHeadline")} · ${this.comments.length}</h3>
      ${this.comments.length === 0 ? n`<p class="none">${this.localize.term("esattoDevOps_noComments")}</p>` : V(this.comments, (t) => t.id, (t) => v(this, _, ut).call(this, t))}
      <div class="add">
        <uui-textarea
          id="new-comment"
          label=${this.localize.term("esattoDevOps_commentPlaceholder")}
          placeholder=${this.localize.term("esattoDevOps_commentPlaceholder")}
          maxlength=${pt}
          .value=${this._newText}
          @input=${(t) => this._newText = t.target.value}></uui-textarea>
        <uui-button
          id="add-comment"
          look="primary"
          label=${this.localize.term("esattoDevOps_addComment")}
          ?disabled=${this._busy || this._newText.trim() === ""}
          @click=${() => v(this, _, rt).call(this)}></uui-button>
      </div>
      ${this._error ? n`<p class="error" role="alert">${this._error}</p>` : D}
    `;
  }
};
_ = /* @__PURE__ */ new WeakSet();
M = async function(t, e) {
  if (this._busy) return !1;
  this._busy = !0, this._error = void 0;
  try {
    return this.comments = await e(), this.dispatchEvent(new CustomEvent("changed", { detail: { comments: this.comments }, bubbles: !0, composed: !0 })), !0;
  } catch (s) {
    return E(s) ? this.dispatchEvent(new CustomEvent("gone", { bubbles: !0, composed: !0 })) : this._error = I(t, s), !1;
  } finally {
    this._busy = !1;
  }
};
rt = async function() {
  const t = this._newText.trim();
  if (t === "") return;
  await v(this, _, M).call(this, this.localize.term("esattoDevOps_commentFailed"), async () => [...this.comments, await Ct(this.ticketId, t)]) && (this._newText = "");
};
lt = function(t) {
  this._editingId = t.id, this._editText = t.text, this._error = void 0;
};
nt = async function(t) {
  const e = this._editText.trim();
  if (e === "") return;
  await v(this, _, M).call(this, this.localize.term("esattoDevOps_commentFailed"), async () => {
    const l = await Lt(t.id, e);
    return this.comments.map((r) => r.id === t.id ? l : r);
  }) && (this._editingId = void 0);
};
ct = async function(t) {
  try {
    await Y(this, {
      headline: this.localize.term("esattoDevOps_deleteCommentHeadline"),
      content: this.localize.term("esattoDevOps_deleteCommentBody"),
      color: "danger",
      confirmLabel: this.localize.term("esattoDevOps_deleteCommentConfirm"),
      cancelLabel: this.localize.term("esattoDevOps_cancel")
    });
  } catch {
    return;
  }
  await v(this, _, M).call(this, this.localize.term("esattoDevOps_commentDeleteFailed"), async () => (await Pt(t.id), this.comments.filter((e) => e.id !== t.id)));
};
B = function(t) {
  return this.localize.date(new Date(t), { dateStyle: "medium", timeStyle: "short" });
};
ut = function(t) {
  const e = this._editingId === t.id;
  return n`<div class="comment" data-comment-id=${t.id}>
      <div class="meta">
        <strong class="author">${t.authorName}</strong>
        <span class="time">${v(this, _, B).call(this, t.createdUtc)}</span>
        ${t.isEdited ? n`<uui-tag class="edited" look="secondary" size="s" title=${v(this, _, B).call(this, t.updatedUtc)}>${this.localize.term("esattoDevOps_commentEdited")}</uui-tag>` : D}
      </div>
      ${e ? n`<uui-textarea
              class="edit-box"
              label=${this.localize.term("esattoDevOps_editComment")}
              maxlength=${pt}
              .value=${this._editText}
              @input=${(s) => this._editText = s.target.value}></uui-textarea>
            <div class="actions">
              <uui-button class="save-edit" look="primary" color="positive" compact ?disabled=${this._busy || this._editText.trim() === ""} label=${this.localize.term("esattoDevOps_save")} @click=${() => v(this, _, nt).call(this, t)}></uui-button>
              <uui-button class="cancel-edit" look="secondary" compact label=${this.localize.term("esattoDevOps_cancel")} @click=${() => this._editingId = void 0}></uui-button>
            </div>` : n`<div class="text">${t.text}</div>
            ${t.canModify ? n`<div class="actions">
                  <uui-button class="edit" look="secondary" compact label=${this.localize.term("esattoDevOps_editComment")} @click=${() => v(this, _, lt).call(this, t)}></uui-button>
                  <uui-button class="delete" look="secondary" color="danger" compact label=${this.localize.term("esattoDevOps_deleteComment")} @click=${() => v(this, _, ct).call(this, t)}></uui-button>
                </div>` : D}`}
    </div>`;
};
f.styles = X`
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
y([
  U({ type: Number })
], f.prototype, "ticketId", 2);
y([
  U({ attribute: !1 })
], f.prototype, "comments", 2);
y([
  c()
], f.prototype, "_newText", 2);
y([
  c()
], f.prototype, "_editingId", 2);
y([
  c()
], f.prototype, "_editText", 2);
y([
  c()
], f.prototype, "_busy", 2);
y([
  c()
], f.prototype, "_error", 2);
f = y([
  G("esatto-devops-comments")
], f);
const se = "Esatto.DevOps.Tiptap.Pictures", ie = [
  "Umb.Tiptap.Heading",
  "Umb.Tiptap.Bold",
  "Umb.Tiptap.Italic",
  "Umb.Tiptap.BulletList",
  "Umb.Tiptap.OrderedList",
  "Umb.Tiptap.Link",
  "Umb.Tiptap.Blockquote",
  "Umb.Tiptap.CodeBlock",
  se
], ae = [
  [
    ["Umb.Tiptap.Toolbar.Heading2", "Umb.Tiptap.Toolbar.Heading3", "Umb.Tiptap.Toolbar.Heading4"],
    ["Umb.Tiptap.Toolbar.Bold", "Umb.Tiptap.Toolbar.Italic"],
    ["Umb.Tiptap.Toolbar.BulletList", "Umb.Tiptap.Toolbar.OrderedList"],
    ["Umb.Tiptap.Toolbar.Blockquote", "Umb.Tiptap.Toolbar.CodeBlock"],
    ["Umb.Tiptap.Toolbar.Link", "Umb.Tiptap.Toolbar.Unlink"]
  ]
];
var oe = Object.defineProperty, re = Object.getOwnPropertyDescriptor, ht = (t) => {
  throw TypeError(t);
}, Q = (t, e, s, l) => {
  for (var r = l > 1 ? void 0 : l ? re(e, s) : e, p = t.length - 1, h; p >= 0; p--)
    (h = t[p]) && (r = (l ? h(e, s, r) : h(r)) || r);
  return l && r && oe(e, s, r), r;
}, dt = (t, e, s) => e.has(t) || ht("Cannot " + s), K = (t, e, s) => (dt(t, e, "read from private field"), s ? s.call(t) : e.get(t)), F = (t, e, s) => e.has(t) ? ht("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, s), le = (t, e, s) => (dt(t, e, "access private method"), s), H, W, mt, L;
let z = class extends at {
  constructor() {
    super(...arguments), F(this, W), this.value = "", this.label = "", F(this, H, new Jt([
      { alias: "extensions", value: ie },
      { alias: "toolbar", value: ae },
      { alias: "statusbar", value: [] }
    ])), F(this, L, (t) => {
      t.stopPropagation();
      const e = t.detail;
      J(this, "danger", this.localize.term(Qt(e), k));
    });
  }
  connectedCallback() {
    super.connectedCallback(), this.addEventListener(et, K(this, L));
  }
  disconnectedCallback() {
    super.disconnectedCallback(), this.removeEventListener(et, K(this, L));
  }
  render() {
    return n`<umb-input-tiptap
        .configuration=${K(this, H)}
        .value=${this.value}
        .label=${this.label}
        @change=${le(this, W, mt)}></umb-input-tiptap>
      <small class="hint">${this.localize.term("esattoDevOps_pictureHint", k)}</small>`;
  }
};
H = /* @__PURE__ */ new WeakMap();
W = /* @__PURE__ */ new WeakSet();
mt = function(t) {
  t.stopPropagation();
  const e = t.target.value;
  this.value = e, this.dispatchEvent(new CustomEvent("change", { detail: e, bubbles: !0, composed: !0 }));
};
L = /* @__PURE__ */ new WeakMap();
z.styles = X`
    :host {
      display: block;
    }

    .hint {
      display: block;
      margin-top: var(--uui-size-space-2);
      color: var(--uui-color-text-alt);
    }
  `;
Q([
  U({ type: String })
], z.prototype, "value", 2);
Q([
  U({ type: String })
], z.prototype, "label", 2);
z = Q([
  G("esatto-devops-rich-text-input")
], z);
function ne(t) {
  return {
    title: t.title,
    description: t.description,
    acceptanceCriteria: t.acceptanceCriteria,
    assigneeKey: t.assigneeKey,
    tags: [...t.tags],
    status: t.status,
    effort: t.effort,
    priority: t.priority
  };
}
function ce(t, e) {
  return t.assigneeKey === null || e.includes(t.assigneeKey) ? { ...t, tags: [...t.tags] } : { ...t, assigneeKey: null, tags: [...t.tags] };
}
const ue = /^(?:<p>\s*(?:<br\s*\/?>)?\s*<\/p>\s*)*$/i, $ = (t) => ue.test(t.trim()) ? "" : t, pe = (t, e) => t.length === e.length && t.every((s, l) => s === e[l]);
function he(t, e) {
  return t.title.trim() !== e.title.trim() || $(t.description) !== $(e.description) || $(t.acceptanceCriteria) !== $(e.acceptanceCriteria) || t.assigneeKey !== e.assigneeKey || t.status !== e.status || t.effort !== e.effort || t.priority !== e.priority || !pe(S(t.tags), S(e.tags));
}
const de = (t) => st(t.description) > k || st(t.acceptanceCriteria) > k;
function me(t) {
  return {
    title: t.title.trim(),
    description: $(t.description),
    acceptanceCriteria: $(t.acceptanceCriteria),
    assigneeKey: t.assigneeKey,
    tags: S(t.tags),
    status: t.status,
    effort: t.effort,
    priority: t.priority
  };
}
var _e = Object.defineProperty, ge = Object.getOwnPropertyDescriptor, _t = (t) => {
  throw TypeError(t);
}, d = (t, e, s, l) => {
  for (var r = l > 1 ? void 0 : l ? ge(e, s) : e, p = t.length - 1, h; p >= 0; p--)
    (h = t[p]) && (r = (l ? h(e, s, r) : h(r)) || r);
  return l && r && _e(e, s, r), r;
}, Z = (t, e, s) => e.has(t) || _t("Cannot " + s), m = (t, e, s) => (Z(t, e, "read from private field"), s ? s.call(t) : e.get(t)), C = (t, e, s) => e.has(t) ? _t("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, s), A = (t, e, s, l) => (Z(t, e, "write to private field"), e.set(t, s), s), o = (t, e, s) => (Z(t, e, "access private method"), s), T, b, i, gt, vt, j, w, P, q, O, g, x, tt, ft, yt, bt, $t, Ot, Tt, Dt, kt, zt, wt;
const it = "uui:modal-close";
let u = class extends Et {
  constructor() {
    super(...arguments), C(this, i), this._users = [], this._columns = [], this._loadFailed = !1, this._saving = !1, this._orphanAssignee = !1, this._tagText = "", this._knownTags = [], this._suggestionsOpen = !1, this._suggestion = -1, C(this, T), C(this, b, !1), C(this, P, (t) => {
      m(this, b) || !m(this, i, w) || (t.stopImmediatePropagation(), t.preventDefault(), o(this, i, q).call(this));
    });
  }
  // --- Lifecycle ------------------------------------------------------------------------------------------------------------------
  connectedCallback() {
    super.connectedCallback(), A(this, T, o(this, i, gt).call(this)), m(this, T)?.addEventListener(it, m(this, P), { capture: !0 }), o(this, i, vt).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), m(this, T)?.removeEventListener(it, m(this, P), { capture: !0 });
  }
  render() {
    const t = this._ticket, e = this._draft, s = this.localize.term("esattoDevOps_ticketHeadline", this.data?.ticketId ?? "");
    return n`<umb-body-layout headline=${s}>
      ${t && e ? o(this, i, wt).call(this, t, e) : this._loadFailed ? n`<p class="load-failed">${this.localize.term("esattoDevOps_ticketLoadFailed")}</p>` : n`<div class="loading"><uui-loader></uui-loader></div>`}
      <div slot="actions">
        <uui-button id="delete" look="secondary" color="danger" label=${this.localize.term("esattoDevOps_delete")} ?disabled=${!t} @click=${() => o(this, i, Tt).call(this)}></uui-button>
        <uui-button id="close" look="secondary" label=${this.localize.term("esattoDevOps_close")} @click=${() => o(this, i, q).call(this)}></uui-button>
        <uui-button
          id="save"
          look="primary"
          color="positive"
          label=${this.localize.term("esattoDevOps_save")}
          ?disabled=${!m(this, i, w) || this._saving}
          .state=${this._saving ? "waiting" : void 0}
          @click=${() => o(this, i, $t).call(this)}></uui-button>
      </div>
    </umb-body-layout>`;
  }
};
T = /* @__PURE__ */ new WeakMap();
b = /* @__PURE__ */ new WeakMap();
i = /* @__PURE__ */ new WeakSet();
gt = function() {
  let t = this;
  for (; t; ) {
    if (t instanceof HTMLElement && /^UUI-MODAL-(SIDEBAR|DIALOG)$/.test(t.tagName)) return t;
    t = t.parentNode ?? null, t instanceof ShadowRoot && (t = t.host);
  }
};
vt = async function() {
  const t = this.data?.ticketId;
  if (t !== void 0)
    try {
      const [e, s, l] = await Promise.all([St(t), Ut(), It()]);
      this._users = s, this._columns = l.columns.map((r) => ({ id: r.id, name: r.name })), this._knownTags = Kt(l), o(this, i, j).call(this, e);
    } catch (e) {
      E(e) ? await o(this, i, O).call(this) : this._loadFailed = !0;
    }
};
j = function(t) {
  const e = ne(t), s = ce(e, this._users.map((l) => l.key));
  this._orphanAssignee = s.assigneeKey !== e.assigneeKey, this._ticket = t, this._original = s, this._draft = { ...s, tags: [...s.tags] };
};
w = function() {
  return !!this._original && !!this._draft && he(this._original, this._draft);
};
P = /* @__PURE__ */ new WeakMap();
q = async function() {
  if (m(this, i, w))
    try {
      await Y(this, {
        headline: this.localize.term("esattoDevOps_discardHeadline"),
        content: this.localize.term("esattoDevOps_discardBody"),
        color: "warning",
        confirmLabel: this.localize.term("esattoDevOps_discardConfirm"),
        cancelLabel: this.localize.term("esattoDevOps_keepEditing")
      });
    } catch {
      return;
    }
  A(this, b, !0), this._submitModal();
};
O = async function() {
  m(this, b) || (A(this, b, !0), this.updateValue({ changed: !0 }), await J(this, "danger", this.localize.term("esattoDevOps_goneMessage")), this._submitModal());
};
g = function(t) {
  this._draft && (this._draft = { ...this._draft, ...t });
};
x = function(t) {
  if (!this._draft) return;
  const e = t.split(",");
  o(this, i, g).call(this, { tags: S([...this._draft.tags, ...e]) }), this._tagText = "", this._suggestion = -1, this._suggestionsOpen = !1;
};
tt = function() {
  return this._draft && this._suggestionsOpen ? Yt(this._knownTags, this._draft.tags, this._tagText) : [];
};
ft = function(t) {
  this._draft && o(this, i, g).call(this, { tags: this._draft.tags.filter((e) => e !== t) });
};
yt = function(t) {
  const e = m(this, i, tt);
  if ((t.key === "ArrowDown" || t.key === "ArrowUp") && !this._suggestionsOpen)
    t.preventDefault(), this._suggestionsOpen = !0;
  else if (t.key === "ArrowDown" || t.key === "ArrowUp") {
    if (e.length === 0) return;
    t.preventDefault();
    const s = t.key === "ArrowDown" ? 1 : -1;
    this._suggestion = (this._suggestion + s + e.length) % e.length;
  } else t.key === "Escape" && e.length > 0 ? (t.preventDefault(), t.stopPropagation(), this._suggestionsOpen = !1) : t.key === "Enter" && this._suggestion >= 0 && e[this._suggestion] !== void 0 ? (t.preventDefault(), o(this, i, x).call(this, e[this._suggestion])) : (t.key === "Enter" || t.key === ",") && (t.preventDefault(), o(this, i, x).call(this, t.target.value));
};
bt = function(t) {
  this._tagText = t.target.value, this._suggestion = -1, this._suggestionsOpen = !0;
};
$t = async function() {
  const t = this._ticket, e = this._draft;
  if (!(!t || !e || this._saving || !m(this, i, w))) {
    if (e.title.trim() === "") {
      this._error = this.localize.term("esattoDevOps_titleRequired");
      return;
    }
    if (de(e)) {
      this._error = this.localize.term("esattoDevOps_pictureTooMany", k);
      return;
    }
    this._saving = !0, this._error = void 0;
    try {
      const s = await Mt(t.id, me(e));
      o(this, i, j).call(this, { ...s, comments: this._ticket?.comments ?? s.comments }), this.updateValue({ changed: !0 }), await J(this, "positive", this.localize.term("esattoDevOps_saved"));
    } catch (s) {
      E(s) ? await o(this, i, O).call(this) : this._error = I(this.localize.term("esattoDevOps_saveFailed"), s);
    } finally {
      this._saving = !1;
    }
  }
};
Ot = async function(t) {
  const e = this._ticket;
  if (!(!e || t === e.columnId)) {
    this._error = void 0;
    try {
      await Nt(e.id, t, 0), this._ticket = { ...e, columnId: t }, this.updateValue({ changed: !0 });
    } catch (s) {
      E(s) ? await o(this, i, O).call(this) : this._error = I(this.localize.term("esattoDevOps_columnChangeFailed"), s);
    }
  }
};
Tt = async function() {
  const t = this._ticket;
  if (t) {
    try {
      await Y(this, {
        headline: this.localize.term("esattoDevOps_deleteTicketHeadline", t.id),
        content: this.localize.term("esattoDevOps_deleteTicketBody", t.id),
        color: "danger",
        confirmLabel: this.localize.term("esattoDevOps_deleteTicketConfirm"),
        cancelLabel: this.localize.term("esattoDevOps_cancel")
      });
    } catch {
      return;
    }
    try {
      await At(t.id), A(this, b, !0), this.updateValue({ changed: !0 }), this._submitModal();
    } catch (e) {
      E(e) ? await o(this, i, O).call(this) : this._error = I(this.localize.term("esattoDevOps_deleteFailed"), e);
    }
  }
};
Dt = function(t) {
  this._ticket && (this._ticket = { ...this._ticket, comments: t.detail.comments });
};
kt = function(t) {
  return n`<div class="tags">
      ${V(
    t.tags,
    (e) => e,
    (e) => n`<uui-tag class="tag" look="secondary">
          ${e}
          <button type="button" class="remove-tag" aria-label=${this.localize.term("esattoDevOps_removeTag", e)} @click=${() => o(this, i, ft).call(this, e)}>×</button>
        </uui-tag>`
  )}
      <div class="tag-entry">
        <uui-input
          id="tag-input"
          label=${this.localize.term("esattoDevOps_tagsLabel")}
          placeholder=${this.localize.term("esattoDevOps_tagsPlaceholder")}
          maxlength="30"
          .value=${this._tagText}
          @input=${o(this, i, bt)}
          @focusin=${() => this._suggestionsOpen = !0}
          @keydown=${o(this, i, yt)}
          @blur=${() => {
    this._suggestionsOpen = !1, this._tagText.trim() !== "" && o(this, i, x).call(this, this._tagText);
  }}></uui-input>
        ${o(this, i, zt).call(this)}
      </div>
    </div>`;
};
zt = function() {
  const t = m(this, i, tt);
  return t.length === 0 ? D : n`<div class="suggestions" role="listbox" aria-label=${this.localize.term("esattoDevOps_tagSuggestions")} @mousedown=${(e) => e.preventDefault()}>
      ${V(
    t,
    (e) => e,
    (e, s) => n`<button type="button" role="option" class=${s === this._suggestion ? "active" : ""} aria-selected=${s === this._suggestion} @click=${() => o(this, i, x).call(this, e)}>
          <span class="dot" style="--h: ${Rt(e)}"></span>${e}
        </button>`
  )}
    </div>`;
};
wt = function(t, e) {
  const s = [
    { name: this.localize.term("esattoDevOps_unassigned"), value: "", selected: e.assigneeKey === null },
    ...this._users.map((a) => ({ name: a.name, value: a.key, selected: a.key === e.assigneeKey }))
  ], l = Ft.map((a) => ({ name: this.localize.term(Bt(a)), value: a, selected: a === e.status })), r = Ht(e.status) ? l : [...l, { name: e.status, value: e.status, selected: !0 }], p = [
    { name: this.localize.term("esattoDevOps_effortNone"), value: String(N), selected: e.effort === N },
    ...Wt.map((a) => ({ name: String(a), value: String(a), selected: a === e.effort }))
  ];
  e.effort !== N && !qt(e.effort) && p.push({ name: String(e.effort), value: String(e.effort), selected: !0 });
  const h = [
    { name: this.localize.term("esattoDevOps_priorityNone"), value: String(R), selected: e.priority === R },
    ...Xt.map((a) => ({ name: this.localize.term(Gt(a)), value: String(a), selected: a === e.priority }))
  ];
  e.priority !== R && !Vt(e.priority) && h.push({ name: String(e.priority), value: String(e.priority), selected: !0 });
  const xt = this._columns.map((a) => ({ name: a.name, value: String(a.id), selected: a.id === t.columnId }));
  return n`
      ${this._error ? n`<uui-form-validation-message class="form-error" role="alert">${this._error}</uui-form-validation-message>` : D}

      <umb-property-layout label=${this.localize.term("esattoDevOps_titleLabel")} mandatory>
        <uui-input
          id="title"
          slot="editor"
          label=${this.localize.term("esattoDevOps_titleLabel")}
          maxlength="255"
          .value=${e.title}
          @input=${(a) => o(this, i, g).call(this, { title: a.target.value })}></uui-input>
      </umb-property-layout>

      <umb-property-layout label=${this.localize.term("esattoDevOps_columnLabel")}>
        <uui-select
          id="column"
          slot="editor"
          label=${this.localize.term("esattoDevOps_columnLabel")}
          .options=${xt}
          @change=${(a) => o(this, i, Ot).call(this, Number(a.target.value))}></uui-select>
      </umb-property-layout>

      <umb-property-layout label=${this.localize.term("esattoDevOps_statusLabel")}>
        <uui-select
          id="status"
          slot="editor"
          label=${this.localize.term("esattoDevOps_statusLabel")}
          .options=${r}
          @change=${(a) => o(this, i, g).call(this, { status: a.target.value })}></uui-select>
      </umb-property-layout>

      <umb-property-layout label=${this.localize.term("esattoDevOps_priorityLabel")}>
        <uui-select
          id="priority"
          slot="editor"
          label=${this.localize.term("esattoDevOps_priorityLabel")}
          .options=${h}
          @change=${(a) => o(this, i, g).call(this, { priority: Number(a.target.value) })}></uui-select>
      </umb-property-layout>

      <umb-property-layout label=${this.localize.term("esattoDevOps_effortLabel")}>
        <uui-select
          id="effort"
          slot="editor"
          label=${this.localize.term("esattoDevOps_effortLabel")}
          .options=${p}
          @change=${(a) => o(this, i, g).call(this, { effort: Number(a.target.value) })}></uui-select>
      </umb-property-layout>

      <umb-property-layout label=${this.localize.term("esattoDevOps_assigneeLabel")} description=${this._orphanAssignee ? this.localize.term("esattoDevOps_orphanAssignee") : ""}>
        <uui-select
          id="assignee"
          slot="editor"
          label=${this.localize.term("esattoDevOps_assigneeLabel")}
          .options=${s}
          @change=${(a) => o(this, i, g).call(this, { assigneeKey: a.target.value || null })}></uui-select>
      </umb-property-layout>

      <umb-property-layout label=${this.localize.term("esattoDevOps_tagsLabel")}>
        <div slot="editor">${o(this, i, kt).call(this, e)}</div>
      </umb-property-layout>

      <umb-property-layout label=${this.localize.term("esattoDevOps_descriptionLabel")}>
        <esatto-devops-rich-text-input
          id="description"
          slot="editor"
          label=${this.localize.term("esattoDevOps_descriptionLabel")}
          .value=${e.description}
          @change=${(a) => o(this, i, g).call(this, { description: a.detail })}></esatto-devops-rich-text-input>
      </umb-property-layout>

      <umb-property-layout label=${this.localize.term("esattoDevOps_acceptanceLabel")}>
        <esatto-devops-rich-text-input
          id="acceptance"
          slot="editor"
          label=${this.localize.term("esattoDevOps_acceptanceLabel")}
          .value=${e.acceptanceCriteria}
          @change=${(a) => o(this, i, g).call(this, { acceptanceCriteria: a.detail })}></esatto-devops-rich-text-input>
      </umb-property-layout>

      <esatto-devops-comments
        .ticketId=${t.id}
        .comments=${t.comments}
        @changed=${o(this, i, Dt)}
        @gone=${() => o(this, i, O).call(this)}></esatto-devops-comments>
    `;
};
u.styles = X`
    :host {
      display: block;
    }

    .loading,
    .load-failed {
      padding: var(--uui-size-layout-1);
      text-align: center;
    }

    umb-property-layout {
      --uui-size-layout-1: var(--uui-size-space-5);
    }

    uui-input,
    uui-select {
      width: 100%;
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
  `;
d([
  c()
], u.prototype, "_ticket", 2);
d([
  c()
], u.prototype, "_original", 2);
d([
  c()
], u.prototype, "_draft", 2);
d([
  c()
], u.prototype, "_users", 2);
d([
  c()
], u.prototype, "_columns", 2);
d([
  c()
], u.prototype, "_loadFailed", 2);
d([
  c()
], u.prototype, "_saving", 2);
d([
  c()
], u.prototype, "_orphanAssignee", 2);
d([
  c()
], u.prototype, "_error", 2);
d([
  c()
], u.prototype, "_tagText", 2);
d([
  c()
], u.prototype, "_knownTags", 2);
d([
  c()
], u.prototype, "_suggestionsOpen", 2);
d([
  c()
], u.prototype, "_suggestion", 2);
u = d([
  G("esatto-devops-ticket-modal")
], u);
const ze = u;
export {
  u as EsattoDevOpsTicketModalElement,
  ze as default
};
//# sourceMappingURL=devops-ticket-modal.js.map
