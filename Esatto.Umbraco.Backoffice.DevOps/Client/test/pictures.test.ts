import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_PICTURES_PER_FIELD,
  MAX_PICTURE_DATA_LENGTH,
  MAX_PICTURE_SIDE,
  PICTURE_PROBLEMS,
  PICTURE_TYPES,
  altTextFor,
  countPictures,
  dataUrlFits,
  encodingAttempts,
  fitWithin,
  MAX_SOURCE_FILE_BYTES,
  dataUrlLengthOf,
  isPictureSource,
  isPictureType,
  isTooLargeToTry,
  pictureProblemTextKey,
} from '../src/pictures';
import en from '../src/lang/en';

const constants = readFileSync(new URL('../../src/DevOpsConstants.cs', import.meta.url), 'utf8');
const serverNumber = (name: string): number => Number(new RegExp(`${name} = ([0-9_]+);`).exec(constants)?.[1].replace(/_/g, ''));

describe('the limits', () => {
  it('are the server\'s, because the server drops what is over them without saying so', () => {
    expect(MAX_PICTURE_DATA_LENGTH).toBe(serverNumber('MaxImageDataLength'));
    expect(MAX_PICTURES_PER_FIELD).toBe(serverNumber('MaxImagesPerField'));
  });

  it('allow the same kinds of picture as the server', () => {
    const sanitizer = readFileSync(new URL('../../src/HtmlRichTextSanitizer.cs', import.meta.url), 'utf8');
    const types = /data:image\/\(([a-z|]+)\);base64/.exec(sanitizer)?.[1].split('|');

    expect(PICTURE_TYPES.map((type) => type.replace('image/', ''))).toEqual(types);
  });
});

describe('isPictureType', () => {
  it('accepts png, jpeg, gif and webp in any letter case, and nothing else', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'IMAGE/PNG']) expect(isPictureType(type), type).toBe(true);
    for (const type of ['image/svg+xml', 'image/avif', 'image/bmp', 'text/html', 'application/pdf', '']) expect(isPictureType(type), type).toBe(false);
  });
});

describe('countPictures', () => {
  it('counts the img tags of a field', () => {
    expect(countPictures('')).toBe(0);
    expect(countPictures('<p>text</p>')).toBe(0);
    expect(countPictures('<img src="data:image/png;base64,AAAA"><p>x</p><IMG src="data:image/png;base64,BBBB" alt="b">')).toBe(2);
  });

  it('does not count a word that only starts like the tag', () => {
    expect(countPictures('<p>an <imgx> and <image> tag</p>')).toBe(0);
  });
});

describe('dataUrlFits', () => {
  it('is true up to the limit and false one character over', () => {
    expect(dataUrlFits('x'.repeat(MAX_PICTURE_DATA_LENGTH))).toBe(true);
    expect(dataUrlFits('x'.repeat(MAX_PICTURE_DATA_LENGTH + 1))).toBe(false);
  });
});

describe('fitWithin', () => {
  it('scales a wide picture down to the side limit and keeps its shape', () => {
    expect(fitWithin(4000, 2000, 1600)).toEqual({ width: 1600, height: 800 });
  });

  it('scales a tall picture down by its height', () => {
    expect(fitWithin(1000, 3000, 1500)).toEqual({ width: 500, height: 1500 });
  });

  it('never enlarges a picture that already fits', () => {
    expect(fitWithin(300, 200, 1600)).toEqual({ width: 300, height: 200 });
  });

  it('never gives a side of less than one pixel', () => {
    expect(fitWithin(5000, 1, 100)).toEqual({ width: 100, height: 1 });
  });
});

describe('altTextFor', () => {
  it('is the file name without its folder and extension', () => {
    expect(altTextFor('screenshot 12.png')).toBe('screenshot 12');
    expect(altTextFor('C:\\temp\\Header.final.JPG')).toBe('Header.final');
    expect(altTextFor('a/b/c.webp')).toBe('c');
  });

  it('falls back to "image" when the name says nothing, and is cut at 100 characters', () => {
    expect(altTextFor('')).toBe('image');
    expect(altTextFor('.png')).toBe('image');
    expect(altTextFor(`${'x'.repeat(150)}.png`).length).toBe(100);
  });
});

