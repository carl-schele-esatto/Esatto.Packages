import { UMB_NOTIFICATION_CONTEXT as $ } from "@umbraco-cms/backoffice/notification";
import { umbHttpClient as a } from "@umbraco-cms/backoffice/http-client";
class o extends Error {
  constructor(e, s, u) {
    super(u ?? `The request failed (${e || "no answer"}${s ? `, ${s}` : ""}).`), this.name = "DevOpsApiError", this.status = e, this.code = s;
  }
}
const i = "/umbraco/management/api/v1/esatto/devops", m = () => [{ scheme: "bearer", type: "http" }], T = { "Content-Type": "application/json" }, d = (t) => typeof t == "object" && t !== null && !Array.isArray(t);
function l(t, e) {
  if (t instanceof o) return t;
  const s = d(t) && d(t.problemDetails) ? t.problemDetails : t;
  return d(s) ? new o(
    e ?? (typeof s.status == "number" ? s.status : 0),
    typeof s.error == "string" ? s.error : null,
    typeof s.message == "string" ? s.message : void 0
  ) : new o(e ?? 0, null);
}
async function p(t) {
  let e;
  try {
    e = await t();
  } catch (s) {
    throw l(s);
  }
  if (e.error !== void 0) throw l(e.error, e.response?.status);
  return e.data;
}
const c = (t) => p(() => a.get({ url: `${i}/${t}`, security: m(), throwOnError: !1 })), n = (t, e) => p(() => a.post({ url: `${i}/${t}`, body: e, headers: T, security: m(), throwOnError: !1 })), r = (t, e) => p(() => a.put({ url: `${i}/${t}`, body: e, headers: T, security: m(), throwOnError: !1 })), f = (t) => p(() => a.delete({ url: `${i}/${t}`, security: m(), throwOnError: !1 })), y = (t) => f(t), g = () => c("board"), k = (t) => r("board/columns", { columns: t }), b = (t) => n("tickets", { title: t }), w = (t) => c(`tickets/${t}`), C = (t, e) => r(`tickets/${t}`, e), E = (t, e, s) => n(`tickets/${t}/move`, { columnId: e, index: s }), O = (t) => y(`tickets/${t}`), A = (t, e) => n(`tickets/${t}/comments`, { text: e }), j = (t, e) => r(`comments/${t}`, { text: e }), D = (t) => y(`comments/${t}`), x = () => c("users"), B = () => c("tictac"), I = (t) => r("tictac/options", t), N = (t) => r("tictac/code", { code: t }), _ = () => f("tictac/code"), q = () => n("tictac/test", void 0), H = () => c("tictac/projects"), U = (t) => n(`tictac/activities/${t}/retry`, void 0);
async function z(t, e, s) {
  (await t.getContext($))?.peek(e, { data: { headline: t.localize.term("esattoDevOps_errorHeadline"), message: s } });
}
function F(t, e) {
  return e instanceof o && e.code ? `${t} ${e.message}` : t;
}
const G = (t) => t instanceof o && t.status === 404;
export {
  A as a,
  D as b,
  b as c,
  F as d,
  j as e,
  w as f,
  g,
  x as h,
  G as i,
  O as j,
  B as k,
  H as l,
  E as m,
  z as n,
  I as o,
  N as p,
  U as q,
  _ as r,
  k as s,
  q as t,
  C as u
};
//# sourceMappingURL=notify.js.map
