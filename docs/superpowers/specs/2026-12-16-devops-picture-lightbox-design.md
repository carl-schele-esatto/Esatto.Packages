# DevOps ticket pictures: open in a lightbox

Status: approved by Carl on 2026-12-16 (small change, short design).

## Intent and why

A picture in a ticket's Description or Acceptance criteria is shown as a thumbnail (at most 280 px tall). Clicking it used to "open it up" to the
width of the field, but the field is only about 480-710 px wide in the 800 px side panel, so for a typical wide screenshot (the real example is
1600x873) the thumbnail is already nearly as wide as the field and opening it changes almost nothing. Carl: "not a huge difference ... like in
Azure DevOps ... modal with dimmed background". The goal is to be able to read a screenshot.

## Goals

- Clicking a picture in either rich-text field opens it in a lightbox: a full-screen overlay with a dark, dimmed backdrop, above everything
  including the ticket side panel.
- The picture is centred and as large as the screen allows, never enlarged beyond its stored size (stored pictures are at most 1600 px on a side).
- Close with Esc, a click on the backdrop, or an x button.

## Non-goals

- Zoom or pan, arrows between the pictures of a field, download, or opening in a new browser tab.
- Showing pictures anywhere new (comments and cards have none).
- Changing how pictures are pasted, stored or limited (pictures.ts, the server limits).

## Constraints

- Pictures only exist inside the two tiptap editors; all the behaviour lives in `Client/src/picture-paste.tiptap-api.ts`. The package's tests are
  plain Node (vitest, no DOM), so anything that is not pure logic cannot be unit tested there.
- Must sit above Umbraco's own modal container, because the ticket panel is itself a sidebar modal.
- Must keep working: select a picture with a click (outline) so Delete removes it.

## Approaches considered

1. **Umbraco's modal system.** Consistent with the backoffice and handles Esc/backdrop, but its dialog is a small card and its sidebar slides in
   from the side; neither suits a large picture, and it needs a new modal element, token and manifest entry.
2. **Open in a new browser tab** (a blob address). Smallest, but leaves the backoffice and is not what Carl described.
3. **Own overlay element added to the page (chosen).** Small, self-contained, and gives exactly the Azure DevOps look. Costs: it has to handle Esc,
   focus and stacking itself.

## Design (as decided)

- On a plain left click on an `<img>` in the editor, open the overlay with that picture's `src` and `alt`.
- The editor keeps the click-to-select behaviour (outline), so Delete still works; the thumbnail no longer opens up in the field, so the
  `PictureToggle` extension and the `ProseMirror-selectednode` size rule are removed, and the cursor over a picture becomes zoom-in only.
- Overlay: fixed, full viewport, high z-index, about 80% black backdrop; the picture `max-width/max-height` about 94% of the viewport, centred,
  natural size otherwise; an x button top right with a label; the hint text "Click a picture to see it full size" stays true.
- Closing returns focus to the editor.

## Left to the builder

Exact z-index, colours, transition, and how the overlay element is created and removed (one element reused, or created per open).
