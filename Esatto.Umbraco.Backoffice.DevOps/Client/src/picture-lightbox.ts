// The lightbox a ticket picture opens in: the picture centred over a dimmed page, as large as the screen allows but never enlarged past its own
// size. A native <dialog> opened with showModal(): the browser puts it in the top layer (so it is above the ticket side panel, which is a modal
// dialog too), dims the page with ::backdrop, closes it on Esc and gives the focus back to what had it. No Umbraco imports, so it runs (and is
// tested) on its own.

import { isPictureSource } from './pictures.js';

const CLASS = 'esatto-devops-lightbox';
const CLOSE_CLASS = `${CLASS}-close`;
const STYLE_ID = `${CLASS}-style`;
const CLOSE_LABEL = 'Close';

const CSS = `
  dialog.${CLASS} {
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
  dialog.${CLASS}[open] {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  dialog.${CLASS}::backdrop {
    background: rgb(0 0 0 / 80%);
  }
  dialog.${CLASS} img {
    display: block;
    width: auto;
    height: auto;
    max-width: 94vw;
    max-height: 94vh;
    border-radius: 6px;
    background: #fff;
    box-shadow: 0 8px 40px rgb(0 0 0 / 50%);
  }
  .${CLOSE_CLASS} {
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
  .${CLOSE_CLASS}:hover {
    background: #fff;
  }
`;

/** A plain left click: the one that opens a picture. Modifier keys and the other buttons are left to the editor (selecting, dragging). */
export const isPlainLeftClick = (event: Pick<MouseEvent, 'button' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean =>
  event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

/**
 * Shows the picture in the lightbox and returns the dialog, or returns null (and shows nothing) when `src` is not a picture the server would
 * keep. Only one lightbox is open at a time: a second call replaces the first.
 */
export function openPictureLightbox(src: string, alt: string): HTMLDialogElement | null {
  if (!isPictureSource(src)) return null;

  ensureStyle();
  document.querySelectorAll<HTMLDialogElement>(`dialog.${CLASS}`).forEach((open) => {
    open.close();
    open.remove();
  });

  const dialog = document.createElement('dialog');
  dialog.className = CLASS;

  const picture = document.createElement('img');
  picture.src = src;
  picture.alt = alt;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = CLOSE_CLASS;
  close.setAttribute('aria-label', CLOSE_LABEL);
  close.textContent = '×';

  dialog.append(picture, close);
  // The dialog fills the screen, so a click that lands on it (not on the picture) is a click on the backdrop; the close button's click lands here too.
  dialog.addEventListener('click', (event) => {
    if (event.target !== picture) dialog.close();
  });
  // Esc, the close button and the backdrop all end up here.
  dialog.addEventListener('close', () => dialog.remove());

  document.body.appendChild(dialog);
  dialog.showModal();
  return dialog;
}
