/**
 * The library as a file: JSON with the marker `lvstudio-bibliothek/1` (`/2` once it holds a
 * Positionsvorlage, KA6.4; `/3` once it holds a Legende or a field written out, NE13), read back only
 * after validation, and an XLSX overview for people.
 *
 * A file of a newer format is refused with a message rather than half-read:
 * fields this build does not know would be dropped on the next save. A file
 * with one broken entry is refused whole, with every reason — a library that
 * silently lost an entry is worse than one that did not open.
 */

import { type XlsxWriteSheet, writeXlsx } from '@lv-studio/datei';
import { POSITION_KIND_LABEL, type PositionKind } from '@lv-studio/lv-model';
import {
  LIBRARY_FORMAT,
  LIBRARY_FORMAT_2,
  LIBRARY_FORMAT_3,
  type Library,
  type LibraryFormat,
  libraryFormatOf,
  type LibraryPosition,
  type Entry,
  positionsOf,
} from './library.js';
import { stlbReferenceText } from './stlb.js';

export interface LibraryFile {
  format: LibraryFormat;
  /** When the file was written (given by the caller). */
  geschrieben: string;
  eintraege: Entry[];
}

export function writeLibrary(library: Library, written: string): string {
  const file: LibraryFile = {
    format: libraryFormatOf(library),
    geschrieben: written,
    eintraege: library.eintraege,
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export type LibraryRead =
  | { ok: true; bibliothek: Library; geschrieben: string | null }
  | { ok: false; fehler: string; gruende: string[] };

const isText = (v: unknown): v is string => typeof v === 'string';
const ENTRY_KINDS = new Set(['lv', 'position', 'textbaustein']);
/** `/2` adds the Positionsvorlage; a `/1` file holds none. */
const ENTRY_KINDS_2 = new Set([...ENTRY_KINDS, 'positionsvorlage']);
/** `/3` adds the Legende and a field written out (NE13). */
const ENTRY_KINDS_3 = new Set([...ENTRY_KINDS_2, 'legende']);
const POSITION_KINDS = new Set<string>(['normal', 'bedarf', 'wahl', 'zulage', 'text']);

function checkPosition(p: unknown, where: string, reasons: string[]): void {
  if (typeof p !== 'object' || p === null) {
    reasons.push(`${where}: keine Position.`);
    return;
  }
  const x = p as Record<string, unknown>;
  for (const f of ['oz', 'titel', 'titelName', 'kurztext', 'langtext', 'einheit']) {
    if (!isText(x[f])) reasons.push(`${where}: Feld „${f}" fehlt oder ist kein Text.`);
  }
  if (!isText(x.art) || !POSITION_KINDS.has(x.art)) reasons.push(`${where}: Positionsart unbekannt.`);
  if (x.stlb !== undefined && (typeof x.stlb !== 'object' || x.stlb === null)) {
    reasons.push(`${where}: STLB-Verweis ungültig.`);
  }
}

/** A part of a Positionsvorlage: text, `{ field }` or `{ unit }` with a name; from `/3` on also `{ field, writtenOut: true }`. */
function isPiece(t: unknown, version: number): boolean {
  if (typeof t === 'string') return true;
  if (typeof t !== 'object' || t === null) return false;
  const x = t as Record<string, unknown>;
  const keys = Object.keys(x);
  if (version >= 3 && keys.length === 2 && x.writtenOut === true) return isText(x.field) && x.field !== '';
  return keys.length === 1 && ((isText(x.field) && x.field !== '') || (isText(x.unit) && x.unit !== ''));
}

/** A line of a Legende: an abbreviation and a word, both text. */
function isLegendLine(z: unknown): boolean {
  if (typeof z !== 'object' || z === null) return false;
  const x = z as Record<string, unknown>;
  return isText(x.kurz) && x.kurz.trim() !== '' && isText(x.wort) && x.wort.trim() !== '';
}

function checkEntry(e: unknown, i: number, reasons: string[], kinds: ReadonlySet<string>, version: number): void {
  const where = `Eintrag ${i + 1}`;
  if (typeof e !== 'object' || e === null) {
    reasons.push(`${where}: kein Objekt.`);
    return;
  }
  const x = e as Record<string, unknown>;
  for (const f of ['id', 'stamm', 'gewerk', 'titel']) {
    if (!isText(x[f])) reasons.push(`${where}: Feld „${f}" fehlt oder ist kein Text.`);
  }
  if (!isText(x.art) || !kinds.has(x.art))
    reasons.push(`${where}: Art „${String(x.art)}" unbekannt.`);
  if (!Array.isArray(x.tags) || !x.tags.every(isText)) reasons.push(`${where}: Tags ungültig.`);
  if (typeof x.fassung !== 'number' || !Number.isInteger(x.fassung) || x.fassung < 1) {
    reasons.push(`${where}: Fassung ungültig.`);
  } else if (isText(x.id) && isText(x.stamm) && x.id !== `${x.stamm}@${x.fassung}`) {
    reasons.push(`${where}: Id „${x.id}" passt nicht zu Stamm und Fassung.`);
  }
  const q = x.quelle as Record<string, unknown> | undefined;
  if (!q || !isText(q.datei) || !isText(q.datum) || !isText(q.pruefsumme)) {
    reasons.push(`${where}: Quelle (Datei, Datum, Datei-ID) unvollständig.`);
  }
  if (!Array.isArray(x.produktHinweise)) reasons.push(`${where}: Produkthinweise fehlen.`);
  if (x.produktPruefung !== 'geprueft' && x.produktPruefung !== 'nurVerdacht') {
    reasons.push(`${where}: Produktprüfung ungültig.`);
  }
  const content = x.inhalt as Record<string, unknown> | undefined;
  if (!content || content.art !== x.art) {
    reasons.push(`${where}: Inhalt fehlt oder passt nicht zur Art.`);
    return;
  }
  if (content.art === 'textbaustein' && !isText(content.text)) reasons.push(`${where}: Text fehlt.`);
  if (content.art === 'position') checkPosition(content.position, `${where}, Position`, reasons);
  if (content.art === 'positionsvorlage') {
    if (!isText(content.listenart)) reasons.push(`${where}: Listenart fehlt.`);
    if (!Array.isArray(content.teile) || !content.teile.every((t) => isPiece(t, version)))
      reasons.push(`${where}: Teile der Positionsvorlage ungültig.`);
  }
  if (content.art === 'legende') {
    if (!isText(content.listenart)) reasons.push(`${where}: Listenart fehlt.`);
    if (!isText(content.spalte) || content.spalte.trim() === '') reasons.push(`${where}: Spalte der Legende fehlt.`);
    if (!Array.isArray(content.zeilen) || !content.zeilen.every(isLegendLine)) reasons.push(`${where}: Zeilen der Legende ungültig.`);
  }
  if (content.art === 'lv') {
    if (!Array.isArray(content.titel) || !Array.isArray(content.positionen)) {
      reasons.push(`${where}: Titel oder Positionen fehlen.`);
    } else {
      content.positionen.forEach((p, k) => {
        checkPosition(p, `${where}, Position ${k + 1}`, reasons);
      });
    }
  }
}

/** Read a library file. Newer formats and invalid entries are refused with reasons. */
export function readLibrary(text: string): LibraryRead {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, fehler: 'Keine Bibliotheksdatei: kein gültiges JSON.', gruende: [] };
  }
  const x = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const m = isText(x.format) ? /^lvstudio-bibliothek\/(\d+)$/.exec(x.format) : null;
  if (!m) {
    return {
      ok: false,
      fehler: `Keine Bibliotheksdatei: Kennung „${LIBRARY_FORMAT}" fehlt.`,
      gruende: [],
    };
  }
  const version = Number(m[1]);
  if (version > 3) {
    return {
      ok: false,
      fehler: `Die Bibliothek hat das neuere Format ${x.format as string}; diese Version liest bis ${LIBRARY_FORMAT_3}. Bitte mit einer neueren LV-Studio-Version öffnen — nichts gelesen, damit beim Speichern nichts verloren geht.`,
      gruende: [],
    };
  }
  if (!Array.isArray(x.eintraege)) {
    return { ok: false, fehler: 'Bibliotheksdatei ohne Einträge-Liste.', gruende: [] };
  }
  const reasons: string[] = [];
  x.eintraege.forEach((e, i) => {
    checkEntry(e, i, reasons, version === 3 ? ENTRY_KINDS_3 : version === 2 ? ENTRY_KINDS_2 : ENTRY_KINDS, version);
  });
  const ids = (x.eintraege as { id?: unknown }[]).map((e) => e?.id).filter(isText);
  const duplicate = ids.filter((id, i) => ids.indexOf(id) !== i);
  for (const id of new Set(duplicate)) reasons.push(`Id „${id}" kommt mehrfach vor.`);
  if (reasons.length > 0) {
    return {
      ok: false,
      fehler: `Bibliotheksdatei nicht gelesen: ${reasons.length} Fehler.`,
      gruende: reasons,
    };
  }
  return {
    ok: true,
    bibliothek: {
      format: version === 3 ? LIBRARY_FORMAT_3 : version === 2 ? LIBRARY_FORMAT_2 : LIBRARY_FORMAT,
      eintraege: x.eintraege as Entry[],
    },
    geschrieben: isText(x.geschrieben) ? x.geschrieben : null,
  };
}

