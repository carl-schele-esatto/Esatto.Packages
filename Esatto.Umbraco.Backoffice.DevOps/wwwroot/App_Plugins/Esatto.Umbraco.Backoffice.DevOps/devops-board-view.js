import { css as N, property as O, customElement as B, nothing as f, html as l, repeat as U, state as E } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as K } from "@umbraco-cms/backoffice/lit-element";
import { UmbModalToken as re, UMB_MODAL_MANAGER_CONTEXT as ge } from "@umbraco-cms/backoffice/modal";
import { d as be, s as _e, p as j, a as xe, b as we, c as ye, e as $e, f as ke, g as ze, h as Oe, m as Ee, i as Ce, l as ee, j as De, k as Me, n as Ie, o as Se, q as Pe } from "./status.js";
import { c as Te, m as We, d as Ae, e as Le } from "./api.js";
import { A as Re } from "./auto-refresh.js";
import { UmbSorterController as qe } from "@umbraco-cms/backoffice/sorter";
import { h as te, i as Fe, a as Ne } from "./board-style.js";
import { d as ae, n as Be } from "./notify.js";
var Ue = Object.defineProperty, Ke = Object.getOwnPropertyDescriptor, oe = (e) => {
  throw TypeError(e);
}, V = (e, t, a, s) => {
  for (var i = s > 1 ? void 0 : s ? Ke(t, a) : t, d = e.length - 1, u; d >= 0; d--)
    (u = e[d]) && (i = (s ? u(t, a, i) : u(i)) || i);
  return s && i && Ue(t, a, i), i;
}, Ve = (e, t, a) => t.has(e) || oe("Cannot " + a), C = (e, t, a) => (Ve(e, t, "read from private field"), a ? a.call(e) : t.get(e)), se = (e, t, a) => t.has(e) ? oe("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), D, S;
let M = class extends K {
  constructor() {
    super(...arguments), se(this, D, () => {
      this.card && this.dispatchEvent(new CustomEvent("card-open", { detail: { ticketId: this.card.id }, bubbles: !0, composed: !0 }));
    }), se(this, S, (e) => {
      e.target !== this || e.key !== "Enter" && e.key !== " " || (e.preventDefault(), C(this, D).call(this));
    });
  }
  connectedCallback() {
    super.connectedCallback(), this.setAttribute("role", "button"), this.tabIndex = 0, this.addEventListener("click", C(this, D)), this.addEventListener("keydown", C(this, S));
  }
  disconnectedCallback() {
    super.disconnectedCallback(), this.removeEventListener("click", C(this, D)), this.removeEventListener("keydown", C(this, S));
  }
  willUpdate() {
    this.card && this.setAttribute("aria-label", `#${this.card.id} ${this.card.title}`);
  }
  render() {
    const e = this.card;
    return e ? l`
      <div class="head">
        <span class="id">#${e.id}</span>
        <span class="badges">
          ${_e(e.priority) ? l`<span
                class=${j(e.priority) === null ? "priority" : "priority hot"}
                style="--h: ${j(e.priority) ?? 0}"
                title=${this.localize.term("esattoDevOps_priorityOnCard", this.localize.term(xe(e.priority)))}
                >P${e.priority}</span
              >` : f}
          ${we(e.status) ? l`<span class="status" style="--h: ${ye(e.status)}">${this.localize.term($e(e.status))}</span>` : f}
          ${ke(e.effort) ? l`<span class="effort" title=${this.localize.term("esattoDevOps_effortOnCard", e.effort)}>${e.effort}</span>` : f}
        </span>
      </div>
      <div class="title">${e.title}</div>
      ${this.run ? l`<div class="delivery">
            <span class=${`delivery-pill ${ze(this.run.state)}`} title=${this.run.reason ?? ""}>
              <span class="dot" aria-hidden="true"></span>${this.localize.term(Oe(this.run.state))}
            </span>
          </div>` : f}
      ${e.assigneeName ? l`<div class="assignee">
            <span class="avatar" style="--h: ${te(e.assigneeName)}" aria-hidden="true">${Fe(e.assigneeName)}</span>
            <span class="assignee-name">${e.assigneeName}</span>
          </div>` : f}
      ${e.tags.length > 0 ? l`<div class="tags">
            ${U(e.tags, (t) => t, (t) => l`<span class="tag" style="--h: ${te(t)}">${t}</span>`)}
          </div>` : f}
    ` : f;
  }
};
D = /* @__PURE__ */ new WeakMap();
S = /* @__PURE__ */ new WeakMap();
M.styles = [
  be,
  N`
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
  `
];
V([
  O({ attribute: !1 })
], M.prototype, "card", 2);
V([
  O({ attribute: !1 })
], M.prototype, "run", 2);
M = V([
  B("esatto-devops-card")
], M);
var Ge = Object.defineProperty, He = Object.getOwnPropertyDescriptor, ne = (e) => {
  throw TypeError(e);
}, I = (e, t, a, s) => {
  for (var i = s > 1 ? void 0 : s ? He(t, a) : t, d = e.length - 1, u; d >= 0; d--)
    (u = e[d]) && (i = (s ? u(t, a, i) : u(i)) || i);
  return s && i && Ge(t, a, i), i;
}, le = (e, t, a) => t.has(e) || ne("Cannot " + a), k = (e, t, a) => (le(e, t, "read from private field"), a ? a.call(e) : t.get(e)), ie = (e, t, a) => t.has(e) ? ne("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), _ = (e, t, a) => (le(e, t, "access private method"), a), m, v, R, G, A;
const Je = "Esatto.DevOps.Board";
let y = class extends K {
  constructor() {
    super(...arguments), ie(this, v), this.runs = {}, this.accent = 0, this.sortable = !0, ie(this, m, new qe(this, {
      // Both sides as strings, so the sorter's identity checks never trip over number vs string.
      getUniqueOfElement: (e) => e.dataset.id,
      getUniqueOfModel: (e) => String(e.id),
      identifier: Je,
      itemSelector: "esatto-devops-card",
      containerSelector: ".cards",
      onStart: ({ item: e }) => _(this, v, A).call(this, "card-drag-start", { ticketId: e.id }),
      onChange: ({ model: e }) => _(this, v, G).call(this, e),
      // The sorter's own insert and move take -1 ("below the last card") as "one before the end", so a card dropped at the bottom of a column
      // would land second to last. These two put it last (see insertAt and moveWithin).
      performItemInsert: ({ item: e, newIndex: t }) => _(this, v, R).call(this, Ce(k(this, m).getModel(), e, t)),
      performItemMove: ({ newIndex: e, oldIndex: t }) => _(this, v, R).call(this, Ee(k(this, m).getModel(), t, e)),
      onEnd: ({ item: e }) => _(this, v, A).call(this, "card-drag-end", { ticketId: e.id })
    }));
  }
  willUpdate(e) {
    e.has("accent") && this.style.setProperty("--accent", Ne(this.accent)), e.has("column") && k(this, m).setModel(this.column?.cards ?? []), e.has("sortable") && (this.sortable ? k(this, m).enable() : k(this, m).disable());
  }
  render() {
    const e = this.column;
    return e ? l`
      <div class="header">
        <span class="dot" aria-hidden="true"></span>
        <span class="name">${e.name}</span>
        <span class="count">${e.cards.length}</span>
      </div>
      <slot name="compose"></slot>
      <div class=${e.cards.length === 0 ? "cards empty" : "cards"}>
        ${U(
      e.cards,
      (t) => t.id,
      (t) => l`<esatto-devops-card data-id=${t.id} .card=${t} .run=${this.runs[t.id]}></esatto-devops-card>`
    )}
      </div>
    ` : l``;
  }
};
m = /* @__PURE__ */ new WeakMap();
v = /* @__PURE__ */ new WeakSet();
R = function(e) {
  return k(this, m).setModel(e), _(this, v, G).call(this, e), !0;
};
G = function(e) {
  this.column && _(this, v, A).call(this, "cards-change", { columnId: this.column.id, cards: e });
};
A = function(e, t) {
  this.dispatchEvent(new CustomEvent(e, { detail: t, bubbles: !0, composed: !0 }));
};
y.styles = N`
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
      /* the drop area below the cards (see .cards::after) ends at the column's edge and never makes the board scroll */
      overflow-y: clip;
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

    /*
     * The sorter's container. It is only as tall as its cards, on purpose: for a card that comes from another column the sorter does nothing
     * while the pointer is in a blank space inside the container, but puts the card last when the pointer is below it. A container that
     * filled the column would make the space under the last card such a blank space, and a card dropped there would not move.
     */
    .cards {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      flex: none;
      min-height: 80px; /* an empty column must still be a place a card can be dropped */
      border-radius: 8px;
    }

    /*
     * The rest of the column below the cards, as part of the container for drag and drop (a drop is only allowed over the container) but
     * not of its box, so the sorter reads it as "below the last card". The column clips it at its own edge.
     */
    .cards::after {
      content: '';
      position: absolute;
      top: 100%;
      left: calc(-1 * var(--uui-size-space-4));
      right: calc(-1 * var(--uui-size-space-4));
      height: 10000px;
    }

    /* an empty column is one big drop area, as tall as the column: the sorter puts a card into an empty container wherever it lands */
    .cards.empty {
      flex: 1;
      border: 1.5px dashed color-mix(in srgb, var(--accent) 38%, transparent);
      background: color-mix(in srgb, var(--accent) 4%, transparent);
    }
  `;
I([
  O({ attribute: !1 })
], y.prototype, "column", 2);
I([
  O({ attribute: !1 })
], y.prototype, "runs", 2);
I([
  O({ type: Number })
], y.prototype, "accent", 2);
I([
  O({ type: Boolean })
], y.prototype, "sortable", 2);
y = I([
  B("esatto-devops-column")
], y);
const Xe = new re("Esatto.DevOps.Modal.Ticket", {
  modal: { type: "sidebar", size: "medium" },
  value: { changed: !1 }
}), Qe = new re(
  "Esatto.DevOps.Modal.BoardSettings",
  { modal: { type: "dialog" }, value: { saved: !1 } }
);
var Ye = Object.defineProperty, Ze = Object.getOwnPropertyDescriptor, ce = (e) => {
  throw TypeError(e);
}, $ = (e, t, a, s) => {
  for (var i = s > 1 ? void 0 : s ? Ze(t, a) : t, d = e.length - 1, u; d >= 0; d--)
    (u = e[d]) && (i = (s ? u(t, a, i) : u(i)) || i);
  return s && i && Ye(t, a, i), i;
}, H = (e, t, a) => t.has(e) || ce("Cannot " + a), n = (e, t, a) => (H(e, t, "read from private field"), a ? a.call(e) : t.get(e)), c = (e, t, a) => t.has(e) ? ce("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), x = (e, t, a, s) => (H(e, t, "write to private field"), t.set(e, a), a), o = (e, t, a) => (H(e, t, "access private method"), a), q = (e, t, a, s) => ({
  set _(i) {
    x(e, t, i);
  },
  get _() {
    return n(e, t, s);
  }
}), g, b, w, z, P, r, h, de, F, T, W, L, J, ue, he, pe, X, Q, Y, Z, ve, fe, me;
let p = class extends K {
  constructor() {
    super(...arguments), c(this, r), this._runs = {}, this._loadFailed = !1, this._query = "", this._composing = !1, this._creating = !1, c(this, g), c(this, b, 0), c(this, w, !1), c(this, z, 0), c(this, P, new Re(
      () => o(this, r, h).call(this, !0, !0),
      () => document.visibilityState === "visible" && !n(this, g) && n(this, b) === 0
    )), c(this, T, () => {
      document.visibilityState === "visible" && o(this, r, h).call(this, !0);
    }), c(this, W, () => {
      o(this, r, h).call(this, !0);
    }), c(this, X, async (e) => {
      if (e.key === "Escape") {
        this._composing = !1;
        return;
      }
      if (e.key !== "Enter" || this._creating) return;
      const a = e.target.value.trim();
      if (a !== "") {
        this._creating = !0;
        try {
          await Te(a), this._composing = !1, await o(this, r, h).call(this);
        } catch (s) {
          await o(this, r, L).call(this, ae(this.localize.term("esattoDevOps_createFailed"), s));
        } finally {
          this._creating = !1;
        }
      }
    }), c(this, Q, (e) => {
      if (!this._board) return;
      const t = ee(this._board, e.detail.ticketId);
      t && x(this, g, { ticketId: e.detail.ticketId, before: this._board, from: t, ending: !1 });
    }), c(this, Y, (e) => {
      if (!this._board) return;
      const { columnId: t, cards: a } = e.detail;
      this._board = { columns: this._board.columns.map((s) => s.id === t ? { ...s, cards: a } : s) };
    }), c(this, Z, async () => {
      const e = n(this, g);
      if (!e || e.ending) return;
      e.ending = !0, await new Promise((s) => setTimeout(s)), x(this, g, void 0);
      const t = this._board ? ee(this._board, e.ticketId) : void 0;
      if (!this._board || !t || t.columnId === e.from.columnId && t.index === e.from.index) {
        o(this, r, F).call(this);
        return;
      }
      const a = De(e.before, e.ticketId, t.columnId, t.index);
      this._board = a, q(this, b)._++;
      try {
        const s = await We(e.ticketId, t.columnId, t.index);
        Me(a, s) || x(this, w, !0);
      } catch (s) {
        this._board = e.before, x(this, w, !0), await o(this, r, L).call(this, ae(this.localize.term("esattoDevOps_moveFailed"), s));
      } finally {
        q(this, b)._--, n(this, b) === 0 && o(this, r, F).call(this);
      }
    });
  }
  connectedCallback() {
    super.connectedCallback(), document.addEventListener("visibilitychange", n(this, T)), window.addEventListener("focus", n(this, W)), n(this, P).start(), o(this, r, h).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), document.removeEventListener("visibilitychange", n(this, T)), window.removeEventListener("focus", n(this, W)), n(this, P).stop();
  }
  render() {
    let e;
    return this._board ? e = o(this, r, me).call(this, this._board) : this._loadFailed ? e = l`<div class="state">
        <p>${this.localize.term("esattoDevOps_loadFailed")}</p>
        <uui-button look="primary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => o(this, r, h).call(this)}></uui-button>
      </div>` : e = l`<div class="state"><uui-loader aria-label=${this.localize.term("esattoDevOps_loading")}></uui-loader></div>`, l`${o(this, r, ve).call(this)}${e}`;
  }
};
g = /* @__PURE__ */ new WeakMap();
b = /* @__PURE__ */ new WeakMap();
w = /* @__PURE__ */ new WeakMap();
z = /* @__PURE__ */ new WeakMap();
P = /* @__PURE__ */ new WeakMap();
r = /* @__PURE__ */ new WeakSet();
h = async function(e = !1, t = !1) {
  if (n(this, g) || n(this, b) > 0) {
    x(this, w, !0);
    return;
  }
  const a = ++q(this, z)._;
  try {
    const s = await Ae();
    if (a !== n(this, z) || n(this, g) || n(this, b) > 0) return;
    t && this._board && Ie(this._board, s) || (this._board = s), this._loadFailed = !1, await o(this, r, de).call(this, s, a);
  } catch {
    if (a !== n(this, z)) return;
    this._board ? e || await o(this, r, L).call(this, this.localize.term("esattoDevOps_loadFailed")) : this._loadFailed = !0;
  }
};
de = async function(e, t) {
  try {
    const a = Se(await Le(e.columns.flatMap((s) => s.cards.map((i) => i.id))));
    if (t !== n(this, z) || JSON.stringify(a) === JSON.stringify(this._runs)) return;
    this._runs = a;
  } catch {
  }
};
F = function() {
  n(this, w) && (x(this, w, !1), o(this, r, h).call(this, !0));
};
T = /* @__PURE__ */ new WeakMap();
W = /* @__PURE__ */ new WeakMap();
L = function(e) {
  return Be(this, "danger", e);
};
J = async function(e, t) {
  const a = await this.getContext(ge);
  if (a)
    try {
      return await a.open(this, e, { data: t }).onSubmit();
    } catch {
      return;
    }
};
ue = async function(e) {
  await o(this, r, J).call(this, Xe, { ticketId: e }), await o(this, r, h).call(this);
};
he = async function() {
  if (!this._board) return;
  const e = this._board.columns.map((a) => ({ id: a.id, name: a.name, cardCount: a.cards.length }));
  (await o(this, r, J).call(this, Qe, { columns: e }))?.saved && await o(this, r, h).call(this);
};
pe = async function() {
  this._composing = !0, await this.updateComplete, this.shadowRoot?.querySelector("#new-item")?.focus();
};
X = /* @__PURE__ */ new WeakMap();
Q = /* @__PURE__ */ new WeakMap();
Y = /* @__PURE__ */ new WeakMap();
Z = /* @__PURE__ */ new WeakMap();
ve = function() {
  return l`
      <div class="toolbar">
        <uui-input
          id="search"
          type="search"
          label=${this.localize.term("esattoDevOps_searchLabel")}
          placeholder=${this.localize.term("esattoDevOps_searchPlaceholder")}
          .value=${this._query}
          @input=${(e) => this._query = e.target.value}>
          <uui-icon name="icon-search" slot="prepend"></uui-icon>
        </uui-input>
        <uui-button
          id="settings"
          look="secondary"
          compact
          label=${this.localize.term("esattoDevOps_settings")}
          ?disabled=${!this._board}
          @click=${() => o(this, r, he).call(this)}>
          <uui-icon name="icon-settings"></uui-icon>
        </uui-button>
        <uui-button
          id="new-item-button"
          look="primary"
          label=${this.localize.term("esattoDevOps_newItem")}
          ?disabled=${!this._board}
          @click=${() => o(this, r, pe).call(this)}></uui-button>
      </div>
    `;
};
fe = function() {
  return l`<uui-input
      id="new-item"
      slot="compose"
      label=${this.localize.term("esattoDevOps_newItemLabel")}
      placeholder=${this.localize.term("esattoDevOps_newItemPlaceholder")}
      maxlength="200"
      ?disabled=${this._creating}
      @keydown=${n(this, X)}></uui-input>`;
};
me = function(e) {
  if (e.columns.length === 0) return l`<p class="state">${this.localize.term("esattoDevOps_noColumns")}</p>`;
  const t = this._query.trim() !== "", a = Pe(e, this._query);
  return l`<div class="columns" @card-open=${(s) => o(this, r, ue).call(this, s.detail.ticketId)}>
      ${U(
    a.columns,
    (s) => s.id,
    (s, i) => l`<esatto-devops-column
          .column=${s}
          .runs=${this._runs}
          .accent=${i}
          .sortable=${!t}
          @card-drag-start=${n(this, Q)}
          @cards-change=${n(this, Y)}
          @card-drag-end=${n(this, Z)}>
          ${i === 0 && this._composing ? o(this, r, fe).call(this) : f}
        </esatto-devops-column>`
  )}
    </div>`;
};
p.styles = N`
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
$([
  E()
], p.prototype, "_board", 2);
$([
  E()
], p.prototype, "_runs", 2);
$([
  E()
], p.prototype, "_loadFailed", 2);
$([
  E()
], p.prototype, "_query", 2);
$([
  E()
], p.prototype, "_composing", 2);
$([
  E()
], p.prototype, "_creating", 2);
p = $([
  B("esatto-devops-board-view")
], p);
const lt = p;
export {
  p as EsattoDevOpsBoardViewElement,
  lt as default
};
//# sourceMappingURL=devops-board-view.js.map
