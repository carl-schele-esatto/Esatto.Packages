import { css as J, property as I, state as c, customElement as Q, nothing as h, html as o, repeat as T } from "@umbraco-cms/backoffice/external/lit";
import { umbConfirmModal as N, UmbModalBaseElement as Ft } from "@umbraco-cms/backoffice/modal";
import { r as B, d as Rt, t as Ht, S as Kt, e as Wt, u as qt, N as H, E as Gt, v as Vt, w as K, P as Xt, a as Yt, x as Jt, y as Qt, z as Zt, A as jt, B as te, g as ee, h as ie, C as se, D as ae, F as lt, G as oe, H as re } from "./status.js";
import { p as le, q as ne, t as ce, u as nt, v as ue, d as pe, f as de, w as he, x as me, y as ve, m as _e, z as ge, A as fe, B as ye, C as be, D as $e } from "./api.js";
import { h as ke } from "./board-style.js";
import { UmbLitElement as ct } from "@umbraco-cms/backoffice/lit-element";
import { i as k, d as S, n as M } from "./notify.js";
import { UmbPropertyEditorConfigCollection as Oe } from "@umbraco-cms/backoffice/property-editor";
import "@umbraco-cms/backoffice/tiptap";
import { P as at, M as x, p as we, c as ot } from "./pictures.js";
var ze = Object.defineProperty, De = Object.getOwnPropertyDescriptor, ut = (t) => {
  throw TypeError(t);
}, b = (t, e, i, r) => {
  for (var l = r > 1 ? void 0 : r ? De(e, i) : e, m = t.length - 1, p; m >= 0; m--)
    (p = t[m]) && (l = (r ? p(e, i, l) : p(l)) || l);
  return r && l && ze(e, i, l), l;
}, Te = (t, e, i) => e.has(t) || ut("Cannot " + i), xe = (t, e, i) => e.has(t) ? ut("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, i), f = (t, e, i) => (Te(t, e, "access private method"), i), _, F, pt, dt, ht, mt, G, vt;
const _t = 4e3;
let y = class extends ct {
  constructor() {
    super(...arguments), xe(this, _), this.ticketId = 0, this.comments = [], this._newText = "", this._editText = "", this._busy = !1;
  }
  render() {
    return o`
      <h3>${this.localize.term("esattoDevOps_commentsHeadline")} · ${this.comments.length}</h3>
      ${this.comments.length === 0 ? o`<p class="none">${this.localize.term("esattoDevOps_noComments")}</p>` : T(this.comments, (t) => t.id, (t) => f(this, _, vt).call(this, t))}
      <div class="add">
        <uui-textarea
          id="new-comment"
          label=${this.localize.term("esattoDevOps_commentPlaceholder")}
          placeholder=${this.localize.term("esattoDevOps_commentPlaceholder")}
          maxlength=${_t}
          .value=${this._newText}
          @input=${(t) => this._newText = t.target.value}></uui-textarea>
        <uui-button
          id="add-comment"
          look="primary"
          label=${this.localize.term("esattoDevOps_addComment")}
          ?disabled=${this._busy || this._newText.trim() === ""}
          @click=${() => f(this, _, pt).call(this)}></uui-button>
      </div>
      ${this._error ? o`<p class="error" role="alert">${this._error}</p>` : h}
    `;
  }
};
_ = /* @__PURE__ */ new WeakSet();
F = async function(t, e) {
  if (this._busy) return !1;
  this._busy = !0, this._error = void 0;
  try {
    return this.comments = await e(), this.dispatchEvent(new CustomEvent("changed", { detail: { comments: this.comments }, bubbles: !0, composed: !0 })), !0;
  } catch (i) {
    return k(i) ? this.dispatchEvent(new CustomEvent("gone", { bubbles: !0, composed: !0 })) : this._error = S(t, i), !1;
  } finally {
    this._busy = !1;
  }
};
pt = async function() {
  const t = this._newText.trim();
  if (t === "") return;
  await f(this, _, F).call(this, this.localize.term("esattoDevOps_commentFailed"), async () => [...this.comments, await le(this.ticketId, t)]) && (this._newText = "");
};
dt = function(t) {
  this._editingId = t.id, this._editText = t.text, this._error = void 0;
};
ht = async function(t) {
  const e = this._editText.trim();
  if (e === "") return;
  await f(this, _, F).call(this, this.localize.term("esattoDevOps_commentFailed"), async () => {
    const r = await ne(t.id, e);
    return this.comments.map((l) => l.id === t.id ? r : l);
  }) && (this._editingId = void 0);
};
mt = async function(t) {
  try {
    await N(this, {
      headline: this.localize.term("esattoDevOps_deleteCommentHeadline"),
      content: this.localize.term("esattoDevOps_deleteCommentBody"),
      color: "danger",
      confirmLabel: this.localize.term("esattoDevOps_deleteCommentConfirm"),
      cancelLabel: this.localize.term("esattoDevOps_cancel")
    });
  } catch {
    return;
  }
  await f(this, _, F).call(this, this.localize.term("esattoDevOps_commentDeleteFailed"), async () => (await ce(t.id), this.comments.filter((e) => e.id !== t.id)));
};
G = function(t) {
  return this.localize.date(new Date(t), { dateStyle: "medium", timeStyle: "short" });
};
vt = function(t) {
  const e = this._editingId === t.id;
  return o`<div class="comment" data-comment-id=${t.id}>
      <div class="meta">
        <strong class="author">${t.authorName}</strong>
        <span class="time">${f(this, _, G).call(this, t.createdUtc)}</span>
        ${t.isEdited ? o`<uui-tag class="edited" look="secondary" size="s" title=${f(this, _, G).call(this, t.updatedUtc)}>${this.localize.term("esattoDevOps_commentEdited")}</uui-tag>` : h}
      </div>
      ${e ? o`<uui-textarea
              class="edit-box"
              label=${this.localize.term("esattoDevOps_editComment")}
              maxlength=${_t}
              .value=${this._editText}
              @input=${(i) => this._editText = i.target.value}></uui-textarea>
            <div class="actions">
              <uui-button class="save-edit" look="primary" color="positive" compact ?disabled=${this._busy || this._editText.trim() === ""} label=${this.localize.term("esattoDevOps_save")} @click=${() => f(this, _, ht).call(this, t)}></uui-button>
              <uui-button class="cancel-edit" look="secondary" compact label=${this.localize.term("esattoDevOps_cancel")} @click=${() => this._editingId = void 0}></uui-button>
            </div>` : o`<div class="text">${t.text}</div>
            ${t.canModify ? o`<div class="actions">
                  <uui-button class="edit" look="secondary" compact label=${this.localize.term("esattoDevOps_editComment")} @click=${() => f(this, _, dt).call(this, t)}></uui-button>
                  <uui-button class="delete" look="secondary" color="danger" compact label=${this.localize.term("esattoDevOps_deleteComment")} @click=${() => f(this, _, mt).call(this, t)}></uui-button>
                </div>` : h}`}
    </div>`;
};
y.styles = J`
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
b([
  I({ type: Number })
], y.prototype, "ticketId", 2);
b([
  I({ attribute: !1 })
], y.prototype, "comments", 2);
b([
  c()
], y.prototype, "_newText", 2);
b([
  c()
], y.prototype, "_editingId", 2);
b([
  c()
], y.prototype, "_editText", 2);
b([
  c()
], y.prototype, "_busy", 2);
b([
  c()
], y.prototype, "_error", 2);
y = b([
  Q("esatto-devops-comments")
], y);
const Ce = "Esatto.DevOps.Tiptap.Pictures", Ee = [
  "Umb.Tiptap.Heading",
  "Umb.Tiptap.Bold",
  "Umb.Tiptap.Italic",
  "Umb.Tiptap.BulletList",
  "Umb.Tiptap.OrderedList",
  "Umb.Tiptap.Link",
  "Umb.Tiptap.Blockquote",
  "Umb.Tiptap.CodeBlock",
  Ce
], Le = [
  [
    ["Umb.Tiptap.Toolbar.Heading2", "Umb.Tiptap.Toolbar.Heading3", "Umb.Tiptap.Toolbar.Heading4"],
    ["Umb.Tiptap.Toolbar.Bold", "Umb.Tiptap.Toolbar.Italic"],
    ["Umb.Tiptap.Toolbar.BulletList", "Umb.Tiptap.Toolbar.OrderedList"],
    ["Umb.Tiptap.Toolbar.Blockquote", "Umb.Tiptap.Toolbar.CodeBlock"],
    ["Umb.Tiptap.Toolbar.Link", "Umb.Tiptap.Toolbar.Unlink"]
  ]
];
var Se = Object.defineProperty, Pe = Object.getOwnPropertyDescriptor, gt = (t) => {
  throw TypeError(t);
}, Z = (t, e, i, r) => {
  for (var l = r > 1 ? void 0 : r ? Pe(e, i) : e, m = t.length - 1, p; m >= 0; m--)
    (p = t[m]) && (l = (r ? p(e, i, l) : p(l)) || l);
  return r && l && Se(e, i, l), l;
}, ft = (t, e, i) => e.has(t) || gt("Cannot " + i), W = (t, e, i) => (ft(t, e, "read from private field"), i ? i.call(t) : e.get(t)), q = (t, e, i) => e.has(t) ? gt("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, i), Ue = (t, e, i) => (ft(t, e, "access private method"), i), V, X, yt, U;
let C = class extends ct {
  constructor() {
    super(...arguments), q(this, X), this.value = "", this.label = "", q(this, V, new Oe([
      { alias: "extensions", value: Ee },
      { alias: "toolbar", value: Le },
      { alias: "statusbar", value: [] }
    ])), q(this, U, (t) => {
      t.stopPropagation();
      const e = t.detail;
      M(this, "danger", this.localize.term(we(e), x));
    });
  }
  connectedCallback() {
    super.connectedCallback(), this.addEventListener(at, W(this, U));
  }
  disconnectedCallback() {
    super.disconnectedCallback(), this.removeEventListener(at, W(this, U));
  }
  render() {
    return o`<umb-input-tiptap
        .configuration=${W(this, V)}
        .value=${this.value}
        .label=${this.label}
        @change=${Ue(this, X, yt)}></umb-input-tiptap>
      <small class="hint">${this.localize.term("esattoDevOps_pictureHint", x)}</small>`;
  }
};
V = /* @__PURE__ */ new WeakMap();
X = /* @__PURE__ */ new WeakSet();
yt = function(t) {
  t.stopPropagation();
  const e = t.target.value;
  this.value = e, this.dispatchEvent(new CustomEvent("change", { detail: e, bubbles: !0, composed: !0 }));
};
U = /* @__PURE__ */ new WeakMap();
C.styles = J`
    :host {
      display: block;
    }

    .hint {
      display: block;
      margin-top: var(--uui-size-space-2);
      color: var(--uui-color-text-alt);
    }
  `;
Z([
  I({ type: String })
], C.prototype, "value", 2);
Z([
  I({ type: String })
], C.prototype, "label", 2);
C = Z([
  Q("esatto-devops-rich-text-input")
], C);
function Ae(t) {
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
function Be(t, e) {
  return t.assigneeKey === null || e.includes(t.assigneeKey) ? { ...t, tags: [...t.tags] } : { ...t, assigneeKey: null, tags: [...t.tags] };
}
const Ie = /^(?:<p>\s*(?:<br\s*\/?>)?\s*<\/p>\s*)*$/i, w = (t) => Ie.test(t.trim()) ? "" : t, Ne = (t, e) => t.length === e.length && t.every((i, r) => i === e[r]);
function Me(t, e) {
  return t.title.trim() !== e.title.trim() || w(t.description) !== w(e.description) || w(t.acceptanceCriteria) !== w(e.acceptanceCriteria) || t.assigneeKey !== e.assigneeKey || t.status !== e.status || t.effort !== e.effort || t.priority !== e.priority || !Ne(B(t.tags), B(e.tags));
}
const Fe = (t) => ot(t.description) > x || ot(t.acceptanceCriteria) > x;
function Re(t) {
  return {
    title: t.title.trim(),
    description: w(t.description),
    acceptanceCriteria: w(t.acceptanceCriteria),
    assigneeKey: t.assigneeKey,
    tags: B(t.tags),
    status: t.status,
    effort: t.effort,
    priority: t.priority
  };
}
var He = Object.defineProperty, Ke = Object.getOwnPropertyDescriptor, bt = (t) => {
  throw TypeError(t);
}, d = (t, e, i, r) => {
  for (var l = r > 1 ? void 0 : r ? Ke(e, i) : e, m = t.length - 1, p; m >= 0; m--)
    (p = t[m]) && (l = (r ? p(e, i, l) : p(l)) || l);
  return r && l && He(e, i, l), l;
}, j = (t, e, i) => e.has(t) || bt("Cannot " + i), v = (t, e, i) => (j(t, e, "read from private field"), i ? i.call(t) : e.get(t)), P = (t, e, i) => e.has(t) ? bt("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, i), R = (t, e, i, r) => (j(t, e, "write to private field"), e.set(t, i), i), a = (t, e, i) => (j(t, e, "access private method"), i), z, $, s, $t, kt, tt, et, E, A, Y, O, g, L, it, Ot, wt, zt, Dt, Tt, xt, D, Ct, Et, st, Lt, St, Pt, Ut, At, Bt, It, Nt;
const rt = "uui:modal-close", We = {
  hand: be,
  approve: ye,
  allowTest: fe,
  takeOff: ge
};
let u = class extends Ft {
  constructor() {
    super(...arguments), P(this, s), this._users = [], this._columns = [], this._loadFailed = !1, this._saving = !1, this._orphanAssignee = !1, this._tagText = "", this._knownTags = [], this._suggestionsOpen = !1, this._suggestion = -1, this._isEsatto = !1, this._deliveryFailed = !1, this._sendBackOpen = !1, this._sendBackText = "", P(this, z), P(this, $, !1), P(this, A, (t) => {
      v(this, $) || !v(this, s, E) || (t.stopImmediatePropagation(), t.preventDefault(), a(this, s, Y).call(this));
    });
  }
  // --- Lifecycle ------------------------------------------------------------------------------------------------------------------
  connectedCallback() {
    super.connectedCallback(), R(this, z, a(this, s, $t).call(this)), v(this, z)?.addEventListener(rt, v(this, A), { capture: !0 }), a(this, s, kt).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), v(this, z)?.removeEventListener(rt, v(this, A), { capture: !0 });
  }
  render() {
    const t = this._ticket, e = this._draft, i = this.localize.term("esattoDevOps_ticketHeadline", this.data?.ticketId ?? "");
    return o`<umb-body-layout headline=${i}>
      ${t && e ? a(this, s, Nt).call(this, t, e) : this._loadFailed ? o`<p class="load-failed">${this.localize.term("esattoDevOps_ticketLoadFailed")}</p>` : o`<div class="loading"><uui-loader></uui-loader></div>`}
      <div slot="actions">
        <uui-button id="delete" look="secondary" color="danger" label=${this.localize.term("esattoDevOps_delete")} ?disabled=${!t} @click=${() => a(this, s, xt).call(this)}></uui-button>
        <uui-button id="close" look="secondary" label=${this.localize.term("esattoDevOps_close")} @click=${() => a(this, s, Y).call(this)}></uui-button>
        <uui-button
          id="save"
          look="primary"
          color="positive"
          label=${this.localize.term("esattoDevOps_save")}
          ?disabled=${!v(this, s, E) || this._saving}
          .state=${this._saving ? "waiting" : void 0}
          @click=${() => a(this, s, Dt).call(this)}></uui-button>
      </div>
    </umb-body-layout>`;
  }
};
z = /* @__PURE__ */ new WeakMap();
$ = /* @__PURE__ */ new WeakMap();
s = /* @__PURE__ */ new WeakSet();
$t = function() {
  let t = this;
  for (; t; ) {
    if (t instanceof HTMLElement && /^UUI-MODAL-(SIDEBAR|DIALOG)$/.test(t.tagName)) return t;
    t = t.parentNode ?? null, t instanceof ShadowRoot && (t = t.host);
  }
};
kt = async function() {
  const t = this.data?.ticketId;
  if (t !== void 0) {
    a(this, s, tt).call(this, t);
    try {
      const [e, i, r] = await Promise.all([nt(t), ue(), pe()]);
      this._users = i, this._columns = r.columns.map((l) => ({ id: l.id, name: l.name })), this._knownTags = Ht(r), a(this, s, et).call(this, e);
    } catch (e) {
      k(e) ? await a(this, s, O).call(this) : this._loadFailed = !0;
    }
  }
};
tt = async function(t) {
  try {
    const [e, i] = await Promise.all([de(), he(t)]);
    this._isEsatto = e.isEsatto, this._run = i, this._deliveryFailed = !1;
  } catch (e) {
    k(e) || (this._deliveryFailed = !0);
  }
};
et = function(t) {
  const e = Ae(t), i = Be(e, this._users.map((r) => r.key));
  this._orphanAssignee = i.assigneeKey !== e.assigneeKey, this._ticket = t, this._original = i, this._draft = { ...i, tags: [...i.tags] };
};
E = function() {
  return !!this._original && !!this._draft && Me(this._original, this._draft);
};
A = /* @__PURE__ */ new WeakMap();
Y = async function() {
  if (v(this, s, E))
    try {
      await N(this, {
        headline: this.localize.term("esattoDevOps_discardHeadline"),
        content: this.localize.term("esattoDevOps_discardBody"),
        color: "warning",
        confirmLabel: this.localize.term("esattoDevOps_discardConfirm"),
        cancelLabel: this.localize.term("esattoDevOps_keepEditing")
      });
    } catch {
      return;
    }
  R(this, $, !0), this._submitModal();
};
O = async function() {
  v(this, $) || (R(this, $, !0), this.updateValue({ changed: !0 }), await M(this, "danger", this.localize.term("esattoDevOps_goneMessage")), this._submitModal());
};
g = function(t) {
  this._draft && (this._draft = { ...this._draft, ...t });
};
L = function(t) {
  if (!this._draft) return;
  const e = t.split(",");
  a(this, s, g).call(this, { tags: B([...this._draft.tags, ...e]) }), this._tagText = "", this._suggestion = -1, this._suggestionsOpen = !1;
};
it = function() {
  return this._draft && this._suggestionsOpen ? re(this._knownTags, this._draft.tags, this._tagText) : [];
};
Ot = function(t) {
  this._draft && a(this, s, g).call(this, { tags: this._draft.tags.filter((e) => e !== t) });
};
wt = function(t) {
  const e = v(this, s, it);
  if ((t.key === "ArrowDown" || t.key === "ArrowUp") && !this._suggestionsOpen)
    t.preventDefault(), this._suggestionsOpen = !0;
  else if (t.key === "ArrowDown" || t.key === "ArrowUp") {
    if (e.length === 0) return;
    t.preventDefault();
    const i = t.key === "ArrowDown" ? 1 : -1;
    this._suggestion = (this._suggestion + i + e.length) % e.length;
  } else t.key === "Escape" && e.length > 0 ? (t.preventDefault(), t.stopPropagation(), this._suggestionsOpen = !1) : t.key === "Enter" && this._suggestion >= 0 && e[this._suggestion] !== void 0 ? (t.preventDefault(), a(this, s, L).call(this, e[this._suggestion])) : (t.key === "Enter" || t.key === ",") && (t.preventDefault(), a(this, s, L).call(this, t.target.value));
};
zt = function(t) {
  this._tagText = t.target.value, this._suggestion = -1, this._suggestionsOpen = !0;
};
Dt = async function() {
  const t = this._ticket, e = this._draft;
  if (!(!t || !e || this._saving || !v(this, s, E))) {
    if (e.title.trim() === "") {
      this._error = this.localize.term("esattoDevOps_titleRequired");
      return;
    }
    if (Fe(e)) {
      this._error = this.localize.term("esattoDevOps_pictureTooMany", x);
      return;
    }
    this._saving = !0, this._error = void 0;
    try {
      const i = await me(t.id, Re(e));
      a(this, s, et).call(this, { ...i, comments: this._ticket?.comments ?? i.comments }), this.updateValue({ changed: !0 }), await M(this, "positive", this.localize.term("esattoDevOps_saved"));
    } catch (i) {
      k(i) ? await a(this, s, O).call(this) : this._error = S(this.localize.term("esattoDevOps_saveFailed"), i);
    } finally {
      this._saving = !1;
    }
  }
};
Tt = async function(t) {
  const e = this._ticket;
  if (!(!e || t === e.columnId)) {
    this._error = void 0;
    try {
      await _e(e.id, t, 0), this._ticket = { ...e, columnId: t }, this.updateValue({ changed: !0 });
    } catch (i) {
      k(i) ? await a(this, s, O).call(this) : this._error = S(this.localize.term("esattoDevOps_columnChangeFailed"), i);
    }
  }
};
xt = async function() {
  const t = this._ticket;
  if (t) {
    try {
      await N(this, {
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
      await ve(t.id), R(this, $, !0), this.updateValue({ changed: !0 }), this._submitModal();
    } catch (e) {
      k(e) ? await a(this, s, O).call(this) : this._error = S(this.localize.term("esattoDevOps_deleteFailed"), e);
    }
  }
};
D = async function(t) {
  const e = this._ticket;
  !e || this._acting || t === "approve" && !await a(this, s, Ct).call(this) || await a(this, s, st).call(this, t, () => We[t](e.id));
};
Ct = async function() {
  try {
    return await N(this, {
      headline: this.localize.term("esattoDevOps_agentApproveHeadline"),
      content: this.localize.term("esattoDevOps_agentApproveBody"),
      color: "positive",
      confirmLabel: this.localize.term("esattoDevOps_agentApproveConfirm"),
      cancelLabel: this.localize.term("esattoDevOps_agentCancel")
    }), !0;
  } catch {
    return !1;
  }
};
Et = async function() {
  const t = this._ticket;
  if (!t || this._acting || !lt(this._sendBackText)) return;
  const e = this._sendBackText.trim();
  await a(this, s, st).call(this, "needsChanges", () => $e(t.id, e)) && (this._sendBackOpen = !1, this._sendBackText = "", await a(this, s, Lt).call(this, t.id));
};
st = async function(t, e) {
  this._acting = t, this._deliveryError = void 0;
  try {
    return this._run = await e(), this.updateValue({ changed: !0 }), await M(this, "positive", this.localize.term(`esattoDevOps_agentActionDone_${t}`)), !0;
  } catch (i) {
    return k(i) ? await a(this, s, O).call(this) : (this._deliveryError = S(this.localize.term("esattoDevOps_agentActionFailed"), i), this._ticket && await a(this, s, tt).call(this, this._ticket.id)), !1;
  } finally {
    this._acting = void 0;
  }
};
Lt = async function(t) {
  try {
    const e = await nt(t);
    this._ticket && (this._ticket = { ...this._ticket, comments: e.comments });
  } catch {
  }
};
St = function() {
  if (this._deliveryFailed) return o`<p class="delivery-failed" role="alert">${this.localize.term("esattoDevOps_agentLoadFailed")}</p>`;
  if (this._run === void 0) return h;
  const t = this._run ? Qt(this._run, this._isEsatto) : null;
  if (!Zt(t, this._isEsatto)) return h;
  const e = jt(t, this._isEsatto), i = this._sendBackOpen && e.includes("needsChanges"), r = t ? te(t) : [], l = this._isEsatto && t !== null && t.prNumber !== null, m = this._isEsatto && t !== null && t.costUsd !== null;
  return o`<section class="delivery" aria-label=${this.localize.term("esattoDevOps_agentHeading")}>
      <div class="delivery-head">
        <span class="delivery-title">${this.localize.term("esattoDevOps_agentHeading")}</span>
        ${t ? o`<span id="delivery-state" class=${`delivery-pill ${ee(t.state)}`}>
              <span class="dot" aria-hidden="true"></span>${this.localize.term(ie(t.state))}
            </span>` : h}
      </div>
      ${t === null ? o`<p class="delivery-note">${this.localize.term("esattoDevOps_agentNotHanded")}</p>` : h}
      ${t?.reason ? o`<p id="delivery-reason" class="delivery-note">${t.reason}</p>` : h}
      ${t?.summarySv ? o`<h4>${this.localize.term("esattoDevOps_agentSummaryHeading")}</h4><p id="delivery-summary" class="delivery-summary">${t.summarySv}</p>` : h}
      ${r.length > 0 ? o`<h4>${this.localize.term("esattoDevOps_agentTestLinksHeading")}</h4>
            <ul class="delivery-links">
              ${T(r, (p) => p, (p) => o`<li><a href=${p} target="_blank" rel="noopener noreferrer">${p}</a></li>`)}
            </ul>` : h}
      ${t?.clientOk ? o`<p id="delivery-approved" class="delivery-ok">${this.localize.term("esattoDevOps_agentApproved")}</p>` : h}
      ${l || m ? o`<p class="delivery-meta">
            ${l && t?.prUrl && se(t.prUrl) ? o`<a href=${t.prUrl} target="_blank" rel="noopener noreferrer">${this.localize.term("esattoDevOps_agentPullRequest", t.prNumber ?? "")}</a>` : l ? this.localize.term("esattoDevOps_agentPullRequest", t?.prNumber ?? "") : h}
            ${m && t?.costUsd !== null && t?.costUsd !== void 0 ? o`<span>${this.localize.term("esattoDevOps_agentCost", t.costUsd.toFixed(2))}</span>` : h}
          </p>` : h}
      ${this._deliveryError ? o`<uui-form-validation-message class="delivery-error" role="alert">${this._deliveryError}</uui-form-validation-message>` : h}
      ${i ? a(this, s, Pt).call(this) : h}
      ${e.length > 0 && !i ? o`<div class="delivery-actions">${T(e, (p) => p, (p) => a(this, s, Ut).call(this, p, t))}</div>` : h}
    </section>`;
};
Pt = function() {
  return o`<div class="send-back">
      <label for="send-back-text">${this.localize.term("esattoDevOps_agentNeedsChangesLabel")}</label>
      <uui-textarea
        id="send-back-text"
        label=${this.localize.term("esattoDevOps_agentNeedsChangesLabel")}
        placeholder=${this.localize.term("esattoDevOps_agentNeedsChangesPlaceholder")}
        maxlength=${ae}
        .value=${this._sendBackText}
        @input=${(t) => this._sendBackText = t.target.value}></uui-textarea>
      <div class="send-back-buttons">
        <uui-button
          id="send-back"
          look="primary"
          label=${this.localize.term("esattoDevOps_agentSendBack")}
          ?disabled=${!lt(this._sendBackText) || !!this._acting}
          .state=${this._acting === "needsChanges" ? "waiting" : void 0}
          @click=${() => a(this, s, Et).call(this)}></uui-button>
        <uui-button
          id="send-back-cancel"
          look="outline"
          label=${this.localize.term("esattoDevOps_agentCancel")}
          ?disabled=${!!this._acting}
          @click=${() => {
    this._sendBackOpen = !1, this._sendBackText = "";
  }}></uui-button>
      </div>
    </div>`;
};
Ut = function(t, e) {
  const i = this._acting !== void 0, r = this._acting === t ? "waiting" : void 0;
  switch (t) {
    case "approve":
      return o`<uui-button id="agent-approve" look="primary" color="positive" label=${this.localize.term("esattoDevOps_agentApprove")} ?disabled=${i} .state=${r} @click=${() => a(this, s, D).call(this, "approve")}></uui-button>`;
    case "needsChanges":
      return o`<uui-button id="agent-needs-changes" look="outline" label=${this.localize.term("esattoDevOps_agentNeedsChanges")} ?disabled=${i || this._sendBackOpen} @click=${() => this._sendBackOpen = !0}></uui-button>`;
    case "hand":
      return o`<uui-button id="agent-hand" look="primary" label=${this.localize.term(oe(e))} ?disabled=${i} .state=${r} @click=${() => a(this, s, D).call(this, "hand")}></uui-button>`;
    case "allowTest":
      return o`<uui-button id="agent-allow-test" look="outline" label=${this.localize.term("esattoDevOps_agentAllowTest")} ?disabled=${i} .state=${r} @click=${() => a(this, s, D).call(this, "allowTest")}></uui-button>`;
    case "takeOff":
      return o`<uui-button id="agent-take-off" look="outline" color="danger" label=${this.localize.term("esattoDevOps_agentTakeOff")} ?disabled=${i} .state=${r} @click=${() => a(this, s, D).call(this, "takeOff")}></uui-button>`;
  }
};
At = function(t) {
  this._ticket && (this._ticket = { ...this._ticket, comments: t.detail.comments });
};
Bt = function(t) {
  return o`<div class="tags">
      ${T(
    t.tags,
    (e) => e,
    (e) => o`<uui-tag class="tag" look="secondary">
          ${e}
          <button type="button" class="remove-tag" aria-label=${this.localize.term("esattoDevOps_removeTag", e)} @click=${() => a(this, s, Ot).call(this, e)}>×</button>
        </uui-tag>`
  )}
      <div class="tag-entry">
        <uui-input
          id="tag-input"
          label=${this.localize.term("esattoDevOps_tagsLabel")}
          placeholder=${this.localize.term("esattoDevOps_tagsPlaceholder")}
          maxlength="30"
          .value=${this._tagText}
          @input=${a(this, s, zt)}
          @focusin=${() => this._suggestionsOpen = !0}
          @keydown=${a(this, s, wt)}
          @blur=${() => {
    this._suggestionsOpen = !1, this._tagText.trim() !== "" && a(this, s, L).call(this, this._tagText);
  }}></uui-input>
        ${a(this, s, It).call(this)}
      </div>
    </div>`;
};
It = function() {
  const t = v(this, s, it);
  return t.length === 0 ? h : o`<div class="suggestions" role="listbox" aria-label=${this.localize.term("esattoDevOps_tagSuggestions")} @mousedown=${(e) => e.preventDefault()}>
      ${T(
    t,
    (e) => e,
    (e, i) => o`<button type="button" role="option" class=${i === this._suggestion ? "active" : ""} aria-selected=${i === this._suggestion} @click=${() => a(this, s, L).call(this, e)}>
          <span class="dot" style="--h: ${ke(e)}"></span>${e}
        </button>`
  )}
    </div>`;
};
Nt = function(t, e) {
  const i = [
    { name: this.localize.term("esattoDevOps_unassigned"), value: "", selected: e.assigneeKey === null },
    ...this._users.map((n) => ({ name: n.name, value: n.key, selected: n.key === e.assigneeKey }))
  ], r = Kt.map((n) => ({ name: this.localize.term(Wt(n)), value: n, selected: n === e.status })), l = qt(e.status) ? r : [...r, { name: e.status, value: e.status, selected: !0 }], m = [
    { name: this.localize.term("esattoDevOps_effortNone"), value: String(H), selected: e.effort === H },
    ...Gt.map((n) => ({ name: String(n), value: String(n), selected: n === e.effort }))
  ];
  e.effort !== H && !Vt(e.effort) && m.push({ name: String(e.effort), value: String(e.effort), selected: !0 });
  const p = [
    { name: this.localize.term("esattoDevOps_priorityNone"), value: String(K), selected: e.priority === K },
    ...Xt.map((n) => ({ name: this.localize.term(Yt(n)), value: String(n), selected: n === e.priority }))
  ];
  e.priority !== K && !Jt(e.priority) && p.push({ name: String(e.priority), value: String(e.priority), selected: !0 });
  const Mt = this._columns.map((n) => ({ name: n.name, value: String(n.id), selected: n.id === t.columnId }));
  return o`
      ${a(this, s, St).call(this)}
      ${this._error ? o`<uui-form-validation-message class="form-error" role="alert">${this._error}</uui-form-validation-message>` : h}

      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_titleLabel")} mandatory>
        <uui-input
          id="title"
          slot="editor"
          label=${this.localize.term("esattoDevOps_titleLabel")}
          maxlength="255"
          .value=${e.title}
          @input=${(n) => a(this, s, g).call(this, { title: n.target.value })}></uui-input>
      </umb-property-layout>

      <div class="field-grid">
      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_columnLabel")}>
        <uui-select
          id="column"
          slot="editor"
          label=${this.localize.term("esattoDevOps_columnLabel")}
          .options=${Mt}
          @change=${(n) => a(this, s, Tt).call(this, Number(n.target.value))}></uui-select>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_statusLabel")}>
        <uui-select
          id="status"
          slot="editor"
          label=${this.localize.term("esattoDevOps_statusLabel")}
          .options=${l}
          @change=${(n) => a(this, s, g).call(this, { status: n.target.value })}></uui-select>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_priorityLabel")}>
        <uui-select
          id="priority"
          slot="editor"
          label=${this.localize.term("esattoDevOps_priorityLabel")}
          .options=${p}
          @change=${(n) => a(this, s, g).call(this, { priority: Number(n.target.value) })}></uui-select>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_effortLabel")}>
        <uui-select
          id="effort"
          slot="editor"
          label=${this.localize.term("esattoDevOps_effortLabel")}
          .options=${m}
          @change=${(n) => a(this, s, g).call(this, { effort: Number(n.target.value) })}></uui-select>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_assigneeLabel")} description=${this._orphanAssignee ? this.localize.term("esattoDevOps_orphanAssignee") : ""}>
        <uui-select
          id="assignee"
          slot="editor"
          label=${this.localize.term("esattoDevOps_assigneeLabel")}
          .options=${i}
          @change=${(n) => a(this, s, g).call(this, { assigneeKey: n.target.value || null })}></uui-select>
      </umb-property-layout>
      </div>

      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_tagsLabel")}>
        <div slot="editor">${a(this, s, Bt).call(this, e)}</div>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_descriptionLabel")}>
        <esatto-devops-rich-text-input
          id="description"
          slot="editor"
          label=${this.localize.term("esattoDevOps_descriptionLabel")}
          .value=${e.description}
          @change=${(n) => a(this, s, g).call(this, { description: n.detail })}></esatto-devops-rich-text-input>
      </umb-property-layout>

      <umb-property-layout orientation="vertical" label=${this.localize.term("esattoDevOps_acceptanceLabel")}>
        <esatto-devops-rich-text-input
          id="acceptance"
          slot="editor"
          label=${this.localize.term("esattoDevOps_acceptanceLabel")}
          .value=${e.acceptanceCriteria}
          @change=${(n) => a(this, s, g).call(this, { acceptanceCriteria: n.detail })}></esatto-devops-rich-text-input>
      </umb-property-layout>

      <esatto-devops-comments
        .ticketId=${t.id}
        .comments=${t.comments}
        @changed=${a(this, s, At)}
        @gone=${() => a(this, s, O).call(this)}></esatto-devops-comments>
    `;
};
u.styles = [
  Rt,
  J`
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
  `
];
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
d([
  c()
], u.prototype, "_isEsatto", 2);
d([
  c()
], u.prototype, "_run", 2);
d([
  c()
], u.prototype, "_deliveryFailed", 2);
d([
  c()
], u.prototype, "_acting", 2);
d([
  c()
], u.prototype, "_deliveryError", 2);
d([
  c()
], u.prototype, "_sendBackOpen", 2);
d([
  c()
], u.prototype, "_sendBackText", 2);
u = d([
  Q("esatto-devops-ticket-modal")
], u);
const ei = u;
export {
  u as EsattoDevOpsTicketModalElement,
  ei as default
};
//# sourceMappingURL=devops-ticket-modal.js.map
