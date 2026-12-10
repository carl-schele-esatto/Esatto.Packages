import { css as ot, state as u, customElement as lt, html as l, nothing as d, repeat as N } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as rt } from "@umbraco-cms/backoffice/lit-element";
import { a as ct, n as M, b as dt, d as I, e as ht, r as pt } from "./notify.js";
import { A as ut } from "./auto-refresh.js";
import { a as b } from "./board-style.js";
import { s as ft, p as P, h as _t } from "./section-style.js";
const vt = [
  "TicketCreated",
  "TicketMoved",
  "StatusChanged",
  "AssigneeChanged",
  "PriorityChanged",
  "CommentAdded",
  "TicketDeleted"
], yt = ["Pending", "Sending", "Sent", "Failed"], mt = 10, $t = (t) => `esattoDevOps_notificationEvent${t}`, gt = (t) => `esattoDevOps_notificationEvent${t}Hint`, q = (t) => vt.includes(t), wt = (t) => `esattoDevOps_notificationState_${yt.includes(t) ? t : "unknown"}`, kt = (t) => {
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
}, bt = (t) => t.state === "Failed";
function m(t) {
  const e = /* @__PURE__ */ new Set(), i = [];
  for (const n of t.split(/[\r\n,;]+/)) {
    const o = n.trim();
    if (o === "") continue;
    const c = o.toLowerCase();
    e.has(c) || (e.add(c), i.push(o));
  }
  return i;
}
const E = (t) => t.join(`
`);
function z(t, e) {
  return E(m(`${t}
${e.replace(/\s+/g, `
`)}`));
}
function xt(t, e) {
  const i = e.toLowerCase();
  return E(m(t).filter((n) => n.toLowerCase() !== i));
}
const Dt = (t) => /^[^\s@<>",;]+@[^\s@<>",;]+$/.test(t);
function R(t, e) {
  if (t.enabled !== e.enabled) return !0;
  const i = m(e.text);
  return i.length !== t.recipients.length ? !0 : i.some((n, o) => n.toLowerCase() !== t.recipients[o].toLowerCase());
}
const Ot = (t, e) => !R(t, { enabled: e.enabled, text: E(e.recipients) });
function zt(t, e, i) {
  const n = {};
  for (const [o, c] of Object.entries(i)) {
    const f = e.find((A) => A.key === o);
    if (!f) continue;
    const g = t.find((A) => A.key === o);
    (g === void 0 || R(g, c) || Ot(g, f)) && (n[o] = c);
  }
  return n;
}
var St = Object.defineProperty, Et = Object.getOwnPropertyDescriptor, U = (t) => {
  throw TypeError(t);
}, p = (t, e, i, n) => {
  for (var o = n > 1 ? void 0 : n ? Et(e, i) : e, c = t.length - 1, f; c >= 0; c--)
    (f = t[c]) && (o = (n ? f(e, i, o) : f(o)) || o);
  return n && o && St(e, i, o), o;
}, H = (t, e, i) => e.has(t) || U("Cannot " + i), _ = (t, e, i) => (H(t, e, "read from private field"), i ? i.call(t) : e.get(t)), w = (t, e, i) => e.has(t) ? U("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, i), Rt = (t, e, i, n) => (H(t, e, "write to private field"), e.set(t, i), i), a = (t, e, i) => (H(t, e, "access private method"), i), B = (t, e, i, n) => ({
  set _(o) {
    Rt(t, e, o);
  },
  get _() {
    return _(t, e, n);
  }
}), y, x, s, v, T, D, O, G, h, W, k, C, K, X, J, Q, $, S, F, Y, L, Z, V, j, tt, et, it, st, at, nt;
let r = class extends rt {
  constructor() {
    super(...arguments), w(this, s), this._loadFailed = !1, this._drafts = {}, this._typed = {}, this._rowErrors = {}, this._saving = /* @__PURE__ */ new Set(), this._testAddress = "", this._testSending = !1, this._retrying = /* @__PURE__ */ new Set(), w(this, y, 0), w(this, x, new ut(
      () => a(this, s, v).call(this, !0),
      () => document.visibilityState === "visible"
    )), w(this, D, () => {
      document.visibilityState === "visible" && a(this, s, v).call(this, !0);
    }), w(this, O, () => {
      a(this, s, v).call(this, !0);
    });
  }
  connectedCallback() {
    super.connectedCallback(), document.addEventListener("visibilitychange", _(this, D)), window.addEventListener("focus", _(this, O)), _(this, x).start(), a(this, s, v).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), document.removeEventListener("visibilitychange", _(this, D)), window.removeEventListener("focus", _(this, O)), _(this, x).stop();
  }
  render() {
    return this._overview ? l`${a(this, s, j).call(this, this._overview)}${a(this, s, it).call(this, this._overview)}${a(this, s, st).call(this)}${a(this, s, nt).call(this, this._overview)}` : this._loadFailed ? l`<div class="state">
            <p>${this.localize.term("esattoDevOps_notificationsLoadFailed")}</p>
            <uui-button look="primary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => a(this, s, G).call(this)}></uui-button>
          </div>` : l`<div class="state"><uui-loader aria-label=${this.localize.term("esattoDevOps_notificationsLoading")}></uui-loader></div>`;
  }
};
y = /* @__PURE__ */ new WeakMap();
x = /* @__PURE__ */ new WeakMap();
s = /* @__PURE__ */ new WeakSet();
v = async function(t = !1) {
  const e = ++B(this, y)._;
  try {
    const i = await ct();
    if (e !== _(this, y)) return;
    a(this, s, T).call(this, i), this._loadFailed = !1;
  } catch {
    if (e !== _(this, y)) return;
    this._overview ? t || M(this, "danger", this.localize.term("esattoDevOps_notificationsLoadFailed")) : this._loadFailed = !0;
  }
};
T = function(t) {
  B(this, y)._++, this._overview && (this._drafts = zt(this._overview.events, t.events, this._drafts)), this._overview = t;
};
D = /* @__PURE__ */ new WeakMap();
O = /* @__PURE__ */ new WeakMap();
G = function() {
  this._loadFailed = !1, a(this, s, v).call(this);
};
h = function(t) {
  return this._drafts[t.key] ?? { enabled: t.enabled, text: E(t.recipients) };
};
W = function(t) {
  const e = a(this, s, h).call(this, t), i = this._typed[t.key] ?? "";
  return i === "" ? e : { ...e, text: z(e.text, i) };
};
k = function(t, e) {
  if ((this._typed[t] ?? "") === e) return;
  const i = { ...this._typed };
  e === "" ? delete i[t] : i[t] = e, this._typed = i;
};
C = function(t) {
  if ((this._typed[t.key] ?? "") === "") return;
  const i = a(this, s, W).call(this, t);
  i.text !== a(this, s, h).call(this, t).text && a(this, s, $).call(this, t, { text: i.text }), a(this, s, k).call(this, t.key, "");
};
K = function(t, e) {
  a(this, s, $).call(this, t, { text: xt(a(this, s, h).call(this, t).text, e) });
};
X = function(t, e) {
  const i = e.target;
  if (/[\s,;]/.test(i.value)) {
    const n = z(a(this, s, h).call(this, t).text, i.value);
    n !== a(this, s, h).call(this, t).text && a(this, s, $).call(this, t, { text: n }), i.value = "", a(this, s, k).call(this, t.key, "");
  } else
    a(this, s, k).call(this, t.key, i.value);
};
J = function(t, e) {
  const i = e.clipboardData?.getData("text") ?? "";
  if (!/[\s,;]/.test(i.trim())) return;
  e.preventDefault();
  const n = e.target, o = z(z(a(this, s, h).call(this, t).text, n.value), i);
  o !== a(this, s, h).call(this, t).text && a(this, s, $).call(this, t, { text: o }), n.value = "", a(this, s, k).call(this, t.key, "");
};
Q = function(t, e) {
  const i = e.target;
  if (e.key === "Enter")
    e.preventDefault(), a(this, s, C).call(this, t);
  else if (e.key === "Backspace" && i.value === "") {
    const n = m(a(this, s, h).call(this, t).text);
    n.length > 0 && a(this, s, K).call(this, t, n[n.length - 1]);
  }
};
$ = function(t, e) {
  this._drafts = { ...this._drafts, [t.key]: { ...a(this, s, h).call(this, t), ...e } }, a(this, s, S).call(this, t.key, void 0);
};
S = function(t, e) {
  if (e === void 0 && !(t in this._rowErrors)) return;
  const i = { ...this._rowErrors };
  e === void 0 ? delete i[t] : i[t] = e, this._rowErrors = i;
};
F = function(t, e) {
  const i = new Set(this._saving);
  e ? i.add(t) : i.delete(t), this._saving = i;
};
Y = async function(t) {
  if (this._saving.has(t.key)) return;
  a(this, s, C).call(this, t);
  const e = this._drafts[t.key];
  if (!(!e || !R(t, e))) {
    a(this, s, F).call(this, t.key, !0), a(this, s, S).call(this, t.key, void 0);
    try {
      a(this, s, T).call(this, await ht(t.key, e.enabled, m(e.text)));
      const i = this._drafts[t.key];
      if (i && i.enabled === e.enabled && i.text === e.text) {
        const n = { ...this._drafts };
        delete n[t.key], this._drafts = n;
      }
      M(this, "positive", this.localize.term("esattoDevOps_notificationSaved"));
    } catch (i) {
      a(this, s, S).call(this, t.key, I(this.localize.term("esattoDevOps_notificationSaveFailed"), i));
    } finally {
      a(this, s, F).call(this, t.key, !1);
    }
  }
};
L = async function() {
  const t = this._testAddress.trim();
  if (!(t === "" || this._testSending)) {
    this._testSending = !0, this._testResult = void 0;
    try {
      const e = await dt(t);
      this._testResult = e.sent ? { ok: !0, text: this.localize.term("esattoDevOps_notificationTestSent", t) } : { ok: !1, text: e.error || this.localize.term("esattoDevOps_notificationTestFailed") };
    } catch (e) {
      this._testResult = { ok: !1, text: I(this.localize.term("esattoDevOps_notificationTestFailed"), e) };
    } finally {
      this._testSending = !1;
    }
  }
};
Z = async function(t) {
  if (!this._retrying.has(t.id)) {
    this._retrying = new Set(this._retrying).add(t.id);
    try {
      a(this, s, T).call(this, await pt(t.id));
    } catch (e) {
      M(this, "danger", I(this.localize.term("esattoDevOps_notificationRetryFailed"), e)), await a(this, s, v).call(this, !0);
    } finally {
      const e = new Set(this._retrying);
      e.delete(t.id), this._retrying = e;
    }
  }
};
V = function(t) {
  return q(t) ? this.localize.term($t(t)) : t;
};
j = function(t) {
  return l`<div class="hero" style="--accent: ${b(0)}">
        <span class="hero-icon" aria-hidden="true"><uui-icon name="icon-message"></uui-icon></span>
        <div class="hero-text">
          <h2 class="hero-title">${this.localize.term("esattoDevOps_notificationsTab")}</h2>
          <p class="hero-intro">${this.localize.term("esattoDevOps_notificationsIntro", mt)}</p>
        </div>
        ${t.emailConfigured && t.fromAddress ? l`<div class="hero-aside">
              <span id="email-from" class="pill ok">${this.localize.term("esattoDevOps_notificationEmailFrom", t.fromAddress)}</span>
            </div>` : d}
      </div>
      ${t.emailConfigured ? d : l`<div id="email-not-set" class="warning" role="alert">${this.localize.term("esattoDevOps_notificationEmailNotSet")}</div>`}`;
};
tt = function(t, e) {
  const i = a(this, s, h).call(this, t), n = R(t, a(this, s, W).call(this, t)), o = this._saving.has(t.key), c = a(this, s, V).call(this, t.key), f = this._rowErrors[t.key];
  return l`<div
      class="event item"
      data-event-key=${t.key}
      ?data-on=${i.enabled}
      style="--accent: ${i.enabled ? b(e) : "var(--uui-color-border-emphasis)"}">
      <uui-toggle class="enabled" label=${c} .checked=${i.enabled} @change=${(g) => a(this, s, $).call(this, t, { enabled: g.target.checked })}>
        <span class="event-text">
          <span class="event-name">${c}</span>
          ${q(t.key) ? l`<span class="event-hint">${this.localize.term(gt(t.key))}</span>` : d}
        </span>
      </uui-toggle>
      ${a(this, s, et).call(this, t, c, i)}
      <div class="event-foot">
        ${f ? l`<div class="row-error" role="alert">${f}</div>` : d}
        <uui-button
          class="save"
          look="primary"
          label=${this.localize.term("esattoDevOps_notificationSave")}
          state=${o ? "waiting" : d}
          ?disabled=${!n || o}
          @click=${() => a(this, s, Y).call(this, t)}></uui-button>
      </div>
    </div>`;
};
et = function(t, e, i) {
  return l`<div class="recipients" role="group" aria-label=${this.localize.term("esattoDevOps_notificationRecipientsLabel", e)}>
      ${N(
    m(i.text),
    (n) => n.toLowerCase(),
    (n) => {
      const o = Dt(n);
      return l`<uui-tag
            class=${o ? "recipient" : "recipient invalid"}
            data-address=${n}
            color=${o ? "default" : "danger"}
            look=${o ? "secondary" : "primary"}
            title=${o ? d : this.localize.term("esattoDevOps_notificationRecipientInvalid")}>
            ${n}
            <button type="button" class="remove-recipient" aria-label=${this.localize.term("esattoDevOps_notificationRemoveRecipient", n)} @click=${() => a(this, s, K).call(this, t, n)}>×</button>
          </uui-tag>`;
    }
  )}
      <uui-input
        class="recipient-input"
        label=${this.localize.term("esattoDevOps_notificationRecipientsLabel", e)}
        placeholder=${this.localize.term("esattoDevOps_notificationRecipientsPlaceholder")}
        autocomplete="off"
        .value=${this._typed[t.key] ?? ""}
        @input=${(n) => a(this, s, X).call(this, t, n)}
        @keydown=${(n) => a(this, s, Q).call(this, t, n)}
        @paste=${(n) => a(this, s, J).call(this, t, n)}
        @blur=${() => a(this, s, C).call(this, t)}></uui-input>
    </div>`;
};
it = function(t) {
  const e = t.events.filter((i) => a(this, s, h).call(this, i).enabled).length;
  return l`<section class="panel" style="--accent: ${b(0)}">
      ${P(this.localize.term("esattoDevOps_notificationEventsHeadline"), e, this.localize.term("esattoDevOps_notificationEventsOnCount", e))}
      <div class="grid events">${N(t.events, (i) => i.key, (i, n) => a(this, s, tt).call(this, i, n))}</div>
    </section>`;
};
st = function() {
  return l`<section class="panel" style="--accent: ${b(1)}">
      ${P(this.localize.term("esattoDevOps_notificationTestHeadline"))}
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
    t.key === "Enter" && a(this, s, L).call(this);
  }}></uui-input>
        <uui-button
          id="send-test"
          look="primary"
          label=${this.localize.term("esattoDevOps_notificationTestSend")}
          state=${this._testSending ? "waiting" : d}
          ?disabled=${this._testSending || this._testAddress.trim() === ""}
          @click=${() => a(this, s, L).call(this)}></uui-button>
        ${this._testResult ? l`<span id="test-result" class=${this._testResult.ok ? "result ok" : "result bad"} role="status">${this._testResult.text}</span>` : d}
      </div>
    </section>`;
};
at = function(t) {
  const e = kt(t.state);
  return l`<div class="log-item item" role="listitem" data-mail-id=${t.id} data-state=${t.state} style="--accent: ${_t(e)}">
      <div class="log-main">
        <div class="log-title"><span class="card-id">#${t.ticketId}</span> ${t.ticketTitle}</div>
        <div class="log-meta">${a(this, s, V).call(this, t.eventKey)} · <span class="to">${t.recipient}</span></div>
        ${t.state === "Failed" && t.error ? l`<div class="error-text">${t.error}</div>` : d}
      </div>
      <div class="log-side">
        <span class=${e === null ? "chip plain" : "chip"} style=${e === null ? d : `--h: ${e}`} title=${t.error ?? d}>
          ${this.localize.term(wt(t.state))}
        </span>
        <span class="time">${new Date(t.createdUtc).toLocaleString()}</span>
        ${bt(t) ? l`<uui-button
              class="retry"
              look="secondary"
              compact
              label=${this.localize.term("esattoDevOps_notificationRetry")}
              ?disabled=${this._retrying.has(t.id)}
              @click=${() => a(this, s, Z).call(this, t)}></uui-button>` : d}
      </div>
    </div>`;
};
nt = function(t) {
  const e = this.localize.term("esattoDevOps_notificationMailsHeadline");
  return l`<section class="panel" style="--accent: ${b(2)}">
      ${P(e, t.mails.length)}
      ${t.mails.length === 0 ? l`<p id="no-mails" class="muted">${this.localize.term("esattoDevOps_notificationNoMails")}</p>` : l`<div class="log" role="list" aria-label=${e}>${N(t.mails, (i) => i.id, (i) => a(this, s, at).call(this, i))}</div>`}
    </section>`;
};
r.styles = [
  ft,
  ot`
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
p([
  u()
], r.prototype, "_overview", 2);
p([
  u()
], r.prototype, "_loadFailed", 2);
p([
  u()
], r.prototype, "_drafts", 2);
p([
  u()
], r.prototype, "_typed", 2);
p([
  u()
], r.prototype, "_rowErrors", 2);
p([
  u()
], r.prototype, "_saving", 2);
p([
  u()
], r.prototype, "_testAddress", 2);
p([
  u()
], r.prototype, "_testSending", 2);
p([
  u()
], r.prototype, "_testResult", 2);
p([
  u()
], r.prototype, "_retrying", 2);
r = p([
  lt("esatto-devops-notifications-view")
], r);
const It = r;
export {
  r as EsattoDevOpsNotificationsViewElement,
  It as default
};
//# sourceMappingURL=devops-notifications-view.js.map
