import { css as B, property as W, customElement as q, nothing as w, html as l, repeat as N, state as E } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as R } from "@umbraco-cms/backoffice/lit-element";
import { UmbModalToken as ee, UMB_MODAL_MANAGER_CONTEXT as he } from "@umbraco-cms/backoffice/modal";
import { c as pe, d as J, m as ve, g as fe, n as me } from "./notify.js";
import { s as ge, a as be, b as _e, h as Q, i as xe, c as we, l as Y, d as ye, m as $e, f as ke } from "./status.js";
import { UmbSorterController as ze } from "@umbraco-cms/backoffice/sorter";
var Ee = Object.defineProperty, Oe = Object.getOwnPropertyDescriptor, te = (e) => {
  throw TypeError(e);
}, ae = (e, t, a, i) => {
  for (var s = i > 1 ? void 0 : i ? Oe(t, a) : t, c = e.length - 1, d; c >= 0; c--)
    (d = e[c]) && (s = (i ? d(t, a, s) : d(s)) || s);
  return i && s && Ee(t, a, s), s;
}, De = (e, t, a) => t.has(e) || te("Cannot " + a), x = (e, t, a) => (De(e, t, "read from private field"), a ? a.call(e) : t.get(e)), Z = (e, t, a) => t.has(e) ? te("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), y, O;
let M = class extends R {
  constructor() {
    super(...arguments), Z(this, y, () => {
      this.card && this.dispatchEvent(new CustomEvent("card-open", { detail: { ticketId: this.card.id }, bubbles: !0, composed: !0 }));
    }), Z(this, O, (e) => {
      e.target !== this || e.key !== "Enter" && e.key !== " " || (e.preventDefault(), x(this, y).call(this));
    });
  }
  connectedCallback() {
    super.connectedCallback(), this.setAttribute("role", "button"), this.tabIndex = 0, this.addEventListener("click", x(this, y)), this.addEventListener("keydown", x(this, O));
  }
  disconnectedCallback() {
    super.disconnectedCallback(), this.removeEventListener("click", x(this, y)), this.removeEventListener("keydown", x(this, O));
  }
  willUpdate() {
    this.card && this.setAttribute("aria-label", `#${this.card.id} ${this.card.title}`);
  }
  render() {
    const e = this.card;
    return e ? l`
      <div class="head">
        <span class="id">#${e.id}</span>
        ${ge(e.status) ? l`<span class="status" style="--h: ${be(e.status)}">${this.localize.term(_e(e.status))}</span>` : w}
      </div>
      <div class="title">${e.title}</div>
      ${e.assigneeName ? l`<div class="assignee">
            <span class="avatar" style="--h: ${Q(e.assigneeName)}" aria-hidden="true">${xe(e.assigneeName)}</span>
            <span class="assignee-name">${e.assigneeName}</span>
          </div>` : w}
      ${e.tags.length > 0 ? l`<div class="tags">
            ${N(e.tags, (t) => t, (t) => l`<span class="tag" style="--h: ${Q(t)}">${t}</span>`)}
          </div>` : w}
    ` : w;
  }
};
y = /* @__PURE__ */ new WeakMap();
O = /* @__PURE__ */ new WeakMap();
M.styles = B`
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
ae([
  W({ attribute: !1 })
], M.prototype, "card", 2);
M = ae([
  q("esatto-devops-card")
], M);
var Ce = Object.defineProperty, Ie = Object.getOwnPropertyDescriptor, ie = (e) => {
  throw TypeError(e);
}, P = (e, t, a, i) => {
  for (var s = i > 1 ? void 0 : i ? Ie(t, a) : t, c = e.length - 1, d; c >= 0; c--)
    (d = e[c]) && (s = (i ? d(t, a, s) : d(s)) || s);
  return i && s && Ce(t, a, s), s;
}, se = (e, t, a) => t.has(e) || ie("Cannot " + a), T = (e, t, a) => (se(e, t, "read from private field"), a ? a.call(e) : t.get(e)), j = (e, t, a) => t.has(e) ? ie("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), L = (e, t, a) => (se(e, t, "access private method"), a), $, k, D;
const Me = "Esatto.DevOps.Board";
let b = class extends R {
  constructor() {
    super(...arguments), j(this, k), this.accent = 0, this.sortable = !0, j(this, $, new ze(this, {
      // Both sides as strings, so the sorter's identity checks never trip over number vs string.
      getUniqueOfElement: (e) => e.dataset.id,
      getUniqueOfModel: (e) => String(e.id),
      identifier: Me,
      itemSelector: "esatto-devops-card",
      containerSelector: ".cards",
      onStart: ({ item: e }) => L(this, k, D).call(this, "card-drag-start", { ticketId: e.id }),
      onChange: ({ model: e }) => {
        this.column && L(this, k, D).call(this, "cards-change", { columnId: this.column.id, cards: e });
      },
      onEnd: ({ item: e }) => L(this, k, D).call(this, "card-drag-end", { ticketId: e.id })
    }));
  }
  willUpdate(e) {
    e.has("accent") && this.style.setProperty("--accent", we(this.accent)), e.has("column") && T(this, $).setModel(this.column?.cards ?? []), e.has("sortable") && (this.sortable ? T(this, $).enable() : T(this, $).disable());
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
        ${N(
      e.cards,
      (t) => t.id,
      (t) => l`<esatto-devops-card data-id=${t.id} .card=${t}></esatto-devops-card>`
    )}
      </div>
    ` : l``;
  }
};
$ = /* @__PURE__ */ new WeakMap();
k = /* @__PURE__ */ new WeakSet();
D = function(e, t) {
  this.dispatchEvent(new CustomEvent(e, { detail: t, bubbles: !0, composed: !0 }));
};
b.styles = B`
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
P([
  W({ attribute: !1 })
], b.prototype, "column", 2);
P([
  W({ type: Number })
], b.prototype, "accent", 2);
P([
  W({ type: Boolean })
], b.prototype, "sortable", 2);
b = P([
  q("esatto-devops-column")
], b);
const Se = new ee("Esatto.DevOps.Modal.Ticket", {
  modal: { type: "sidebar", size: "large" },
  value: { changed: !1 }
}), We = new ee(
  "Esatto.DevOps.Modal.BoardSettings",
  { modal: { type: "dialog" }, value: { saved: !1 } }
);
var Pe = Object.defineProperty, Te = Object.getOwnPropertyDescriptor, re = (e) => {
  throw TypeError(e);
}, _ = (e, t, a, i) => {
  for (var s = i > 1 ? void 0 : i ? Te(t, a) : t, c = e.length - 1, d; c >= 0; c--)
    (d = e[c]) && (s = (i ? d(t, a, s) : d(s)) || s);
  return i && s && Pe(t, a, s), s;
}, U = (e, t, a) => t.has(e) || re("Cannot " + a), n = (e, t, a) => (U(e, t, "read from private field"), a ? a.call(e) : t.get(e)), u = (e, t, a) => t.has(e) ? re("Cannot add the same private member more than once") : t instanceof WeakSet ? t.add(e) : t.set(e, a), v = (e, t, a, i) => (U(e, t, "write to private field"), t.set(e, a), a), o = (e, t, a) => (U(e, t, "access private method"), a), A = (e, t, a, i) => ({
  set _(s) {
    v(e, t, s);
  },
  get _() {
    return n(e, t, i);
  }
}), f, m, g, z, r, h, F, C, I, S, V, oe, ne, le, G, K, H, X, ce, de, ue;
let p = class extends R {
  constructor() {
    super(...arguments), u(this, r), this._loadFailed = !1, this._query = "", this._composing = !1, this._creating = !1, u(this, f), u(this, m, 0), u(this, g, !1), u(this, z, 0), u(this, C, () => {
      document.visibilityState === "visible" && o(this, r, h).call(this, !0);
    }), u(this, I, () => {
      o(this, r, h).call(this, !0);
    }), u(this, G, async (e) => {
      if (e.key === "Escape") {
        this._composing = !1;
        return;
      }
      if (e.key !== "Enter" || this._creating) return;
      const a = e.target.value.trim();
      if (a !== "") {
        this._creating = !0;
        try {
          await pe(a), this._composing = !1, await o(this, r, h).call(this);
        } catch (i) {
          await o(this, r, S).call(this, J(this.localize.term("esattoDevOps_createFailed"), i));
        } finally {
          this._creating = !1;
        }
      }
    }), u(this, K, (e) => {
      if (!this._board) return;
      const t = Y(this._board, e.detail.ticketId);
      t && v(this, f, { ticketId: e.detail.ticketId, before: this._board, from: t, ending: !1 });
    }), u(this, H, (e) => {
      if (!this._board) return;
      const { columnId: t, cards: a } = e.detail;
      this._board = { columns: this._board.columns.map((i) => i.id === t ? { ...i, cards: a } : i) };
    }), u(this, X, async () => {
      const e = n(this, f);
      if (!e || e.ending) return;
      e.ending = !0, await new Promise((i) => setTimeout(i)), v(this, f, void 0);
      const t = this._board ? Y(this._board, e.ticketId) : void 0;
      if (!this._board || !t || t.columnId === e.from.columnId && t.index === e.from.index) {
        o(this, r, F).call(this);
        return;
      }
      const a = ye(e.before, e.ticketId, t.columnId, t.index);
      this._board = a, A(this, m)._++;
      try {
        const i = await ve(e.ticketId, t.columnId, t.index);
        $e(a, i) || v(this, g, !0);
      } catch (i) {
        this._board = e.before, v(this, g, !0), await o(this, r, S).call(this, J(this.localize.term("esattoDevOps_moveFailed"), i));
      } finally {
        A(this, m)._--, n(this, m) === 0 && o(this, r, F).call(this);
      }
    });
  }
  connectedCallback() {
    super.connectedCallback(), document.addEventListener("visibilitychange", n(this, C)), window.addEventListener("focus", n(this, I)), o(this, r, h).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), document.removeEventListener("visibilitychange", n(this, C)), window.removeEventListener("focus", n(this, I));
  }
  render() {
    let e;
    return this._board ? e = o(this, r, ue).call(this, this._board) : this._loadFailed ? e = l`<div class="state">
        <p>${this.localize.term("esattoDevOps_loadFailed")}</p>
        <uui-button look="primary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => o(this, r, h).call(this)}></uui-button>
      </div>` : e = l`<div class="state"><uui-loader aria-label=${this.localize.term("esattoDevOps_loading")}></uui-loader></div>`, l`${o(this, r, ce).call(this)}${e}`;
  }
};
f = /* @__PURE__ */ new WeakMap();
m = /* @__PURE__ */ new WeakMap();
g = /* @__PURE__ */ new WeakMap();
z = /* @__PURE__ */ new WeakMap();
r = /* @__PURE__ */ new WeakSet();
h = async function(e = !1) {
  if (n(this, f) || n(this, m) > 0) {
    v(this, g, !0);
    return;
  }
  const t = ++A(this, z)._;
  try {
    const a = await fe();
    if (t !== n(this, z) || n(this, f) || n(this, m) > 0) return;
    this._board = a, this._loadFailed = !1;
  } catch {
    if (t !== n(this, z)) return;
    this._board ? e || await o(this, r, S).call(this, this.localize.term("esattoDevOps_loadFailed")) : this._loadFailed = !0;
  }
};
F = function() {
  n(this, g) && (v(this, g, !1), o(this, r, h).call(this, !0));
};
C = /* @__PURE__ */ new WeakMap();
I = /* @__PURE__ */ new WeakMap();
S = function(e) {
  return me(this, "danger", e);
};
V = async function(e, t) {
  const a = await this.getContext(he);
  if (a)
    try {
      return await a.open(this, e, { data: t }).onSubmit();
    } catch {
      return;
    }
};
oe = async function(e) {
  await o(this, r, V).call(this, Se, { ticketId: e }), await o(this, r, h).call(this);
};
ne = async function() {
  if (!this._board) return;
  const e = this._board.columns.map((a) => ({ id: a.id, name: a.name, cardCount: a.cards.length }));
  (await o(this, r, V).call(this, We, { columns: e }))?.saved && await o(this, r, h).call(this);
};
le = async function() {
  this._composing = !0, await this.updateComplete, this.shadowRoot?.querySelector("#new-item")?.focus();
};
G = /* @__PURE__ */ new WeakMap();
K = /* @__PURE__ */ new WeakMap();
H = /* @__PURE__ */ new WeakMap();
X = /* @__PURE__ */ new WeakMap();
ce = function() {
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
        <uui-button id="reload" look="secondary" compact label=${this.localize.term("esattoDevOps_reload")} @click=${() => o(this, r, h).call(this)}>
          <uui-icon name="icon-refresh"></uui-icon>
        </uui-button>
        <uui-button
          id="settings"
          look="secondary"
          compact
          label=${this.localize.term("esattoDevOps_settings")}
          ?disabled=${!this._board}
          @click=${() => o(this, r, ne).call(this)}>
          <uui-icon name="icon-settings"></uui-icon>
        </uui-button>
        <uui-button
          id="new-item-button"
          look="primary"
          label=${this.localize.term("esattoDevOps_newItem")}
          ?disabled=${!this._board}
          @click=${() => o(this, r, le).call(this)}></uui-button>
      </div>
    `;
};
de = function() {
  return l`<uui-input
      id="new-item"
      slot="compose"
      label=${this.localize.term("esattoDevOps_newItemLabel")}
      placeholder=${this.localize.term("esattoDevOps_newItemPlaceholder")}
      maxlength="200"
      ?disabled=${this._creating}
      @keydown=${n(this, G)}></uui-input>`;
};
ue = function(e) {
  if (e.columns.length === 0) return l`<p class="state">${this.localize.term("esattoDevOps_noColumns")}</p>`;
  const t = this._query.trim() !== "", a = ke(e, this._query);
  return l`<div class="columns" @card-open=${(i) => o(this, r, oe).call(this, i.detail.ticketId)}>
      ${N(
    a.columns,
    (i) => i.id,
    (i, s) => l`<esatto-devops-column
          .column=${i}
          .accent=${s}
          .sortable=${!t}
          @card-drag-start=${n(this, K)}
          @cards-change=${n(this, H)}
          @card-drag-end=${n(this, X)}>
          ${s === 0 && this._composing ? o(this, r, de).call(this) : w}
        </esatto-devops-column>`
  )}
    </div>`;
};
p.styles = B`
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
_([
  E()
], p.prototype, "_board", 2);
_([
  E()
], p.prototype, "_loadFailed", 2);
_([
  E()
], p.prototype, "_query", 2);
_([
  E()
], p.prototype, "_composing", 2);
_([
  E()
], p.prototype, "_creating", 2);
p = _([
  q("esatto-devops-board-view")
], p);
const Re = p;
export {
  p as EsattoDevOpsBoardViewElement,
  Re as default
};
//# sourceMappingURL=devops-board-view.js.map
