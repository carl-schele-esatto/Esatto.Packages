import { css as d } from "@umbraco-cms/backoffice/external/lit";
import { Image as p, Extension as f, UmbTiptapExtensionApiBase as h } from "@umbraco-cms/backoffice/tiptap";
import { i as m, a as g, b as y, M as o, d as w, P as E, e as T, f as x, g as A, h as c, j as D } from "./pictures.js";
const P = p.extend({
  addAttributes() {
    return { src: { default: null }, alt: { default: null } };
  },
  parseHTML() {
    return [{ tag: 'img[src^="data:image/"]', getAttrs: (t) => typeof t != "string" && m(t.getAttribute("src")) ? null : !1 }];
  }
}).configure({ inline: !1, allowBase64: !0 }), i = (t, r) => {
  t.isDestroyed || t.view.dom.dispatchEvent(new CustomEvent(E, { bubbles: !0, composed: !0, detail: r }));
}, b = (t) => new Promise((r, e) => {
  const a = new FileReader();
  a.onload = () => r(a.result), a.onerror = () => e(a.error), a.readAsDataURL(t);
});
async function U(t) {
  const r = await createImageBitmap(t);
  try {
    if (T(t.size, t.type) <= x && Math.max(r.width, r.height) <= A) {
      const n = await b(t);
      if (c(n)) return n;
    }
    const e = document.createElement("canvas"), a = e.getContext("2d");
    if (!a) return null;
    for (const n of D(r.width, r.height, t.type)) {
      e.width = n.width, e.height = n.height, n.type === "image/jpeg" ? (a.fillStyle = "#fff", a.fillRect(0, 0, n.width, n.height)) : a.clearRect(0, 0, n.width, n.height), a.drawImage(r, 0, 0, n.width, n.height);
      const s = e.toDataURL(n.type, n.quality);
      if (c(s)) return s;
    }
    return null;
  } finally {
    r.close();
  }
}
function u(t) {
  let r = 0;
  return t.state.doc.descendants((e) => {
    e.type.name === "image" && r++;
  }), r;
}
async function l(t, r) {
  for (const e of r) {
    if (t.isDestroyed) return;
    if (!g(e.type)) {
      i(t, "NotPicture");
      continue;
    }
    if (y(e.size)) {
      i(t, "TooBig");
      continue;
    }
    if (u(t) >= o) {
      i(t, "TooMany");
      return;
    }
    let a;
    try {
      a = await U(e);
    } catch {
      i(t, "Unreadable");
      continue;
    }
    if (a === null) {
      i(t, "TooBig");
      continue;
    }
    if (t.isDestroyed) return;
    if (u(t) >= o) {
      i(t, "TooMany");
      return;
    }
    t.chain().focus().insertContent([{ type: "image", attrs: { src: a, alt: w(e.name) } }, { type: "paragraph" }]).run();
  }
}
const v = f.create({
  name: "esattoPicturePasteAndDrop",
  onCreate() {
    const t = this.editor, r = t.view.dom;
    r.addEventListener(
      "paste",
      (e) => {
        const a = Array.from(e.clipboardData?.files ?? []);
        a.length !== 0 && (e.clipboardData?.getData("text/plain") ?? "").trim() === "" && (e.preventDefault(), l(t, a).catch(() => i(t, "Unreadable")));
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
        n && t.commands.setTextSelection(n.pos), l(t, a).catch(() => i(t, "Unreadable"));
      },
      { capture: !0 }
    );
  }
});
class M extends h {
  getTiptapExtensions() {
    return [P, v];
  }
  getStyles() {
    return d`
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
  M as default
};
//# sourceMappingURL=devops-picture-paste.js.map
