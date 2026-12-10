// Pictures in a ticket's rich text: paste (a screenshot, "copy image") or drop a picture file into the editor and it becomes part of the
// text, stored as a data: address inside the ticket. Nothing goes to the media library, so a picture is only as visible as the ticket,
// behind the backoffice login. The server keeps only png, jpeg, gif and webp, at most 5 per field and about 2 MB each (see pictures.ts);
// a larger picture is scaled down here first so that what the editor shows is what is saved.
//
// Umbraco's own Image and media-upload extensions are not used: they put the picture in the media library.

import { css } from '@umbraco-cms/backoffice/external/lit';
import { Extension, Image, UmbTiptapExtensionApiBase } from '@umbraco-cms/backoffice/tiptap';
import {
  MAX_PICTURES_PER_FIELD,
  MAX_PICTURE_DATA_LENGTH,
  MAX_PICTURE_SIDE,
  PICTURE_PROBLEM_EVENT,
  altTextFor,
  dataUrlFits,
  dataUrlLengthOf,
  encodingAttempts,
  isPictureSource,
  isPictureType,
  isTooLargeToTry,
} from './pictures.js';
import type { PictureProblem } from './pictures.js';

/**
 * The picture node: only what the server keeps (`src` and `alt`), and only pictures the server would keep: stored in the text, of one of the four
 * kinds and within the size limit. A picture pasted as HTML that the server would drop (an address on the web, an svg, one that is too large) is
 * left out here instead of showing in the editor and vanishing on save.
 */
const Picture = Image.extend({
  addAttributes() {
    return { src: { default: null }, alt: { default: null } };
  },
  parseHTML() {
    return [{ tag: 'img[src^="data:image/"]', getAttrs: (element: HTMLElement | string) => (typeof element !== 'string' && isPictureSource(element.getAttribute('src')) ? null : false) }];
  },
}).configure({ inline: false, allowBase64: true });


const problem = (editor: { isDestroyed?: boolean; view: { dom: HTMLElement } }, reason: PictureProblem) => {
  if (editor.isDestroyed) return; // nobody is left to tell
  editor.view.dom.dispatchEvent(new CustomEvent<PictureProblem>(PICTURE_PROBLEM_EVENT, { bubbles: true, composed: true, detail: reason }));
};

const readAsDataUrl = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/**
 * The picture as a data: address within the server's limit, or null when even the smallest try is over it. A picture that already fits
 * is kept exactly as it is (an animated gif stays animated); a larger one is redrawn smaller (flattened, on white for jpeg). A file that
 * cannot fit as it is, by its size, is not read as a data: address at all; it is only decoded to be redrawn.
 */
