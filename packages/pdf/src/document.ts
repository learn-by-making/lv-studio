import { toWinAnsi, widthOf } from './metrics.js';

/**
 * A minimal PDF writer.
 *
 * Text and lines — which is all a bill of quantities needs — and, for the PDF
 * tool's comparison of two plan states, one picture (a JPEG passed through
 * unchanged) and filled boxes for a legend's colour signs. No library, because a
 * PDF generator is a large dependency with a licence question for something this
 * app uses in few places and in few shapes.
 *
 * Deliberately low-level: this file knows about bytes and offsets, and knows
 * nothing about positions or quantities. The layout lives next door.
 */

export const PAGE_WIDTH = 595;
export const PAGE_HEIGHT = 842;

export type Align = 'left' | 'right' | 'center';

export interface TextOptions {
  bold?: boolean;
  size?: number;
  align?: Align;
  /** Grey rather than black, for labels that must not compete with figures. */
  muted?: boolean;
}

interface TextOp {
  kind: 'text';
  x: number;
  y: number;
  text: string;
  bold: boolean;
  size: number;
  align: Align;
  muted: boolean;
}

interface LineOp {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed: boolean;
  width: number;
}

/**
 * A picture for a page: a baseline or progressive JPEG as it comes from a canvas, written unchanged as an image
 * XObject with `/DCTDecode`. Its size in pixels and its colours (grey or RGB) are read from its own frame header
 * (`jpegFrame`), never taken on trust.
 */
export interface PdfImage {
  jpeg: Uint8Array;
}

interface ImageOp {
  kind: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  image: PdfImage;
}

/** A filled rectangle (a colour sign in a legend); colour channels 0…1. */
interface BoxOp {
  kind: 'box';
  x: number;
  y: number;
  width: number;
  height: number;
  fill: readonly [number, number, number];
}

type Op = TextOp | LineOp | ImageOp | BoxOp;

/** What a JPEG's frame header says: its size in pixels and its number of colour components. */
export interface JpegFrame {
  width: number;
  height: number;
  components: number;
}

/**
 * The frame header (SOF0…SOF15 except DHT, JPG and DAC) of a JPEG, or `null` when the bytes are not a JPEG with one.
 * Walks the markers from the start; stops at the first frame header.
 */
export function jpegFrame(bytes: Uint8Array): JpegFrame | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1] as number;
    // fill bytes and markers without a length
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const length = ((bytes[at + 2] as number) << 8) | (bytes[at + 3] as number);
    if (length < 2) return null;
    const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame) {
      if (at + 10 > bytes.length) return null;
      const height = ((bytes[at + 5] as number) << 8) | (bytes[at + 6] as number);
      const width = ((bytes[at + 7] as number) << 8) | (bytes[at + 8] as number);
      const components = bytes[at + 9] as number;
      return width > 0 && height > 0 && components > 0 ? { width, height, components } : null;
    }
    at += 2 + length;
  }
  return null;
}

export class Page {
  readonly ops: Op[] = [];

  /**
   * Width and height in points. A4 portrait by default; the table writer
   * passes them swapped for landscape.
   */
  constructor(
    readonly number: number,
    readonly width: number = PAGE_WIDTH,
    readonly height: number = PAGE_HEIGHT,
  ) {}

  text(x: number, y: number, text: string, options: TextOptions = {}): void {
    this.ops.push({
      kind: 'text',
      x,
      y,
      text: toWinAnsi(text),
      bold: options.bold === true,
      size: options.size ?? 9,
      align: options.align ?? 'left',
      muted: options.muted === true,
    });
  }

  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    options: { dashed?: boolean; width?: number } = {},
  ): void {
    this.ops.push({
      kind: 'line',
      x1,
      y1,
      x2,
      y2,
      dashed: options.dashed === true,
      width: options.width ?? 0.6,
    });
  }

  /**
   * A picture with its top left corner at (x, y), `width` × `height` points (y from the top, as for text). The JPEG
   * must have a frame header with one (grey) or three (RGB) components; anything else is refused.
   */
  image(x: number, y: number, width: number, height: number, image: PdfImage): void {
    const frame = jpegFrame(image.jpeg);
    if (!frame) throw new Error('Das Bild ist kein JPEG mit Bildkopf.');
    if (frame.components !== 1 && frame.components !== 3) throw new Error(`Ein JPEG mit ${frame.components} Farbanteilen wird nicht geschrieben (nur Grau oder RGB).`);
    if (!(width > 0) || !(height > 0)) throw new Error('Ein Bild braucht eine Breite und eine Höhe über 0.');
    this.ops.push({ kind: 'image', x, y, width, height, image });
  }

  /** A filled rectangle with its top left corner at (x, y); `fill` is red, green, blue from 0 to 1. */
  box(x: number, y: number, width: number, height: number, fill: readonly [number, number, number]): void {
    this.ops.push({ kind: 'box', x, y, width, height, fill: fill.map((c) => Math.max(0, Math.min(1, c))) as [number, number, number] });
  }

  /**
   * A label on the left, a value on the right, joined by a dotted leader.
   *
   * The convention a German LV is read with: the eye follows the dots from the
   * item to its amount, and nothing is ambiguous about which number belongs to
   * which line.
   */
  leader(
    label: string,
    left: number,
    right: number,
    y: number,
    value: string,
    options: TextOptions = {},
  ): void {
    const size = options.size ?? 9;
    const bold = options.bold === true;
    this.text(left, y, label, options);
    const labelEnd = left + widthOf(toWinAnsi(label), bold, size) + 3;
    const valueStart = right - widthOf(toWinAnsi(value), bold, size) - 3;
    if (valueStart > labelEnd) {
      this.line(labelEnd, y + 1.5, valueStart, y + 1.5, { dashed: true, width: 0.7 });
    }
    this.text(right, y, value, { ...options, align: 'right' });
  }
}

