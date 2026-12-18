import { css as m } from "@umbraco-cms/backoffice/external/lit";
import { Image as b, Extension as h, UmbTiptapExtensionApiBase as y } from "@umbraco-cms/backoffice/tiptap";
import { i as g, a as x, b as E, M as l, d as w, P as L, e as A, f as T, g as C, h as d, j as P } from "./pictures.js";
const i = "esatto-devops-lightbox", c = `${i}-close`, u = `${i}-style`, D = "Close", v = `
  dialog.${i} {
    width: 100vw;
    height: 100vh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    overflow: hidden;
  }
  dialog.${i}[open] {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  dialog.${i}::backdrop {
    background: rgb(0 0 0 / 80%);
  }
  dialog.${i} img {
    display: block;
    width: auto;
    height: auto;
    max-width: 94vw;
    max-height: 94vh;
    border-radius: 6px;
    background: #fff;
    box-shadow: 0 8px 40px rgb(0 0 0 / 50%);
  }
  .${c} {
    position: fixed;
    top: 16px;
    right: 16px;
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: rgb(255 255 255 / 90%);
    color: #222;
    font: 28px/1 sans-serif;
    cursor: pointer;
  }
  .${c}:hover {
    background: #fff;
  }
`, S = (t) => t.button === 0 && !t.shiftKey && !t.ctrlKey && !t.metaKey && !t.altKey;
function U() {
  if (document.getElementById(u)) return;
  const t = document.createElement("style");
  t.id = u, t.textContent = v, document.head.appendChild(t);
}
function _(t, r) {
  if (!g(t)) return null;
  U(), document.querySelectorAll(`dialog.${i}`).forEach((s) => {
    s.close(), s.remove();
  });
  const e = document.createElement("dialog");
  e.className = i;
  const a = document.createElement("img");
  a.src = t, a.alt = r;
  const n = document.createElement("button");
  return n.type = "button", n.className = c, n.setAttribute("aria-label", D), n.textContent = "×", e.append(a, n), e.addEventListener("click", (s) => {
    s.target !== a && e.close();
  }), e.addEventListener("close", () => e.remove()), document.body.appendChild(e), e.showModal(), e;
}
const k = b.extend({
  addAttributes() {
    return { src: { default: null }, alt: { default: null } };
  },
  parseHTML() {
    return [{ tag: 'img[src^="data:image/"]', getAttrs: (t) => typeof t != "string" && g(t.getAttribute("src")) ? null : !1 }];
  }
}).configure({ inline: !1, allowBase64: !0 }), o = (t, r) => {
  t.isDestroyed || t.view.dom.dispatchEvent(new CustomEvent(L, { bubbles: !0, composed: !0, detail: r }));
}, I = (t) => new Promise((r, e) => {
  const a = new FileReader();
  a.onload = () => r(a.result), a.onerror = () => e(a.error), a.readAsDataURL(t);
});
async function M(t) {
  const r = await createImageBitmap(t);
  try {
    if (A(t.size, t.type) <= T && Math.max(r.width, r.height) <= C) {
      const n = await I(t);
      if (d(n)) return n;
    }
    const e = document.createElement("canvas"), a = e.getContext("2d");
    if (!a) return null;
    for (const n of P(r.width, r.height, t.type)) {
      e.width = n.width, e.height = n.height, n.type === "image/jpeg" ? (a.fillStyle = "#fff", a.fillRect(0, 0, n.width, n.height)) : a.clearRect(0, 0, n.width, n.height), a.drawImage(r, 0, 0, n.width, n.height);
      const s = e.toDataURL(n.type, n.quality);
      if (d(s)) return s;
    }
    return null;
  } finally {
    r.close();
  }
}
function p(t) {
  let r = 0;
  return t.state.doc.descendants((e) => {
    e.type.name === "image" && r++;
  }), r;
}
async function f(t, r) {
  for (const e of r) {
    if (t.isDestroyed) return;
    if (!x(e.type)) {
      o(t, "NotPicture");
      continue;
    }
    if (E(e.size)) {
      o(t, "TooBig");
      continue;
    }
    if (p(t) >= l) {
      o(t, "TooMany");
      return;
    }
    let a;
    try {
      a = await M(e);
    } catch {
      o(t, "Unreadable");
      continue;
    }
    if (a === null) {
      o(t, "TooBig");
      continue;
    }
    if (t.isDestroyed) return;
    if (p(t) >= l) {
      o(t, "TooMany");
      return;
    }
    t.chain().focus().insertContent([{ type: "image", attrs: { src: a, alt: w(e.name) } }, { type: "paragraph" }]).run();
  }
}
const R = h.create({
  name: "esattoPicturePasteAndDrop",
  onCreate() {
    const t = this.editor, r = t.view.dom;
    r.addEventListener(
      "paste",
      (e) => {
        const a = Array.from(e.clipboardData?.files ?? []);
        a.length !== 0 && (e.clipboardData?.getData("text/plain") ?? "").trim() === "" && (e.preventDefault(), f(t, a).catch(() => o(t, "Unreadable")));
      },
      { capture: !0 }
    ), r.addEventListener(
      "dragover",
      (e) => {
        e.dataTransfer?.types.includes("Files") && e.preventDefault();
      },
      { capture: !0 }
    ), r.addEventListener(
      "drop",
      (e) => {
        const a = Array.from(e.dataTransfer?.files ?? []);
        if (a.length === 0) return;
        e.preventDefault();
        const n = t.view.posAtCoords({ left: e.clientX, top: e.clientY });
        n && t.commands.setTextSelection(n.pos), f(t, a).catch(() => o(t, "Unreadable"));
      },
      { capture: !0 }
    );
  }
}), $ = h.create({
  name: "esattoPictureLightbox",
  onCreate() {
    this.editor.view.dom.addEventListener("click", (t) => {
      const r = t.target;
      r instanceof HTMLImageElement && S(t) && _(r.src, r.alt);
    });
  }
});
class O extends y {
  getTiptapExtensions() {
    return [k, R, $];
  }
  getStyles() {
    return m`
      /* A screenshot is often as wide as the whole panel; it is shown as a thumbnail, and a click opens it in the lightbox. */
      img {
        display: block;
        width: auto;
        height: auto;
        max-width: 100%;
        max-height: 280px;
        margin: var(--uui-size-space-3) 0;
        border-radius: 6px;
        cursor: zoom-in;
      }

      img.ProseMirror-selectednode {
        outline: 3px solid var(--uui-color-focus);
      }
    `;
  }
}
export {
  O as default
};
//# sourceMappingURL=devops-picture-paste.js.map
