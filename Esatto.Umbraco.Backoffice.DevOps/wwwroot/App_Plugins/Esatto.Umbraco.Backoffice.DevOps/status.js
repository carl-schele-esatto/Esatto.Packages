import { css as f } from "@umbraco-cms/backoffice/external/lit";
const h = ["Queued", "Working", "InReview", "OnTest", "NeedsChanges", "Held", "Deploying", "Live", "Failed"], p = "Needs an Esatto decision.", g = "The deploy failed.", m = "conflicts with ", v = 3984, O = 10, y = (e) => h.includes(e), F = (e) => `esattoDevOps_agentState_${y(e) ? e : "unknown"}`;
function H(e) {
  switch (e) {
    case "OnTest":
      return "attention";
    case "Live":
      return "good";
    case "Failed":
      return "bad";
    case "Working":
    case "InReview":
    case "Deploying":
      return "busy";
    default:
      return "quiet";
  }
}
const T = (e) => e.state === "Held" || e.state === "Queued" && (e.reason ?? "").startsWith(m) || e.state === "Deploying" && e.reason === g, S = (e) => e.state === "Live" || e.state === "Failed" || e.state === "NeedsChanges";
function M(e, s) {
  if (e === null) return s ? ["hand"] : [];
  const t = [];
  return s && (S(e) || T(e)) && t.push("hand"), e.state === "OnTest" && !e.merging && (e.clientOk || t.push("approve"), t.push("needsChanges")), s && (e.state === "InReview" && e.reason === p && t.push("allowTest"), (e.state === "InReview" || e.state === "OnTest") && !e.merging && t.push("takeOff")), t;
}
const P = (e) => e === null ? "esattoDevOps_agentHand" : "esattoDevOps_agentRerun";
function G(e, s) {
  return s ? e : { ...e, prNumber: null, prUrl: null, costUsd: null };
}
const U = (e, s) => s || e !== null;
function W(e) {
  const s = {};
  for (const t of e) (s[t.ticketId] === void 0 || t.runId > s[t.ticketId].runId) && (s[t.ticketId] = t);
  return s;
}
const w = (e) => /^https?:\/\/[^\s]+$/i.test(e);
function $(e) {
  return e.testLinks.filter(w).slice(0, O);
}
function q(e) {
  const s = e.trim();
  return s.length > 0 && s.length <= v;
}
const E = 20, L = 30;
function B(e, s) {
  for (const t of e.columns) {
    const n = t.cards.findIndex((i) => i.id === s);
    if (n !== -1) return { columnId: t.id, index: n };
  }
}
const C = (e, s) => Number.isNaN(e) ? 0 : Math.min(Math.max(Math.trunc(e), 0), s);
function K(e, s, t, n) {
  const i = e.columns.find((r) => r.cards.some((a) => a.id === s)), o = e.columns.find((r) => r.id === t);
  if (!i || !o) return e;
  const c = i.cards.find((r) => r.id === s), l = (r) => r.filter((a) => a.id !== s);
  return {
    columns: e.columns.map((r) => {
      let a = r.cards;
      if (r.id === i.id && (a = l(a)), r.id === o.id) {
        const u = C(n, a.length);
        a = [...a.slice(0, u), c, ...a.slice(u)];
      }
      return a === r.cards ? r : { ...r, cards: a };
    })
  };
}
function X(e, s) {
  return s.columns.every(({ columnId: t, ticketIds: n }) => {
    const i = e.columns.find((o) => o.id === t);
    return !!i && i.cards.length === n.length && i.cards.every((o, c) => o.id === n[c]);
  });
}
function z(e, s) {
  const t = s.trim();
  if (t === "") return e;
  const n = /^#(\d+)$/.exec(t), i = n ? (o) => o.id === Number(n[1]) : /* @__PURE__ */ ((o) => (c) => c.title.toLowerCase().includes(o) || c.tags.some((l) => l.toLowerCase().includes(o)))(
    t.toLowerCase()
  );
  return { columns: e.columns.map((o) => ({ ...o, cards: o.cards.filter(i) })) };
}
function J(e) {
  const s = /* @__PURE__ */ new Set(), t = [];
  for (const n of e) {
    const i = n.trim().slice(0, L).trim();
    if (!(i === "" || s.has(i.toLowerCase())) && (s.add(i.toLowerCase()), t.push(i), t.length === E))
      break;
  }
  return t;
}
function Q(e) {
  const s = /* @__PURE__ */ new Map();
  for (const t of e.columns)
    for (const n of t.cards)
      for (const i of n.tags) {
        const o = i.toLowerCase(), c = s.get(o);
        c ? c.count++ : s.set(o, { name: i, count: 1 });
      }
  return [...s.values()].sort((t, n) => n.count - t.count || t.name.localeCompare(n.name)).map((t) => t.name);
}
function Y(e, s, t, n = 8) {
  const i = new Set(s.map((a) => a.trim().toLowerCase())), o = t.trim().toLowerCase(), c = e.filter((a) => !i.has(a.toLowerCase()));
  if (o === "") return c.slice(0, n);
  const l = c.filter((a) => a.toLowerCase().startsWith(o)), r = c.filter((a) => !a.toLowerCase().startsWith(o) && a.toLowerCase().includes(o));
  return [...l, ...r].slice(0, n);
}
function j(e, s, t) {
  const n = [...e];
  return n.splice(t < 0 ? n.length : Math.min(t, n.length), 0, s), n;
}
function V(e, s, t) {
  const n = [...e], [i] = n.splice(s, 1), o = t < 0 ? n.length : s < t ? t - 1 : t;
  return n.splice(Math.min(o, n.length), 0, i), n;
}
function Z(e, s) {
  return JSON.stringify(e) === JSON.stringify(s);
}
const ee = f`
  .delivery-pill {
    --h: 215;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 1px 9px 1px 7px;
    border: 1px solid hsl(var(--h) 80% 50% / 30%);
    border-radius: 999px;
    background: hsl(var(--h) 80% 50% / 12%);
    color: color-mix(in srgb, hsl(var(--h) 80% 48%) 45%, var(--uui-color-text));
    font-size: 11px;
    font-weight: 600;
    line-height: 1.6;
  }

  .delivery-pill .dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: hsl(var(--h) 80% 50%);
  }

  .delivery-pill.quiet {
    border-color: var(--uui-color-border-emphasis);
    background: var(--uui-color-surface-alt);
    color: var(--uui-color-text-alt);
  }

  .delivery-pill.quiet .dot {
    background: var(--uui-color-border-emphasis);
  }

  .delivery-pill.attention {
    --h: 32;
  }

  .delivery-pill.good {
    --h: 150;
  }

  .delivery-pill.bad {
    --h: 2;
  }
`, N = [1, 2, 3, 5, 8, 13], _ = 0, te = (e) => N.includes(e), se = (e) => e !== _, b = [1, 2, 3, 4, 5], x = 0, ne = (e) => b.includes(e), oe = (e) => `esattoDevOps_priorityLevel${e}`, ie = (e) => e !== x, R = { 1: 2, 2: 28 }, ae = (e) => R[e] ?? null, A = ["Open", "OnHold", "Blocked", "Resolved"], k = "Open", I = (e) => A.includes(e), re = (e) => `esattoDevOps_status${e}`, ce = (e) => e !== k, d = { Open: 215, OnHold: 38, Blocked: 2, Resolved: 150 }, le = (e) => I(e) ? d[e] : d.Open;
export {
  M as A,
  $ as B,
  w as C,
  v as D,
  N as E,
  q as F,
  P as G,
  Y as H,
  _ as N,
  b as P,
  A as S,
  oe as a,
  ce as b,
  le as c,
  ee as d,
  re as e,
  se as f,
  H as g,
  F as h,
  j as i,
  K as j,
  X as k,
  B as l,
  V as m,
  Z as n,
  W as o,
  ae as p,
  z as q,
  J as r,
  ie as s,
  Q as t,
  I as u,
  te as v,
  x as w,
  ne as x,
  G as y,
  U as z
};
//# sourceMappingURL=status.js.map
