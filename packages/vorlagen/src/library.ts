/**
 * Vorlagenbibliothek (Spur 03): the office's standard LVs, single positions and
 * text blocks as a library.
 *
 * What the library is *not*: a source of standard texts. growbyneed ships no
 * entry — every entry comes from a file the office imported, and the entry
 * says which file, from when, with which checksum. A new import of the same
 * source is a new Fassung; the old one stays (a position taken from it keeps
 * pointing at the words it was taken from).
 *
 * A library holds no quantities and no prices: a template describes work, the
 * project measures and prices it. What an import drops for that reason is
 * reported, never silently gone.
 *
 * Product names are **flagged, never stripped**: the caller passes a check
 * (the Produkte Spur's, wired later); without it only the visible suspicion
 * (product heading word, ®/™) is flagged and the entry says it was not
 * checked properly.
 */

import { crc32 } from '@lv-studio/datei';
import { importGaeb } from '@lv-studio/gaeb';
import {
  kindOf,
  longTextOf,
  looksLikeProduct,
  type Position,
  type PositionKind,
  shortTextOf,
} from '@lv-studio/lv-model';
import { ozKey, tokens } from '@lv-studio/lv-vergleich';
import { assignLvColumns, type ConvertedTable, type CellValue } from '@lv-studio/wandler';
import { type StlbReference, stlbFromGaeb } from './stlb.js';

export type EntryKind = 'lv' | 'position' | 'textbaustein';

export interface LibrarySource {
  /** File name as imported. */
  datei: string;
  /** Date of the import (ISO, `YYYY-MM-DD` or full timestamp) — given by the caller, never `now()` in here. */
  datum: string;
  /** CRC-32 of the file text, hex. Same checksum = same source, no new Fassung. */
  pruefsumme: string;
}

export interface LibraryTitle {
  key: string;
  name: string;
}

export interface LibraryPosition {
  /** OZ as the source had it. */
  oz: string;
  /** Title key in the source. */
  titel: string;
  titelName: string;
  kurztext: string;
  langtext: string;
  /** Empty when the source had none — never „psch". */
  einheit: string;
  art: PositionKind;
  wahlGruppe?: string;
  /** Opaque STLB-Bau reference, read from the file or entered by the planner (see stlb.ts). */
  stlb?: StlbReference;
}

export type Content =
  | { art: 'lv'; titel: LibraryTitle[]; positionen: LibraryPosition[] }
  | { art: 'position'; position: LibraryPosition }
  | { art: 'textbaustein'; text: string };

/** A product name a check found in an entry. Reported, the text is unchanged. */
export interface ProductHint {
  /** OZ of the position, or „Text" for a text block. */
  stelle: string;
  namen: string[];
  /** `pruefung`: the caller's check found it. `verdacht`: only a heading word or ®/™ is visible. */
  art: 'pruefung' | 'verdacht';
}

export interface Entry {
  /** `<stamm>@<fassung>`, unique in a library. */
  id: string;
  /** Lineage: the same source over all its Fassungen. */
  stamm: string;
  art: EntryKind;
  gewerk: string;
  titel: string;
  tags: string[];
  quelle: LibrarySource;
  /** 1, 2, 3 … per `stamm`. */
  fassung: number;
  inhalt: Content;
  produktHinweise: ProductHint[];
  /** `geprueft`: the caller's check ran. `nurVerdacht`: no check was given. */
  produktPruefung: 'geprueft' | 'nurVerdacht';
}

export const LIBRARY_FORMAT = 'lvstudio-bibliothek/1' as const;

export interface Library {
  format: typeof LIBRARY_FORMAT;
  eintraege: Entry[];
}

export function emptyLibrary(): Library {
  return { format: LIBRARY_FORMAT, eintraege: [] };
}

/** The product check the caller provides (e.g. built on produkte's name finder). */
export type ProductCheckResult = (text: string) => { namen: string[] };

