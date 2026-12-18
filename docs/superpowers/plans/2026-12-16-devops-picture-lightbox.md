# DevOps Picture Lightbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clicking a picture in a ticket's Description or Acceptance criteria opens it in a full-screen lightbox over a dimmed page.

**Architecture:** A new DOM-only module `picture-lightbox.ts` (no Umbraco imports, so it can be unit tested with happy-dom) builds a native `<dialog>` opened with `showModal()`: the browser puts it in the top layer (above the ticket side panel, which is itself a modal `<dialog>`), dims the page with `::backdrop`, closes it on Esc and restores focus. The tiptap extension in `picture-paste.tiptap-api.ts` calls it on a plain left click on a picture and no longer "opens up" the thumbnail in the field.

**Tech Stack:** TypeScript, Lit/tiptap via `@umbraco-cms/backoffice`, vite build, vitest (add `happy-dom` as a dev dependency for the one DOM test file).

**Spec:** `docs/superpowers/specs/2026-12-16-devops-picture-lightbox-design.md`

## Global Constraints

- Stored pictures are at most 1600 px on a side (`MAX_PICTURE_SIDE` in `pictures.ts`); the lightbox never enlarges a picture beyond its own size.
- Backdrop about 80% black; picture at most about 94% of the viewport width and height, centred.
- Close with Esc, a click on the backdrop, or an x button with an accessible label; a click on the picture itself does not close.
- Must sit above the ticket side panel (a sidebar modal).
- In the editor the thumbnail stays at most 280 px tall (`max-height: 280px`); a click still selects the picture (outline) so Delete works.
- Only pictures the server would keep open (`isPictureSource` from `pictures.ts`).
- Do not change pasting, storing or the server limits. No new files outside `Client/src`, `Client/test` and the built `wwwroot` output. Do not commit unless Carl asks.

## Review Focus

- Shift/Ctrl/Cmd/Alt-click or a non-left button on a picture must not open it (text selection and drags keep working): `isPlainLeftClick` test.
- Opening again (double click, or a click while open) leaves exactly one lightbox in the page: test.
- A picture whose `src` is not an accepted `data:image/...;base64,` address (`http:`, `javascript:`) opens nothing: test.
- A tiny picture (about 40x40) is not enlarged and a very tall one fits the screen height: checked in a real browser in Task 3 (this is CSS).
- After closing, no dialog or stray element is left in the page, and the editor gets focus back so Delete still removes the selected picture: close test, plus a real-browser check.

---

### Task 1: The lightbox module

**Files:**
- Create: `Esatto.Umbraco.Backoffice.DevOps/Client/src/picture-lightbox.ts`
- Create: `Esatto.Umbraco.Backoffice.DevOps/Client/test/picture-lightbox.test.ts`
- Modify: `Esatto.Umbraco.Backoffice.DevOps/Client/package.json` (devDependency `happy-dom`)

**Interfaces:**
- Consumes: `isPictureSource(src: string | null): boolean` from `./pictures.js`.
- Produces: `isPlainLeftClick(event: Pick<MouseEvent, 'button' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean` and `openPictureLightbox(src: string, alt: string): HTMLDialogElement | null` (null when the source is not an accepted picture). The dialog has class `esatto-devops-lightbox`, contains one `img` and one `button.esatto-devops-lightbox-close`, and is removed from the page when closed.

- [ ] **Step 1: Add the dev dependency.** `npm install --save-dev happy-dom` in `Client/`. Expected: `package.json` and `package-lock.json` list it; `npm test` still passes 233 tests.

