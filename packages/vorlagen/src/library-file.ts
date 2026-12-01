/**
 * The library as a file: JSON with the marker `lvstudio-bibliothek/1`, read
 * back only after validation, and an XLSX overview for people.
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
  type Library,
  type LibraryPosition,
  type Entry,
  positionsOf,
} from './library.js';
import { stlbReferenceText } from './stlb.js';

export interface LibraryFile {
  format: typeof LIBRARY_FORMAT;
  /** When the file was written (given by the caller). */
  geschrieben: string;
  eintraege: Entry[];
}

export function writeLibrary(library: Library, written: string): string {
  const file: LibraryFile = {
    format: LIBRARY_FORMAT,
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

function checkEntry(e: unknown, i: number, reasons: string[]): void {
  const where = `Eintrag ${i + 1}`;
  if (typeof e !== 'object' || e === null) {
    reasons.push(`${where}: kein Objekt.`);
    return;
  }
  const x = e as Record<string, unknown>;
  for (const f of ['id', 'stamm', 'gewerk', 'titel']) {
    if (!isText(x[f])) reasons.push(`${where}: Feld „${f}" fehlt oder ist kein Text.`);
  }
  if (!isText(x.art) || !ENTRY_KINDS.has(x.art))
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
  if (version > 1) {
    return {
      ok: false,
      fehler: `Die Bibliothek hat das neuere Format ${x.format as string}; diese Version liest ${LIBRARY_FORMAT}. Bitte mit einer neueren LV-Studio-Version öffnen — nichts gelesen, damit beim Speichern nichts verloren geht.`,
      gruende: [],
    };
  }
  if (!Array.isArray(x.eintraege)) {
    return { ok: false, fehler: 'Bibliotheksdatei ohne Einträge-Liste.', gruende: [] };
  }
  const reasons: string[] = [];
  x.eintraege.forEach((e, i) => {
    checkEntry(e, i, reasons);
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
    bibliothek: { format: LIBRARY_FORMAT, eintraege: x.eintraege as Entry[] },
    geschrieben: isText(x.geschrieben) ? x.geschrieben : null,
  };
}

/* ---------- XLSX overview ---------- */

const KIND_WORD: Record<Entry['art'], string> = {
  lv: 'LV',
  position: 'Position',
  textbaustein: 'Textbaustein',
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
        e.art === 'textbaustein' ? null : positionsOf(e).length,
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
