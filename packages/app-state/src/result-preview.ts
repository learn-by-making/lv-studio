/**
 * What the file preview shows of a result file: read-only, never an
 * editor. A table at most 500 rows with the number left over, text, a PDF's bytes for pdf.js, an
 * LV as titles and positions (a GAEB file read back with the app's reader). The data comes from
 * the run (`ResultFile.data`) where it is there — the bytes are not read again — else from the
 * bytes; what cannot be shown says why.
 */
import { importGaeb } from '@lv-studio/gaeb';
import { type Position, quantityOf, shortTextOf, type Title } from '@lv-studio/lv-model';
import { excelToTable } from '@lv-studio/wandler';
import type { ResultFile } from './result-files.js';

/** Rows a table preview shows at most (an assumption: 500). */
export const PREVIEW_MAX_ROWS = 500;
/** Characters a text preview shows at most. */
export const PREVIEW_MAX_TEXT = 200_000;

/** One position as the LV preview shows it. */
export interface PreviewPosition {
  /** The position's key, to find its marks (a Schätzpreis). */
  key?: string;
  oz: string;
  title: string;
  shortText: string;
  quantity: number | null;
  unit: string;
  unitPrice: number | null;
  total: number | null;
}

/** A title as the LV preview shows it: its full hierarchical OZ (`1.01`), as the LV grid does. */
export interface PreviewTitle {
  key: string;
  oz: string;
  name: string;
}

/**
 * The full OZ of a title: the OZ of its first position without the last part (`1.01.0010` → `1.01`),
 * else its key, which is the whole path since gbn/23.
 */
function titleOzOf(key: string, positions: readonly Pick<Position, 'oz' | 'title'>[]): string {
  const first = positions.find((p) => p.title === key)?.oz;
  const cut = first ? first.lastIndexOf('.') : -1;
  return first && cut > 0 ? first.slice(0, cut) : key;
}

export type Preview =
  | { kind: 'table'; header: string[]; rows: string[][]; more: number }
  | { kind: 'text'; text: string; more: number }
  | { kind: 'pdf'; bytes: Uint8Array }
  | { kind: 'lv'; name: string; titles: PreviewTitle[]; positions: PreviewPosition[]; more: number }
  | { kind: 'none'; reason: string };

/**
 * A search in a preview: the rows of a table, the lines of a text that hold `query` (case ignored, in
 * German; an umlaut is taken as typed), with the number of hits and where each kept row or line stood
 * (`at`, counted from 0 in the preview), so a sheet keeps its row numbers and a text its line numbers.
 * Only what the preview shows is searched (not the rest of the file, `more`). Null for a kind that has
 * no such search (a PDF, an LV, nothing to show) and for an empty query: the preview stays as it is.
 */
export function searchPreview(preview: Preview, query: string): { preview: Preview; hits: number; at: number[] } | null {
  const q = query.trim().toLocaleLowerCase('de');
  if (q === '') return null;
  const holds = (text: string) => text.toLocaleLowerCase('de').includes(q);
  if (preview.kind === 'table') {
    const at = preview.rows.flatMap((r, i) => (r.some(holds) ? [i] : []));
    return { preview: { ...preview, rows: at.map((i) => preview.rows[i] as string[]) }, hits: at.length, at };
  }
  if (preview.kind === 'text') {
    const lines = preview.text.split('\n');
    const at = lines.flatMap((l, i) => (holds(l) ? [i] : []));
    return { preview: { ...preview, text: at.map((i) => lines[i]).join('\n') }, hits: at.length, at };
  }
  return null;
}

function tablePreview(header: string[], rows: string[][]): Preview {
  return { kind: 'table', header, rows: rows.slice(0, PREVIEW_MAX_ROWS), more: Math.max(0, rows.length - PREVIEW_MAX_ROWS) };
}

function textPreview(text: string): Preview {
  return { kind: 'text', text: text.slice(0, PREVIEW_MAX_TEXT), more: Math.max(0, text.length - PREVIEW_MAX_TEXT) };
}

