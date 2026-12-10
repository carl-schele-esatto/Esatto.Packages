import { css as f } from "@umbraco-cms/backoffice/external/lit";
import { Image as p, Extension as d, UmbTiptapExtensionApiBase as m } from "@umbraco-cms/backoffice/tiptap";
import { i as h, a as g, b as y, M as o, d as w, P as T, e as E, f as x, g as A, h as c, j as D } from "./pictures.js";
const P = p.extend({
  addAttributes() {
    return { src: { default: null }, alt: { default: null } };
  },
  parseHTML() {
    return [{ tag: 'img[src^="data:image/"]', getAttrs: (t) => typeof t != "string" && h(t.getAttribute("src")) ? null : !1 }];
  }
}).configure({ inline: !1, allowBase64: !0 }), s = (t, n) => {
  t.isDestroyed || t.view.dom.dispatchEvent(new CustomEvent(T, { bubbles: !0, composed: !0, detail: n }));
}, b = (t) => new Promise((n, e) => {
  const a = new FileReader();
  a.onload = () => n(a.result), a.onerror = () => e(a.error), a.readAsDataURL(t);
});
async function L(t) {
  const n = await createImageBitmap(t);
  try {
    if (E(t.size, t.type) <= x && Math.max(n.width, n.height) <= A) {
      const r = await b(t);
      if (c(r)) return r;
    }
    const e = document.createElement("canvas"), a = e.getContext("2d");
    if (!a) return null;
    for (const r of D(n.width, n.height, t.type)) {
      e.width = r.width, e.height = r.height, r.type === "image/jpeg" ? (a.fillStyle = "#fff", a.fillRect(0, 0, r.width, r.height)) : a.clearRect(0, 0, r.width, r.height), a.drawImage(n, 0, 0, r.width, r.height);
      const i = e.toDataURL(r.type, r.quality);
      if (c(i)) return i;
    }
    return null;
  } finally {
    n.close();
  }
}
function l(t) {
  let n = 0;
  return t.state.doc.descendants((e) => {
    e.type.name === "image" && n++;
  }), n;
}
async function u(t, n) {
  for (const e of n) {
    if (t.isDestroyed) return;
    if (!g(e.type)) {
      s(t, "NotPicture");
      continue;
    }
    if (y(e.size)) {
      s(t, "TooBig");
      continue;
    }
    if (l(t) >= o) {
      s(t, "TooMany");
      return;
    }
    let a;
    try {
      a = await L(e);
    } catch {
      s(t, "Unreadable");
      continue;
    }
    if (a === null) {
      s(t, "TooBig");
      continue;
    }
    if (t.isDestroyed) return;
    if (l(t) >= o) {
      s(t, "TooMany");
      return;
    }
    t.chain().focus().insertContent([{ type: "image", attrs: { src: a, alt: w(e.name) } }, { type: "paragraph" }]).run();
  }
}
const U = d.create({
  name: "esattoPicturePasteAndDrop",
  onCreate() {
    const t = this.editor, n = t.view.dom;
    n.addEventListener(
      "paste",
      (e) => {
        const a = Array.from(e.clipboardData?.files ?? []);
        a.length !== 0 && (e.clipboardData?.getData("text/plain") ?? "").trim() === "" && (e.preventDefault(), u(t, a).catch(() => s(t, "Unreadable")));
      },
      { capture: !0 }
    ), n.addEventListener(
      "dragover",
      (e) => {
        e.dataTransfer?.types.includes("Files") && e.preventDefault();
      },
      { capture: !0 }
    ), n.addEventListener(
      "drop",
      (e) => {
        const a = Array.from(e.dataTransfer?.files ?? []);
        if (a.length === 0) return;
        e.preventDefault();
        const r = t.view.posAtCoords({ left: e.clientX, top: e.clientY });
        r && t.commands.setTextSelection(r.pos), u(t, a).catch(() => s(t, "Unreadable"));
      },
      { capture: !0 }
    );
  }
}), v = d.create({
  name: "esattoPictureToggle",
  onCreate() {
    const t = this.editor, n = t.view.dom;
    let e;
    n.addEventListener(
      "mousedown",
      (a) => {
        e = void 0;
        const r = a.target;
        if (!(r instanceof HTMLImageElement) || a.button !== 0 || a.shiftKey || a.ctrlKey || a.metaKey) return;
        const i = t.state.selection;
        i.node?.type.name === "image" && t.view.nodeDOM(i.from) === r && (e = r);
      },
      { capture: !0 }
    ), n.addEventListener("click", (a) => {
      const r = e;
      if (e = void 0, !r || a.target !== r || t.isDestroyed) return;
      const i = t.state.selection.to;
      t.state.doc.nodeAt(i)?.isTextblock ? t.commands.setTextSelection(i + 1) : t.chain().insertContentAt(i, { type: "paragraph" }).setTextSelection(i + 1).run();
    });
  }
});
class I extends m {
  getTiptapExtensions() {
    return [P, U, v];
  }
  getStyles() {
    return f`
      /* A screenshot is often as wide as the whole panel; it is shown as a thumbnail and opens up to the full width when it is selected. */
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
        max-height: none;
        cursor: zoom-out;
        outline: 3px solid var(--uui-color-focus);
      }
    `;
  }
}
export {
  I as default
};
//# sourceMappingURL=devops-picture-paste.js.map