export interface ImportOptions {
  gewerk: string;
  /** Date of the import; required — the library does not read the clock. */
  datum: string;
  /** Title of the entry; default the project name of the file (LV) or the short text (position). */
  titel?: string;
  tags?: readonly string[];
  /** `lv` (default): one entry for the file. `position`: one entry per position. */
  als?: 'lv' | 'position';
  pruefeProdukte?: ProductCheckResult;
}

export interface ImportResult {
  bibliothek: Library;
  /** Entries added by this import (new Fassungen included). */
  neu: Entry[];
  /** German sentences: what was dropped, what is a new Fassung, what was already there. */
  meldungen: string[];
}

/* ---------- helpers ---------- */

const enc = new TextEncoder();

export function checksum(text: string): string {
  return crc32(enc.encode(text)).toString(16).padStart(8, '0');
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'eintrag'
  );
}

/** The lineage of an entry: same art + same file name (+ OZ for single positions). */
export function masterOf(kindValue: EntryKind, file: string, part?: string): string {
  return [kindValue, slug(file.replace(/\.[^.]+$/, '')), ...(part ? [slug(part)] : [])].join(':');
}

function visibleSuspicion(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n/)) {
    if (/[®™]/.test(line) || looksLikeProduct(line)) out.push(line.trim());
  }
  return out;
}

function productHintsFor(
  spot: string,
  text: string,
  checkOne: ProductCheckResult | undefined,
): ProductHint | null {
  if (checkOne) {
    const names = [...new Set(checkOne(text).namen)];
    return names.length > 0 ? { stelle: spot, namen: names, art: 'pruefung' } : null;
  }
  const suspicion = visibleSuspicion(text);
  return suspicion.length > 0 ? { stelle: spot, namen: suspicion, art: 'verdacht' } : null;
}

function hintsForContent(content: Content, checkOne: ProductCheckResult | undefined): ProductHint[] {
  const out: ProductHint[] = [];
  const add = (h: ProductHint | null) => {
    if (h) out.push(h);
  };
  if (content.art === 'textbaustein') add(productHintsFor('Text', content.text, checkOne));
  else {
    const list = content.art === 'lv' ? content.positionen : [content.position];
    for (const p of list) add(productHintsFor(p.oz, `${p.kurztext}\n${p.langtext}`, checkOne));
  }
  return out;
}

function versionsOf(library: Library, master: string): Entry[] {
  return library.eintraege.filter((e) => e.stamm === master).sort((a, b) => a.fassung - b.fassung);
}

/**
 * Add an entry as the next Fassung of its lineage. Same checksum as the latest
 * Fassung = nothing added (the same file read twice is not a new version).
 */
function addEntry(
  library: Library,
  raw: Omit<Entry, 'id' | 'fassung'>,
  messages: string[],
): { bib: Library; eintrag: Entry | null } {
  const existing = versionsOf(library, raw.stamm);
  const last = existing.at(-1);
  if (last && last.quelle.pruefsumme === raw.quelle.pruefsumme) {
    messages.push(
      `„${raw.titel}": ${raw.quelle.datei} ist unverändert (gleiche Datei-ID wie Fassung ${last.fassung}) — keine neue Fassung.`,
    );
    return { bib: library, eintrag: null };
  }
  const versionValue = (last?.fassung ?? 0) + 1;
  const entry: Entry = { ...raw, id: `${raw.stamm}@${versionValue}`, fassung: versionValue };
  if (last) {
    messages.push(
      `„${raw.titel}": neue Fassung ${versionValue} aus ${raw.quelle.datei}; Fassung ${last.fassung} bleibt erhalten.`,
    );
  }
  return { bib: { ...library, eintraege: [...library.eintraege, entry] }, eintrag: entry };
}

function fromPosition(p: Position, titleName: string, stlb?: StlbReference): LibraryPosition {
  const kindValue = kindOf(p);
  return {
    ...(stlb ? { stlb } : {}),
    oz: p.oz,
    titel: p.title,
    titelName: titleName,
    kurztext: shortTextOf(p),
    langtext: longTextOf(p),
    einheit: p.unit,
    art: kindValue,
    ...(kindValue === 'wahl' && p.alternativeGroup ? { wahlGruppe: p.alternativeGroup } : {}),
  };
}

