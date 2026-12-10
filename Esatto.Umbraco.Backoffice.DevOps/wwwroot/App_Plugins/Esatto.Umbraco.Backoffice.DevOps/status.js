function y(t, s) {
  for (const o of t.columns) {
    const n = o.cards.findIndex((r) => r.id === s);
    if (n !== -1) return { columnId: o.id, index: n };
  }
}
const m = (t, s) => Number.isNaN(t) ? 0 : Math.min(Math.max(Math.trunc(t), 0), s);
function L(t, s, o, n) {
  const r = t.columns.find((a) => a.cards.some((c) => c.id === s)), e = t.columns.find((a) => a.id === o);
  if (!r || !e) return t;
  const i = r.cards.find((a) => a.id === s), u = (a) => a.filter((c) => c.id !== s);
  return {
    columns: t.columns.map((a) => {
      let c = a.cards;
      if (a.id === r.id && (c = u(c)), a.id === e.id) {
        const f = m(n, c.length);
        c = [...c.slice(0, f), i, ...c.slice(f)];
      }
      return c === a.cards ? a : { ...a, cards: c };
    })
  };
}
function A(t, s) {
  return s.columns.every(({ columnId: o, ticketIds: n }) => {
    const r = t.columns.find((e) => e.id === o);
    return !!r && r.cards.length === n.length && r.cards.every((e, i) => e.id === n[i]);
  });
}
function v(t, s) {
  const o = s.trim();
  if (o === "") return t;
  const n = /^#(\d+)$/.exec(o), r = n ? (e) => e.id === Number(n[1]) : /* @__PURE__ */ ((e) => (i) => i.title.toLowerCase().includes(e) || i.tags.some((u) => u.toLowerCase().includes(e)))(
    o.toLowerCase()
  );
  return { columns: t.columns.map((e) => ({ ...e, cards: e.cards.filter(r) })) };
}
function E(t) {
  const s = /* @__PURE__ */ new Set(), o = [];
  for (const n of t) {
    const r = n.trim().slice(0, 30).trim();
    if (!(r === "" || s.has(r.toLowerCase())) && (s.add(r.toLowerCase()), o.push(r), o.length === 20))
      break;
  }
  return o;
}
function M(t) {
  const s = /* @__PURE__ */ new Map();
  for (const o of t.columns)
    for (const n of o.cards)
      for (const r of n.tags) {
        const e = r.toLowerCase(), i = s.get(e);
        i ? i.count++ : s.set(e, { name: r, count: 1 });
      }
  return [...s.values()].sort((o, n) => n.count - o.count || o.name.localeCompare(n.name)).map((o) => o.name);
}
function N(t, s, o, n = 8) {
  const r = new Set(s.map((c) => c.trim().toLowerCase())), e = o.trim().toLowerCase(), i = t.filter((c) => !r.has(c.toLowerCase()));
  if (e === "") return i.slice(0, n);
  const u = i.filter((c) => c.toLowerCase().startsWith(e)), a = i.filter((c) => !c.toLowerCase().startsWith(e) && c.toLowerCase().includes(e));
  return [...u, ...a].slice(0, n);
}
function _(t, s, o) {
  const n = [...t];
  return n.splice(o < 0 ? n.length : Math.min(o, n.length), 0, s), n;
}
function R(t, s, o) {
  const n = [...t], [r] = n.splice(s, 1), e = o < 0 ? n.length : s < o ? o - 1 : o;
  return n.splice(Math.min(e, n.length), 0, r), n;
}
function H(t, s) {
  return JSON.stringify(t) === JSON.stringify(s);
}
const l = ["#4f7cff", "#f59e0b", "#8b5cf6", "#10b981", "#ec4899", "#06b6d4", "#f97316"];
function P(t) {
  return l[(t % l.length + l.length) % l.length];
}
function F(t) {
  let s = 2166136261;
  for (const o of t.trim().toLowerCase())
    for (let n = 0; n < o.length; n++)
      s ^= o.charCodeAt(n), s = Math.imul(s, 16777619);
  return (s >>> 0) % 360;
}
function G(t) {
  const s = t.trim().split(/\s+/).filter(Boolean);
  if (s.length === 0) return "?";
  const o = Array.from(s[0])[0], n = s.length > 1 ? Array.from(s[s.length - 1])[0] : "";
  return (o + n).toLocaleUpperCase();
}
const h = [1, 2, 3, 5, 8, 13], g = 0, U = (t) => h.includes(t), b = (t) => t !== g, p = [1, 2, 3, 4, 5], C = 0, x = (t) => p.includes(t), k = (t) => `esattoDevOps_priorityLevel${t}`, B = (t) => t !== C, O = { 1: 2, 2: 28 }, X = (t) => O[t] ?? null, T = ["Open", "OnHold", "Blocked", "Resolved"], w = "Open", S = (t) => T.includes(t), $ = (t) => `esattoDevOps_status${t}`, D = (t) => t !== w, d = { Open: 215, OnHold: 38, Blocked: 2, Resolved: 150 }, W = (t) => S(t) ? d[t] : d.Open;
export {
  h as E,
  g as N,
  p as P,
  T as S,
  k as a,
  D as b,
  W as c,
  $ as d,
  b as e,
  _ as f,
  P as g,
  F as h,
  G as i,
  L as j,
  A as k,
  y as l,
  R as m,
  H as n,
  v as o,
  X as p,
  E as q,
  M as r,
  B as s,
  S as t,
  U as u,
  C as v,
  x as w,
  N as x
};
//# sourceMappingURL=status.js.map
