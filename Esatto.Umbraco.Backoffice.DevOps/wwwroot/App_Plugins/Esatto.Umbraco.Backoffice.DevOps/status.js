function C(s, o) {
  for (const t of s.columns) {
    const n = t.cards.findIndex((c) => c.id === o);
    if (n !== -1) return { columnId: t.id, index: n };
  }
}
const d = (s, o) => Number.isNaN(s) ? 0 : Math.min(Math.max(Math.trunc(s), 0), o);
function y(s, o, t, n) {
  const c = s.columns.find((a) => a.cards.some((r) => r.id === o)), e = s.columns.find((a) => a.id === t);
  if (!c || !e) return s;
  const i = c.cards.find((a) => a.id === o), u = (a) => a.filter((r) => r.id !== o);
  return {
    columns: s.columns.map((a) => {
      let r = a.cards;
      if (a.id === c.id && (r = u(r)), a.id === e.id) {
        const l = d(n, r.length);
        r = [...r.slice(0, l), i, ...r.slice(l)];
      }
      return r === a.cards ? a : { ...a, cards: r };
    })
  };
}
function L(s, o) {
  return o.columns.every(({ columnId: t, ticketIds: n }) => {
    const c = s.columns.find((e) => e.id === t);
    return !!c && c.cards.length === n.length && c.cards.every((e, i) => e.id === n[i]);
  });
}
function v(s, o) {
  const t = o.trim();
  if (t === "") return s;
  const n = /^#(\d+)$/.exec(t), c = n ? (e) => e.id === Number(n[1]) : /* @__PURE__ */ ((e) => (i) => i.title.toLowerCase().includes(e) || i.tags.some((u) => u.toLowerCase().includes(e)))(
    t.toLowerCase()
  );
  return { columns: s.columns.map((e) => ({ ...e, cards: e.cards.filter(c) })) };
}
function E(s) {
  const o = /* @__PURE__ */ new Set(), t = [];
  for (const n of s) {
    const c = n.trim().slice(0, 30).trim();
    if (!(c === "" || o.has(c.toLowerCase())) && (o.add(c.toLowerCase()), t.push(c), t.length === 20))
      break;
  }
  return t;
}
function A(s) {
  const o = /* @__PURE__ */ new Map();
  for (const t of s.columns)
    for (const n of t.cards)
      for (const c of n.tags) {
        const e = c.toLowerCase(), i = o.get(e);
        i ? i.count++ : o.set(e, { name: c, count: 1 });
      }
  return [...o.values()].sort((t, n) => n.count - t.count || t.name.localeCompare(n.name)).map((t) => t.name);
}
function M(s, o, t, n = 8) {
  const c = new Set(o.map((r) => r.trim().toLowerCase())), e = t.trim().toLowerCase(), i = s.filter((r) => !c.has(r.toLowerCase()));
  if (e === "") return i.slice(0, n);
  const u = i.filter((r) => r.toLowerCase().startsWith(e)), a = i.filter((r) => !r.toLowerCase().startsWith(e) && r.toLowerCase().includes(e));
  return [...u, ...a].slice(0, n);
}
function N(s, o, t) {
  const n = [...s];
  return n.splice(t < 0 ? n.length : Math.min(t, n.length), 0, o), n;
}
function _(s, o, t) {
  const n = [...s], [c] = n.splice(o, 1), e = t < 0 ? n.length : o < t ? t - 1 : t;
  return n.splice(Math.min(e, n.length), 0, c), n;
}
function R(s, o) {
  return JSON.stringify(s) === JSON.stringify(o);
}
const m = [1, 2, 3, 5, 8, 13], g = 0, H = (s) => m.includes(s), P = (s) => s !== g, h = [1, 2, 3, 4, 5], p = 0, G = (s) => h.includes(s), F = (s) => `esattoDevOps_priorityLevel${s}`, U = (s) => s !== p, T = { 1: 2, 2: 28 }, k = (s) => T[s] ?? null, O = ["Open", "OnHold", "Blocked", "Resolved"], w = "Open", S = (s) => O.includes(s), x = (s) => `esattoDevOps_status${s}`, X = (s) => s !== w, f = { Open: 215, OnHold: 38, Blocked: 2, Resolved: 150 }, $ = (s) => S(s) ? f[s] : f.Open;
export {
  m as E,
  g as N,
  h as P,
  O as S,
  F as a,
  X as b,
  $ as c,
  x as d,
  P as e,
  y as f,
  L as g,
  R as h,
  N as i,
  v as j,
  A as k,
  C as l,
  _ as m,
  E as n,
  S as o,
  k as p,
  H as q,
  p as r,
  U as s,
  G as t,
  M as u
};
//# sourceMappingURL=status.js.map