function productMessage(entries: readonly Entry[], messages: string[]): void {
  for (const e of entries) {
    if (e.produktHinweise.length === 0) continue;
    const spots = e.produktHinweise.map((h) => `${h.stelle}: ${h.namen.join(', ')}`).join('; ');
    messages.push(
      e.produktPruefung === 'geprueft'
        ? `„${e.titel}": Produktnamen gefunden (${spots}) — markiert, nicht entfernt.`
        : `„${e.titel}": Verdacht auf Produktnamen (${spots}) — ohne Produktprüfung nur am Stichwort erkannt, nicht entfernt.`,
    );
  }
}

/* ---------- import: GAEB ---------- */

/**
 * Import a GAEB X83/X82 file into the library (through `importGaeb`).
 * Quantities and prices are not taken over — the count is reported.
 */
export function importGaebLibrary(
  library: Library,
  xml: string,
  file: string,
  options: ImportOptions,
): ImportResult {
  const imp = importGaeb(xml, file);
  const messages: string[] = [];
  const titleName = new Map(imp.titles.map((t) => [t.key, t.name]));
  const missing = new Set(imp.missingQuantity);
  const withQuantity = imp.positions.filter((p) => !missing.has(p.key)).length;
  const withPrice = imp.positions.filter((p) => p.unitPrice != null).length;
  if (withQuantity > 0 || withPrice > 0) {
    messages.push(
      `${file}: ${withQuantity} Mengen und ${withPrice} Einheitspreise nicht übernommen — eine Vorlage beschreibt die Leistung, Menge und Preis kommen aus dem Projekt.`,
    );
  }
  if (imp.missingUnit.length > 0) {
    messages.push(`${file}: ${imp.missingUnit.length} Position(en) ohne Einheit — bleibt leer.`);
  }
  const source: LibrarySource = { datei: file, datum: options.datum, pruefsumme: checksum(xml) };
  // STLB-Bau references, where the file carries them (structure per the GAEB XSD, see stlb.ts).
  const stlb = stlbFromGaeb(xml, imp);
  messages.push(...stlb.meldungen);
  const positionList = imp.positions.map((p) =>
    fromPosition(p, titleName.get(p.title) ?? p.title, stlb.verweise[p.key]),
  );
  const checkResult = options.pruefeProdukte ? 'geprueft' : 'nurVerdacht';
  const tagList = [...new Set((options.tags ?? []).map((t) => t.trim()).filter(Boolean))];

  let current = library;
  const fresh: Entry[] = [];
  if ((options.als ?? 'lv') === 'lv') {
    const content: Content = {
      art: 'lv',
      titel: imp.titles.map((t) => ({ key: t.key, name: t.name })),
      positionen: positionList,
    };
    const r = addEntry(
      current,
      {
        stamm: masterOf('lv', file),
        art: 'lv',
        gewerk: options.gewerk,
        titel: options.titel ?? imp.projectName,
        tags: tagList,
        quelle: source,
        inhalt: content,
        produktHinweise: hintsForContent(content, options.pruefeProdukte),
        produktPruefung: checkResult,
      },
      messages,
    );
    current = r.bib;
    if (r.eintrag) fresh.push(r.eintrag);
  } else {
    // One entry per position. A duplicate OZ in the file gets its own lineage
    // by position in the file, so the second is not taken for a new Fassung
    // of the first.
    const seen = new Map<string, number>();
    for (const p of positionList) {
      const n = (seen.get(p.oz) ?? 0) + 1;
      seen.set(p.oz, n);
      if (n > 1)
        messages.push(`${file}: OZ ${p.oz} doppelt — als eigener Eintrag (${n}.) übernommen.`);
      const content: Content = { art: 'position', position: p };
      const r = addEntry(
        current,
        {
          stamm: masterOf('position', file, n > 1 ? `${p.oz}-${n}` : p.oz),
          art: 'position',
          gewerk: options.gewerk,
          titel: p.kurztext || p.oz,
          tags: [...new Set([...tagList, p.titelName].filter(Boolean))],
          quelle: source,
          inhalt: content,
          produktHinweise: hintsForContent(content, options.pruefeProdukte),
          produktPruefung: checkResult,
        },
        messages,
      );
      current = r.bib;
      if (r.eintrag) fresh.push(r.eintrag);
    }
  }
  productMessage(fresh, messages);
  return { bibliothek: current, neu: fresh, meldungen: messages };
}

