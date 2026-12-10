import { UMB_NOTIFICATION_CONTEXT as $ } from "@umbraco-cms/backoffice/notification";
import { umbHttpClient as a } from "@umbraco-cms/backoffice/http-client";
class i extends Error {
  constructor(s, e, l) {
    super(l ?? `The request failed (${s || "no answer"}${e ? `, ${e}` : ""}).`), this.name = "DevOpsApiError", this.status = s, this.code = e;
  }
}
const r = "/umbraco/management/api/v1/esatto/devops", m = () => [{ scheme: "bearer", type: "http" }], f = { "Content-Type": "application/json" }, p = (t) => typeof t == "object" && t !== null && !Array.isArray(t);
function u(t, s) {
  if (t instanceof i) return t;
  const e = p(t) && p(t.problemDetails) ? t.problemDetails : t;
  return p(e) ? new i(
    s ?? (typeof e.status == "number" ? e.status : 0),
    typeof e.error == "string" ? e.error : null,
    typeof e.message == "string" ? e.message : void 0
  ) : new i(s ?? 0, null);
}
async function d(t) {
  let s;
  try {
    s = await t();
  } catch (e) {
    throw u(e);
  }
  if (s.error !== void 0) throw u(s.error, s.response?.status);
  return s.data;
}
const c = (t) => d(() => a.get({ url: `${r}/${t}`, security: m(), throwOnError: !1 })), o = (t, s) => d(() => a.post({ url: `${r}/${t}`, body: s, headers: f, security: m(), throwOnError: !1 })), n = (t, s) => d(() => a.put({ url: `${r}/${t}`, body: s, headers: f, security: m(), throwOnError: !1 })), T = (t) => d(() => a.delete({ url: `${r}/${t}`, security: m(), throwOnError: !1 })), y = (t) => T(t), g = () => c("board"), k = (t) => n("board/columns", { columns: t }), w = (t) => o("tickets", { title: t }), b = (t) => c(`tickets/${t}`), C = (t, s) => n(`tickets/${t}`, s), E = (t, s, e) => o(`tickets/${t}/move`, { columnId: s, index: e }), O = (t) => y(`tickets/${t}`), A = (t, s) => o(`tickets/${t}/comments`, { text: s }), j = (t, s) => n(`comments/${t}`, { text: s }), N = (t) => y(`comments/${t}`), D = () => c("users"), x = () => c("tictac"), I = (t) => n("tictac/options", t), B = (t) => n("tictac/code", { code: t }), M = () => T("tictac/code"), U = () => o("tictac/test", void 0), _ = () => c("tictac/projects"), q = (t) => o(`tictac/activities/${t}/retry`, void 0), H = () => c("notifications"), R = (t, s, e) => n(`notifications/events/${encodeURIComponent(t)}`, { enabled: s, recipients: e }), z = (t) => o("notifications/test", { address: t }), F = (t) => o(`notifications/mails/${t}/retry`, void 0);
async function G(t, s, e) {
  (await t.getContext($))?.peek(s, { data: { headline: t.localize.term("esattoDevOps_errorHeadline"), message: e } });
}
function P(t, s) {
  return s instanceof i && s.code ? `${t} ${s.message}` : t;
}
const S = (t) => t instanceof i && t.status === 404;
export {
  H as a,
  z as b,
  w as c,
  P as d,
  R as e,
  A as f,
  g,
  j as h,
  S as i,
  N as j,
  b as k,
  D as l,
  E as m,
  G as n,
  O as o,
  x as p,
  _ as q,
  F as r,
  k as s,
  I as t,
  C as u,
  B as v,
  M as w,
  U as x,
  q as y
};
//# sourceMappingURL=notify.js.map
