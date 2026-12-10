import { css as Q, state as h, customElement as Y, html as c, repeat as Z, nothing as y } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as tt } from "@umbraco-cms/backoffice/lit-element";
import { umbConfirmModal as et } from "@umbraco-cms/backoffice/modal";
import { p as it, n as w, q as at, t as st, d as ot, v as lt, w as ct, x as rt, y as nt } from "./notify.js";
const dt = ["Pending", "Creating", "Failed", "Created"], R = 4e3, ut = (t) => `esattoDevOps_tictacState_${dt.includes(t) ? t : "unknown"}`, ht = { Pending: 38, Creating: 215, Failed: 2, Created: 150 }, pt = (t) => ht[t] ?? 215, vt = (t) => t.state === "Failed", _t = (t) => t.some((e) => e.state === "Pending" || e.state === "Creating"), bt = (t) => _t(t) ? 3e3 : 2e4, L = (t, e) => t.enabled !== e.enabled || (t.projectId ?? "") !== (e.projectId ?? ""), W = (t) => t.trim().length > 0 && t.length <= R;
var mt = Object.defineProperty, ft = Object.getOwnPropertyDescriptor, A = (t) => {
  throw TypeError(t);
}, d = (t, e, s, o) => {
  for (var u = o > 1 ? void 0 : o ? ft(e, s) : e, x = t.length - 1, I; x >= 0; x--)
    (I = t[x]) && (u = (o ? I(e, s, u) : I(u)) || u);
  return o && u && mt(e, s, u), u;
}, T = (t, e, s) => e.has(t) || A("Cannot " + s), l = (t, e, s) => (T(t, e, "read from private field"), s ? s.call(t) : e.get(t)), n = (t, e, s) => e.has(t) ? A("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, s), _ = (t, e, s, o) => (T(t, e, "write to private field"), e.set(t, s), s), a = (t, e, s) => (T(t, e, "access private method"), s), E = (t, e, s, o) => ({
  set _(u) {
    _(t, e, u);
  },
  get _() {
    return l(t, e, o);
  }
}), $, v, f, i, p, b, g, C, k, O, z, m, S, M, N, H, q, F, P, V, D, j, U, G, K, B, J, X;
let r = class extends tt {
  constructor() {
    super(...arguments), n(this, i), this._loadFailed = !1, this._projects = [], this._projectsFailed = !1, this._code = "", this._enabled = !1, this._projectId = "", this._working = !1, n(this, $), n(this, v, 0), n(this, f, !1), n(this, g, 0), n(this, O, () => {
      document.visibilityState === "visible" && a(this, i, p).call(this, !0);
    }), n(this, z, () => {
      a(this, i, p).call(this, !0);
    }), n(this, F, (t) => {
      this._projectId = t.target.value, this._projectId === "" && (this._enabled = !1);
    }), n(this, P, (t) => {
      this._enabled = t.target.checked;
    }), n(this, D, ""), n(this, j, []);
  }
  connectedCallback() {
    super.connectedCallback(), _(this, f, !0), document.addEventListener("visibilitychange", l(this, O)), window.addEventListener("focus", l(this, z)), a(this, i, p).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), _(this, f, !1), document.removeEventListener("visibilitychange", l(this, O)), window.removeEventListener("focus", l(this, z)), window.clearTimeout(l(this, $));
  }
  render() {
    return this._overview ? c`<p class="intro">${this.localize.term("esattoDevOps_tictacIntro")}</p>
      ${a(this, i, B).call(this, this._overview)}${a(this, i, X).call(this, this._overview)}` : this._loadFailed ? c`<div class="state">
            <p>${this.localize.term("esattoDevOps_tictacLoadFailed")}</p>
            <uui-button look="primary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => a(this, i, p).call(this)}></uui-button>
          </div>` : c`<div class="state"><uui-loader aria-label=${this.localize.term("esattoDevOps_tictacLoading")}></uui-loader></div>`;
  }
};
$ = /* @__PURE__ */ new WeakMap();
v = /* @__PURE__ */ new WeakMap();
f = /* @__PURE__ */ new WeakMap();
i = /* @__PURE__ */ new WeakSet();
p = async function(t = !1) {
  const e = ++E(this, v)._;
  try {
    const s = await it();
    if (e !== l(this, v)) return;
    a(this, i, b).call(this, s), this._loadFailed = !1;
  } catch {
    if (e !== l(this, v)) return;
    this._overview ? t || w(this, "danger", this.localize.term("esattoDevOps_tictacLoadFailed")) : this._loadFailed = !0, a(this, i, k).call(this);
  }
};
b = function(t, { replaceDraft: e = !1 } = {}) {
  const s = this._overview, o = s !== void 0 && L({ enabled: s.enabled, projectId: s.projectId }, { enabled: this._enabled, projectId: this._projectId });
  E(this, v)._++, this._overview = t, t.codeIsSet && !s?.codeIsSet && a(this, i, C).call(this), (e || !o) && (this._enabled = t.enabled, this._projectId = t.projectId ?? ""), t.codeIsSet || (this._projects = [], this._projectsFailed = !1, this._testResult = void 0), a(this, i, k).call(this);
};
g = /* @__PURE__ */ new WeakMap();
C = async function() {
  const t = ++E(this, g)._;
  this._projectsFailed = !1;
  try {
    const e = await at();
    t === l(this, g) && (this._projects = e);
  } catch {
    if (t !== l(this, g)) return;
    this._projects = [], this._projectsFailed = !0;
  }
};
k = function() {
  window.clearTimeout(l(this, $)), !(!l(this, f) || !this._overview) && _(this, $, window.setTimeout(() => {
    document.visibilityState === "hidden" ? a(this, i, k).call(this) : a(this, i, p).call(this, !0);
  }, bt(this._overview.activities)));
};
O = /* @__PURE__ */ new WeakMap();
z = /* @__PURE__ */ new WeakMap();
m = async function(t, e) {
  if (!this._working) {
    this._working = !0;
    try {
      await e();
    } catch (s) {
      w(this, "danger", ot(t, s)), await a(this, i, p).call(this, !0);
    } finally {
      this._working = !1;
    }
  }
};
S = function() {
  const t = this._code.trim();
  if (W(t))
    return a(this, i, m).call(this, this.localize.term("esattoDevOps_tictacCodeSaveFailed"), async () => {
      const e = this._overview?.codeIsSet === !0, s = await lt(t);
      this._code = "", this._testResult = void 0, a(this, i, b).call(this, s), e && a(this, i, C).call(this), w(this, "positive", this.localize.term("esattoDevOps_tictacCodeSaved"));
    });
};
M = async function() {
  try {
    await et(this, {
      headline: this.localize.term("esattoDevOps_tictacRemoveCodeHeadline"),
      content: this.localize.term("esattoDevOps_tictacRemoveCodeBody"),
      color: "danger",
      confirmLabel: this.localize.term("esattoDevOps_tictacRemoveCodeConfirm"),
      cancelLabel: this.localize.term("esattoDevOps_cancel")
    });
  } catch {
    return;
  }
  await a(this, i, m).call(this, this.localize.term("esattoDevOps_tictacCodeRemoveFailed"), async () => {
    a(this, i, b).call(this, await ct(), { replaceDraft: !0 }), w(this, "positive", this.localize.term("esattoDevOps_tictacCodeRemoved"));
  });
};
N = function() {
  return a(this, i, m).call(this, this.localize.term("esattoDevOps_tictacTestFailed"), async () => {
    this._testResult = void 0, this._testResult = await rt();
  });
};
H = function() {
  return a(this, i, m).call(this, this.localize.term("esattoDevOps_tictacOptionsSaveFailed"), async () => {
    a(this, i, b).call(this, await st({ enabled: this._enabled, projectId: this._projectId === "" ? null : this._projectId }), { replaceDraft: !0 }), w(this, "positive", this.localize.term("esattoDevOps_tictacOptionsSaved"));
  });
};
q = function(t) {
  return a(this, i, m).call(this, this.localize.term("esattoDevOps_tictacRetryFailed"), async () => {
    a(this, i, b).call(this, await nt(t.id));
  });
};
F = /* @__PURE__ */ new WeakMap();
P = /* @__PURE__ */ new WeakMap();
V = function(t) {
  return this.localize.date(new Date(t), { dateStyle: "medium", timeStyle: "short" });
};
D = /* @__PURE__ */ new WeakMap();
j = /* @__PURE__ */ new WeakMap();
U = function(t) {
  const e = [
    { name: this.localize.term("esattoDevOps_tictacProjectChoose"), value: "", selected: this._projectId === "" },
    ...this._projects.map((o) => ({ name: o.name, value: o.id, selected: o.id === this._projectId }))
  ];
  t.projectId && !this._projects.some((o) => o.id === t.projectId) && e.push({ name: t.projectName ?? t.projectId, value: t.projectId, selected: t.projectId === this._projectId });
  const s = JSON.stringify(e);
  return s !== l(this, D) && (_(this, D, s), _(this, j, e)), l(this, j);
};
G = function(t) {
  return c`<umb-property-layout
      label=${this.localize.term("esattoDevOps_tictacCodeLabel")}
      description=${this.localize.term("esattoDevOps_tictacCodeDescription")}>
      <div slot="editor" class="stack">
        <div class="row">
          <uui-input
            id="code"
            type="password"
            autocomplete="new-password"
            maxlength=${R}
            label=${this.localize.term("esattoDevOps_tictacCodeLabel")}
            placeholder=${this.localize.term("esattoDevOps_tictacCodePlaceholder")}
            .value=${this._code}
            ?disabled=${this._working}
            @input=${(e) => this._code = e.target.value}
            @keydown=${(e) => {
    e.key === "Enter" && a(this, i, S).call(this);
  }}></uui-input>
          <uui-button
            id="save-code"
            look="primary"
            label=${this.localize.term("esattoDevOps_tictacSaveCode")}
            ?disabled=${this._working || !W(this._code)}
            @click=${() => a(this, i, S).call(this)}></uui-button>
        </div>

        <div class="row">
          <span id="code-state" class=${t.codeIsSet ? "ok" : "muted"}>
            ${this.localize.term(t.codeIsSet ? "esattoDevOps_tictacCodeSet" : "esattoDevOps_tictacCodeNotSet")}
          </span>
          ${t.codeIsSet ? c`<uui-button
                  id="test"
                  look="secondary"
                  label=${this.localize.term("esattoDevOps_tictacTest")}
                  ?disabled=${this._working}
                  @click=${() => a(this, i, N).call(this)}></uui-button>
                <uui-button
                  id="remove-code"
                  look="secondary"
                  color="danger"
                  label=${this.localize.term("esattoDevOps_tictacRemoveCode")}
                  ?disabled=${this._working}
                  @click=${() => a(this, i, M).call(this)}></uui-button>` : y}
        </div>

        ${this._testResult ? c`<div id="test-result" class=${this._testResult.ok ? "result ok" : "result bad"} role="status">${this._testResult.message}</div>` : y}
      </div>
    </umb-property-layout>`;
};
K = function(t) {
  return !t.codeIsSet && !t.projectId ? c`<umb-property-layout label=${this.localize.term("esattoDevOps_tictacProjectLabel")}>
        <p slot="editor" id="project-needs-code" class="muted">${this.localize.term("esattoDevOps_tictacProjectNeedsCode")}</p>
      </umb-property-layout>` : c`<umb-property-layout
      label=${this.localize.term("esattoDevOps_tictacProjectLabel")}
      description=${this.localize.term("esattoDevOps_tictacProjectDescription")}>
      <div slot="editor" class="stack">
        <uui-select
          id="project"
          label=${this.localize.term("esattoDevOps_tictacProjectLabel")}
          .options=${a(this, i, U).call(this, t)}
          ?disabled=${this._working}
          @change=${l(this, F)}></uui-select>
        ${this._projectsFailed ? c`<div class="row">
              <span id="projects-failed" class="bad-text">${this.localize.term("esattoDevOps_tictacProjectsFailed")}</span>
              <uui-button
                look="secondary"
                label=${this.localize.term("esattoDevOps_tryAgain")}
                @click=${() => a(this, i, C).call(this)}></uui-button>
            </div>` : y}
      </div>
    </umb-property-layout>`;
};
B = function(t) {
  const e = L({ enabled: t.enabled, projectId: t.projectId }, { enabled: this._enabled, projectId: this._projectId }), s = t.codeIsSet && this._projectId !== "", o = t.codeIsSet ? "esattoDevOps_tictacEnabledNeedsProject" : "esattoDevOps_tictacEnabledNeedsCode";
  return c`<uui-box headline=${this.localize.term("esattoDevOps_tictacOptionsHeadline")}>
      ${a(this, i, G).call(this, t)}${a(this, i, K).call(this, t)}
      <umb-property-layout
        label=${this.localize.term("esattoDevOps_tictacEnabledHeading")}
        description=${s ? "" : this.localize.term(o)}>
        <div slot="editor" class="row">
          <uui-toggle
            id="enabled"
            label=${this.localize.term("esattoDevOps_tictacEnabledLabel")}
            .checked=${this._enabled}
            ?disabled=${this._working || !s}
            @change=${l(this, P)}></uui-toggle>
        </div>
      </umb-property-layout>
      <div class="actions">
        <uui-button
          id="save-options"
          look="primary"
          label=${this.localize.term("esattoDevOps_tictacSaveOptions")}
          ?disabled=${this._working || !e}
          @click=${() => a(this, i, H).call(this)}></uui-button>
      </div>
    </uui-box>`;
};
J = function(t) {
  return c`<uui-table-row data-activity-id=${t.id} data-state=${t.state}>
      <uui-table-cell class="card-cell"><span class="card-id">#${t.ticketId}</span> ${t.ticketTitle}</uui-table-cell>
      <uui-table-cell>${t.name}</uui-table-cell>
      <uui-table-cell>${t.projectName}</uui-table-cell>
      <uui-table-cell>
        <span class="chip" style="--h: ${pt(t.state)}">${this.localize.term(ut(t.state))}</span>
        ${t.error ? c`<div class="error-text">${t.error}</div>` : y}
      </uui-table-cell>
      <uui-table-cell class="time">${a(this, i, V).call(this, t.changedUtc)}</uui-table-cell>
      <uui-table-cell class="row-actions">
        ${vt(t) ? c`<uui-button
              class="retry"
              look="secondary"
              compact
              label=${this.localize.term("esattoDevOps_tictacRetry")}
              ?disabled=${this._working}
              @click=${() => a(this, i, q).call(this, t)}></uui-button>` : y}
      </uui-table-cell>
    </uui-table-row>`;
};
X = function(t) {
  return c`<uui-box headline=${this.localize.term("esattoDevOps_tictacActivitiesHeadline")}>
      ${t.activities.length === 0 ? c`<p id="no-activities" class="muted">${this.localize.term("esattoDevOps_tictacNoActivities")}</p>` : c`<div class="table-scroll">
            <uui-table aria-label=${this.localize.term("esattoDevOps_tictacActivitiesHeadline")}>
              <uui-table-head>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_tictacColumnCard")}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_tictacColumnActivity")}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_tictacColumnProject")}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_tictacColumnState")}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_tictacColumnChanged")}</uui-table-head-cell>
                <uui-table-head-cell></uui-table-head-cell>
              </uui-table-head>
              ${Z(t.activities, (e) => e.id, (e) => a(this, i, J).call(this, e))}
            </uui-table>
          </div>`}
    </uui-box>`;
};
r.styles = Q`
    :host {
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      height: 100%;
      overflow: auto;
      padding: var(--uui-size-layout-1);
      gap: var(--uui-size-space-5);
      background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--uui-color-selected) 7%, var(--uui-color-background)) 0,
        var(--uui-color-background) 320px
      );
    }

    .intro {
      margin: 0;
      max-width: 70ch;
      color: var(--uui-color-text-alt);
    }

    .state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--uui-size-space-4);
      padding: var(--uui-size-layout-2);
    }

    .stack {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      align-items: flex-start;
    }

    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
    }

    #code {
      width: 420px;
      max-width: 100%;
    }

    #project {
      min-width: 280px;
    }

    .actions {
      display: flex;
      justify-content: flex-end;
      padding-top: var(--uui-size-space-3);
    }

    .muted {
      margin: 0;
      color: var(--uui-color-text-alt);
    }

    .ok {
      color: var(--uui-color-positive-standalone);
      font-weight: 600;
    }

    .bad-text {
      color: var(--uui-color-danger-standalone);
    }

    .result {
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border-radius: var(--uui-border-radius);
      border: 1px solid transparent;
      max-width: 70ch;
      overflow-wrap: anywhere;
    }

    .result.ok {
      font-weight: 400;
      color: var(--uui-color-text);
      background: color-mix(in srgb, var(--uui-color-positive) 14%, var(--uui-color-surface));
      border-color: color-mix(in srgb, var(--uui-color-positive) 40%, transparent);
    }

    .result.bad {
      color: var(--uui-color-text);
      background: color-mix(in srgb, var(--uui-color-danger) 14%, var(--uui-color-surface));
      border-color: color-mix(in srgb, var(--uui-color-danger) 40%, transparent);
    }

    .table-scroll {
      overflow-x: auto;
    }

    uui-table-cell {
      vertical-align: top;
      overflow-wrap: anywhere;
    }

    .card-id {
      color: var(--uui-color-text-alt);
      font-variant-numeric: tabular-nums;
    }

    .time {
      white-space: nowrap;
    }

    /* the state chip: the same recipe as a card's status label */
    .chip {
      display: inline-block;
      padding: 1px var(--uui-size-space-3);
      border-radius: 999px;
      font-size: var(--uui-type-small-size);
      font-weight: 600;
      border: 1px solid hsl(var(--h) 80% 50% / 35%);
      background: hsl(var(--h) 80% 50% / 14%);
      color: color-mix(in srgb, hsl(var(--h) 80% 48%) 45%, var(--uui-color-text));
    }

    .error-text {
      margin-top: var(--uui-size-space-2);
      color: var(--uui-color-danger-standalone);
      font-size: var(--uui-type-small-size);
    }

    .row-actions {
      white-space: nowrap;
      text-align: right;
    }
  `;
d([
  h()
], r.prototype, "_overview", 2);
d([
  h()
], r.prototype, "_loadFailed", 2);
d([
  h()
], r.prototype, "_projects", 2);
d([
  h()
], r.prototype, "_projectsFailed", 2);
d([
  h()
], r.prototype, "_code", 2);
d([
  h()
], r.prototype, "_enabled", 2);
d([
  h()
], r.prototype, "_projectId", 2);
d([
  h()
], r.prototype, "_testResult", 2);
d([
  h()
], r.prototype, "_working", 2);
r = d([
  Y("esatto-devops-tictac-view")
], r);
const Ot = r;
export {
  r as EsattoDevOpsTicTacViewElement,
  Ot as default
};
//# sourceMappingURL=devops-tictac-view.js.map