/* ---------- import: table ---------- */

export interface TableImportOptions extends ImportOptions {
  /** File the table was read from (the checksum is over the table content). */
  datei: string;
  /** `textbaustein`: columns Titel, Text, Gewerk, Tags. `lv` / `position`: LV columns via wandler. */
  inhalt: 'textbaustein' | 'lv' | 'position';
}

function cell(v: CellValue | undefined): string {
  if (v == null) return '';
  return typeof v === 'number' ? String(v) : v.trim();
}

function columnTo(table: ConvertedTable, names: readonly string[]): string | undefined {
  return table.spalten.find((s) => names.includes(s.label.trim().toLowerCase()))?.key;
}

/**
 * Import a table (read with wandler's `excelZuTabelle` / `csvZuTabelle`).
 * Text blocks: one row per block. LV: wandler's column mapping, rows without
 * a short text are left out and named; quantity and price columns are not read.
 */
export function importTableLibrary(
  library: Library,
  table: ConvertedTable,
  options: TableImportOptions,
): ImportResult {
  const messages: string[] = [];
  const source: LibrarySource = {
    datei: options.datei,
    datum: options.datum,
    pruefsumme: checksum(JSON.stringify([table.spalten, table.zeilen])),
  };
  const checkResult = options.pruefeProdukte ? 'geprueft' : 'nurVerdacht';
  const reasonTags = (options.tags ?? []).map((t) => t.trim()).filter(Boolean);
  const rowNo = (i: number) => table.zeilennummern?.[i] ?? i + 1;
  let current = library;
  const fresh: Entry[] = [];

  if (options.inhalt === 'textbaustein') {
    const sTitle = columnTo(table, ['titel', 'bezeichnung', 'name', 'überschrift']);
    const sText = columnTo(table, ['text', 'textbaustein', 'baustein', 'wortlaut', 'inhalt']);
    const sTrade = columnTo(table, ['gewerk']);
    const sTags = columnTo(table, ['tags', 'schlagworte', 'stichworte']);
    if (!sTitle || !sText) {
      return {
        bibliothek: library,
        neu: [],
        meldungen: [
          `${options.datei}: Spalten „Titel" und „Text" nicht gefunden — nichts übernommen (Spalten: ${table.spalten.map((s) => s.label).join(', ')}).`,
        ],
      };
    }
    table.zeilen.forEach((z, i) => {
      const titleValue = cell(z[sTitle]);
      const text = cell(z[sText]);
      if (titleValue === '' || text === '') {
        messages.push(
          `${options.datei} Zeile ${rowNo(i)}: ohne Titel oder Text — nicht übernommen.`,
        );
        return;
      }
      const tagList = [
        ...reasonTags,
        ...(sTags
          ? cell(z[sTags])
              .split(/[,;]/)
              .map((t) => t.trim())
          : []),
      ].filter(Boolean);
      const content: Content = { art: 'textbaustein', text };
      const r = addEntry(
        current,
        {
          stamm: masterOf('textbaustein', options.datei, titleValue),
          art: 'textbaustein',
          gewerk: (sTrade ? cell(z[sTrade]) : '') || options.gewerk,
          titel: titleValue,
          tags: [...new Set(tagList)],
          quelle: { ...source, pruefsumme: checksum(`${titleValue}\n${text}`) },
          inhalt: content,
          produktHinweise: hintsForContent(content, options.pruefeProdukte),
          produktPruefung: checkResult,
        },
        messages,
      );
      current = r.bib;
      if (r.eintrag) fresh.push(r.eintrag);
    });
    productMessage(fresh, messages);
    return { bibliothek: current, neu: fresh, meldungen: messages };
  }

  const { zuordnung: assignment } = assignLvColumns(table);
  if (!assignment.kurztext) {
    return {
      bibliothek: library,
      neu: [],
      meldungen: [`${options.datei}: keine Kurztext-Spalte erkannt — nichts übernommen.`],
    };
  }
  if (assignment.menge || assignment.ep || assignment.gp) {
    messages.push(
      `${options.datei}: Mengen- und Preisspalten nicht übernommen — eine Vorlage beschreibt die Leistung.`,
    );
  }
  const titleKeys = new Map<string, string>();
  const positionList: LibraryPosition[] = [];
  table.zeilen.forEach((z, i) => {
    const shortText = cell(z[assignment.kurztext as string]);
    if (shortText === '') {
      messages.push(`${options.datei} Zeile ${rowNo(i)}: ohne Kurztext — nicht übernommen.`);
      return;
    }
    const titleName = assignment.titel ? cell(z[assignment.titel]) : '';
    const oz = assignment.oz ? cell(z[assignment.oz]) : '';
    const parts = oz.split('.');
    const titleKey =
      parts.length >= 2
        ? (parts[parts.length - 2] as string)
        : (titleKeys.get(titleName) ?? String(titleKeys.size + 1).padStart(2, '0'));
    if (!titleKeys.has(titleName || titleKey)) titleKeys.set(titleName || titleKey, titleKey);
    if (oz === '')
      messages.push(`${options.datei} Zeile ${rowNo(i)}: ohne OZ — übernommen, OZ leer.`);
    positionList.push({
      oz,
      titel: titleKey,
      titelName: titleName || titleKey,
      kurztext: shortText,
      langtext: assignment.langtext ? cell(z[assignment.langtext]) : '',
      einheit: assignment.einheit ? cell(z[assignment.einheit]) : '',
      art: 'normal',
    });
  });
  const titleValue: LibraryTitle[] = [];
  for (const p of positionList) {
    if (!titleValue.some((t) => t.key === p.titel)) titleValue.push({ key: p.titel, name: p.titelName });
  }
  const als = options.inhalt;
  const entries: Omit<Entry, 'id' | 'fassung'>[] =
    als === 'lv'
      ? [
          {
            stamm: masterOf('lv', options.datei),
            art: 'lv',
            gewerk: options.gewerk,
            titel: options.titel ?? table.name,
            tags: [...new Set(reasonTags)],
            quelle: source,
            inhalt: { art: 'lv', titel: titleValue, positionen: positionList },
            produktHinweise: [],
            produktPruefung: checkResult,
          },
        ]
      : positionList.map((p, i) => ({
          stamm: masterOf('position', options.datei, p.oz || `zeile-${i + 1}`),
          art: 'position' as const,
          gewerk: options.gewerk,
          titel: p.kurztext,
          tags: [...new Set([...reasonTags, p.titelName])],
          quelle: { ...source, pruefsumme: checksum(JSON.stringify(p)) },
          inhalt: { art: 'position' as const, position: p },
          produktHinweise: [],
          produktPruefung: checkResult,
        }));
  for (const raw of entries) {
    const r = addEntry(
      current,
      { ...raw, produktHinweise: hintsForContent(raw.inhalt, options.pruefeProdukte) },
      messages,
    );
    current = r.bib;
    if (r.eintrag) fresh.push(r.eintrag);
  }
  productMessage(fresh, messages);
  return { bibliothek: current, neu: fresh, meldungen: messages };
}

