// Pictures pasted or dropped into a ticket's rich text: what is allowed, and how a picture is made to fit. They are kept inside the
// ticket as data: addresses, so the server's limits (DevOpsConstants.MaxImageDataLength / MaxImagesPerField) are the rules here too; a
// test compares them, because the server drops what is over them without saying so. Pure; the canvas work is in picture-paste.tiptap-api.ts.

/** The kinds of picture the server keeps (HtmlRichTextSanitizer): anything else is removed on save. */
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

/** The longest data: address the server keeps for one picture (about 2 MB of picture). */
export const MAX_PICTURE_DATA_LENGTH = 2_800_000;

/** The most pictures the server keeps in one field; it drops the rest. */
export const MAX_PICTURES_PER_FIELD = 5;

/** A picture wider or taller than this is scaled down: more than a ticket panel can show, and it keeps the ticket light. */
export const MAX_PICTURE_SIDE = 1600;

export const isPictureType = (type: string): boolean => (PICTURE_TYPES as readonly string[]).includes(type.toLowerCase());

/** How many pictures the HTML of a field holds. */
export const countPictures = (html: string): number => (html.match(/<img\b/gi) ?? []).length;

export const dataUrlFits = (dataUrl: string): boolean => dataUrl.length <= MAX_PICTURE_DATA_LENGTH;

/** A file larger than this is not even tried: reading and decoding it could freeze the tab. No screenshot comes near it. */
export const MAX_SOURCE_FILE_BYTES = 50_000_000;

export const isTooLargeToTry = (bytes: number): boolean => bytes > MAX_SOURCE_FILE_BYTES;

/** How long the data: address of a file of `bytes` bytes is (3 bytes make 4 characters), known without reading the file. */
export const dataUrlLengthOf = (bytes: number, type: string): number => `data:${type};base64,`.length + 4 * Math.ceil(bytes / 3);

// The form the server keeps (HtmlRichTextSanitizer.PictureSource): ASCII only, one of the four types, base64 with at most two = at the end.
const PICTURE_SOURCE = new RegExp(`^data:image/(${PICTURE_TYPES.map((type) => type.replace('image/', '')).join('|')});base64,[A-Za-z0-9+/]+={0,2}$`, 'i');

/** Whether an `<img src>` is a picture the server would keep: the editor shows no other, so nothing is shown that vanishes on save. */
export const isPictureSource = (src: string | null): boolean => src !== null && src.length <= MAX_PICTURE_DATA_LENGTH && PICTURE_SOURCE.test(src);

/** The size with the longer side at most `maxSide`, in the same shape. A picture that already fits keeps its size. */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A picture's alternative text: its file name without folder and extension ("image" when that says nothing), at most 100 characters. */
export function altTextFor(fileName: string): string {
  const name = (fileName.split(/[\\/]/).pop() ?? '').replace(/\.[A-Za-z0-9]+$/, '').trim();
  return name === '' ? 'image' : Array.from(name).slice(0, 100).join('');
}

/** One way of encoding a picture: at this size, as this type; `quality` (0-1) applies to jpeg only. */
export interface EncodingAttempt {
  width: number;
  height: number;
  type: 'image/png' | 'image/jpeg';
  quality?: number;
}

const SHRINK_STEPS = [1, 0.75, 0.5, 0.35, 0.25];
const JPEG_QUALITIES = [0.9, 0.75, 0.6];

/**
 * The ways to try, best first, until one gives a data: address within the limit: the picture at its own size (kept within the side
 * limit), lossless png first for a png and then jpeg from good to coarser, then the same at three quarters, a half, and so on down to a
 * quarter. The first that fits wins, so a small picture is never degraded.
 */
export function encodingAttempts(width: number, height: number, sourceType: string): EncodingAttempt[] {
  const start = fitWithin(width, height, MAX_PICTURE_SIDE);
  const seen = new Set<string>();
  const attempts: EncodingAttempt[] = [];

  const add = (attempt: EncodingAttempt) => {
    const key = JSON.stringify(attempt);
    if (seen.has(key)) return;
    seen.add(key);
    attempts.push(attempt);
  };

  for (const step of SHRINK_STEPS) {
    const size = fitWithin(Math.round(start.width * step), Math.round(start.height * step), MAX_PICTURE_SIDE);
    if (sourceType.toLowerCase() === 'image/png') add({ ...size, type: 'image/png' });
    for (const quality of JPEG_QUALITIES) add({ ...size, type: 'image/jpeg', quality });
  }

  return attempts;
}

/** Why a picture was not added; each has a text (`esattoDevOps_picture<Problem>`) the rich text input shows. */
export const PICTURE_PROBLEMS = ['NotPicture', 'TooMany', 'TooBig', 'Unreadable'] as const;

export type PictureProblem = (typeof PICTURE_PROBLEMS)[number];

export const pictureProblemTextKey = (problem: PictureProblem): string => `esattoDevOps_picture${problem}`;

/** The event the picture extension raises (bubbling out of the editor) when it could not add a picture. */
export const PICTURE_PROBLEM_EVENT = 'esatto-picture-problem';
