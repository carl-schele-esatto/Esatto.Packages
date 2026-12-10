import { css as j, state as v, customElement as J, html as n, nothing as p, repeat as F } from "@umbraco-cms/backoffice/external/lit";
import { UmbLitElement as Q } from "@umbraco-cms/backoffice/lit-element";
import { a as Y, n as S, b as Z, d as C, e as tt, r as et } from "./notify.js";
import { A as it } from "./auto-refresh.js";
const st = [
  "TicketCreated",
  "TicketMoved",
  "StatusChanged",
  "AssigneeChanged",
  "PriorityChanged",
  "CommentAdded",
  "TicketDeleted"
], at = ["Pending", "Sending", "Sent", "Failed"], ot = 10, rt = (t) => `esattoDevOps_notificationEvent${t}`, nt = (t) => `esattoDevOps_notificationEvent${t}Hint`, L = (t) => st.includes(t), lt = (t) => `esattoDevOps_notificationState_${at.includes(t) ? t : "unknown"}`, ct = (t) => {
  switch (t) {
    case "Sent":
      return "positive";
    case "Failed":
      return "danger";
    case "Sending":
      return "warning";
    default:
      return "default";
  }
}, ut = (t) => t.state === "Failed";
function M(t) {
  const e = /* @__PURE__ */ new Set(), i = [];
  for (const r of t.split(/[\r\n,;]+/)) {
    const o = r.trim();
    if (o === "") continue;
    const c = o.toLowerCase();
    e.has(c) || (e.add(c), i.push(o));
  }
  return i;
}
const N = (t) => t.join(`
`);
function $(t, e) {
  if (t.enabled !== e.enabled) return !0;
  const i = M(e.text);
  return i.length !== t.recipients.length ? !0 : i.some((r, o) => r.toLowerCase() !== t.recipients[o].toLowerCase());
}
const dt = (t, e) => !$(t, { enabled: e.enabled, text: N(e.recipients) });
function ht(t, e, i) {
  const r = {};
  for (const [o, c] of Object.entries(i)) {
    const u = e.find((z) => z.key === o);
    if (!u) continue;
    const k = t.find((z) => z.key === o);
    (k === void 0 || $(k, c) || dt(k, u)) && (r[o] = c);
  }
  return r;
}
var pt = Object.defineProperty, vt = Object.getOwnPropertyDescriptor, I = (t) => {
  throw TypeError(t);
}, d = (t, e, i, r) => {
  for (var o = r > 1 ? void 0 : r ? vt(e, i) : e, c = t.length - 1, u; c >= 0; c--)
    (u = t[c]) && (o = (r ? u(e, i, o) : u(o)) || o);
  return r && o && pt(e, i, o), o;
}, T = (t, e, i) => e.has(t) || I("Cannot " + i), h = (t, e, i) => (T(t, e, "read from private field"), i ? i.call(t) : e.get(t)), m = (t, e, i) => e.has(t) ? I("Cannot add the same private member more than once") : e instanceof WeakSet ? e.add(t) : e.set(t, i), ft = (t, e, i, r) => (T(t, e, "write to private field"), e.set(t, i), i), a = (t, e, i) => (T(t, e, "access private method"), i), P = (t, e, i, r) => ({
  set _(o) {
    ft(t, e, o);
  },
  get _() {
    return h(t, e, r);
  }
}), _, g, s, f, x, b, w, W, R, O, y, D, H, E, K, A, V, q, U, B, G, X;
let l = class extends Q {
  constructor() {
    super(...arguments), m(this, s), this._loadFailed = !1, this._drafts = {}, this._rowErrors = {}, this._saving = /* @__PURE__ */ new Set(), this._testAddress = "", this._testSending = !1, this._retrying = /* @__PURE__ */ new Set(), m(this, _, 0), m(this, g, new it(
      () => a(this, s, f).call(this, !0),
      () => document.visibilityState === "visible"
    )), m(this, b, () => {
      document.visibilityState === "visible" && a(this, s, f).call(this, !0);
    }), m(this, w, () => {
      a(this, s, f).call(this, !0);
    });
  }
  connectedCallback() {
    super.connectedCallback(), document.addEventListener("visibilitychange", h(this, b)), window.addEventListener("focus", h(this, w)), h(this, g).start(), a(this, s, f).call(this);
  }
  disconnectedCallback() {
    super.disconnectedCallback(), document.removeEventListener("visibilitychange", h(this, b)), window.removeEventListener("focus", h(this, w)), h(this, g).stop();
  }
  render() {
    return this._overview ? n`<p class="intro">${this.localize.term("esattoDevOps_notificationsIntro", ot)}</p>
      ${a(this, s, V).call(this, this._overview)}${a(this, s, U).call(this, this._overview)}${a(this, s, B).call(this)}${a(this, s, X).call(this, this._overview)}` : this._loadFailed ? n`<div class="state">
            <p>${this.localize.term("esattoDevOps_notificationsLoadFailed")}</p>
            <uui-button look="primary" label=${this.localize.term("esattoDevOps_tryAgain")} @click=${() => a(this, s, W).call(this)}></uui-button>
          </div>` : n`<div class="state"><uui-loader aria-label=${this.localize.term("esattoDevOps_notificationsLoading")}></uui-loader></div>`;
  }
};
_ = /* @__PURE__ */ new WeakMap();
g = /* @__PURE__ */ new WeakMap();
s = /* @__PURE__ */ new WeakSet();
f = async function(t = !1) {
  const e = ++P(this, _)._;
  try {
    const i = await Y();
    if (e !== h(this, _)) return;
    a(this, s, x).call(this, i), this._loadFailed = !1;
  } catch {
    if (e !== h(this, _)) return;
    this._overview ? t || S(this, "danger", this.localize.term("esattoDevOps_notificationsLoadFailed")) : this._loadFailed = !0;
  }
};
x = function(t) {
  P(this, _)._++, this._overview && (this._drafts = ht(this._overview.events, t.events, this._drafts)), this._overview = t;
};
b = /* @__PURE__ */ new WeakMap();
w = /* @__PURE__ */ new WeakMap();
W = function() {
  this._loadFailed = !1, a(this, s, f).call(this);
};
R = function(t) {
  return this._drafts[t.key] ?? { enabled: t.enabled, text: N(t.recipients) };
};
O = function(t, e) {
  this._drafts = { ...this._drafts, [t.key]: { ...a(this, s, R).call(this, t), ...e } }, a(this, s, y).call(this, t.key, void 0);
};
y = function(t, e) {
  if (e === void 0 && !(t in this._rowErrors)) return;
  const i = { ...this._rowErrors };
  e === void 0 ? delete i[t] : i[t] = e, this._rowErrors = i;
};
D = function(t, e) {
  const i = new Set(this._saving);
  e ? i.add(t) : i.delete(t), this._saving = i;
};
H = async function(t) {
  const e = this._drafts[t.key];
  if (!(!e || this._saving.has(t.key) || !$(t, e))) {
    a(this, s, D).call(this, t.key, !0), a(this, s, y).call(this, t.key, void 0);
    try {
      a(this, s, x).call(this, await tt(t.key, e.enabled, M(e.text)));
      const i = this._drafts[t.key];
      if (i && i.enabled === e.enabled && i.text === e.text) {
        const r = { ...this._drafts };
        delete r[t.key], this._drafts = r;
      }
      S(this, "positive", this.localize.term("esattoDevOps_notificationSaved"));
    } catch (i) {
      a(this, s, y).call(this, t.key, C(this.localize.term("esattoDevOps_notificationSaveFailed"), i));
    } finally {
      a(this, s, D).call(this, t.key, !1);
    }
  }
};
E = async function() {
  const t = this._testAddress.trim();
  if (!(t === "" || this._testSending)) {
    this._testSending = !0, this._testResult = void 0;
    try {
      const e = await Z(t);
      this._testResult = e.sent ? { ok: !0, text: this.localize.term("esattoDevOps_notificationTestSent", t) } : { ok: !1, text: e.error || this.localize.term("esattoDevOps_notificationTestFailed") };
    } catch (e) {
      this._testResult = { ok: !1, text: C(this.localize.term("esattoDevOps_notificationTestFailed"), e) };
    } finally {
      this._testSending = !1;
    }
  }
};
K = async function(t) {
  if (!this._retrying.has(t.id)) {
    this._retrying = new Set(this._retrying).add(t.id);
    try {
      a(this, s, x).call(this, await et(t.id));
    } catch (e) {
      S(this, "danger", C(this.localize.term("esattoDevOps_notificationRetryFailed"), e)), await a(this, s, f).call(this, !0);
    } finally {
      const e = new Set(this._retrying);
      e.delete(t.id), this._retrying = e;
    }
  }
};
A = function(t) {
  return L(t) ? this.localize.term(rt(t)) : t;
};
V = function(t) {
  return t.emailConfigured ? t.fromAddress ? n`<p id="email-from" class="muted">${this.localize.term("esattoDevOps_notificationEmailFrom", t.fromAddress)}</p>` : p : n`<div id="email-not-set" class="warning" role="alert">${this.localize.term("esattoDevOps_notificationEmailNotSet")}</div>`;
};
q = function(t) {
  const e = a(this, s, R).call(this, t), i = $(t, e), r = this._saving.has(t.key), o = a(this, s, A).call(this, t.key), c = this._rowErrors[t.key];
  return n`<div class="event" data-event-key=${t.key}>
      <uui-toggle class="enabled" label=${o} .checked=${e.enabled} @change=${(u) => a(this, s, O).call(this, t, { enabled: u.target.checked })}>
        <span class="event-text">
          <span class="event-name">${o}</span>
          ${L(t.key) ? n`<span class="event-hint">${this.localize.term(nt(t.key))}</span>` : p}
        </span>
      </uui-toggle>
      <uui-textarea
        class="recipients"
        rows="3"
        label=${this.localize.term("esattoDevOps_notificationRecipientsLabel", o)}
        placeholder=${this.localize.term("esattoDevOps_notificationRecipientsPlaceholder")}
        .value=${e.text}
        @input=${(u) => a(this, s, O).call(this, t, { text: u.target.value })}></uui-textarea>
      <uui-button
        class="save"
        look="primary"
        label=${this.localize.term("esattoDevOps_notificationSave")}
        state=${r ? "waiting" : p}
        ?disabled=${!i || r}
        @click=${() => a(this, s, H).call(this, t)}></uui-button>
      ${c ? n`<div class="row-error" role="alert">${c}</div>` : p}
    </div>`;
};
U = function(t) {
  return n`<uui-box headline=${this.localize.term("esattoDevOps_notificationEventsHeadline")}>
      ${F(t.events, (e) => e.key, (e) => a(this, s, q).call(this, e))}
    </uui-box>`;
};
B = function() {
  return n`<uui-box headline=${this.localize.term("esattoDevOps_notificationTestHeadline")}>
      <p class="muted">${this.localize.term("esattoDevOps_notificationTestDescription")}</p>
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
    t.key === "Enter" && a(this, s, E).call(this);
  }}></uui-input>
        <uui-button
          id="send-test"
          look="primary"
          label=${this.localize.term("esattoDevOps_notificationTestSend")}
          state=${this._testSending ? "waiting" : p}
          ?disabled=${this._testSending || this._testAddress.trim() === ""}
          @click=${() => a(this, s, E).call(this)}></uui-button>
        ${this._testResult ? n`<span id="test-result" class=${this._testResult.ok ? "result ok" : "result bad"} role="status">${this._testResult.text}</span>` : p}
      </div>
    </uui-box>`;
};
G = function(t) {
  const e = ct(t.state);
  return n`<uui-table-row data-mail-id=${t.id} data-state=${t.state}>
      <uui-table-cell class="time">${new Date(t.createdUtc).toLocaleString()}</uui-table-cell>
      <uui-table-cell>${a(this, s, A).call(this, t.eventKey)}</uui-table-cell>
      <uui-table-cell class="card-cell"><span class="card-id">#${t.ticketId}</span> ${t.ticketTitle}</uui-table-cell>
      <uui-table-cell class="to">${t.recipient}</uui-table-cell>
      <uui-table-cell>
        <uui-tag color=${e} look=${e === "default" ? "secondary" : "primary"} size="s" title=${t.error ?? p}>
          ${this.localize.term(lt(t.state))}
        </uui-tag>
        ${t.state === "Failed" && t.error ? n`<div class="error-text">${t.error}</div>` : p}
      </uui-table-cell>
      <uui-table-cell class="row-actions">
        ${ut(t) ? n`<uui-button
              class="retry"
              look="secondary"
              compact
              label=${this.localize.term("esattoDevOps_notificationRetry")}
              ?disabled=${this._retrying.has(t.id)}
              @click=${() => a(this, s, K).call(this, t)}></uui-button>` : p}
      </uui-table-cell>
    </uui-table-row>`;
};
X = function(t) {
  return n`<uui-box headline=${this.localize.term("esattoDevOps_notificationMailsHeadline")}>
      ${t.mails.length === 0 ? n`<p id="no-mails" class="muted">${this.localize.term("esattoDevOps_notificationNoMails")}</p>` : n`<div class="table-scroll">
            <uui-table aria-label=${this.localize.term("esattoDevOps_notificationMailsHeadline")}>
              <uui-table-head>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_notificationColumnWhen")}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_notificationColumnEvent")}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_notificationColumnCard")}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_notificationColumnTo")}</uui-table-head-cell>
                <uui-table-head-cell>${this.localize.term("esattoDevOps_notificationColumnState")}</uui-table-head-cell>
                <uui-table-head-cell></uui-table-head-cell>
              </uui-table-head>
              ${F(t.mails, (e) => e.id, (e) => a(this, s, G).call(this, e))}
            </uui-table>
          </div>`}
    </uui-box>`;
};
l.styles = j`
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

    .muted {
      margin: 0;
      color: var(--uui-color-text-alt);
    }

    uui-box .muted {
      margin-bottom: var(--uui-size-space-3);
    }

    .warning {
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border-radius: var(--uui-border-radius);
      border: 1px solid color-mix(in srgb, var(--uui-color-warning) 55%, transparent);
      background: color-mix(in srgb, var(--uui-color-warning) 16%, var(--uui-color-surface));
      color: var(--uui-color-text);
      max-width: 90ch;
    }

    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
    }

    /* one event: the switch with its name and hint, the addresses, Save; a refusal goes under the addresses */
    .event {
      display: grid;
      grid-template-columns: minmax(220px, 1fr) minmax(260px, 1.6fr) auto;
      gap: var(--uui-size-space-2) var(--uui-size-space-4);
      align-items: start;
      padding: var(--uui-size-space-4) 0;
      border-top: 1px solid var(--uui-color-border);
    }

    .event:first-child {
      border-top: none;
      padding-top: 0;
    }

    .event:last-child {
      padding-bottom: 0;
    }

    .event-text {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .event-name {
      font-weight: 600;
    }

    .event-hint {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }

    .recipients {
      width: 100%;
    }

    .row-error {
      grid-column: 2 / -1;
      color: var(--uui-color-danger-standalone);
      font-size: var(--uui-type-small-size);
      overflow-wrap: anywhere;
    }

    @media (max-width: 900px) {
      .event {
        grid-template-columns: minmax(0, 1fr);
        justify-items: start;
      }

      .recipients {
        justify-self: stretch;
      }

      .row-error {
        grid-column: 1;
      }
    }

    #test-address {
      width: 340px;
      max-width: 100%;
    }

    .result {
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border-radius: var(--uui-border-radius);
      border: 1px solid transparent;
      overflow-wrap: anywhere;
      color: var(--uui-color-text);
    }

    .result.ok {
      background: color-mix(in srgb, var(--uui-color-positive) 14%, var(--uui-color-surface));
      border-color: color-mix(in srgb, var(--uui-color-positive) 40%, transparent);
    }

    .result.bad {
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

    .time,
    .to {
      white-space: nowrap;
      overflow-wrap: normal; /* an address is never broken in the middle; a long one scrolls with the table */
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
  v()
], l.prototype, "_overview", 2);
d([
  v()
], l.prototype, "_loadFailed", 2);
d([
  v()
], l.prototype, "_drafts", 2);
d([
  v()
], l.prototype, "_rowErrors", 2);
d([
  v()
], l.prototype, "_saving", 2);
d([
  v()
], l.prototype, "_testAddress", 2);
d([
  v()
], l.prototype, "_testSending", 2);
d([
  v()
], l.prototype, "_testResult", 2);
d([
  v()
], l.prototype, "_retrying", 2);
l = d([
  J("esatto-devops-notifications-view")
], l);
const yt = l;
export {
  l as EsattoDevOpsNotificationsViewElement,
  yt as default
};
//# sourceMappingURL=devops-notifications-view.js.map