/* ---------- XLSX overview ---------- */

const KIND_WORD: Record<Entry['art'], string> = {
  lv: 'LV',
  position: 'Position',
  textbaustein: 'Textbaustein',
  positionsvorlage: 'Positionsvorlage',
  legende: 'Legende',
};

/** Sheet „Übersicht" (one row per entry, every Fassung) and „Positionen". */
export function libraryAsXlsx(library: Library): Uint8Array {
  const overview: XlsxWriteSheet = {
    name: 'Übersicht',
    zeilen: [
      [
        'Id',
        'Art',
        'Gewerk',
        'Titel',
        'Tags',
        'Fassung',
        'Quelldatei',
        'Datum',
        'Positionen',
        'Produkthinweise',
      ],
      ...library.eintraege.map((e) => [
        e.id,
        KIND_WORD[e.art],
        e.gewerk,
        e.titel,
        e.tags.join(', '),
        e.fassung,
        e.quelle.datei,
        e.quelle.datum,
        e.art === 'textbaustein' || e.art === 'positionsvorlage' || e.art === 'legende' ? null : positionsOf(e).length,
        e.produktHinweise.length === 0
          ? e.produktPruefung === 'geprueft'
            ? 'keine'
            : 'nicht geprüft'
          : e.produktHinweise.map((h) => `${h.stelle}: ${h.namen.join(', ')}`).join('; '),
      ]),
    ],
  };
  const line = (e: Entry, p: LibraryPosition) => [
    e.id,
    p.oz,
    p.titelName,
    p.kurztext,
    p.einheit || null,
    POSITION_KIND_LABEL[p.art as PositionKind],
    p.stlb ? stlbReferenceText(p.stlb) : null,
  ];
  const positionList: XlsxWriteSheet = {
    name: 'Positionen',
    zeilen: [
      ['Eintrag', 'OZ', 'Titel', 'Kurztext', 'Einheit', 'Positionsart', 'STLB-Bau'],
      ...library.eintraege.flatMap((e) => positionsOf(e).map((p) => line(e, p))),
    ],
  };
  return writeXlsx([overview, positionList]);
}
