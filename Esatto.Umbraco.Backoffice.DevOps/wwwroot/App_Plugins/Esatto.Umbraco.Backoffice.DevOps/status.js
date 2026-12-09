function C(t, s) {
  for (const n of t.columns) {
    const e = n.cards.findIndex((r) => r.id === s);
    if (e !== -1) return { columnId: n.id, index: e };
  }
}
const m = (t, s) => Number.isNaN(t) ? 0 : Math.min(Math.max(Math.trunc(t), 0), s);
function p(t, s, n, e) {
  const r = t.columns.find((a) => a.cards.some((c) => c.id === s)), o = t.columns.find((a) => a.id === n);
  if (!r || !o) return t;
  const i = r.cards.find((a) => a.id === s), u = (a) => a.filter((c) => c.id !== s);
  return {
    columns: t.columns.map((a) => {
      let c = a.cards;
      if (a.id === r.id && (c = u(c)), a.id === o.id) {
        const f = m(e, c.length);
        c = [...c.slice(0, f), i, ...c.slice(f)];
      }
      return c === a.cards ? a : { ...a, cards: c };
    })
  };
}
function L(t, s) {
  return s.columns.every(({ columnId: n, ticketIds: e }) => {
    const r = t.columns.find((o) => o.id === n);
    return !!r && r.cards.length === e.length && r.cards.every((o, i) => o.id === e[i]);
  });
}
function T(t, s) {
  const n = s.trim();
  if (n === "") return t;
  const e = /^#(\d+)$/.exec(n), r = e ? (o) => o.id === Number(e[1]) : /* @__PURE__ */ ((o) => (i) => i.title.toLowerCase().includes(o) || i.tags.some((u) => u.toLowerCase().includes(o)))(
    n.toLowerCase()
  );
  return { columns: t.columns.map((o) => ({ ...o, cards: o.cards.filter(r) })) };
}
function A(t) {
  const s = /* @__PURE__ */ new Set(), n = [];
  for (const e of t) {
    const r = e.trim().slice(0, 30).trim();
    if (!(r === "" || s.has(r.toLowerCase())) && (s.add(r.toLowerCase()), n.push(r), n.length === 20))
      break;
  }
  return n;
}
function S(t) {
  const s = /* @__PURE__ */ new Map();
  for (const n of t.columns)
    for (const e of n.cards)
      for (const r of e.tags) {
        const o = r.toLowerCase(), i = s.get(o);
        i ? i.count++ : s.set(o, { name: r, count: 1 });
      }
  return [...s.values()].sort((n, e) => e.count - n.count || n.name.localeCompare(e.name)).map((n) => n.name);
}
function M(t, s, n, e = 8) {
  const r = new Set(s.map((c) => c.trim().toLowerCase())), o = n.trim().toLowerCase(), i = t.filter((c) => !r.has(c.toLowerCase()));
  if (o === "") return i.slice(0, e);
  const u = i.filter((c) => c.toLowerCase().startsWith(o)), a = i.filter((c) => !c.toLowerCase().startsWith(o) && c.toLowerCase().includes(o));
  return [...u, ...a].slice(0, e);
}
const l = ["#4f7cff", "#f59e0b", "#8b5cf6", "#10b981", "#ec4899", "#06b6d4", "#f97316"];
function v(t) {
  return l[(t % l.length + l.length) % l.length];
}
function O(t) {
  let s = 2166136261;
  for (const n of t.trim().toLowerCase())
    for (let e = 0; e < n.length; e++)
      s ^= n.charCodeAt(e), s = Math.imul(s, 16777619);
  return (s >>> 0) % 360;
}
function x(t) {
  const s = t.trim().split(/\s+/).filter(Boolean);
  if (s.length === 0) return "?";
  const n = Array.from(s[0])[0], e = s.length > 1 ? Array.from(s[s.length - 1])[0] : "";
  return (n + e).toLocaleUpperCase();
}
const h = ["Open", "OnHold", "Blocked", "Resolved"], g = "Open", w = (t) => h.includes(t), y = (t) => `esattoDevOps_status${t}`, _ = (t) => t !== g, d = { Open: 215, OnHold: 38, Blocked: 2, Resolved: 150 }, N = (t) => w(t) ? d[t] : d.Open;
export {
  h as S,
  N as a,
  y as b,
  v as c,
  p as d,
  w as e,
  T as f,
  M as g,
  O as h,
  x as i,
  S as k,
  C as l,
  L as m,
  A as n,
  _ as s
};
//# sourceMappingURL=status.js.map
