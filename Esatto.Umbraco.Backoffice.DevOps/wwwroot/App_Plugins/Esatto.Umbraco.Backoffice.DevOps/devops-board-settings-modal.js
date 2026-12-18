import { css as U, state as y, customElement as R, nothing as k, html as m, repeat as W } from "@umbraco-cms/backoffice/external/lit";
import { UmbModalBaseElement as x } from "@umbraco-cms/backoffice/modal";
import { UmbSorterController as q } from "@umbraco-cms/backoffice/sorter";
import { b as L } from "./api.js";
import { i as A, n as B, d as G } from "./notify.js";
const H = 50;
function P(t, e, s) {
  const a = [...t];
  if (!Number.isInteger(e) || e < 0 || e >= t.length) return a;
  const i = Math.min(Math.max(Math.trunc(s), 0), t.length - 1), [n] = a.splice(e, 1);
  return a.splice(i, 0, n), a;
}
function T(t, e) {
  return t.cardCount === 0 && e.length > 1;
}
function F(t) {
  const e = [], s = /* @__PURE__ */ new Set();
  return t.forEach((a, i) => {
    const n = a.name.trim();
    n === "" ? e.push({ index: i, code: "NameRequired" }) : n.length > H ? e.push({ index: i, code: "NameTooLong" }) : s.has(n.toLowerCase()) ? e.push({ index: i, code: "NameNotUnique" }) : s.add(n.toLowerCase());
  }), e;
}
function I(t) {
  return t.map((e) => ({ id: e.id, name: e.name.trim() }));
}
function V(t, e) {
  return t.length !== e.length || t.some((s, a) => s.id !== e[a].id || s.name.trim() !== e[a].name.trim());
}
var K = Object.defineProperty, X = Object.getOwnPropertyDescriptor, z = (t) => {
  throw TypeError(t);
}, _ = (t, e, s, a) => {
  for (var i = a > 1 ? void 0 : a ? X(e, s) : e, n = t.length - 1, f; n >= 0; n--)
    (f = t[n]) && (i = (a ? f(e, s, i) : f(i)) || i);
  return a && i && K(e, s, i), i;
}, b = (t, e, s) => e.has(t) || z("Cannot " + s), d = (t, e, s) => (b(t, e, "read from private field"), e.get(t)), u = (t, e, s) => e.has(t) ? z("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, s), g = (t, e, s, a) => (b(t, e, "write to private field"), e.set(t, s), s), r = (t, e, s) => (b(t, e, "access private method"), s), O = (t, e, s, a) => ({
  set _(i) {
    g(t, e, i);
  },
  get _() {
    return d(t, e);
  }
}), h, p, v, $, o, c, C, w, D, M, E, S, N;
let l = class extends x {
  constructor() {
    super(...arguments), u(this, o), this._rows = [], this._saving = !1, u(this, h, []), u(this, p, !1), u(this, v, 1), u(this, $, new q(this, {
      getUniqueOfElement: (t) => t.dataset.key,
      getUniqueOfModel: (t) => String(t.key),
      identifier: "Esatto.DevOps.ColumnRows",
      itemSelector: ".row",
      containerSelector: ".rows",
      handleSelector: ".handle",
      onChange: ({ model: t }) => this._rows = t
    }));
  }
  willUpdate() {
    d(this, p) || !this.data || (g(this, p, !0), g(this, h, this.data.columns.map((t) => ({ key: O(this, v)._++, id: t.id, name: t.name, cardCount: t.cardCount }))), r(this, o, c).call(this, d(this, h)));
  }
  render() {
    const t = F(this._rows), e = new Map(t.map((a) => [a.index, a.code])), s = t.length === 0 && V(d(this, h), this._rows) && !this._saving;
    return m`<umb-body-layout headline=${this.localize.term("esattoDevOps_settingsHeadline")}>
      <p class="hint">${this.localize.term("esattoDevOps_settingsHint")}</p>
      ${this._error ? m`<uui-form-validation-message class="form-error" role="alert">${this._error}</uui-form-validation-message>` : k}
      <div class="rows">${W(this._rows, (a) => a.key, (a, i) => r(this, o, N).call(this, a, i, e.get(i)))}</div>
      <uui-button id="add" look="placeholder" label=${this.localize.term("esattoDevOps_addColumn")} @click=${() => r(this, o, M).call(this)}></uui-button>
      <div slot="actions">
        <uui-button id="cancel" look="secondary" label=${this.localize.term("esattoDevOps_cancel")} @click=${this._rejectModal}></uui-button>
        <uui-button
          id="save"
          look="primary"
          color="positive"
          label=${this.localize.term("esattoDevOps_save")}
          ?disabled=${!s}
          .state=${this._saving ? "waiting" : void 0}
          @click=${() => r(this, o, E).call(this)}></uui-button>
      </div>
    </umb-body-layout>`;
  }
};
h = /* @__PURE__ */ new WeakMap();
p = /* @__PURE__ */ new WeakMap();
v = /* @__PURE__ */ new WeakMap();
$ = /* @__PURE__ */ new WeakMap();
o = /* @__PURE__ */ new WeakSet();
c = function(t) {
  this._rows = t, d(this, $).setModel(t);
};
C = function(t, e) {
  r(this, o, c).call(this, this._rows.map((s) => s.key === t ? { ...s, name: e } : s));
};
w = function(t, e) {
  r(this, o, c).call(this, P(this._rows, t, e));
};
D = function(t) {
  r(this, o, c).call(this, this._rows.filter((e) => e.key !== t));
};
M = async function() {
  const t = O(this, v)._++;
  r(this, o, c).call(this, [...this._rows, { key: t, id: null, name: "", cardCount: 0 }]), await this.updateComplete, this.shadowRoot?.querySelector(`.row[data-key="${t}"] .name`)?.focus();
};
E = async function() {
  if (!this._saving) {
    this._saving = !0, this._error = void 0;
    try {
      await L(I(this._rows)), this.updateValue({ saved: !0 }), this._submitModal();
    } catch (t) {
      A(t) ? (await B(this, "danger", this.localize.term("esattoDevOps_columnGone")), this.updateValue({ saved: !0 }), this._submitModal()) : this._error = G(this.localize.term("esattoDevOps_saveColumnsFailed"), t);
    } finally {
      this._saving = !1;
    }
  }
};
S = function(t) {
  return this.localize.term(`esattoDevOps_problem${t}`);
};
N = function(t, e, s) {
  const a = T(t, this._rows), i = t.cardCount > 0 ? this.localize.term("esattoDevOps_moveCardsFirst") : this.localize.term("esattoDevOps_lastColumn");
  return m`<div class="row" data-key=${t.key}>
      <uui-icon class="handle" name="icon-navigation" title=${this.localize.term("esattoDevOps_dragHandle")}></uui-icon>
      <div class="field">
        <uui-input
          class="name"
          label=${this.localize.term("esattoDevOps_columnName")}
          .value=${t.name}
          .error=${s !== void 0}
          @input=${(n) => r(this, o, C).call(this, t.key, n.target.value)}></uui-input>
        ${s ? m`<div class="problem" role="alert">${r(this, o, S).call(this, s)}</div>` : k}
      </div>
      <span class="count">${this.localize.term("esattoDevOps_cardsInColumn", t.cardCount)}</span>
      <uui-button class="up" compact look="secondary" label=${this.localize.term("esattoDevOps_moveUp")} ?disabled=${e === 0} @click=${() => r(this, o, w).call(this, e, e - 1)}>
        <uui-icon name="icon-arrow-up"></uui-icon>
      </uui-button>
      <uui-button class="down" compact look="secondary" label=${this.localize.term("esattoDevOps_moveDown")} ?disabled=${e === this._rows.length - 1} @click=${() => r(this, o, w).call(this, e, e + 1)}>
        <uui-icon name="icon-arrow-down"></uui-icon>
      </uui-button>
      <span class="delete-wrap" title=${a ? "" : i}>
        <uui-button class="delete" compact look="secondary" color="danger" label=${this.localize.term("esattoDevOps_deleteColumn")} ?disabled=${!a} @click=${() => r(this, o, D).call(this, t.key)}>
          <uui-icon name="icon-trash"></uui-icon>
        </uui-button>
      </span>
    </div>`;
};
l.styles = U`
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
_([
  y()
], l.prototype, "_rows", 2);
_([
  y()
], l.prototype, "_saving", 2);
_([
  y()
], l.prototype, "_error", 2);
l = _([
  R("esatto-devops-board-settings-modal")
], l);
const tt = l;
export {
  l as EsattoDevOpsBoardSettingsModalElement,
  tt as default
};
//# sourceMappingURL=devops-board-settings-modal.js.map
