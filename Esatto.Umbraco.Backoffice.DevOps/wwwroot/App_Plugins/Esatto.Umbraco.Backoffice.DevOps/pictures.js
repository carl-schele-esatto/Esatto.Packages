const _ = ["image/png", "image/jpeg", "image/gif", "image/webp"], u = 28e5, h = 5, A = 1600, M = (t) => _.includes(t.toLowerCase()), P = (t) => (t.match(/<img\b/gi) ?? []).length, l = (t) => t.length <= 28e5;
const I = (t) => t > 5e7, R = (t, e) => `data:${e};base64,`.length + 4 * Math.ceil(t / 3), T = new RegExp(`^data:image/(${_.map((t) => t.replace("image/", "")).join("|")});base64,[A-Za-z0-9+/]+={0,2}$`, "i"), S = (t) => t !== null && t.length <= 28e5 && T.test(t);
function E(t, e, o) {
  const a = Math.min(1, o / Math.max(t, e));
  return { width: Math.max(1, Math.round(t * a)), height: Math.max(1, Math.round(e * a)) };
}
function d(t) {
  const e = (t.split(/[\\/]/).pop() ?? "").replace(/\.[A-Za-z0-9]+$/, "").trim();
  return e === "" ? "image" : Array.from(e).slice(0, 100).join("");
}
const p = [1, 0.75, 0.5, 0.35, 0.25], m = [0.9, 0.75, 0.6];
function U(t, e, o) {
  const a = E(t, e, 1600), i = /* @__PURE__ */ new Set(), c = [], r = (s) => {
    const n = JSON.stringify(s);
    i.has(n) || (i.add(n), c.push(s));
  };
  for (const s of p) {
    const n = E(Math.round(a.width * s), Math.round(a.height * s), 1600);
    o.toLowerCase() === "image/png" && r({ ...n, type: "image/png" });
    for (const g of m) r({ ...n, type: "image/jpeg", quality: g });
  }
  return c;
}
const f = (t) => `esattoDevOps_picture${t}`, C = "esatto-picture-problem";
export {
  h as M,
  C as P,
  M as a,
  I as b,
  P as c,
  d,
  R as e,
  u as f,
  A as g,
  l as h,
  S as i,
  U as j,
  f as p
};
//# sourceMappingURL=pictures.js.map
