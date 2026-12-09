// What the ticket editors offer. Kept apart from the element so it can be unit-tested without a
// browser. The spec allows headings, bold, italic, lists, link, blockquote and code — and no media
// picker, embeds or blocks; pictures come in by paste or drop only (the addendum to the spec).

/**
 * Our own extension (registered in public/umbraco-package.json): pictures pasted or dropped into the text, kept inside the ticket as
 * data: addresses. Umbraco's Image and media extensions are not used; they store pictures in the media library.
 */
export const PICTURE_EXTENSION = 'Esatto.DevOps.Tiptap.Pictures';

/** The Tiptap extensions the editor loads (Umbraco's Rich Text Essentials is always added). */
export const RICH_TEXT_EXTENSIONS: string[] = [
  'Umb.Tiptap.Heading',
  'Umb.Tiptap.Bold',
  'Umb.Tiptap.Italic',
  'Umb.Tiptap.BulletList',
  'Umb.Tiptap.OrderedList',
  'Umb.Tiptap.Link',
  'Umb.Tiptap.Blockquote',
  'Umb.Tiptap.CodeBlock',
  PICTURE_EXTENSION,
];

/** Toolbar: rows → groups → items. */
export const RICH_TEXT_TOOLBAR: string[][][] = [
  [
    ['Umb.Tiptap.Toolbar.Heading2', 'Umb.Tiptap.Toolbar.Heading3', 'Umb.Tiptap.Toolbar.Heading4'],
    ['Umb.Tiptap.Toolbar.Bold', 'Umb.Tiptap.Toolbar.Italic'],
    ['Umb.Tiptap.Toolbar.BulletList', 'Umb.Tiptap.Toolbar.OrderedList'],
    ['Umb.Tiptap.Toolbar.Blockquote', 'Umb.Tiptap.Toolbar.CodeBlock'],
    ['Umb.Tiptap.Toolbar.Link', 'Umb.Tiptap.Toolbar.Unlink'],
  ],
];
