const o = ["#4f7cff", "#f59e0b", "#8b5cf6", "#10b981", "#ec4899", "#06b6d4", "#f97316"];
function f(e) {
  return o[(e % o.length + o.length) % o.length];
}
function s(e) {
  let t = 2166136261;
  for (const r of e.trim().toLowerCase())
    for (let n = 0; n < r.length; n++)
      t ^= r.charCodeAt(n), t = Math.imul(t, 16777619);
  return (t >>> 0) % 360;
}
function a(e) {
  const t = e.trim().split(/\s+/).filter(Boolean);
  if (t.length === 0) return "?";
  const r = Array.from(t[0])[0], n = t.length > 1 ? Array.from(t[t.length - 1])[0] : "";
  return (r + n).toLocaleUpperCase();
}
export {
  f as a,
  s as h,
  a as i
};
//# sourceMappingURL=board-style.js.map