async function toDataUrl(file: File): Promise<string | null> {
  const bitmap = await createImageBitmap(file);

  try {
    if (dataUrlLengthOf(file.size, file.type) <= MAX_PICTURE_DATA_LENGTH && Math.max(bitmap.width, bitmap.height) <= MAX_PICTURE_SIDE) {
      const original = await readAsDataUrl(file);
      if (dataUrlFits(original)) return original;
    }

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return null;

    for (const attempt of encodingAttempts(bitmap.width, bitmap.height, file.type)) {
      canvas.width = attempt.width;
      canvas.height = attempt.height;
      if (attempt.type === 'image/jpeg') {
        context.fillStyle = '#fff'; // jpeg has no transparency; without this a transparent png turns black
        context.fillRect(0, 0, attempt.width, attempt.height);
      } else {
        context.clearRect(0, 0, attempt.width, attempt.height);
      }
      context.drawImage(bitmap, 0, 0, attempt.width, attempt.height);

      const url = canvas.toDataURL(attempt.type, attempt.quality);
      if (dataUrlFits(url)) return url;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

/** How many pictures the editor's document holds, counted from its nodes (serialising a document with pictures in it would cost megabytes). */
function pictureCount(editor: any): number {
  let count = 0;
  editor.state.doc.descendants((node: { type: { name: string } }) => {
    if (node.type.name === 'image') count++;
  });
  return count;
}

/** Adds the pictures one after another at the cursor, as many as the field has room for; says why for each one that is left out. */
async function addPictures(editor: any, files: File[]): Promise<void> {
  for (const file of files) {
    if (editor.isDestroyed) return; // the panel was closed while a picture was being made
    if (!isPictureType(file.type)) {
      problem(editor, 'NotPicture');
      continue;
    }
    if (isTooLargeToTry(file.size)) {
      problem(editor, 'TooBig');
      continue;
    }
    if (pictureCount(editor) >= MAX_PICTURES_PER_FIELD) {
      problem(editor, 'TooMany');
      return;
    }

    let src: string | null;
    try {
      src = await toDataUrl(file);
    } catch {
      problem(editor, 'Unreadable');
      continue;
    }
    if (src === null) {
      problem(editor, 'TooBig');
      continue;
    }

    // The editor may have been given other pictures while this one was being made; the room is counted again at the moment of adding.
    if (editor.isDestroyed) return;
    if (pictureCount(editor) >= MAX_PICTURES_PER_FIELD) {
      problem(editor, 'TooMany');
      return;
    }
    // A paragraph goes in after the picture so the cursor leaves it: an inserted picture stays selected, and the next one would replace it.
    editor
      .chain()
      .focus()
      .insertContent([{ type: 'image', attrs: { src, alt: altTextFor(file.name) } }, { type: 'paragraph' }])
      .run();
  }
}

const PasteAndDrop = Extension.create({
  name: 'esattoPicturePasteAndDrop',

  onCreate() {
    const editor = this.editor;
    const dom = editor.view.dom;
    // Capture phase, so this runs before the editor's own paste and drop handling and can take the event over.

    dom.addEventListener(
      'paste',
      (event: ClipboardEvent) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (files.length === 0) return;
        // Text copied from Word or a web page comes with a picture of itself; when there is text, the text is what was meant.
        if ((event.clipboardData?.getData('text/plain') ?? '').trim() !== '') return;

        event.preventDefault();
        addPictures(editor, files).catch(() => problem(editor, 'Unreadable'));
      },
      { capture: true },
    );

    dom.addEventListener(
      'dragover',
      (event: DragEvent) => {
        // Without this the browser does not let a file be dropped here.
        if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
      },
      { capture: true },
    );

    dom.addEventListener(
      'drop',
      (event: DragEvent) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (files.length === 0) return; // text, or something dragged within the editor: not ours

        event.preventDefault();
        const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (at) editor.commands.setTextSelection(at.pos);
        addPictures(editor, files).catch(() => problem(editor, 'Unreadable'));
      },
      { capture: true },
    );
  },
});

/**
 * A picture is a thumbnail until it is clicked, which opens it up (it becomes the selected node, and the cursor over it turns to zoom-out).
 * Clicking it again closes it: the editor itself leaves an already selected picture selected, so the zoom-out cursor would promise
 * something that never happens. Closing it puts the cursor in the text after the picture (a paragraph is made there when the picture is
 * the last thing in the field), which un-selects it.
 */
const PictureToggle = Extension.create({
  name: 'esattoPictureToggle',

  onCreate() {
    const editor = this.editor;
    const dom = editor.view.dom;
    let openedBeforeClick: HTMLElement | undefined;

    // The editor selects a clicked picture while the button comes up, before the click event: what was open has to be noted at mouse down.
    dom.addEventListener(
      'mousedown',
      (event: MouseEvent) => {
        openedBeforeClick = undefined;
        const target = event.target;
        if (!(target instanceof HTMLImageElement) || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return;
        const selection = editor.state.selection as { node?: { type: { name: string } }; from: number };
        if (selection.node?.type.name === 'image' && editor.view.nodeDOM(selection.from) === target) openedBeforeClick = target;
      },
      { capture: true },
    );

    dom.addEventListener('click', (event: MouseEvent) => {
      const picture = openedBeforeClick;
      openedBeforeClick = undefined;
      if (!picture || event.target !== picture || editor.isDestroyed) return;

      const after = editor.state.selection.to;
      if (editor.state.doc.nodeAt(after)?.isTextblock) editor.commands.setTextSelection(after + 1);
      else editor.chain().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run();
    });
  },
});

export default class EsattoDevOpsPicturesExtensionApi extends UmbTiptapExtensionApiBase {
  getTiptapExtensions() {
    return [Picture, PasteAndDrop, PictureToggle];
  }

  override getStyles() {
    return css`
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
