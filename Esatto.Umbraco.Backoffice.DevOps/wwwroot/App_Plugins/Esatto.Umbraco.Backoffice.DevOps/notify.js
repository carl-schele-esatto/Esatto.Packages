import { UMB_NOTIFICATION_CONTEXT as a } from "@umbraco-cms/backoffice/notification";
import { L as i } from "./api.js";
async function f(t, n, o) {
  (await t.getContext(a))?.peek(n, { data: { headline: t.localize.term("esattoDevOps_errorHeadline"), message: o } });
}
function r(t, n) {
  return n instanceof i && n.code ? `${t} ${n.message}` : t;
}
const p = (t) => t instanceof i && t.status === 404;
export {
  r as d,
  p as i,
  f as n
};
//# sourceMappingURL=notify.js.map
