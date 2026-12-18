import { umbHttpClient as i } from "@umbraco-cms/backoffice/http-client";
class u extends Error {
  constructor(s, e, a) {
    super(a ?? `The request failed (${s || "no answer"}${e ? `, ${e}` : ""}).`), this.name = "DevOpsApiError", this.status = s, this.code = e;
  }
}
const r = "/umbraco/management/api/v1/esatto/devops", g = () => [{ scheme: "bearer", type: "http" }], v = { "Content-Type": "application/json" }, d = (t) => typeof t == "object" && t !== null && !Array.isArray(t);
function p(t, s) {
  if (t instanceof u) return t;
  const e = d(t) && d(t.problemDetails) ? t.problemDetails : t;
  return d(e) ? new u(
    s ?? (typeof e.status == "number" ? e.status : 0),
    typeof e.error == "string" ? e.error : null,
    typeof e.message == "string" ? e.message : void 0
  ) : new u(s ?? 0, null);
}
async function l(t) {
  let s;
  try {
    s = await t();
  } catch (e) {
    throw p(e);
  }
  if (s.error !== void 0) throw p(s.error, s.response?.status);
  return s.data;
}
const o = (t) => l(() => i.get({ url: `${r}/${t}`, security: g(), throwOnError: !1 })), n = (t, s) => l(() => i.post({ url: `${r}/${t}`, body: s, headers: v, security: g(), throwOnError: !1 })), c = (t, s) => l(() => i.put({ url: `${r}/${t}`, body: s, headers: v, security: g(), throwOnError: !1 })), m = (t) => l(() => i.delete({ url: `${r}/${t}`, security: g(), throwOnError: !1 })), $ = (t) => m(t), h = () => o("board"), w = (t) => c("board/columns", { columns: t }), k = (t) => n("tickets", { title: t }), A = (t) => o(`tickets/${t}`), C = (t, s) => c(`tickets/${t}`, s), b = (t, s, e) => n(`tickets/${t}/move`, { columnId: s, index: e }), E = (t) => $(`tickets/${t}`), O = (t, s) => n(`tickets/${t}/comments`, { text: s }), S = (t, s) => c(`comments/${t}`, { text: s }), j = (t) => $(`comments/${t}`), M = () => o("users"), R = () => o("tictac"), D = (t) => c("tictac/options", t), B = (t) => c("tictac/code", { code: t }), N = () => m("tictac/code"), x = () => n("tictac/test", void 0), L = () => o("tictac/projects"), P = (t) => n(`tictac/activities/${t}/retry`, void 0), U = () => o("notifications"), q = (t, s, e) => c(`notifications/events/${encodeURIComponent(t)}`, { enabled: s, recipients: e }), F = (t) => n("notifications/test", { address: t }), H = (t) => n(`notifications/mails/${t}/retry`, void 0), I = () => o("notifications/mail-settings"), _ = (t) => c("notifications/mail-settings", t), z = () => m("notifications/mail-settings"), G = () => o("agent/me"), J = async (t) => await o(`agent/run/${t}`) || null, f = 500;
async function K(t) {
  const s = [];
  for (let a = 0; a < t.length; a += f) s.push(t.slice(a, a + f));
  return (await Promise.all(s.map((a) => o(`agent/runs?${a.map((T) => `ticketIds=${T}`).join("&")}`)))).flat();
}
const Q = (t) => n(`agent/run/${t}/hand`, void 0), V = (t) => n(`agent/run/${t}/approve`, void 0), W = (t, s) => n(`agent/run/${t}/needs-changes`, { comment: s }), X = (t) => n(`agent/run/${t}/allow-test`, void 0), Y = (t) => n(`agent/run/${t}/take-off`, void 0), Z = () => o("agent/status"), tt = () => n("agent/test/rebuild", void 0), st = () => o("agent/settings"), et = (t) => c("agent/settings", t);
export {
  X as A,
  V as B,
  Q as C,
  W as D,
  R as E,
  L as F,
  D as G,
  B as H,
  N as I,
  x as J,
  P as K,
  u as L,
  Z as a,
  w as b,
  k as c,
  h as d,
  K as e,
  G as f,
  st as g,
  I as h,
  _ as i,
  z as j,
  U as k,
  F as l,
  b as m,
  q as n,
  H as o,
  O as p,
  S as q,
  tt as r,
  et as s,
  j as t,
  A as u,
  M as v,
  J as w,
  C as x,
  E as y,
  Y as z
};
//# sourceMappingURL=api.js.map
