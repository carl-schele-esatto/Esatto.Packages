import { css as B, property as A, customElement as N, nothing as b, html as l, repeat as U, state as C } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as V } from "@umbraco-cms/backoffice/lit-element";
import { UmbModalToken as ie, UMB_MODAL_MANAGER_CONTEXT as me } from "@umbraco-cms/backoffice/modal";
import { c as ge, d as Z, m as be, g as _e, n as xe } from "./notify.js";
import { s as we, p as j, a as ye, b as $e, c as ke, d as ze, e as Ee, h as ee, i as Oe, m as Ce, f as De, g as Me, l as te, j as Ie, k as Se, n as Te, o as Pe } from "./status.js";
import { UmbSorterController as We } from "@umbraco-cms/backoffice/sorter";
const Ae = 15e3;
class Le {
  #t;
  #a;
  #s;
  #i;
  /** Changes on every start and stop, so a round that was running when we stopped knows it must not schedule another. */
  #e = 0;
  /**
   * @param refresh    does the refresh
   * @param canRefresh asked at the start of every round; a round where it says no is skipped (tab hidden, card being dragged)
   */
  constructor(t, a, s = Ae) {
    this.#t = t, this.#a = a, this.#s = s;
  }
  start() {
    this.stop(), this.#r(this.#e);
  }
  stop() {
    this.#e++, clearTimeout(this.#i);
  }
  #r(t) {
    this.#i = setTimeout(async () => {
      if (this.#a())
        try {
          await this.#t();
        } catch {
        }
      t === this.#e && this.#r(t);
    }, this.#s);
  }
}
var Re = Object.defineProperty, Fe = Object.getOwnPropertyDescriptor, re = (e) => {
  throw TypeError(e);
}, oe = (e, t, a, s) => {
  for (var i = s > 1 ? void 0 : s ? Fe(t, a) : t, d = e.length - 1, h; d >= 0; d--)
    (h = e[d]) && (i = (s ? h(t, a, i) : h(i)) || i);
  return s && i && Re(t, a, i), i;
}, qe = (e, t, a) => t.has(e) || re("Cannot " + a), z = (e, t, a) => (qe(e, t, "read from private field"), a ? a.call(e) : t.get(e)), ae = (e, t, a) => t.has(e) ? re("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), E, D;
let T = class extends V {
  constructor() {
    super(...arguments), ae(this, E, () => {
      this.card && this.dispatchEvent(new CustomEvent("card-open", { detail: { ticketId: this.card.id }, bubbles: !0, composed: !0 }));
    }), ae(this, D, (e) => {
      e.target !== this || e.key !== "Enter" && e.key !== " " || (e.preventDefault(), z(this, E).call(this));
    });
  }
  connectedCallback() {
    super.connectedCallback(), this.setAttribute("role", "button"), this.tabIndex = 0, this.addEventListener("click", z(this, E)), this.addEventListener("keydown", z(this, D));
  }
  disconnectedCallback() {
    super.disconnectedCallback(), this.removeEventListener("click", z(this, E)), this.removeEventListener("keydown", z(this, D));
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
          ${we(e.priority) ? l`<span
                class=${j(e.priority) === null ? "priority" : "priority hot"}
                style="--h: ${j(e.priority) ?? 0}"
                title=${this.localize.term("esattoDevOps_priorityOnCard", this.localize.term(ye(e.priority)))}
                >P${e.priority}</span
              >` : b}
          ${$e(e.status) ? l`<span class="status" style="--h: ${ke(e.status)}">${this.localize.term(ze(e.status))}</span>` : b}
          ${Ee(e.effort) ? l`<span class="effort" title=${this.localize.term("esattoDevOps_effortOnCard", e.effort)}>${e.effort}</span>` : b}
        </span>
      </div>
      <div class="title">${e.title}</div>
      ${e.assigneeName ? l`<div class="assignee">
            <span class="avatar" style="--h: ${ee(e.assigneeName)}" aria-hidden="true">${Oe(e.assigneeName)}</span>
            <span class="assignee-name">${e.assigneeName}</span>
          </div>` : b}
      ${e.tags.length > 0 ? l`<div class="tags">
            ${U(e.tags, (t) => t, (t) => l`<span class="tag" style="--h: ${ee(t)}">${t}</span>`)}
          </div>` : b}
    ` : b;
  }
};
E = /* @__PURE__ */ new WeakMap();
D = /* @__PURE__ */ new WeakMap();
T.styles = B`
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
  `;
oe([
  A({ attribute: !1 })
], T.prototype, "card", 2);
T = oe([
  N("esatto-devops-card")
], T);
var Be = Object.defineProperty, Ne = Object.getOwnPropertyDescriptor, ne = (e) => {
  throw TypeError(e);
}, L = (e, t, a, s) => {
  for (var i = s > 1 ? void 0 : s ? Ne(t, a) : t, d = e.length - 1, h; d >= 0; d--)
    (h = e[d]) && (i = (s ? h(t, a, i) : h(i)) || i);
  return s && i && Be(t, a, i), i;
}, le = (e, t, a) => t.has(e) || ne("Cannot " + a), y = (e, t, a) => (le(e, t, "read from private field"), a ? a.call(e) : t.get(e)), se = (e, t, a) => t.has(e) ? ne("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), _ = (e, t, a) => (le(e, t, "access private method"), a), f, p, R, G, P;
const Ue = "Esatto.DevOps.Board";
let $ = class extends V {
  constructor() {
    super(...arguments), se(this, p), this.accent = 0, this.sortable = !0, se(this, f, new We(this, {
      // Both sides as strings, so the sorter's identity checks never trip over number vs string.
      getUniqueOfElement: (e) => e.dataset.id,
      getUniqueOfModel: (e) => String(e.id),
      identifier: Ue,
      itemSelector: "esatto-devops-card",
      containerSelector: ".cards",
      onStart: ({ item: e }) => _(this, p, P).call(this, "card-drag-start", { ticketId: e.id }),
      onChange: ({ model: e }) => _(this, p, G).call(this, e),
      // The sorter's own insert and move take -1 ("below the last card") as "one before the end", so a card dropped at the bottom of a column
      // would land second to last. These two put it last (see insertAt and moveWithin).
      performItemInsert: ({ item: e, newIndex: t }) => _(this, p, R).call(this, De(y(this, f).getModel(), e, t)),
      performItemMove: ({ newIndex: e, oldIndex: t }) => _(this, p, R).call(this, Ce(y(this, f).getModel(), t, e)),
      onEnd: ({ item: e }) => _(this, p, P).call(this, "card-drag-end", { ticketId: e.id })
    }));
  }
  willUpdate(e) {
    e.has("accent") && this.style.setProperty("--accent", Me(this.accent)), e.has("column") && y(this, f).setModel(this.column?.cards ?? []), e.has("sortable") && (this.sortable ? y(this, f).enable() : y(this, f).disable());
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
      (t) => l`<esatto-devops-card data-id=${t.id} .card=${t}></esatto-devops-card>`
    )}
      </div>
    ` : l``;
  }
};
f = /* @__PURE__ */ new WeakMap();
p = /* @__PURE__ */ new WeakSet();
R = function(e) {
  return y(this, f).setModel(e), _(this, p, G).call(this, e), !0;
};
G = function(e) {
  this.column && _(this, p, P).call(this, "cards-change", { columnId: this.column.id, cards: e });
};
P = function(e, t) {
  this.dispatchEvent(new CustomEvent(e, { detail: t, bubbles: !0, composed: !0 }));
};
$.styles = B`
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
L([
  A({ attribute: !1 })
], $.prototype, "column", 2);
L([
  A({ type: Number })
], $.prototype, "accent", 2);
L([
  A({ type: Boolean })
], $.prototype, "sortable", 2);
$ = L([
  N("esatto-devops-column")
], $);
const Ve = new ie("Esatto.DevOps.Modal.Ticket", {
  modal: { type: "sidebar", size: "large" },
  value: { changed: !1 }
}), Ge = new ie(
  "Esatto.DevOps.Modal.BoardSettings",
  { modal: { type: "dialog" }, value: { saved: !1 } }
);
var Ke = Object.defineProperty, He = Object.getOwnPropertyDescriptor, ce = (e) => {
  throw TypeError(e);
}, k = (e, t, a, s) => {
  for (var i = s > 1 ? void 0 : s ? He(t, a) : t, d = e.length - 1, h; d >= 0; d--)
    (h = e[d]) && (i = (s ? h(t, a, i) : h(i)) || i);
  return s && i && Ke(t, a, i), i;
}, K = (e, t, a) => t.has(e) || ce("Cannot " + a), n = (e, t, a) => (K(e, t, "read from private field"), a ? a.call(e) : t.get(e)), c = (e, t, a) => t.has(e) ? ce("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), x = (e, t, a, s) => (K(e, t, "write to private field"), t.set(e, a), a), o = (e, t, a) => (K(e, t, "access private method"), a), F = (e, t, a, s) => ({
  set _(i) {
    x(e, t, i);
  },
  get _() {
    return n(e, t, s);
  }
}), m, g, w, O, M, r, u, q, I, S, W, H, de, he, ue, X, J, Q, Y, pe, ve, fe;
let v = class extends V {
  constructor() {
    super(...arguments), c(this, r), this._loadFailed = !1, this._query = "", this._composing = !1, this._creating = !1, c(this, m), c(this, g, 0), c(this, w, !1), c(this, O, 0), c(this, M, new Le(
      () => o(this, r, u).call(this, !0, !0),
      () => document.visibilityState === "visible" && !n(this, m) && n(this, g) === 0
    )), c(this, I, () => {
      document.visibilityState === "visible" && o(this, r, u).call(this, !0);
    }), c(this, S, () => {
      o(this, r, u).call(this, !0);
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
          await ge(a), this._composing = !1, await o(this, r, u).call(this);
        } catch (s) {
          await o(this, r, W).call(this, Z(this.localize.term("esattoDevOps_createFailed"), s));
        } finally {
          this._creating = !1;
        }
      }
    }), c(this, J, (e) => {
      if (!this._board) return;
      const t = te(this._board, e.detail.ticketId);
      t && x(this, m, { ticketId: e.detail.ticketId, before: this._board, from: t, ending: !1 });
    }), c(this, Q, (e) => {
      if (!this._board) return;
      const { columnId: t, cards: a } = e.detail;
      this._board = { columns: this._board.columns.map((s) => s.id === t ? { ...s, cards: a } : s) };
    }), c(this, Y, async () => {
      const e = n(this, m);
      if (!e || e.ending) return;
      e.ending = !0, await new Promise((s) => setTimeout(s)), x(this, m, void 0);
      const t = this._board ? te(this._board, e.ticketId) : void 0;
      if (!this._board || !t || t.columnId === e.from.columnId && t.index === e.from.index) {
        o(this, r, q).call(this);
        return;
      }
      const a = Ie(e.before, e.ticketId, t.columnId, t.index);
      this._board = a, F(this, g)._++;
      try {
        const s = await be(e.ticketId, t.columnId, t.index);
        Se(a, s) || x(this, w, !0);
      } catch (s) {
        this._board = e.before, x(this, w, !0), await o(this, r, W).call(this, Z(this.localize.term("esattoDevOps_moveFailed"), s));
      } finally {
        F(this, g)._--, n(this, g) === 0 && o(this, r, q).call(this);
      }
    });
  }
  connectedCallback() {
    super.connectedCallback(), document.addEventListener("visibilitychange", n(this, I)), window.addEventListener("focus", n(this, S)), n(this, M).start(), o(this, r, u).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), document.removeEventListener("visibilitychange", n(this, I)), window.removeEventListener("focus", n(this, S)), n(this, M).stop();
  }
  render() {
    let e;
    return this._board ? e = o(this, r, fe).call(this, this._board) : this._loadFailed ? e = l`<div class="state">
        <p>${this.localize.term("esattoDevOps_loadFailed")}</p>
        <uui-button look="primary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => o(this, r, u).call(this)}></uui-button>
      </div>` : e = l`<div class="state"><uui-loader aria-label=${this.localize.term("esattoDevOps_loading")}></uui-loader></div>`, l`${o(this, r, pe).call(this)}${e}`;
  }
};
m = /* @__PURE__ */ new WeakMap();
g = /* @__PURE__ */ new WeakMap();
w = /* @__PURE__ */ new WeakMap();
O = /* @__PURE__ */ new WeakMap();
M = /* @__PURE__ */ new WeakMap();
r = /* @__PURE__ */ new WeakSet();
u = async function(e = !1, t = !1) {
  if (n(this, m) || n(this, g) > 0) {
    x(this, w, !0);
    return;
  }
  const a = ++F(this, O)._;
  try {
    const s = await _e();
    if (a !== n(this, O) || n(this, m) || n(this, g) > 0) return;
    t && this._board && Te(this._board, s) || (this._board = s), this._loadFailed = !1;
  } catch {
    if (a !== n(this, O)) return;
    this._board ? e || await o(this, r, W).call(this, this.localize.term("esattoDevOps_loadFailed")) : this._loadFailed = !0;
  }
};
q = function() {
  n(this, w) && (x(this, w, !1), o(this, r, u).call(this, !0));
};
I = /* @__PURE__ */ new WeakMap();
S = /* @__PURE__ */ new WeakMap();
W = function(e) {
  return xe(this, "danger", e);
};
H = async function(e, t) {
  const a = await this.getContext(me);
  if (a)
    try {
      return await a.open(this, e, { data: t }).onSubmit();
    } catch {
      return;
    }
};
de = async function(e) {
  await o(this, r, H).call(this, Ve, { ticketId: e }), await o(this, r, u).call(this);
};
he = async function() {
  if (!this._board) return;
  const e = this._board.columns.map((a) => ({ id: a.id, name: a.name, cardCount: a.cards.length }));
  (await o(this, r, H).call(this, Ge, { columns: e }))?.saved && await o(this, r, u).call(this);
};
ue = async function() {
  this._composing = !0, await this.updateComplete, this.shadowRoot?.querySelector("#new-item")?.focus();
};
X = /* @__PURE__ */ new WeakMap();
J = /* @__PURE__ */ new WeakMap();
Q = /* @__PURE__ */ new WeakMap();
Y = /* @__PURE__ */ new WeakMap();
pe = function() {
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
          @click=${() => o(this, r, ue).call(this)}></uui-button>
      </div>
    `;
};
ve = function() {
  return l`<uui-input
      id="new-item"
      slot="compose"
      label=${this.localize.term("esattoDevOps_newItemLabel")}
      placeholder=${this.localize.term("esattoDevOps_newItemPlaceholder")}
      maxlength="200"
      ?disabled=${this._creating}
      @keydown=${n(this, X)}></uui-input>`;
};
fe = function(e) {
  if (e.columns.length === 0) return l`<p class="state">${this.localize.term("esattoDevOps_noColumns")}</p>`;
  const t = this._query.trim() !== "", a = Pe(e, this._query);
  return l`<div class="columns" @card-open=${(s) => o(this, r, de).call(this, s.detail.ticketId)}>
      ${U(
    a.columns,
    (s) => s.id,
    (s, i) => l`<esatto-devops-column
          .column=${s}
          .accent=${i}
          .sortable=${!t}
          @card-drag-start=${n(this, J)}
          @cards-change=${n(this, Q)}
          @card-drag-end=${n(this, Y)}>
          ${i === 0 && this._composing ? o(this, r, ve).call(this) : b}
        </esatto-devops-column>`
  )}
    </div>`;
};
v.styles = B`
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
      flex: 1;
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
      grid-auto-columns: minmax(280px, 1fr);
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
  `;
k([
  C()
], v.prototype, "_board", 2);
k([
  C()
], v.prototype, "_loadFailed", 2);
k([
  C()
], v.prototype, "_query", 2);
k([
  C()
], v.prototype, "_composing", 2);
k([
  C()
], v.prototype, "_creating", 2);
v = k([
  N("esatto-devops-board-view")
], v);
const et = v;
export {
  v as EsattoDevOpsBoardViewElement,
  et as default
};
//# sourceMappingURL=devops-board-view.js.map