- [ ] **Step 2: Write the failing tests** in `test/picture-lightbox.test.ts`, first line `// @vitest-environment happy-dom`. If happy-dom lacks `HTMLDialogElement.prototype.showModal`, give the test file a minimal stand-in that sets the `open` attribute. Test names and assertions:
  - `isPlainLeftClick is true for button 0 with no modifier`, false for buttons 1 and 2, and false when any one of shift, ctrl, meta, alt is set.
  - `opens a modal dialog with the picture`: after `openPictureLightbox(PNG, 'shot')`, `document.body` has one `dialog.esatto-devops-lightbox`, `open` is true, its `img` has that `src` and `alt`.
  - `refuses a source the server would not keep`: `openPictureLightbox('http://x/a.png', '')` and `('javascript:alert(1)', '')` return null and add no dialog.
  - `opening twice leaves one lightbox`: one dialog, showing the second picture; exactly one `style#esatto-devops-lightbox-style` in the document.
  - `the close button closes it`, `a click on the dialog itself (the backdrop) closes it`, `a click on the picture does not close it`, `dialog.close() removes it from the page` (this is what Esc does).
  Use a tiny valid PNG data address for `PNG`.

- [ ] **Step 3: Run `npm test -- picture-lightbox`.** Expected: FAIL (module not found).

- [ ] **Step 4: Implement `picture-lightbox.ts`.** `openPictureLightbox` removes any existing lightbox, injects the stylesheet once (`<style id="esatto-devops-lightbox-style">` in `document.head`), creates the `<dialog>` appended to `document.body`, calls `showModal()`, and removes the element on the dialog's `close` event. Dialog CSS: transparent, `border: 0; padding: 0; margin: 0; width: 100vw; height: 100vh; max-width: none; max-height: none`, a flex container centring its child; `::backdrop { background: rgb(0 0 0 / 80%) }`; `img { display: block; width: auto; height: auto; max-width: 94vw; max-height: 94vh; border-radius: 6px; box-shadow: ... }`; close button fixed top right, with `aria-label`. A click handler on the dialog closes it when the target is not the `img`. Button label text comes from a `label` constant "Close".

- [ ] **Step 5: Run `npm test`.** Expected: all tests pass (233 plus the new ones).

### Task 2: Use it in the editor

**Files:**
- Modify: `Esatto.Umbraco.Backoffice.DevOps/Client/src/picture-paste.tiptap-api.ts` (the `PictureToggle` extension, `getTiptapExtensions`, `getStyles`, the file header comment)

**Interfaces:**
- Consumes: `isPlainLeftClick`, `openPictureLightbox` from `./picture-lightbox.js`.
- Produces: extension `esattoPictureLightbox` replacing `esattoPictureToggle`; `getTiptapExtensions()` returns `[Picture, PasteAndDrop, PictureLightbox]`.

- [ ] **Step 1: Replace `PictureToggle` with `PictureLightbox`.** In `onCreate`, one `click` listener on `editor.view.dom`: if the target is an `HTMLImageElement` and `isPlainLeftClick(event)`, call `openPictureLightbox(target.src, target.alt)`. Delete the mousedown bookkeeping and the closing logic.
- [ ] **Step 2: Update `getStyles`.** Keep the thumbnail rule and `cursor: zoom-in`; the `img.ProseMirror-selectednode` rule keeps only the outline (no `max-height: none`, no `zoom-out`). Update the comments that describe opening up in the field.
- [ ] **Step 3: Run `npm run build` and `npm test`.** Expected: no tsc errors, all tests pass, and `../wwwroot/.../devops-picture-paste.js` contains `esatto-devops-lightbox` and no `esattoPictureToggle`.

### Task 3: Check it in a real browser and on the site

**Files:** scratch only (outside the repo): bundle `src/picture-lightbox.ts` with the vite-bundled `esbuild` into an IIFE, a harness page with the real 1600x873 ticket picture, a 40x40 picture and a 600x2400 one, driven in headless Chrome over the DevTools protocol (Node's built-in WebSocket).

- [ ] **Step 1: Drive it.** At a 1706x950 viewport: open with the real picture, take a screenshot, expect the dialog `open`, picture within 94% of the viewport in both directions and, when it fits, at its natural 1600x873; a real Escape key press removes it; reopening and clicking the backdrop removes it; clicking the picture keeps it open; the 40x40 picture stays 40x40; the 600x2400 picture's height is at most 94% of the viewport height. Expected output: every check prints PASS. Read the screenshot.
- [ ] **Step 2: Confirm the running site serves the new bundle** (served file identical to the built one) and tell Carl to hard-refresh (Ctrl+F5) and click a picture in ticket #1.