/** The LV preview: live positions only, the price total only where quantity and price are known. */
export function lvPreview(name: string, titles: readonly Title[], positions: readonly Position[]): Preview {
  const live = positions.filter((p) => !p.flags?.isRemoved);
  const rows = live.slice(0, PREVIEW_MAX_ROWS).map((p): PreviewPosition => {
    const missing = (p as { quantityMissing?: boolean }).quantityMissing === true;
    const quantity = missing ? null : quantityOf(p);
    const total = quantity !== null && p.unitPrice !== null ? Math.round(quantity * p.unitPrice * 100) / 100 : null;
    return { key: p.key, oz: p.oz, title: p.title, shortText: shortTextOf(p), quantity, unit: p.unit, unitPrice: p.unitPrice, total };
  });
  return { kind: 'lv', name, titles: titles.map((t) => ({ key: t.key, oz: titleOzOf(t.key, live), name: t.name })), positions: rows, more: Math.max(0, live.length - PREVIEW_MAX_ROWS) };
}

const decode = (b: Uint8Array) => new TextDecoder().decode(b);

/** The preview of a result file. Never throws: a file that cannot be shown gives the reason. */
export async function previewOf(file: Pick<ResultFile, 'name' | 'kind' | 'bytes' | 'data'>): Promise<Preview> {
  const d = file.data;
  const kind = file.kind.toLowerCase();
  // A PDF is shown as the PDF, even when it was written from an LV.
  if (kind === 'pdf') return { kind: 'pdf', bytes: file.bytes };
  if (d?.kind === 'table') return tablePreview(d.header, d.rows);
  if (d?.kind === 'lv') return lvPreview(d.name, d.titles, d.positions);
  if (/^x8[1-6]$/.test(kind)) {
    try {
      const read = importGaeb(decode(file.bytes), file.name);
      return lvPreview(file.name, read.titles, read.positions);
    } catch {
      return textPreview(decode(file.bytes));
    }
  }
  if (d?.kind === 'text') return textPreview(d.text);
  if (kind === 'xlsx') {
    const r = await excelToTable(file.bytes);
    if (!r.ok) return { kind: 'none', reason: `Die Tabelle lässt sich nicht lesen: ${r.fehler}` };
    const t = r.ergebnis;
    const cell = (c: unknown) => (c === null || c === undefined ? '' : String(c));
    return tablePreview(
      t.spalten.map((c) => (c.einheit ? `${c.label} [${c.einheit}]` : c.label)),
      t.zeilen.map((z) => t.spalten.map((c) => cell(z[c.key]))),
    );
  }
  if (/^(txt|csv|xml|json|ifc|md)$/.test(kind)) return textPreview(decode(file.bytes));
  return { kind: 'none', reason: `Für .${kind}-Dateien gibt es keine Vorschau; herunterladen und im passenden Programm öffnen.` };
}

/** A small picture of a preview for the tile under the node: a few rows, lines or positions. */
export type Thumbnail =
  | { kind: 'table'; rows: string[][] }
  | { kind: 'text'; lines: string[] }
  | { kind: 'lv'; lines: string[]; count: number }
  | { kind: 'pdf' }
  | { kind: 'none' };

export function thumbnailOf(p: Preview): Thumbnail {
  if (p.kind === 'table') return { kind: 'table', rows: [p.header, ...p.rows].slice(0, 4).map((r) => r.slice(0, 4)) };
  if (p.kind === 'text') return { kind: 'text', lines: p.text.split(/\r?\n/).filter((l) => l.trim() !== '').slice(0, 4).map((l) => l.slice(0, 60)) };
  if (p.kind === 'lv') return { kind: 'lv', lines: p.positions.slice(0, 3).map((x) => `${x.oz} ${x.shortText}`.slice(0, 60)), count: p.positions.length + p.more };
  if (p.kind === 'pdf') return { kind: 'pdf' };
  return { kind: 'none' };
}

/** The tile's picture straight from a file's run data, without reading bytes; a PDF is drawn later, lazily. */
export function thumbnailOfFile(file: Pick<ResultFile, 'kind' | 'data'>): Thumbnail {
  if (file.kind.toLowerCase() === 'pdf') return { kind: 'pdf' };
  const d = file.data;
  if (d?.kind === 'table') return thumbnailOf(tablePreview(d.header, d.rows));
  if (d?.kind === 'text') return thumbnailOf(textPreview(d.text));
  if (d?.kind === 'lv') return thumbnailOf(lvPreview(d.name, d.titles, d.positions));
  return file.kind.toLowerCase() === 'pdf' ? { kind: 'pdf' } : { kind: 'none' };
}
