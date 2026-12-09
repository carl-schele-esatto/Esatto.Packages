import { describe, expect, it } from 'vitest';
import { PICTURE_EXTENSION, RICH_TEXT_EXTENSIONS, RICH_TEXT_TOOLBAR } from '../src/rich-text-config.js';

const toolbarItems = RICH_TEXT_TOOLBAR.flat(2);

describe('rich text configuration', () => {
  it('offers headings, bold, italic, lists, link, blockquote and code', () => {
    expect(toolbarItems).toEqual([
      'Umb.Tiptap.Toolbar.Heading2',
      'Umb.Tiptap.Toolbar.Heading3',
      'Umb.Tiptap.Toolbar.Heading4',
      'Umb.Tiptap.Toolbar.Bold',
      'Umb.Tiptap.Toolbar.Italic',
      'Umb.Tiptap.Toolbar.BulletList',
      'Umb.Tiptap.Toolbar.OrderedList',
      'Umb.Tiptap.Toolbar.Blockquote',
      'Umb.Tiptap.Toolbar.CodeBlock',
      'Umb.Tiptap.Toolbar.Link',
      'Umb.Tiptap.Toolbar.Unlink',
    ]);
  });

  it('takes pictures that are pasted or dropped, with no toolbar button and no media picker', () => {
    expect(RICH_TEXT_EXTENSIONS).toContain(PICTURE_EXTENSION);
    expect(PICTURE_EXTENSION.startsWith('Esatto.')).toBe(true);
    expect(toolbarItems.some((alias) => /Image|Picture|Media/.test(alias))).toBe(false);
  });

  it('offers no media, embeds or blocks', () => {
    // "Blockquote" and "CodeBlock" are wanted; the bare "Block" extension and the block picker are not. Umbraco's own image and
    // media extensions would store pictures in the media library, which a ticket must not do; ours keeps them inside the ticket.
    const forbidden = /Media|Embed|Image|Figure|BlockPicker|SourceEditor|^Umb\.Tiptap\.Block$/;
    for (const alias of [...RICH_TEXT_EXTENSIONS, ...toolbarItems]) {
      expect(alias, alias).not.toMatch(forbidden);
    }
  });

  it('loads an extension for every toolbar button it shows', () => {
    const needed = toolbarItems.map((alias) =>
      alias
        .replace('Umb.Tiptap.Toolbar.', 'Umb.Tiptap.')
        .replace(/Heading\d$/, 'Heading')
        .replace('Unlink', 'Link'),
    );
    for (const extension of needed) {
      expect(RICH_TEXT_EXTENSIONS, extension).toContain(extension);
    }
  });
});
