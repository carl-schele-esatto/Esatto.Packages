import { css as it, state as p, customElement as st, html as c, repeat as at, nothing as v } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as ct } from "@umbraco-cms/backoffice/lit-element";
import { umbConfirmModal as ot } from "@umbraco-cms/backoffice/modal";
import { E as lt, F as nt, G as rt, H as dt, I as ht, J as pt, K as ut } from "./api.js";
import { a as I } from "./board-style.js";
import { n as D, d as _t } from "./notify.js";
import { s as vt, p as W, h as mt } from "./section-style.js";
const ft = ["Pending", "Creating", "Failed", "Created"], M = 4e3, $t = (t) => `esattoDevOps_tictacState_${ft.includes(t) ? t : "unknown"}`, bt = { Pending: 38, Creating: 215, Failed: 2, Created: 150 }, gt = (t) => bt[t] ?? 215, yt = (t) => t.state === "Failed", Ot = (t) => t.some((e) => e.state === "Pending" || e.state === "Creating"), Dt = (t) => Ot(t) ? 3e3 : 2e4, A = (t, e) => t.enabled !== e.enabled || (t.projectId ?? "") !== (e.projectId ?? ""), H = (t) => t.trim().length > 0 && t.length <= M;
var jt = Object.defineProperty, kt = Object.getOwnPropertyDescriptor, N = (t) => {
  throw TypeError(t);
}, d = (t, e, a, o) => {
  for (var h = o > 1 ? void 0 : o ? kt(e, a) : e, T = t.length - 1, E; T >= 0; T--)
    (E = t[T]) && (h = (o ? E(e, a, h) : E(h)) || h);
  return o && h && jt(e, a, h), h;
}, P = (t, e, a) => e.has(t) || N("Cannot " + a), l = (t, e, a) => (P(t, e, "read from private field"), a ? a.call(t) : e.get(t)), r = (t, e, a) => e.has(t) ? N("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, a), m = (t, e, a, o) => (P(t, e, "write to private field"), e.set(t, a), a), s = (t, e, a) => (P(t, e, "access private method"), a), x = (t, e, a, o) => ({
  set _(h) {
    m(t, e, h);
  },
  get _() {
    return l(t, e, o);
  }
}), y, _, b, i, u, f, g, S, w, j, k, $, F, q, V, G, K, R, L, U, z, C, J, O, B, X, Q, Y, Z, tt, et;
let n = class extends ct {
  constructor() {
    super(...arguments), r(this, i), this._loadFailed = !1, this._projects = [], this._projectsFailed = !1, this._code = "", this._enabled = !1, this._projectId = "", this._working = !1, r(this, y), r(this, _, 0), r(this, b, !1), r(this, g, 0), r(this, j, () => {
      document.visibilityState === "visible" && s(this, i, u).call(this, !0);
    }), r(this, k, () => {
      s(this, i, u).call(this, !0);
    }), r(this, R, (t) => {
      this._projectId = t.target.value, this._projectId === "" && (this._enabled = !1);
    }), r(this, L, (t) => {
      this._enabled = t.target.checked;
    }), r(this, z, ""), r(this, C, []);
  }
  connectedCallback() {
    super.connectedCallback(), m(this, b, !0), document.addEventListener("visibilitychange", l(this, j)), window.addEventListener("focus", l(this, k)), s(this, i, u).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), m(this, b, !1), document.removeEventListener("visibilitychange", l(this, j)), window.removeEventListener("focus", l(this, k)), window.clearTimeout(l(this, y));
  }
  render() {
    return this._overview ? c`${s(this, i, et).call(this, this._overview)}${s(this, i, Y).call(this, this._overview)}${s(this, i, tt).call(this, this._overview)}` : this._loadFailed ? c`<div class="state">
            <p>${this.localize.term("esattoDevOps_tictacLoadFailed")}</p>
            <uui-button look="primary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => s(this, i, u).call(this)}></uui-button>
          </div>` : c`<div class="state"><uui-loader aria-label=${this.localize.term("esattoDevOps_tictacLoading")}></uui-loader></div>`;
  }
};
y = /* @__PURE__ */ new WeakMap();
_ = /* @__PURE__ */ new WeakMap();
b = /* @__PURE__ */ new WeakMap();
i = /* @__PURE__ */ new WeakSet();
u = async function(t = !1) {
  const e = ++x(this, _)._;
  try {
    const a = await lt();
    if (e !== l(this, _)) return;
    s(this, i, f).call(this, a), this._loadFailed = !1;
  } catch {
    if (e !== l(this, _)) return;
    this._overview ? t || D(this, "danger", this.localize.term("esattoDevOps_tictacLoadFailed")) : this._loadFailed = !0, s(this, i, w).call(this);
  }
};
f = function(t, { replaceDraft: e = !1 } = {}) {
  const a = this._overview, o = a !== void 0 && A({ enabled: a.enabled, projectId: a.projectId }, { enabled: this._enabled, projectId: this._projectId });
  x(this, _)._++, this._overview = t, t.codeIsSet && !a?.codeIsSet && s(this, i, S).call(this), (e || !o) && (this._enabled = t.enabled, this._projectId = t.projectId ?? ""), t.codeIsSet || (this._projects = [], this._projectsFailed = !1, this._testResult = void 0), s(this, i, w).call(this);
};
g = /* @__PURE__ */ new WeakMap();
S = async function() {
  const t = ++x(this, g)._;
  this._projectsFailed = !1;
  try {
    const e = await nt();
    t === l(this, g) && (this._projects = e);
  } catch {
    if (t !== l(this, g)) return;
    this._projects = [], this._projectsFailed = !0;
  }
};
w = function() {
  window.clearTimeout(l(this, y)), !(!l(this, b) || !this._overview) && m(this, y, window.setTimeout(() => {
    document.visibilityState === "hidden" ? s(this, i, w).call(this) : s(this, i, u).call(this, !0);
  }, Dt(this._overview.activities)));
};
j = /* @__PURE__ */ new WeakMap();
k = /* @__PURE__ */ new WeakMap();
$ = async function(t, e) {
  if (!this._working) {
    this._working = !0;
    try {
      await e();
    } catch (a) {
      D(this, "danger", _t(t, a)), await s(this, i, u).call(this, !0);
    } finally {
      this._working = !1;
    }
  }
};
F = function() {
  const t = this._code.trim();
  if (H(t))
    return s(this, i, $).call(this, this.localize.term("esattoDevOps_tictacCodeSaveFailed"), async () => {
      const e = this._overview?.codeIsSet === !0, a = await dt(t);
      this._code = "", this._testResult = void 0, s(this, i, f).call(this, a), e && s(this, i, S).call(this), D(this, "positive", this.localize.term("esattoDevOps_tictacCodeSaved"));
    });
};
q = async function() {
  try {
    await ot(this, {
      headline: this.localize.term("esattoDevOps_tictacRemoveCodeHeadline"),
      content: this.localize.term("esattoDevOps_tictacRemoveCodeBody"),
      color: "danger",
      confirmLabel: this.localize.term("esattoDevOps_tictacRemoveCodeConfirm"),
      cancelLabel: this.localize.term("esattoDevOps_cancel")
    });
  } catch {
    return;
  }
  await s(this, i, $).call(this, this.localize.term("esattoDevOps_tictacCodeRemoveFailed"), async () => {
    s(this, i, f).call(this, await ht(), { replaceDraft: !0 }), D(this, "positive", this.localize.term("esattoDevOps_tictacCodeRemoved"));
  });
};
V = function() {
  return s(this, i, $).call(this, this.localize.term("esattoDevOps_tictacTestFailed"), async () => {
    this._testResult = void 0, this._testResult = await pt();
  });
};
G = function() {
  return s(this, i, $).call(this, this.localize.term("esattoDevOps_tictacOptionsSaveFailed"), async () => {
    s(this, i, f).call(this, await rt({ enabled: this._enabled, projectId: this._projectId === "" ? null : this._projectId }), { replaceDraft: !0 }), D(this, "positive", this.localize.term("esattoDevOps_tictacOptionsSaved"));
  });
};
K = function(t) {
  return s(this, i, $).call(this, this.localize.term("esattoDevOps_tictacRetryFailed"), async () => {
    s(this, i, f).call(this, await ut(t.id));
  });
};
R = /* @__PURE__ */ new WeakMap();
L = /* @__PURE__ */ new WeakMap();
U = function(t) {
  return this.localize.date(new Date(t), { dateStyle: "medium", timeStyle: "short" });
};
z = /* @__PURE__ */ new WeakMap();
C = /* @__PURE__ */ new WeakMap();
J = function(t) {
  const e = [
    { name: this.localize.term("esattoDevOps_tictacProjectChoose"), value: "", selected: this._projectId === "" },
    ...this._projects.map((o) => ({ name: o.name, value: o.id, selected: o.id === this._projectId }))
  ];
  t.projectId && !this._projects.some((o) => o.id === t.projectId) && e.push({ name: t.projectName ?? t.projectId, value: t.projectId, selected: t.projectId === this._projectId });
  const a = JSON.stringify(e);
  return a !== l(this, z) && (m(this, z, a), m(this, C, e)), l(this, C);
};
O = function(t, e, a, o) {
  return c`<div class="setting item" style="--accent: ${I(a)}">
      <div class="item-title">${t}</div>
      ${e ? c`<p class="item-description">${e}</p>` : v}
      <div class="setting-editor">${o}</div>
    </div>`;
};
B = function(t) {
  return s(this, i, O).call(this, this.localize.term("esattoDevOps_tictacCodeLabel"), this.localize.term("esattoDevOps_tictacCodeDescription"), 0, c`<div class="stack">
        <div class="row">
          <uui-input
            id="code"
            type="password"
            autocomplete="new-password"
            maxlength=${M}
            label=${this.localize.term("esattoDevOps_tictacCodeLabel")}
            placeholder=${this.localize.term("esattoDevOps_tictacCodePlaceholder")}
            .value=${this._code}
            ?disabled=${this._working}
            @input=${(e) => this._code = e.target.value}
            @keydown=${(e) => {
    e.key === "Enter" && s(this, i, F).call(this);
  }}></uui-input>
          <uui-button
            id="save-code"
            look="primary"
            label=${this.localize.term("esattoDevOps_tictacSaveCode")}
            ?disabled=${this._working || !H(this._code)}
            @click=${() => s(this, i, F).call(this)}></uui-button>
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
                  @click=${() => s(this, i, V).call(this)}></uui-button>
                <uui-button
                  id="remove-code"
                  look="secondary"
                  color="danger"
                  label=${this.localize.term("esattoDevOps_tictacRemoveCode")}
                  ?disabled=${this._working}
                  @click=${() => s(this, i, q).call(this)}></uui-button>` : v}
        </div>

        ${this._testResult ? c`<div id="test-result" class=${this._testResult.ok ? "result ok" : "result bad"} role="status">${this._testResult.message}</div>` : v}
      </div>`);
};
X = function(t) {
  return !t.codeIsSet && !t.projectId ? s(this, i, O).call(this, this.localize.term("esattoDevOps_tictacProjectLabel"), "", 1, c`<p id="project-needs-code" class="muted">${this.localize.term("esattoDevOps_tictacProjectNeedsCode")}</p>`) : s(this, i, O).call(this, this.localize.term("esattoDevOps_tictacProjectLabel"), this.localize.term("esattoDevOps_tictacProjectDescription"), 1, c`<div class="stack">
        <uui-select
          id="project"
          label=${this.localize.term("esattoDevOps_tictacProjectLabel")}
          .options=${s(this, i, J).call(this, t)}
          ?disabled=${this._working}
          @change=${l(this, R)}></uui-select>
        ${this._projectsFailed ? c`<div class="row">
              <span id="projects-failed" class="bad-text">${this.localize.term("esattoDevOps_tictacProjectsFailed")}</span>
              <uui-button
                look="secondary"
                label=${this.localize.term("esattoDevOps_tryAgain")}
                @click=${() => s(this, i, S).call(this)}></uui-button>
            </div>` : v}
      </div>`);
};
Q = function(t) {
  const e = t.codeIsSet && this._projectId !== "", a = t.codeIsSet ? "esattoDevOps_tictacEnabledNeedsProject" : "esattoDevOps_tictacEnabledNeedsCode";
  return s(this, i, O).call(this, this.localize.term("esattoDevOps_tictacEnabledHeading"), e ? "" : this.localize.term(a), 2, c`<div class="row">
        <uui-toggle
          id="enabled"
          label=${this.localize.term("esattoDevOps_tictacEnabledLabel")}
          .checked=${this._enabled}
          ?disabled=${this._working || !e}
          @change=${l(this, L)}></uui-toggle>
      </div>`);
};
Y = function(t) {
  const e = A({ enabled: t.enabled, projectId: t.projectId }, { enabled: this._enabled, projectId: this._projectId });
  return c`<section class="panel" style="--accent: ${I(0)}">
      ${W(this.localize.term("esattoDevOps_tictacOptionsHeadline"))}
      <div class="grid settings">${s(this, i, B).call(this, t)}${s(this, i, X).call(this, t)}${s(this, i, Q).call(this, t)}</div>
      <div class="actions">
        <uui-button
          id="save-options"
          look="primary"
          label=${this.localize.term("esattoDevOps_tictacSaveOptions")}
          ?disabled=${this._working || !e}
          @click=${() => s(this, i, G).call(this)}></uui-button>
      </div>
    </section>`;
};
Z = function(t) {
  const e = gt(t.state);
  return c`<div class="log-item item" role="listitem" data-activity-id=${t.id} data-state=${t.state} style="--accent: ${mt(e)}">
      <div class="log-main">
        <div class="log-title"><span class="card-id">#${t.ticketId}</span> ${t.ticketTitle}</div>
        <div class="log-meta">${t.name} · ${t.projectName}</div>
        ${t.error ? c`<div class="error-text">${t.error}</div>` : v}
      </div>
      <div class="log-side">
        <span class="chip" style="--h: ${e}">${this.localize.term($t(t.state))}</span>
        <span class="time">${s(this, i, U).call(this, t.changedUtc)}</span>
        ${yt(t) ? c`<uui-button
              class="retry"
              look="secondary"
              compact
              label=${this.localize.term("esattoDevOps_tictacRetry")}
              ?disabled=${this._working}
              @click=${() => s(this, i, K).call(this, t)}></uui-button>` : v}
      </div>
    </div>`;
};
tt = function(t) {
  const e = this.localize.term("esattoDevOps_tictacActivitiesHeadline");
  return c`<section class="panel" style="--accent: ${I(3)}">
      ${W(e, t.activities.length)}
      ${t.activities.length === 0 ? c`<p id="no-activities" class="muted">${this.localize.term("esattoDevOps_tictacNoActivities")}</p>` : c`<div class="log" role="list" aria-label=${e}>${at(t.activities, (a) => a.id, (a) => s(this, i, Z).call(this, a))}</div>`}
    </section>`;
};
et = function(t) {
  return c`<div class="hero" style="--accent: ${I(1)}">
      <span class="hero-icon" aria-hidden="true"><uui-icon name="icon-time"></uui-icon></span>
      <div class="hero-text">
        <h2 class="hero-title">${this.localize.term("esattoDevOps_tictacTab")}</h2>
        <p class="hero-intro">${this.localize.term("esattoDevOps_tictacIntro")}</p>
      </div>
      <div class="hero-aside">
        <span id="tictac-status" class=${t.enabled ? "pill ok" : "pill off"}>
          ${this.localize.term(t.enabled ? "esattoDevOps_tictacStatusOn" : "esattoDevOps_tictacStatusOff")}
        </span>
      </div>
    </div>`;
};
n.styles = [
  vt,
  it`
      .settings {
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr));
      }

      .setting-editor {
        margin-top: var(--uui-size-space-3);
      }

      .stack {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-3);
        align-items: flex-start;
      }

      #code {
        width: 420px;
        max-width: 100%;
      }

      #project {
        min-width: min(280px, 100%);
      }

      .actions {
        display: flex;
        justify-content: flex-end;
        padding-top: var(--uui-size-space-4);
      }

      .ok {
        color: var(--uui-color-positive-standalone);
        font-weight: 600;
      }

      .bad-text {
        color: var(--uui-color-danger-standalone);
      }

      .result {
        max-width: 70ch;
      }
    `
];
d([
  p()
], n.prototype, "_overview", 2);
d([
  p()
], n.prototype, "_loadFailed", 2);
d([
  p()
], n.prototype, "_projects", 2);
d([
  p()
], n.prototype, "_projectsFailed", 2);
d([
  p()
], n.prototype, "_code", 2);
d([
  p()
], n.prototype, "_enabled", 2);
d([
  p()
], n.prototype, "_projectId", 2);
d([
  p()
], n.prototype, "_testResult", 2);
d([
  p()
], n.prototype, "_working", 2);
n = d([
  st("esatto-devops-tictac-view")
], n);
const Ft = n;
export {
  n as EsattoDevOpsTicTacViewElement,
  Ft as default
};
//# sourceMappingURL=devops-tictac-view.js.map