describe('encodingAttempts', () => {
  it('starts with the picture at its own size, as jpeg for a photo', () => {
    expect(encodingAttempts(800, 600, 'image/jpeg')[0]).toEqual({ width: 800, height: 600, type: 'image/jpeg', quality: 0.9 });
  });

  it('tries lossless png first for a png, so a screenshot stays sharp when it fits', () => {
    const [first, second] = encodingAttempts(800, 600, 'image/png');

    expect(first).toEqual({ width: 800, height: 600, type: 'image/png' });
    expect(second.type).toBe('image/jpeg');
  });

  it('never goes over the side limit, never enlarges, and shrinks step by step down to a quarter', () => {
    const attempts = encodingAttempts(6000, 4000, 'image/png');
    const sides = attempts.map((attempt) => Math.max(attempt.width, attempt.height));

    for (const side of sides) expect(side).toBeLessThanOrEqual(MAX_PICTURE_SIDE);
    expect(sides[0]).toBe(MAX_PICTURE_SIDE);
    expect(sides[sides.length - 1]).toBeLessThan(sides[0]);
    expect(Math.min(...sides)).toBe(Math.round(MAX_PICTURE_SIDE * 0.25));
    expect(encodingAttempts(100, 50, 'image/png').every((attempt) => attempt.width <= 100 && attempt.height <= 50)).toBe(true);
  });

  it('lowers the jpeg quality before it shrinks the picture further', () => {
    const jpegs = encodingAttempts(800, 600, 'image/jpeg').filter((attempt) => attempt.width === 800);

    expect(jpegs.map((attempt) => attempt.quality)).toEqual([0.9, 0.75, 0.6]);
  });

  it('has no attempt twice in a row', () => {
    const attempts = encodingAttempts(6000, 4000, 'image/png').map((attempt) => JSON.stringify(attempt));

    attempts.forEach((attempt, index) => {
      if (index > 0) expect(attempt).not.toBe(attempts[index - 1]);
    });
  });
});

describe('picture problems', () => {
  it('each have an English text, which says the limits the same way the code has them', () => {
    const texts = en.esattoDevOps as Record<string, string>;

    for (const problem of PICTURE_PROBLEMS) {
      expect(texts[pictureProblemTextKey(problem).replace('esattoDevOps_', '')], problem).toBeTruthy();
    }
    expect(texts.pictureTooMany).toContain('{0}');
    expect(texts.pictureHint).toContain('{0}');
  });
});

describe('isPictureSource', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';

  it('accepts the form the server keeps: png, jpeg, gif or webp, base64, in any letter case', () => {
    for (const src of [png, 'data:image/jpeg;base64,/9j/4AAQ', 'data:image/gif;base64,R0lGODlh', 'data:image/webp;base64,UklGRg==', 'DATA:IMAGE/PNG;BASE64,iVBOR']) {
      expect(isPictureSource(src), src).toBe(true);
    }
  });

  it('refuses everything else, so a picture the server would drop is never shown in the editor', () => {
    const refused = [
      null,
      '',
      'https://example.com/x.png',
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      'data:image/bmp;base64,Qk0=',
      'data:image/avif;base64,AAAA',
      'data:image/png;base64,',
      'data:image/png;base64,AA AA',
      'data:image/png;base64,AA\nAA',
      'data:image/png;base64,AAAA\n',
      'data:image/png;base64,AA\u212aA', // the Kelvin sign
      'data:image/png,AAAA',
      'data:image/png;base64,AA=A',
    ];
    for (const src of refused) expect(isPictureSource(src), String(src)).toBe(false);
  });

  it('is limited to the same length as the server', () => {
    const head = 'data:image/png;base64,';

    expect(isPictureSource(head + 'A'.repeat(MAX_PICTURE_DATA_LENGTH - head.length))).toBe(true);
    expect(isPictureSource(head + 'A'.repeat(MAX_PICTURE_DATA_LENGTH - head.length + 1))).toBe(false);
  });
});

describe('dataUrlLengthOf', () => {
  it('is the length of the data: address a file of that size gets, so a file that cannot fit is not read at all', () => {
    // 3 bytes become 4 characters; the head is "data:image/png;base64,"
    expect(dataUrlLengthOf(3, 'image/png')).toBe('data:image/png;base64,'.length + 4);
    expect(dataUrlLengthOf(4, 'image/png')).toBe('data:image/png;base64,'.length + 8);
    expect(dataUrlLengthOf(0, 'image/png')).toBe('data:image/png;base64,'.length);
    expect(dataUrlLengthOf(1_000_000, 'image/jpeg')).toBe('data:image/jpeg;base64,'.length + 1_333_336);
  });
});

describe('isTooLargeToTry', () => {
  it('refuses a file so large that decoding it could freeze the browser tab, and nothing a screenshot can be', () => {
    expect(isTooLargeToTry(MAX_SOURCE_FILE_BYTES)).toBe(false);
    expect(isTooLargeToTry(MAX_SOURCE_FILE_BYTES + 1)).toBe(true);
    expect(MAX_SOURCE_FILE_BYTES).toBeGreaterThanOrEqual(20_000_000);
  });
});