/* ---------- reading the library ---------- */

/** The latest Fassung of every lineage. */
export function currentEntries(library: Library): Entry[] {
  const newest = new Map<string, Entry>();
  for (const e of library.eintraege) {
    const there = newest.get(e.stamm);
    if (!there || e.fassung > there.fassung) newest.set(e.stamm, e);
  }
  return library.eintraege.filter((e) => newest.get(e.stamm) === e);
}

/** Every Fassung of an entry's lineage, oldest first. */
export function versions(library: Library, idOrMaster: string): Entry[] {
  const master = library.eintraege.find((e) => e.id === idOrMaster)?.stamm ?? idOrMaster;
  return versionsOf(library, master);
}

export function entryWithId(library: Library, id: string): Entry | undefined {
  return library.eintraege.find((e) => e.id === id);
}

export interface LibrarySearch {
  /** Free words; every word must be found (as a word start) somewhere in the entry. */
  text?: string;
  gewerk?: string;
  /** Every tag must be present (case-insensitive). */
  tags?: readonly string[];
  art?: EntryKind;
  /** Also older Fassungen (default: only the latest). */
  alleFassungen?: boolean;
}

export interface LibraryHit {
  eintrag: Entry;
  punkte: number;
  /** Where the words were found: „Titel", „Tags", or the OZ of a position. */
  fundstellen: string[];
}

