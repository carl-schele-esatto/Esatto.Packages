import { css as it, property as Rt, state as u, customElement as st, html as n, nothing as h, repeat as G } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as at } from "@umbraco-cms/backoffice/lit-element";
import { h as Pt, i as Nt, j as Mt, k as It, l as Ut, n as Ht, o as Wt } from "./api.js";
import { A as Kt } from "./auto-refresh.js";
import { a as b } from "./board-style.js";
import { umbConfirmModal as Vt } from "@umbraco-cms/backoffice/modal";
import { n as A, d as C } from "./notify.js";
import { s as ot, p as N, h as qt } from "./section-style.js";
const rt = ["StartTls", "SslOnConnect", "None"], tt = { StartTls: 587, SslOnConnect: 465, None: 25 }, Bt = (t) => `esattoDevOps_mailSecurity_${t}`, et = (t) => rt.includes(t);
function nt(t) {
  return {
    host: t.host,
    port: String(t.port),
    security: t.security,
    username: t.username,
    password: "",
    fromAddress: t.fromAddress,
    fromName: t.fromName
  };
}
function lt(t) {
  const e = t.trim();
  if (!/^\d{1,5}$/.test(e)) return null;
  const i = Number(e);
  return i >= 1 && i <= 65535 ? i : null;
}
function Gt(t, e) {
  const i = et(t.security) ? String(tt[t.security]) : void 0, s = t.port.trim() === "" || t.port.trim() === i;
  return { ...t, security: e, port: s && et(e) ? String(tt[e]) : t.port };
}
function Xt(t) {
  return {
    host: t.host.trim(),
    port: lt(t.port) ?? 0,
    security: t.security,
    username: t.username.trim(),
    password: t.password === "" ? null : t.password,
    fromAddress: t.fromAddress.trim(),
    fromName: t.fromName.trim()
  };
}
const ct = (t, e) => t.username.trim() !== "" && t.password === "" && !e.hasPassword, dt = (t, e) => t.host.trim() !== "" && lt(t.port) !== null && t.fromAddress.trim() !== "" && !ct(t, e);
function jt(t, e) {
  const i = nt(e);
  return t.password !== "" || t.host.trim() !== i.host || t.port.trim() !== i.port || t.security !== i.security || t.username.trim() !== i.username || t.fromAddress.trim() !== i.fromAddress || t.fromName.trim() !== i.fromName;
}
const ht = (t) => t.saved && t.username !== "" && !t.hasPassword;
var Jt = Object.defineProperty, Qt = Object.getOwnPropertyDescriptor, ut = (t) => {
  throw TypeError(t);
}, k = (t, e, i, s) => {
  for (var r = s > 1 ? void 0 : s ? Qt(e, i) : e, c = t.length - 1, f; c >= 0; c--)
    (f = t[c]) && (r = (s ? f(e, i, r) : f(r)) || r);
  return s && r && Jt(e, i, r), r;
}, Yt = (t, e, i) => e.has(t) || ut("Cannot " + i), Zt = (t, e, i) => e.has(t) ? ut("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, i), d = (t, e, i) => (Yt(t, e, "access private method"), i), l, V, M, X, j, pt, ft, mt, vt, g, $, _t;
const te = "mail-settings-change";
let y = class extends at {
  constructor() {
    super(...arguments), Zt(this, l), this.emailConfigured = !1, this._loadFailed = !1, this._working = !1;
  }
  connectedCallback() {
    super.connectedCallback(), d(this, l, V).call(this);
  }
  render() {
    const t = N(this.localize.term("esattoDevOps_mailHeadline")), e = this._saved, i = this._form;
    if (!e || !i)
      return n`<section class="panel" style="--accent: ${b(3)}">
        ${t}
        ${this._loadFailed ? n`<div class="row">
              <span id="mail-load-failed" class="muted">${this.localize.term("esattoDevOps_mailLoadFailed")}</span>
              <uui-button look="secondary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => d(this, l, V).call(this)}></uui-button>
            </div>` : n`<uui-loader-bar></uui-loader-bar>`}
      </section>`;
    const s = (c) => this.localize.term(`esattoDevOps_${c}`), r = ct(i, e);
    return n`<section class="panel" style="--accent: ${b(3)}">
      ${t}
      <p class="muted intro">${s("mailIntro")}</p>
      <div class="status">${d(this, l, _t).call(this, e)}</div>
      ${ht(e) ? n`<div id="password-unreadable" class="warning" role="alert">${s("mailPasswordUnreadable")}</div>` : h}

      <div class="fields" @keydown=${(c) => d(this, l, vt).call(this, c)}>
        ${d(this, l, g).call(this, "mail-host", s("mailHostLabel"), d(this, l, $).call(this, "host", "mail-host", s("mailHostLabel"), { placeholder: s("mailHostPlaceholder") }), !0)}
        ${d(this, l, g).call(this, "mail-security", s("mailSecurityLabel"), n`<uui-select
            id="mail-security"
            label=${s("mailSecurityLabel")}
            .options=${rt.map((c) => ({ name: this.localize.term(Bt(c)), value: c, selected: c === i.security }))}
            ?disabled=${this._working}
            @change=${(c) => d(this, l, mt).call(this, c.target.value)}></uui-select>`)}
        ${d(this, l, g).call(this, "mail-port", s("mailPortLabel"), d(this, l, $).call(this, "port", "mail-port", s("mailPortLabel"), { type: "number" }))}
        ${d(this, l, g).call(this, "mail-username", s("mailUsernameLabel"), d(this, l, $).call(this, "username", "mail-username", s("mailUsernameLabel"), { placeholder: s("mailUsernamePlaceholder"), autocomplete: "off" }))}
        ${d(this, l, g).call(this, "mail-password", s("mailPasswordLabel"), d(this, l, $).call(this, "password", "mail-password", s("mailPasswordLabel"), {
      type: "password",
      autocomplete: "new-password",
      placeholder: e.hasPassword ? s("mailPasswordSavedPlaceholder") : s("mailPasswordPlaceholder")
    }))}
        ${d(this, l, g).call(this, "mail-from-address", s("mailFromAddressLabel"), d(this, l, $).call(this, "fromAddress", "mail-from-address", s("mailFromAddressLabel"), { placeholder: s("mailFromAddressPlaceholder"), type: "email" }))}
        ${d(this, l, g).call(this, "mail-from-name", s("mailFromNameLabel"), d(this, l, $).call(this, "fromName", "mail-from-name", s("mailFromNameLabel"), { placeholder: s("mailFromNamePlaceholder") }))}
      </div>

      ${r ? n`<p id="password-needed" class="hint">${s("mailPasswordNeeded")}</p>` : h}
      ${this._error ? n`<div id="mail-error" class="row-error" role="alert">${this._error}</div>` : h}

      <div class="row actions">
        <uui-button
          id="save-mail"
          look="primary"
          label=${s("mailSave")}
          state=${this._working ? "waiting" : h}
          ?disabled=${this._working || !jt(i, e) || !dt(i, e)}
          @click=${() => d(this, l, j).call(this)}></uui-button>
        ${e.saved ? n`<uui-button id="use-site" look="secondary" label=${s("mailUseSite")} ?disabled=${this._working} @click=${() => d(this, l, pt).call(this)}></uui-button>` : h}
      </div>

      <p class="muted hint one-com">${s("mailOneComHint")}</p>
    </section>`;
  }
};
l = /* @__PURE__ */ new WeakSet();
V = async function() {
  this._loadFailed = !1;
  try {
    d(this, l, M).call(this, await Pt());
  } catch {
    this._loadFailed = !0;
  }
};
M = function(t) {
  this._saved = t, this._form = nt(t), this._error = void 0;
};
X = function() {
  this.dispatchEvent(new CustomEvent(te, { bubbles: !0, composed: !0 }));
};
j = async function() {
  const t = this._saved, e = this._form;
  if (!(!t || !e || this._working || !dt(e, t))) {
    this._working = !0, this._error = void 0;
    try {
      d(this, l, M).call(this, await Nt(Xt(e))), d(this, l, X).call(this), A(this, "positive", this.localize.term("esattoDevOps_mailSaved"));
    } catch (i) {
      this._error = C(this.localize.term("esattoDevOps_mailSaveFailed"), i);
    } finally {
      this._working = !1;
    }
  }
};
pt = async function() {
  if (!this._working) {
    try {
      await Vt(this, {
        headline: this.localize.term("esattoDevOps_mailUseSiteHeadline"),
        content: this.localize.term("esattoDevOps_mailUseSiteBody"),
        color: "danger",
        confirmLabel: this.localize.term("esattoDevOps_mailUseSiteConfirm"),
        cancelLabel: this.localize.term("esattoDevOps_cancel")
      });
    } catch {
      return;
    }
    this._working = !0, this._error = void 0;
    try {
      d(this, l, M).call(this, await Mt()), d(this, l, X).call(this), A(this, "positive", this.localize.term("esattoDevOps_mailRemoved"));
    } catch (t) {
      this._error = C(this.localize.term("esattoDevOps_mailRemoveFailed"), t);
    } finally {
      this._working = !1;
    }
  }
};
ft = function(t, e) {
  this._form && (this._form = { ...this._form, [t]: e }, this._error = void 0);
};
mt = function(t) {
  this._form && (this._form = Gt(this._form, t), this._error = void 0);
};
vt = function(t) {
  t.key === "Enter" && t.target.tagName === "UUI-INPUT" && d(this, l, j).call(this);
};
g = function(t, e, i, s = !1) {
  return n`<div class=${s ? "field wide" : "field"}>
      <label class="field-label" for=${t}>${e}</label>
      ${i}
    </div>`;
};
$ = function(t, e, i, s = {}) {
  return n`<uui-input
      id=${e}
      type=${s.type ?? "text"}
      autocomplete=${s.autocomplete ?? "off"}
      spellcheck="false"
      label=${i}
      placeholder=${s.placeholder ?? h}
      .value=${this._form?.[t] ?? ""}
      ?disabled=${this._working}
      @input=${(r) => d(this, l, ft).call(this, t, r.target.value)}></uui-input>`;
};
_t = function(t) {
  return t.saved ? ht(t) ? h : n`<span id="mail-status" class="pill ok">${this.localize.term("esattoDevOps_mailStatusSaved")}</span>` : this.emailConfigured ? n`<span id="mail-status" class="pill off">${this.localize.term("esattoDevOps_mailStatusSite")}</span>` : n`<div id="email-not-set" class="warning" role="alert">${this.localize.term("esattoDevOps_notificationEmailNotSet")}</div>`;
};
y.styles = [
  ot,
  it`
      /* a part of the tab, not a page: the page rules of the shared styles (scrolling, padding, the wash) do not apply */
      :host {
        display: block;
        height: auto;
        overflow: visible;
        padding: 0;
        background: none;
      }

      .intro {
        margin-bottom: var(--uui-size-space-4);
      }

      .status {
        margin-bottom: var(--uui-size-space-4);
      }

      .warning {
        margin-bottom: var(--uui-size-space-4);
      }

      /* the card is the container: two boxes side by side (the server on a row of its own, then security and port, user name and
         password, sender and its name), one under the other when the card is too narrow for two */
      .panel {
        container-type: inline-size;
      }

      .fields {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--uui-size-space-4);
      }

      @container (max-width: 380px) {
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

      uui-input,
      uui-select {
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
    `
];
k([
  Rt({ type: Boolean, attribute: "email-configured" })
], y.prototype, "emailConfigured", 2);
k([
  u()
], y.prototype, "_saved", 2);
k([
  u()
], y.prototype, "_loadFailed", 2);
k([
  u()
], y.prototype, "_form", 2);
k([
  u()
], y.prototype, "_working", 2);
k([
  u()
], y.prototype, "_error", 2);
y = k([
  st("esatto-devops-mail-settings")
], y);
const ee = [
  "TicketCreated",
  "TicketMoved",
  "StatusChanged",
  "AssigneeChanged",
  "PriorityChanged",
  "CommentAdded",
  "TicketDeleted",
  "AgentReadyOnTest",
  "AgentLive",
  "AgentNeedsChanges",
  "AgentFailed",
  "AgentApproved"
], ie = ["Pending", "Sending", "Sent", "Failed"], se = 10, ae = (t) => `esattoDevOps_notificationEvent${t}`, oe = (t) => `esattoDevOps_notificationEvent${t}Hint`, yt = (t) => ee.includes(t), re = (t) => `esattoDevOps_notificationState_${ie.includes(t) ? t : "unknown"}`, ne = (t) => {
  switch (t) {
    case "Sent":
      return 150;
    case "Failed":
      return 2;
    case "Sending":
      return 38;
    default:
      return null;
  }
}, le = (t) => t.state === "Failed";
function x(t) {
  const e = /* @__PURE__ */ new Set(), i = [];
  for (const s of t.split(/[\r\n,;]+/)) {
    const r = s.trim();
    if (r === "") continue;
    const c = r.toLowerCase();
    e.has(c) || (e.add(c), i.push(r));
  }
  return i;
}
const I = (t) => t.join(`
`);
function R(t, e) {
  return I(x(`${t}
${e.replace(/\s+/g, `
`)}`));
}
function ce(t, e) {
  const i = e.toLowerCase();
  return I(x(t).filter((s) => s.toLowerCase() !== i));
}
const de = (t) => /^[^\s@<>",;]+@[^\s@<>",;]+$/.test(t);
function U(t, e) {
  if (t.enabled !== e.enabled) return !0;
  const i = x(e.text);
  return i.length !== t.recipients.length ? !0 : i.some((s, r) => s.toLowerCase() !== t.recipients[r].toLowerCase());
}
const he = (t, e) => !U(t, { enabled: e.enabled, text: I(e.recipients) });
function ue(t, e, i) {
  const s = {};
  for (const [r, c] of Object.entries(i)) {
    const f = e.find((K) => K.key === r);
    if (!f) continue;
    const O = t.find((K) => K.key === r);
    (O === void 0 || U(O, c) || he(O, f)) && (s[r] = c);
  }
  return s;
}
var pe = Object.defineProperty, fe = Object.getOwnPropertyDescriptor, gt = (t) => {
  throw TypeError(t);
}, v = (t, e, i, s) => {
  for (var r = s > 1 ? void 0 : s ? fe(e, i) : e, c = t.length - 1, f; c >= 0; c--)
    (f = t[c]) && (r = (s ? f(e, i, r) : f(r)) || r);
  return s && r && pe(e, i, r), r;
}, J = (t, e, i) => e.has(t) || gt("Cannot " + i), _ = (t, e, i) => (J(t, e, "read from private field"), i ? i.call(t) : e.get(t)), D = (t, e, i) => e.has(t) ? gt("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, i), me = (t, e, i, s) => (J(t, e, "write to private field"), e.set(t, i), i), o = (t, e, i) => (J(t, e, "access private method"), i), wt = (t, e, i, s) => ({
  set _(r) {
    me(t, e, r);
  },
  get _() {
    return _(t, e, s);
  }
}), S, L, a, w, H, T, F, $t, m, Q, E, W, Y, bt, kt, St, z, P, q, xt, B, zt, Z, Ot, Dt, Et, At, Ct, Lt, Tt, Ft;
let p = class extends at {
  constructor() {
    super(...arguments), D(this, a), this._loadFailed = !1, this._drafts = {}, this._typed = {}, this._rowErrors = {}, this._saving = /* @__PURE__ */ new Set(), this._testAddress = "", this._testSending = !1, this._retrying = /* @__PURE__ */ new Set(), D(this, S, 0), D(this, L, new Kt(
      () => o(this, a, w).call(this, !0),
      () => document.visibilityState === "visible"
    )), D(this, T, () => {
      document.visibilityState === "visible" && o(this, a, w).call(this, !0);
    }), D(this, F, () => {
      o(this, a, w).call(this, !0);
    });
  }
  connectedCallback() {
    super.connectedCallback(), document.addEventListener("visibilitychange", _(this, T)), window.addEventListener("focus", _(this, F)), _(this, L).start(), o(this, a, w).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), document.removeEventListener("visibilitychange", _(this, T)), window.removeEventListener("focus", _(this, F)), _(this, L).stop();
  }
  render() {
    return this._overview ? n`${o(this, a, Ot).call(this, this._overview)}${o(this, a, Ct).call(this, this._overview)}
      <div class="columns">
        <div class="column" id="column-setup">${o(this, a, Dt).call(this, this._overview)}${o(this, a, Lt).call(this)}</div>
        <div class="column" id="column-log">${o(this, a, Ft).call(this, this._overview)}</div>
      </div>` : this._loadFailed ? n`<div class="state">
            <p>${this.localize.term("esattoDevOps_notificationsLoadFailed")}</p>
            <uui-button look="primary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => o(this, a, $t).call(this)}></uui-button>
          </div>` : n`<div class="state"><uui-loader aria-label=${this.localize.term("esattoDevOps_notificationsLoading")}></uui-loader></div>`;
  }
};
S = /* @__PURE__ */ new WeakMap();
L = /* @__PURE__ */ new WeakMap();
a = /* @__PURE__ */ new WeakSet();
w = async function(t = !1) {
  const e = ++wt(this, S)._;
  try {
    const i = await It();
    if (e !== _(this, S)) return;
    o(this, a, H).call(this, i), this._loadFailed = !1;
  } catch {
    if (e !== _(this, S)) return;
    this._overview ? t || A(this, "danger", this.localize.term("esattoDevOps_notificationsLoadFailed")) : this._loadFailed = !0;
  }
};
H = function(t) {
  wt(this, S)._++, this._overview && (this._drafts = ue(this._overview.events, t.events, this._drafts)), this._overview = t;
};
T = /* @__PURE__ */ new WeakMap();
F = /* @__PURE__ */ new WeakMap();
$t = function() {
  this._loadFailed = !1, o(this, a, w).call(this);
};
m = function(t) {
  return this._drafts[t.key] ?? { enabled: t.enabled, text: I(t.recipients) };
};
Q = function(t) {
  const e = o(this, a, m).call(this, t), i = this._typed[t.key] ?? "";
  return i === "" ? e : { ...e, text: R(e.text, i) };
};
E = function(t, e) {
  if ((this._typed[t] ?? "") === e) return;
  const i = { ...this._typed };
  e === "" ? delete i[t] : i[t] = e, this._typed = i;
};
W = function(t) {
  if ((this._typed[t.key] ?? "") === "") return;
  const i = o(this, a, Q).call(this, t);
  i.text !== o(this, a, m).call(this, t).text && o(this, a, z).call(this, t, { text: i.text }), o(this, a, E).call(this, t.key, "");
};
Y = function(t, e) {
  o(this, a, z).call(this, t, { text: ce(o(this, a, m).call(this, t).text, e) });
};
bt = function(t, e) {
  const i = e.target;
  if (/[\s,;]/.test(i.value)) {
    const s = R(o(this, a, m).call(this, t).text, i.value);
    s !== o(this, a, m).call(this, t).text && o(this, a, z).call(this, t, { text: s }), i.value = "", o(this, a, E).call(this, t.key, "");
  } else
    o(this, a, E).call(this, t.key, i.value);
};
kt = function(t, e) {
  const i = e.clipboardData?.getData("text") ?? "";
  if (!/[\s,;]/.test(i.trim())) return;
  e.preventDefault();
  const s = e.target, r = R(R(o(this, a, m).call(this, t).text, s.value), i);
  r !== o(this, a, m).call(this, t).text && o(this, a, z).call(this, t, { text: r }), s.value = "", o(this, a, E).call(this, t.key, "");
};
St = function(t, e) {
  const i = e.target;
  if (e.key === "Enter")
    e.preventDefault(), o(this, a, W).call(this, t);
  else if (e.key === "Backspace" && i.value === "") {
    const s = x(o(this, a, m).call(this, t).text);
    s.length > 0 && o(this, a, Y).call(this, t, s[s.length - 1]);
  }
};
z = function(t, e) {
  this._drafts = { ...this._drafts, [t.key]: { ...o(this, a, m).call(this, t), ...e } }, o(this, a, P).call(this, t.key, void 0);
};
P = function(t, e) {
  if (e === void 0 && !(t in this._rowErrors)) return;
  const i = { ...this._rowErrors };
  e === void 0 ? delete i[t] : i[t] = e, this._rowErrors = i;
};
q = function(t, e) {
  const i = new Set(this._saving);
  e ? i.add(t) : i.delete(t), this._saving = i;
};
xt = async function(t) {
  if (this._saving.has(t.key)) return;
  o(this, a, W).call(this, t);
  const e = this._drafts[t.key];
  if (!(!e || !U(t, e))) {
    o(this, a, q).call(this, t.key, !0), o(this, a, P).call(this, t.key, void 0);
    try {
      o(this, a, H).call(this, await Ht(t.key, e.enabled, x(e.text)));
      const i = this._drafts[t.key];
      if (i && i.enabled === e.enabled && i.text === e.text) {
        const s = { ...this._drafts };
        delete s[t.key], this._drafts = s;
      }
      A(this, "positive", this.localize.term("esattoDevOps_notificationSaved"));
    } catch (i) {
      o(this, a, P).call(this, t.key, C(this.localize.term("esattoDevOps_notificationSaveFailed"), i));
    } finally {
      o(this, a, q).call(this, t.key, !1);
    }
  }
};
B = async function() {
  const t = this._testAddress.trim();
  if (!(t === "" || this._testSending)) {
    this._testSending = !0, this._testResult = void 0;
    try {
      const e = await Ut(t);
      this._testResult = e.sent ? { ok: !0, text: this.localize.term("esattoDevOps_notificationTestSent", t) } : { ok: !1, text: e.error || this.localize.term("esattoDevOps_notificationTestFailed") };
    } catch (e) {
      this._testResult = { ok: !1, text: C(this.localize.term("esattoDevOps_notificationTestFailed"), e) };
    } finally {
      this._testSending = !1;
    }
  }
};
zt = async function(t) {
  if (!this._retrying.has(t.id)) {
    this._retrying = new Set(this._retrying).add(t.id);
    try {
      o(this, a, H).call(this, await Wt(t.id));
    } catch (e) {
      A(this, "danger", C(this.localize.term("esattoDevOps_notificationRetryFailed"), e)), await o(this, a, w).call(this, !0);
    } finally {
      const e = new Set(this._retrying);
      e.delete(t.id), this._retrying = e;
    }
  }
};
Z = function(t) {
  return yt(t) ? this.localize.term(ae(t)) : t;
};
Ot = function(t) {
  return n`<div class="hero" style="--accent: ${b(0)}">
      <span class="hero-icon" aria-hidden="true"><uui-icon name="icon-message"></uui-icon></span>
      <div class="hero-text">
        <h2 class="hero-title">${this.localize.term("esattoDevOps_notificationsTab")}</h2>
        <p class="hero-intro">${this.localize.term("esattoDevOps_notificationsIntro", se)}</p>
      </div>
      ${t.emailConfigured && t.fromAddress ? n`<div class="hero-aside">
            <span id="email-from" class="pill ok">${this.localize.term("esattoDevOps_notificationEmailFrom", t.fromAddress)}</span>
          </div>` : h}
    </div>`;
};
Dt = function(t) {
  return n`<esatto-devops-mail-settings
      .emailConfigured=${t.emailConfigured}
      @mail-settings-change=${() => {
    o(this, a, w).call(this, !0);
  }}></esatto-devops-mail-settings>`;
};
Et = function(t, e) {
  const i = o(this, a, m).call(this, t), s = U(t, o(this, a, Q).call(this, t)), r = this._saving.has(t.key), c = o(this, a, Z).call(this, t.key), f = this._rowErrors[t.key];
  return n`<div
      class="event item"
      data-event-key=${t.key}
      ?data-on=${i.enabled}
      style="--accent: ${i.enabled ? b(e) : "var(--uui-color-border-emphasis)"}">
      <uui-toggle class="enabled" label=${c} .checked=${i.enabled} @change=${(O) => o(this, a, z).call(this, t, { enabled: O.target.checked })}>
        <span class="event-text">
          <span class="event-name">${c}</span>
          ${yt(t.key) ? n`<span class="event-hint">${this.localize.term(oe(t.key))}</span>` : h}
        </span>
      </uui-toggle>
      ${o(this, a, At).call(this, t, c, i)}
      <div class="event-foot">
        ${f ? n`<div class="row-error" role="alert">${f}</div>` : h}
        <uui-button
          class="save"
          look="primary"
          label=${this.localize.term("esattoDevOps_notificationSave")}
          state=${r ? "waiting" : h}
          ?disabled=${!s || r}
          @click=${() => o(this, a, xt).call(this, t)}></uui-button>
      </div>
    </div>`;
};
At = function(t, e, i) {
  return n`<div class="recipients" role="group" aria-label=${this.localize.term("esattoDevOps_notificationRecipientsLabel", e)}>
      ${G(
    x(i.text),
    (s) => s.toLowerCase(),
    (s) => {
      const r = de(s);
      return n`<uui-tag
            class=${r ? "recipient" : "recipient invalid"}
            data-address=${s}
            color=${r ? "default" : "danger"}
            look=${r ? "secondary" : "primary"}
            title=${r ? h : this.localize.term("esattoDevOps_notificationRecipientInvalid")}>
            ${s}
            <button type="button" class="remove-recipient" aria-label=${this.localize.term("esattoDevOps_notificationRemoveRecipient", s)} @click=${() => o(this, a, Y).call(this, t, s)}>×</button>
          </uui-tag>`;
    }
  )}
      <uui-input
        class="recipient-input"
        label=${this.localize.term("esattoDevOps_notificationRecipientsLabel", e)}
        placeholder=${this.localize.term("esattoDevOps_notificationRecipientsPlaceholder")}
        autocomplete="off"
        .value=${this._typed[t.key] ?? ""}
        @input=${(s) => o(this, a, bt).call(this, t, s)}
        @keydown=${(s) => o(this, a, St).call(this, t, s)}
        @paste=${(s) => o(this, a, kt).call(this, t, s)}
        @blur=${() => o(this, a, W).call(this, t)}></uui-input>
    </div>`;
};
Ct = function(t) {
  const e = t.events.filter((i) => o(this, a, m).call(this, i).enabled).length;
  return n`<section class="panel" style="--accent: ${b(0)}">
      ${N(this.localize.term("esattoDevOps_notificationEventsHeadline"), e, this.localize.term("esattoDevOps_notificationEventsOnCount", e))}
      <div class="grid events">${G(t.events, (i) => i.key, (i, s) => o(this, a, Et).call(this, i, s))}</div>
    </section>`;
};
Lt = function() {
  return n`<section class="panel" style="--accent: ${b(1)}">
      ${N(this.localize.term("esattoDevOps_notificationTestHeadline"))}
      <p class="muted test-description">${this.localize.term("esattoDevOps_notificationTestDescription")}</p>
      <div class="row test-row">
        <uui-input
          id="test-address"
          type="email"
          autocomplete="off"
          label=${this.localize.term("esattoDevOps_notificationTestAddressLabel")}
          placeholder=${this.localize.term("esattoDevOps_notificationTestAddressPlaceholder")}
          .value=${this._testAddress}
          @input=${(t) => {
    this._testAddress = t.target.value, this._testResult = void 0;
  }}
          @keydown=${(t) => {
    t.key === "Enter" && o(this, a, B).call(this);
  }}></uui-input>
        <uui-button
          id="send-test"
          look="primary"
          label=${this.localize.term("esattoDevOps_notificationTestSend")}
          state=${this._testSending ? "waiting" : h}
          ?disabled=${this._testSending || this._testAddress.trim() === ""}
          @click=${() => o(this, a, B).call(this)}></uui-button>
        ${this._testResult ? n`<span id="test-result" class=${this._testResult.ok ? "result ok" : "result bad"} role="status">${this._testResult.text}</span>` : h}
      </div>
    </section>`;
};
Tt = function(t) {
  const e = ne(t.state);
  return n`<div class="log-item item" role="listitem" data-mail-id=${t.id} data-state=${t.state} style="--accent: ${qt(e)}">
      <div class="log-main">
        <div class="log-title"><span class="card-id">#${t.ticketId}</span> ${t.ticketTitle}</div>
        <div class="log-meta">${o(this, a, Z).call(this, t.eventKey)} · <span class="to">${t.recipient}</span></div>
        ${t.state === "Failed" && t.error ? n`<div class="error-text">${t.error}</div>` : h}
      </div>
      <div class="log-side">
        <span class=${e === null ? "chip plain" : "chip"} style=${e === null ? h : `--h: ${e}`} title=${t.error ?? h}>
          ${this.localize.term(re(t.state))}
        </span>
        <span class="time">${new Date(t.createdUtc).toLocaleString()}</span>
        ${le(t) ? n`<uui-button
              class="retry"
              look="secondary"
              compact
              label=${this.localize.term("esattoDevOps_notificationRetry")}
              ?disabled=${this._retrying.has(t.id)}
              @click=${() => o(this, a, zt).call(this, t)}></uui-button>` : h}
      </div>
    </div>`;
};
Ft = function(t) {
  const e = this.localize.term("esattoDevOps_notificationMailsHeadline");
  return n`<section class="panel" style="--accent: ${b(2)}">
      ${N(e, t.mails.length)}
      ${t.mails.length === 0 ? n`<p id="no-mails" class="muted">${this.localize.term("esattoDevOps_notificationNoMails")}</p>` : n`<div class="log" role="list" aria-label=${e}>${G(t.mails, (i) => i.id, (i) => o(this, a, Tt).call(this, i))}</div>`}
    </section>`;
};
p.styles = [
  ot,
  it`
      /* two columns while each has room for a form (about 460px), one under the other, the first column first, when it has not */
      .columns {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 460px), 1fr));
        gap: var(--uui-size-space-5);
        align-items: start;
      }

      .column {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-5);
        min-width: 0;
      }

      /* one event: a card with the switch and its name, the addresses, and Save at the bottom (a refusal beside it) */
      .events {
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr));
      }

      .event {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-3);
      }

      .event-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .event-name {
        font-weight: 600;
      }

      .event:not([data-on]) .event-name {
        color: var(--uui-color-text-alt);
      }

      .event-hint {
        color: var(--uui-color-text-alt);
        font-size: var(--uui-type-small-size);
      }

      /* the tags of the addresses and the box for the next one, wrapping like the tags of a card */
      .recipients {
        display: flex;
        flex-wrap: wrap;
        gap: var(--uui-size-space-2);
        align-items: center;
        width: 100%;
        min-width: 0;
      }

      .recipient {
        max-width: 100%;
        overflow-wrap: anywhere;
      }

      .recipient-input {
        flex: 1;
        min-width: 160px;
      }

      .remove-recipient {
        margin-left: var(--uui-size-space-2);
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        cursor: pointer;
        font: inherit;
      }

      .event-foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: var(--uui-size-space-3);
        margin-top: auto; /* the cards of a row are as tall as the tallest, and Save stays at the bottom of each */
      }

      .row-error {
        flex: 1 1 180px;
        color: var(--uui-color-danger-standalone);
        font-size: var(--uui-type-small-size);
        overflow-wrap: anywhere;
      }

      .test-description {
        margin-bottom: var(--uui-size-space-3);
      }

      #test-address {
        width: 340px;
        max-width: 100%;
      }

      .to {
        overflow-wrap: anywhere;
      }
    `
];
v([
  u()
], p.prototype, "_overview", 2);
v([
  u()
], p.prototype, "_loadFailed", 2);
v([
  u()
], p.prototype, "_drafts", 2);
v([
  u()
], p.prototype, "_typed", 2);
v([
  u()
], p.prototype, "_rowErrors", 2);
v([
  u()
], p.prototype, "_saving", 2);
v([
  u()
], p.prototype, "_testAddress", 2);
v([
  u()
], p.prototype, "_testSending", 2);
v([
  u()
], p.prototype, "_testResult", 2);
v([
  u()
], p.prototype, "_retrying", 2);
p = v([
  st("esatto-devops-notifications-view")
], p);
const xe = p;
export {
  p as EsattoDevOpsNotificationsViewElement,
  xe as default
};
//# sourceMappingURL=devops-notifications-view.js.map
