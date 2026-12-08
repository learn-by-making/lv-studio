import { type XlsxWriteSheet, writeXlsx } from '@lv-studio/datei';
import { distance, gaussArea } from '../view/geometry.js';
import type { Point } from '../view/types.js';
import type { Calibration } from '../quantities/calibration.js';
import { germanNumber } from '../quantities/count.js';
import type { SnapKind } from './snap.js';

/**
 * Markups of the PDF tool: what the planner draws on a plan — a polyline (length), a
 * polygon (area), count marks, a text — and the list they make. Pure: the viewer only collects
 * points; what a markup measures is answered here, with its formula in words.
 *
 * **No calibration, no quantity**, as for every measurement in this package: a markup on an
 * uncalibrated page is kept and listed, its value stays empty and the row says why. Missing is
 * never zero.
 */

export type MarkupKind = 'strecke' | 'flaeche' | 'zaehlen' | 'text';

export interface Markup {
  id: string;
  seite: number;
  art: MarkupKind;
  /** Page units (PDF points, y up), as the vector model has them. */
  punkte: Point[];
  /** How each point was set: snapped (and to what) or free. Same length as `punkte`. */
  fang: (SnapKind | null)[];
  /** The planner's name for it („Sockelleiste Flur", „Bodentank"). */
  bezeichnung: string;
  /** Free note; for `text` the text itself. */
  notiz: string;
  /** The LV position it measures (the link Markup → Position), as the planner typed it. */
  oz?: string;
  /** The room or place it belongs to (`0.21`), as the planner typed it. */
  raum?: string;
  /** Count marks: the symbol the planner placed (one of `ZAEHL_SYMBOLE`); empty = ring. */
  symbol?: string;
}

export interface MarkupRow {
  id: string;
  seite: number;
  art: MarkupKind;
  bezeichnung: string;
  /** Count marks: their number; otherwise 1. */
  anzahl: number;
  /** `null`: not measurable (no calibration, too few points) — the reason is in `grund`. */
  wert: number | null;
  einheit: 'm' | 'm²' | 'St' | '';
  formel: string;
  grund: string | null;
  notiz: string;
  oz: string;
  raum: string;
}

export const KIND_WORD: Record<MarkupKind, string> = {
  strecke: 'Strecke',
  flaeche: 'Fläche',
  zaehlen: 'Zählen',
  text: 'Text',
};

function snapSentence(m: Markup): string {
  const n = m.fang.filter((f) => f !== null).length;
  if (m.punkte.length === 0) return '';
  if (n === m.punkte.length) return '; alle Punkte gefangen';
  if (n === 0) return '; Punkte frei gesetzt, nicht gefangen';
  return `; ${n} von ${m.punkte.length} Punkten gefangen`;
}

/** The value of one markup on its page's calibration. */
export function markupRow(m: Markup, cal: Calibration | null | undefined): MarkupRow {
  const base = { id: m.id, seite: m.seite, art: m.art, bezeichnung: m.bezeichnung, notiz: m.notiz, oz: m.oz ?? '', raum: m.raum ?? '' };
  if (m.art === 'text') return { ...base, anzahl: 1, wert: null, einheit: '', formel: 'Text, keine Menge', grund: null };
  if (m.art === 'zaehlen') {
    const n = m.punkte.length;
    return { ...base, anzahl: n, wert: n, einheit: 'St', formel: `${n} Zählmarken auf Seite ${m.seite}`, grund: null };
  }
  const without = (reason: string): MarkupRow => ({ ...base, anzahl: 1, wert: null, einheit: m.art === 'flaeche' ? 'm²' : 'm', formel: '', grund: reason });
  if (!cal || cal.seite !== m.seite) return without(`Seite ${m.seite} ist nicht kalibriert; ohne Maßstab keine Menge.`);
  if (!cal.bestaetigt) return without(`Der Maßstab von Seite ${m.seite} ist nur vorgeschlagen, nicht bestätigt.`);
  if (m.art === 'strecke') {
    if (m.punkte.length < 2) return without('Eine Strecke braucht mindestens zwei Punkte.');
    let units = 0;
    for (let i = 1; i < m.punkte.length; i += 1) units += distance(m.punkte[i - 1] as Point, m.punkte[i] as Point);
    const value = units * cal.meterJeEinheit;
    return {
      ...base,
      anzahl: 1,
      wert: value,
      einheit: 'm',
      formel: `Strecke über ${m.punkte.length} Punkte, Seite ${m.seite}, ${cal.satz}${snapSentence(m)}`,
      grund: null,
    };
  }
  if (m.punkte.length < 3) return without('Eine Fläche braucht mindestens drei Punkte.');
  const value = Math.abs(gaussArea(m.punkte)) * cal.meterJeEinheit * cal.meterJeEinheit;
  return {
    ...base,
    anzahl: 1,
    wert: value,
    einheit: 'm²',
    formel: `Fläche aus ${m.punkte.length} Eckpunkten (Gaußsche Trapezformel), Seite ${m.seite}, ${cal.satz}${snapSentence(m)}`,
    grund: null,
  };
}

