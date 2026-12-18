// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { isPlainLeftClick, openPictureLightbox } from '../src/picture-lightbox.js';

// A real 1x1 png, in the form the server keeps (data:image/png;base64,...).
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const lightboxes = () => document.querySelectorAll<HTMLDialogElement>('dialog.esatto-devops-lightbox');

afterEach(() => {
  lightboxes().forEach((dialog) => dialog.remove());
  document.head.querySelectorAll('#esatto-devops-lightbox-style').forEach((style) => style.remove());
});

describe('isPlainLeftClick', () => {
  const click = (over: Partial<Parameters<typeof isPlainLeftClick>[0]> = {}) =>
    isPlainLeftClick({ button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...over });

  it('is true for the left button with no modifier', () => {
    expect(click()).toBe(true);
  });

  it('is false for the middle and right buttons', () => {
    expect(click({ button: 1 })).toBe(false);
    expect(click({ button: 2 })).toBe(false);
  });

  it('is false when shift, ctrl, meta or alt is held', () => {
    expect(click({ shiftKey: true })).toBe(false);
    expect(click({ ctrlKey: true })).toBe(false);
    expect(click({ metaKey: true })).toBe(false);
    expect(click({ altKey: true })).toBe(false);
  });
});

describe('openPictureLightbox', () => {
  it('opens a modal dialog with the picture', () => {
    const dialog = openPictureLightbox(PNG, 'shot');

    expect(dialog).not.toBeNull();
    expect(lightboxes()).toHaveLength(1);
    expect(dialog!.open).toBe(true);
    const picture = dialog!.querySelector('img')!;
    expect(picture.getAttribute('src')).toBe(PNG);
    expect(picture.getAttribute('alt')).toBe('shot');
  });

  it('refuses a source the server would not keep', () => {
    expect(openPictureLightbox('http://example.com/a.png', '')).toBeNull();
    expect(openPictureLightbox('javascript:alert(1)', '')).toBeNull();
    expect(openPictureLightbox('', '')).toBeNull();
    expect(lightboxes()).toHaveLength(0);
  });

  it('leaves one lightbox, showing the latest picture, when opened twice', () => {
    openPictureLightbox(PNG, 'first');
    openPictureLightbox(GIF, 'second');

    expect(lightboxes()).toHaveLength(1);
    expect(lightboxes()[0].querySelector('img')!.getAttribute('src')).toBe(GIF);
    expect(document.querySelectorAll('style#esatto-devops-lightbox-style')).toHaveLength(1);
  });

  it('closes from the close button, which has an accessible label', () => {
    const dialog = openPictureLightbox(PNG, '')!;
    const button = dialog.querySelector<HTMLButtonElement>('button.esatto-devops-lightbox-close')!;

    expect(button.getAttribute('aria-label')).toBeTruthy();
    button.click();

    expect(lightboxes()).toHaveLength(0);
  });

  it('closes on a click on the backdrop (the dialog itself)', () => {
    const dialog = openPictureLightbox(PNG, '')!;

    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(lightboxes()).toHaveLength(0);
  });

  it('stays open on a click on the picture', () => {
    const dialog = openPictureLightbox(PNG, '')!;

    dialog.querySelector('img')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(lightboxes()).toHaveLength(1);
    expect(dialog.open).toBe(true);
  });

  it('is removed from the page when the dialog closes, which is what Esc does', () => {
    const dialog = openPictureLightbox(PNG, '')!;

    dialog.close();

    expect(lightboxes()).toHaveLength(0);
  });
});