function escapeString(text: string): string {
  return text.replace(/([\\()])/g, '\\$1');
}

function fixed(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2);
}

/** The page's content stream; `images` names each picture of the page as its resource (`/Im1` …). */
function contentOf(page: Page, images: ReadonlyMap<Op, string> = new Map()): string {
  let out = '0.6 w\n';
  for (const op of page.ops) {
    if (op.kind === 'image') {
      out += `q ${fixed(op.width)} 0 0 ${fixed(op.height)} ${fixed(op.x)} ${fixed(page.height - op.y - op.height)} cm /${images.get(op)} Do Q\n`;
      continue;
    }
    if (op.kind === 'box') {
      const [r, g, b] = op.fill.map((c) => (Math.round(c * 1000) / 1000).toString());
      out += `${r} ${g} ${b} rg ${fixed(op.x)} ${fixed(page.height - op.y - op.height)} ${fixed(op.width)} ${fixed(op.height)} re f 0 g\n`;
      continue;
    }
    if (op.kind === 'line') {
      out += op.dashed ? '[0.8 1.6] 0 d 1 J\n' : '[] 0 d 0 J\n';
      out += `${fixed(op.width)} w ${fixed(op.x1)} ${fixed(page.height - op.y1)} m ${fixed(op.x2)} ${fixed(page.height - op.y2)} l S\n`;
      continue;
    }
    const width = widthOf(op.text, op.bold, op.size);
    const x = op.align === 'right' ? op.x - width : op.align === 'center' ? op.x - width / 2 : op.x;
    out += `${op.muted ? '0.42 g ' : '0 g '}BT /${op.bold ? 'F2' : 'F1'} ${op.size} Tf `;
    out += `${fixed(x)} ${fixed(page.height - op.y)} Td (${escapeString(op.text)}) Tj ET\n`;
  }
  return out;
}

export interface DocumentInfo {
  title: string;
  producer: string;
  /**
   * Further entries of the document information dictionary, written as hex
   * strings of their UTF-8 bytes (the marker and data that let a table
   * PDF be read back without guessing). Keys must be plain PDF names.
   */
  extra?: Readonly<Record<string, string>>;
}

/** UTF-8 bytes of a text as a PDF hex string body. */
export function hexUtf8(text: string): string {
  let out = '';
  for (const byte of new TextEncoder().encode(text)) out += byte.toString(16).padStart(2, '0');
  return out.toUpperCase();
}

/** Bytes as a string of the same char codes (the writer turns each char back into its byte). */
function binary(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}

/**
 * The pages as PDF bytes.
 *
 * Uncompressed on purpose: a bill of quantities is mostly text, the saving
 * would be modest, and a file a human can open in a text editor to see what it
 * claims is worth more here than a smaller one.
 */
export function render(pages: readonly Page[], info: DocumentInfo): Uint8Array {
  const objects: string[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

  const kids: string[] = [];
  // the pictures follow the pages, one object each
  let nextImage = 5 + pages.length * 2;
  pages.forEach((page, index) => {
    const names = new Map<Op, string>();
    const xobjects: string[] = [];
    for (const op of page.ops) {
      if (op.kind !== 'image') continue;
      const frame = jpegFrame(op.image.jpeg) as JpegFrame;
      const name = `Im${names.size + 1}`;
      const id = nextImage++;
      names.set(op, name);
      xobjects.push(`/${name} ${id} 0 R`);
      objects[id] =
        `<< /Type /XObject /Subtype /Image /Width ${frame.width} /Height ${frame.height} /ColorSpace /${frame.components === 1 ? 'DeviceGray' : 'DeviceRGB'} ` +
        `/BitsPerComponent 8 /Filter /DCTDecode /Length ${op.image.jpeg.length} >>\nstream\n${binary(op.image.jpeg)}\nendstream`;
    }
    const content = contentOf(page, names);
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    kids.push(`${pageId} 0 R`);
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects.length > 0 ? ` /XObject << ${xobjects.join(' ')} >>` : ''} >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${content.length} >>\nstream\n${content}endstream`;
  });

  objects[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  const infoId = objects.length;
  let extra = '';
  for (const [key, value] of Object.entries(info.extra ?? {})) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(key)) throw new Error(`Ungültiger Info-Schlüssel „${key}“.`);
    extra += ` /${key} <${hexUtf8(value)}>`;
  }
  objects[infoId] =
    `<< /Title (${escapeString(toWinAnsi(info.title))}) /Producer (${escapeString(toWinAnsi(info.producer))})${extra} >>`;

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }

  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  const bytes = new Uint8Array(out.length);
  for (let index = 0; index < out.length; index += 1) bytes[index] = out.charCodeAt(index) & 255;
  return bytes;
}
