import { css as q, state as m, customElement as J, html as l, nothing as u } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as Q } from "@umbraco-cms/backoffice/lit-element";
import { A as j } from "./auto-refresh.js";
import { g as tt, a as et, s as it, r as st } from "./api.js";
import { a as y } from "./board-style.js";
import { n as S, d as N } from "./notify.js";
import { s as at, p as k } from "./section-style.js";
const b = {
  maxParallel: { min: 1, max: 10 },
  maxMinutes: { min: 5, max: 240 },
  maxUsd: { min: 0.5, max: 100 },
  rebuildBatchSeconds: { min: 30, max: 1800 }
}, lt = 20, rt = 200, nt = 8e3, ot = 500, T = ["AlwaysAsk", "RiskyOnly"], z = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,90}\.yml$/, ct = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/, ut = /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----[\s\S]+-----END (?:RSA |EC )?PRIVATE KEY-----/, D = (t) => `esattoDevOps_agentSettingsMode_${t}`, I = (t) => t > 0 ? String(t) : "";
function U(t) {
  return {
    repository: t.repository,
    appId: I(t.appId),
    installationId: I(t.installationId),
    privateKey: "",
    writerWorkflow: t.writerWorkflow,
    testRebuildWorkflow: t.testRebuildWorkflow,
    testUrl: t.testUrl,
    siteUrl: t.siteUrl,
    reviewMode: t.reviewMode,
    maxParallel: String(t.maxParallel),
    maxMinutes: String(t.maxMinutes),
    maxUsd: String(t.maxUsd),
    rebuildBatchSeconds: String(t.rebuildBatchSeconds),
    smokePages: t.smokePages
  };
}
function p(t) {
  const e = t.trim();
  return /^\d{1,15}$/.test(e) ? Number(e) : null;
}
function F(t) {
  const e = t.trim().replace(",", ".");
  return /^\d{1,6}(\.\d{1,4})?$/.test(e) ? Number(e) : null;
}
const _ = (t, e) => t !== null && t >= e.min && t <= e.max;
function K(t) {
  const e = t.trim();
  if (e.length === 0 || e.length > ot || /[\s\u0000-\u001f\u007f]/.test(e)) return !1;
  try {
    const i = new URL(e);
    return i.protocol === "https:" && i.hostname !== "" && i.username === "" && i.password === "" && i.search === "" && i.hash === "";
  } catch {
    return !1;
  }
}
const dt = (t) => [...new Set(t.split(`
`).map((e) => e.trim()).filter((e) => e !== ""))], ht = (t) => t.startsWith("/") && !t.startsWith("//") && !t.includes("\\") && !/[\s\u0000-\u001f\u007f]/.test(t) && t.length <= rt, pt = (t) => t.saved && !t.hasKey;
function L(t, e) {
  const i = [], r = t.repository.trim(), o = t.privateKey.trim(), n = dt(t.smokePages);
  return (!ct.test(r) || r.endsWith("/.") || r.endsWith("/..")) && i.push("repository"), _(p(t.appId), { min: 1, max: Number.MAX_SAFE_INTEGER }) || i.push("appId"), _(p(t.installationId), { min: 1, max: Number.MAX_SAFE_INTEGER }) || i.push("installationId"), (o === "" ? !e.hasKey : o.length > nt || !ut.test(o)) && i.push("privateKey"), z.test(t.writerWorkflow.trim()) || i.push("writerWorkflow"), z.test(t.testRebuildWorkflow.trim()) || i.push("testRebuildWorkflow"), K(t.testUrl) || i.push("testUrl"), K(t.siteUrl) || i.push("siteUrl"), T.includes(t.reviewMode) || i.push("reviewMode"), _(p(t.maxParallel), b.maxParallel) || i.push("maxParallel"), _(p(t.maxMinutes), b.maxMinutes) || i.push("maxMinutes"), _(F(t.maxUsd), b.maxUsd) || i.push("maxUsd"), _(p(t.rebuildBatchSeconds), b.rebuildBatchSeconds) || i.push("rebuildBatchSeconds"), (n.length > lt || !n.every(ht)) && i.push("smokePages"), i;
}
const x = (t, e) => L(t, e).length === 0;
function gt(t) {
  const e = t.privateKey.trim();
  return {
    repository: t.repository.trim(),
    appId: p(t.appId) ?? 0,
    installationId: p(t.installationId) ?? 0,
    privateKey: e === "" ? null : t.privateKey,
    writerWorkflow: t.writerWorkflow.trim(),
    testRebuildWorkflow: t.testRebuildWorkflow.trim(),
    testUrl: t.testUrl.trim(),
    siteUrl: t.siteUrl.trim(),
    reviewMode: t.reviewMode,
    maxParallel: p(t.maxParallel) ?? 0,
    maxMinutes: p(t.maxMinutes) ?? 0,
    maxUsd: F(t.maxUsd) ?? 0,
    rebuildBatchSeconds: p(t.rebuildBatchSeconds) ?? 0,
    smokePages: t.smokePages.trim()
  };
}
function G(t, e) {
  const i = U(e);
  return t.privateKey.trim() !== "" || Object.keys(i).some((r) => r !== "privateKey" && t[r].trim() !== i[r].trim());
}
var mt = Object.defineProperty, vt = Object.getOwnPropertyDescriptor, B = (t) => {
  throw TypeError(t);
}, g = (t, e, i, r) => {
  for (var o = r > 1 ? void 0 : r ? vt(e, i) : e, n = t.length - 1, v; n >= 0; n--)
    (v = t[n]) && (o = (r ? v(e, i, o) : v(o)) || o);
  return r && o && mt(e, i, o), o;
}, H = (t, e, i) => e.has(t) || B("Cannot " + i), O = (t, e, i) => (H(t, e, "read from private field"), i ? i.call(t) : e.get(t)), W = (t, e, i) => e.has(t) ? B("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, i), a = (t, e, i) => (H(t, e, "access private method"), i), w, s, E, $, M, R, C, f, V, X, c, d, P, A, Y;
let h = class extends Q {
  constructor() {
    super(...arguments), W(this, s), this._loadFailed = !1, this._working = !1, this._statusFailed = !1, this._rebuilding = !1, W(this, w, new j(
      () => a(this, s, $).call(this),
      () => document.visibilityState === "visible"
    ));
  }
  connectedCallback() {
    super.connectedCallback(), O(this, w).start(), a(this, s, E).call(this), a(this, s, $).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), O(this, w).stop();
  }
  render() {
    const t = (i) => this.localize.term(`esattoDevOps_${i}`), e = l`<div class="hero" style="--accent: ${y(0)}">
      <span class="hero-icon" aria-hidden="true"><uui-icon name="icon-wand"></uui-icon></span>
      <div class="hero-text">
        <h2 class="hero-title">${t("agentSettingsTab")}</h2>
        <p class="hero-intro">${t("agentSettingsIntro")}</p>
      </div>
    </div>`;
    return !this._saved || !this._form ? l`${e}${a(this, s, A).call(this)}${this._loadFailed ? l`<div class="state">
            <p>${t("agentSettingsLoadFailed")}</p>
            <uui-button look="primary" label=${t("tryAgain")} @click=${() => a(this, s, E).call(this)}></uui-button>
          </div>` : l`<div class="state"><uui-loader aria-label=${t("loading")}></uui-loader></div>`}` : l`${e}${a(this, s, A).call(this)}${a(this, s, Y).call(this, this._saved, this._form)}`;
  }
};
w = /* @__PURE__ */ new WeakMap();
s = /* @__PURE__ */ new WeakSet();
E = async function() {
  this._loadFailed = !1;
  try {
    a(this, s, M).call(this, await tt());
  } catch {
    this._loadFailed = !0;
  }
};
$ = async function() {
  try {
    this._status = await et(), this._statusFailed = !1;
  } catch {
    this._statusFailed = !0;
  }
};
M = function(t) {
  this._saved = t, this._form = U(t), this._error = void 0;
};
R = async function() {
  const t = this._saved, e = this._form;
  if (!(!t || !e || this._working || !x(e, t))) {
    this._working = !0, this._error = void 0;
    try {
      a(this, s, M).call(this, await it(gt(e))), S(this, "positive", this.localize.term("esattoDevOps_agentSettingsSaved")), a(this, s, $).call(this);
    } catch (i) {
      this._error = N(this.localize.term("esattoDevOps_agentSettingsSaveFailed"), i);
    } finally {
      this._working = !1;
    }
  }
};
C = async function() {
  if (!this._rebuilding) {
    this._rebuilding = !0;
    try {
      await st(), S(this, "positive", this.localize.term("esattoDevOps_agentStatusRebuildAsked"));
    } catch (t) {
      S(this, "danger", N(this.localize.term("esattoDevOps_agentStatusRebuildFailed"), t));
    } finally {
      this._rebuilding = !1;
    }
  }
};
f = function(t, e) {
  this._form && (this._form = { ...this._form, [t]: e }, this._error = void 0);
};
V = function(t) {
  t.key === "Enter" && t.target.tagName === "UUI-INPUT" && a(this, s, R).call(this);
};
X = function(t, e, i) {
  const r = t === "privateKey" ? i.privateKey.trim() !== "" : i[t].trim() !== U(e)[t].trim(), o = t === "privateKey" && !e.hasKey && G(i, e);
  return (r || o) && L(i, e).includes(t);
};
c = function(t, e, i, r, o = !1) {
  const n = (Z) => this.localize.term(`esattoDevOps_${Z}`), v = a(this, s, X).call(this, t, i, r);
  return l`<div class=${o ? "field wide" : "field"}>
      <label class="field-label" for=${`agent-${t}`}>${n(`agentSettingsLabel_${t}`)}</label>
      ${e}
      ${v ? l`<span id=${`problem-${t}`} class="field-problem" role="alert">${n(`agentSettingsProblem_${t}`)}</span>` : t === "reviewMode" ? l`<span class="field-hint">${this.localize.term(`${D(r.reviewMode)}Hint`)}</span>` : l`<span class="field-hint">${n(`agentSettingsHint_${t}`)}</span>`}
    </div>`;
};
d = function(t, e, i = {}) {
  return l`<uui-input
      id=${`agent-${t}`}
      type=${i.type ?? "text"}
      autocomplete="off"
      spellcheck="false"
      label=${this.localize.term(`esattoDevOps_agentSettingsLabel_${t}`)}
      placeholder=${i.placeholder ?? u}
      .value=${e[t]}
      ?disabled=${this._working}
      @input=${(r) => a(this, s, f).call(this, t, r.target.value)}></uui-input>`;
};
P = function(t, e, i = {}) {
  return l`<uui-textarea
      id=${`agent-${t}`}
      autocomplete="off"
      spellcheck="false"
      label=${this.localize.term(`esattoDevOps_agentSettingsLabel_${t}`)}
      placeholder=${i.placeholder ?? u}
      rows=${i.rows ?? 4}
      .value=${e[t]}
      ?disabled=${this._working}
      @input=${(r) => a(this, s, f).call(this, t, r.target.value)}></uui-textarea>`;
};
A = function() {
  const t = (r, ...o) => this.localize.term(`esattoDevOps_${r}`, ...o), e = this._status;
  if (!e)
    return l`<section class="panel" style="--accent: ${y(0)}">
        ${k(t("agentStatusHeadline"))}
        ${this._statusFailed ? l`<div class="row"><span id="status-failed" class="muted">${t("agentStatusLoadFailed")}</span>
              <uui-button look="secondary" label=${t("tryAgain")} @click=${() => a(this, s, $).call(this)}></uui-button></div>` : l`<uui-loader-bar></uui-loader-bar>`}
      </section>`;
  const i = e.configured && e.problem === null;
  return l`<section class="panel" style="--accent: ${y(0)}">
      ${k(t("agentStatusHeadline"))}
      <div class="status-line">
        ${i ? l`<span id="agent-status" class="pill ok">${t("agentStatusReady")}</span>` : l`<span id="agent-status" class="pill off">${t(e.configured ? "agentStatusNeedsAttention" : "agentStatusNotSetUp")}</span>`}
      </div>
      ${e.configured && e.problem ? l`<div id="agent-problem" class="warning" role="alert">${t("agentStatusProblem", e.problem)}</div>` : u}
      ${!e.configured && e.problem ? l`<div id="agent-key-problem" class="warning" role="alert">${t("agentStatusKeyProblem", e.problem)}</div>` : u}
      ${!e.configured && !e.problem ? l`<p class="muted">${t("agentStatusNotSetUpHint")}</p>` : u}
      ${e.configured ? l`<p id="last-read" class="muted">${e.lastReadUtc ? t("agentStatusLastRead", new Date(e.lastReadUtc).toLocaleString()) : t("agentStatusNeverRead")}</p>` : u}
      ${e.testProblem ? l`<div id="test-problem" class="warning" role="alert">${t("agentStatusTestStuck", e.testProblem)}</div>` : u}
      ${e.configured ? l`<div class="row actions">
            <uui-button
              id="rebuild-test"
              look="secondary"
              label=${t("agentStatusRebuild")}
              state=${this._rebuilding ? "waiting" : u}
              ?disabled=${this._rebuilding}
              @click=${() => a(this, s, C).call(this)}></uui-button>
          </div>` : u}
    </section>`;
};
Y = function(t, e) {
  const i = (n, ...v) => this.localize.term(`esattoDevOps_${n}`, ...v), r = G(e, t), o = r && !x(e, t);
  return l`<section class="panel" style="--accent: ${y(2)}">
      ${k(i("agentSettingsHeadline"))}
      ${pt(t) ? l`<div id="key-unreadable" class="warning" role="alert">${i("agentSettingsKeyUnreadable")}</div>` : u}

      <div @keydown=${(n) => a(this, s, V).call(this, n)}>
        <h4 class="group">${i("agentSettingsGroupGitHub")}</h4>
        <div class="fields">
          ${a(this, s, c).call(this, "repository", a(this, s, d).call(this, "repository", e, { placeholder: "esatto-ab/lindahls" }), t, e, !0)}
          ${a(this, s, c).call(this, "appId", a(this, s, d).call(this, "appId", e), t, e)}
          ${a(this, s, c).call(this, "installationId", a(this, s, d).call(this, "installationId", e), t, e)}
          ${a(this, s, c).call(this, "privateKey", a(this, s, P).call(this, "privateKey", e, { placeholder: t.hasKey ? i("agentSettingsKeySaved") : i("agentSettingsKeyNone"), rows: 5 }), t, e, !0)}
        </div>

        <h4 class="group">${i("agentSettingsGroupSites")}</h4>
        <div class="fields">
          ${a(this, s, c).call(this, "writerWorkflow", a(this, s, d).call(this, "writerWorkflow", e), t, e)}
          ${a(this, s, c).call(this, "testRebuildWorkflow", a(this, s, d).call(this, "testRebuildWorkflow", e), t, e)}
          ${a(this, s, c).call(this, "testUrl", a(this, s, d).call(this, "testUrl", e, { placeholder: "https://" }), t, e)}
          ${a(this, s, c).call(this, "siteUrl", a(this, s, d).call(this, "siteUrl", e, { placeholder: "https://" }), t, e)}
        </div>

        <h4 class="group">${i("agentSettingsGroupBehaviour")}</h4>
        <div class="fields">
          ${a(this, s, c).call(this, "reviewMode", l`<uui-select
              id="agent-reviewMode"
              label=${i("agentSettingsLabel_reviewMode")}
              .options=${T.map((n) => ({ name: this.localize.term(D(n)), value: n, selected: n === e.reviewMode }))}
              ?disabled=${this._working}
              @change=${(n) => a(this, s, f).call(this, "reviewMode", n.target.value)}></uui-select>`, t, e, !0)}
          ${a(this, s, c).call(this, "maxParallel", a(this, s, d).call(this, "maxParallel", e, { type: "number" }), t, e)}
          ${a(this, s, c).call(this, "maxMinutes", a(this, s, d).call(this, "maxMinutes", e, { type: "number" }), t, e)}
          ${a(this, s, c).call(this, "maxUsd", a(this, s, d).call(this, "maxUsd", e), t, e)}
          ${a(this, s, c).call(this, "rebuildBatchSeconds", a(this, s, d).call(this, "rebuildBatchSeconds", e, { type: "number" }), t, e)}
          ${a(this, s, c).call(this, "smokePages", a(this, s, P).call(this, "smokePages", e, { rows: 4 }), t, e, !0)}
        </div>
      </div>

      ${this._error ? l`<div id="agent-error" class="row-error" role="alert">${this._error}</div>` : u}
      ${o ? l`<p id="agent-incomplete" class="muted hint">${i("agentSettingsIncomplete")}</p>` : u}

      <div class="row actions">
        <uui-button
          id="save-agent"
          look="primary"
          label=${i("agentSettingsSave")}
          state=${this._working ? "waiting" : u}
          ?disabled=${this._working || !r || !x(e, t)}
          @click=${() => a(this, s, R).call(this)}></uui-button>
      </div>
    </section>`;
};
h.styles = [
  at,
  q`
      .status-line {
        margin-bottom: var(--uui-size-space-4);
      }

      .warning {
        margin-bottom: var(--uui-size-space-4);
      }

      /* the card is the container: two boxes side by side, one under the other when it is too narrow for two */
      .panel {
        container-type: inline-size;
      }

      .group {
        margin: var(--uui-size-space-5) 0 var(--uui-size-space-3);
        font-size: var(--uui-type-small-size);
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--uui-color-text-alt);
      }

      .group:first-of-type {
        margin-top: 0;
      }

      .fields {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--uui-size-space-4);
      }

      @container (max-width: 520px) {
        .fields {
          grid-template-columns: minmax(0, 1fr);
        }
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-1);
        min-width: 0;
      }

      .field.wide {
        grid-column: 1 / -1;
      }

      .field-label {
        font-size: var(--uui-type-small-size);
        font-weight: 600;
      }

      .field-hint,
      .field-problem {
        font-size: 12px;
        overflow-wrap: anywhere;
      }

      .field-hint {
        color: var(--uui-color-text-alt);
      }

      .field-problem {
        color: var(--uui-color-danger-standalone);
      }

      uui-input,
      uui-select,
      uui-textarea {
        width: 100%;
      }

      .hint {
        margin: var(--uui-size-space-4) 0 0;
        font-size: var(--uui-type-small-size);
      }

      .row-error {
        margin-top: var(--uui-size-space-4);
        color: var(--uui-color-danger-standalone);
        font-size: var(--uui-type-small-size);
        overflow-wrap: anywhere;
      }

      .actions {
        margin-top: var(--uui-size-space-5);
      }

      .state {
        text-align: center;
      }
    `
];
g([
  m()
], h.prototype, "_saved", 2);
g([
  m()
], h.prototype, "_loadFailed", 2);
g([
  m()
], h.prototype, "_form", 2);
g([
  m()
], h.prototype, "_working", 2);
g([
  m()
], h.prototype, "_error", 2);
g([
  m()
], h.prototype, "_status", 2);
g([
  m()
], h.prototype, "_statusFailed", 2);
g([
  m()
], h.prototype, "_rebuilding", 2);
h = g([
  J("esatto-devops-agent-view")
], h);
const kt = h;
export {
  h as EsattoDevOpsAgentViewElement,
  kt as default
};
//# sourceMappingURL=devops-agent-view.js.map