export function markupRows(markups: readonly Markup[], calibrations: ReadonlyMap<number, Calibration>): MarkupRow[] {
  return markups.map((m) => markupRow(m, calibrations.get(m.seite)));
}

/** Sums per name and unit — what a takeoff hands on. Rows without a value are counted apart. */
export function markupSums(lines: readonly MarkupRow[]): { bezeichnung: string; einheit: string; summe: number; zeilen: number; ohneWert: number }[] {
  const m = new Map<string, { bezeichnung: string; einheit: string; summe: number; zeilen: number; ohneWert: number }>();
  for (const z of lines) {
    if (z.art === 'text') continue;
    const k = `${z.bezeichnung}|${z.einheit}`;
    const e = m.get(k) ?? { bezeichnung: z.bezeichnung, einheit: z.einheit, summe: 0, zeilen: 0, ohneWert: 0 };
    e.zeilen += 1;
    if (z.wert === null) e.ohneWert += 1;
    else e.summe += z.wert;
    m.set(k, e);
  }
  return [...m.values()];
}

const HEADER = ['Nr.', 'Seite', 'Art', 'Bezeichnung', 'OZ', 'Raum', 'Anzahl', 'Menge', 'Einheit', 'Rechenweg', 'Warum keine Menge', 'Notiz'] as const;

/** The markup list as an Excel workbook: one sheet „Markups", one „Summen". Empty values stay empty. */
export function markupsXlsx(lines: readonly MarkupRow[], fileName: string): Uint8Array {
  const list: XlsxWriteSheet = {
    name: 'Markups',
    zeilen: [
      [`Markups aus ${fileName}`],
      [...HEADER],
      ...lines.map((z, i) => [
        i + 1,
        z.seite,
        KIND_WORD[z.art],
        z.bezeichnung,
        z.oz,
        z.raum,
        z.anzahl,
        z.wert === null ? null : Math.round(z.wert * 1000) / 1000,
        z.einheit,
        z.formel,
        z.grund ?? '',
        z.notiz,
      ]),
    ],
    kopfzeile: 2,
  };
  const sums: XlsxWriteSheet = {
    name: 'Summen',
    zeilen: [
      ['Bezeichnung', 'Summe', 'Einheit', 'Markups', 'davon ohne Menge'],
      ...markupSums(lines).map((s) => [s.bezeichnung, Math.round(s.summe * 1000) / 1000, s.einheit, s.zeilen, s.ohneWert]),
    ],
  };
  return writeXlsx([list, sums]);
}

/** The same as CSV (semicolon, decimal comma), for programs that read no Excel. */
export function markupsCsv(lines: readonly MarkupRow[]): string {
  const field = (v: string | number | null) => {
    if (v === null) return '';
    const s = typeof v === 'number' ? germanNumber(v, 3) : v;
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = HEADER.join(';');
  const rows = lines.map((z, i) =>
    [i + 1, z.seite, KIND_WORD[z.art], z.bezeichnung, z.oz, z.raum, z.anzahl, z.wert, z.einheit, z.formel, z.grund ?? '', z.notiz].map((v) => field(v as string | number | null)).join(';'),
  );
  return `﻿${[header, ...rows].join('\r\n')}\r\n`;
}