function textFields(e: Entry): { stelle: string; text: string; gewicht: number }[] {
  const out = [
    { stelle: 'Titel', text: e.titel, gewicht: 3 },
    { stelle: 'Tags', text: e.tags.join(' '), gewicht: 2 },
    { stelle: 'Gewerk', text: e.gewerk, gewicht: 1 },
  ];
  if (e.inhalt.art === 'textbaustein')
    out.push({ stelle: 'Text', text: e.inhalt.text, gewicht: 1 });
  else {
    const list = e.inhalt.art === 'lv' ? e.inhalt.positionen : [e.inhalt.position];
    for (const p of list) {
      out.push({
        stelle: p.oz || p.kurztext,
        text: `${p.titelName} ${p.kurztext} ${p.langtext}`,
        gewicht: 1,
      });
    }
  }
  return out;
}

const sameWithoutCase = (a: string, b: string) =>
  a.trim().toLocaleLowerCase('de-DE') === b.trim().toLocaleLowerCase('de-DE');

/** Search by words, Gewerk, tags and art. Best first; ties by title. */
export function searchTerms(library: Library, searchEntry: LibrarySearch): LibraryHit[] {
  const base = searchEntry.alleFassungen ? library.eintraege : currentEntries(library);
  const words = tokens(searchEntry.text ?? '');
  const out: LibraryHit[] = [];
  for (const e of base) {
    if (searchEntry.art && e.art !== searchEntry.art) continue;
    if (searchEntry.gewerk && !sameWithoutCase(e.gewerk, searchEntry.gewerk)) continue;
    if (searchEntry.tags && !searchEntry.tags.every((t) => e.tags.some((x) => sameWithoutCase(x, t)))) continue;
    let points = 0;
    const foundAt = new Set<string>();
    let allFound = true;
    const fields = textFields(e).map((f) => ({ ...f, tokens: tokens(f.text) }));
    for (const w of words) {
      let found = false;
      for (const f of fields) {
        if (f.tokens.some((t) => t.startsWith(w))) {
          found = true;
          points += f.gewicht;
          foundAt.add(f.stelle);
        }
      }
      if (!found) allFound = false;
    }
    if (!allFound) continue;
    out.push({ eintrag: e, punkte: points, fundstellen: [...foundAt] });
  }
  return out.sort(
    (a, b) => b.punkte - a.punkte || a.eintrag.titel.localeCompare(b.eintrag.titel, 'de-DE'),
  );
}

/** Remove a whole lineage or one Fassung — a deliberate act by the office, never part of an import. */
export function removeEntry(library: Library, id: string): Library {
  return { ...library, eintraege: library.eintraege.filter((e) => e.id !== id) };
}

/** The positions of an entry (empty for a text block). */
export function positionsOf(e: Entry): LibraryPosition[] {
  if (e.inhalt.art === 'lv') return e.inhalt.positionen;
  if (e.inhalt.art === 'position') return [e.inhalt.position];
  return [];
}

/**
 * Find a position of an entry by OZ, compared numerically. A shorter OZ is
 * compared with the trailing parts — „01.0030" as printed by a two-level LV
 * finds „1.01.0030" of the data model.
 */
export function positionInEntry(e: Entry, oz: string): LibraryPosition[] {
  const searched = ozKey(oz).split('.');
  return positionsOf(e).filter((p) => {
    const parts = ozKey(p.oz).split('.');
    if (searched.length > parts.length) return false;
    return parts.slice(parts.length - searched.length).join('.') === searched.join('.');
  });
}
