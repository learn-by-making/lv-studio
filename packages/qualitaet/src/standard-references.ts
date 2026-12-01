/**
 * Normverweise (Spur 05): read references out of texts, compare them with the
 * own Normenliste (eigene Einstellungen), write new ones in the own format.
 *
 * What is read is the **designation** — „DIN EN 13501-1:2019-05" — never a
 * title or a sentence of a standard. Which edition is valid and what replaced
 * what is a fact the planner looks up and keeps in the own settings; this package
 * ships that list **empty** (`NORM_LISTE_LEER`). Without a list the checks that
 * need it are reported as not run; „ohne Ausgabe" needs no list and always runs.
 *
 * Patterns are about the *shape* of a designation (prefix, number, part,
 * edition), so nothing in here knows a single real standard number.
 */

import { longTextOf, type Position, shortTextOf } from '@lv-studio/lv-model';
import type { QualityFinding, StandardCheckId, PartResult } from './finding.js';

export type StandardKind = 'DIN' | 'DIN EN' | 'DIN EN ISO' | 'DIN ISO' | 'VDI' | 'VOB';

export interface StandardReference {
  art: StandardKind;
  /** „13501", or for VOB the part letter „B". */
  nummer: string;
  /** „1", „1-1"; `null` when none is written. */
  teil: string | null;
  /** Normalised „2019-05" or „2019"; `null` when none is written. */
  ausgabe: string | null;
  /** „ATV" was written in front. */
  atv: boolean;
  /** The words exactly as in the text. */
  fundstelle: string;
  /** Offset in the text. */
  index: number;
}

/** „DIN EN 13501-1" — what two references are compared by (without edition). */
export function standardKey(v: Pick<StandardReference, 'art' | 'nummer' | 'teil'>): string {
  if (v.art === 'VOB') return `VOB/${v.nummer}`;
  return `${v.art} ${v.nummer}${v.teil ? `-${v.teil}` : ''}`;
}

/** „DIN EN 13501" — the document without its part. */
export function standardStem(v: Pick<StandardReference, 'art' | 'nummer'>): string {
  return v.art === 'VOB' ? `VOB/${v.nummer}` : `${v.art} ${v.nummer}`;
}

const MONTHS: Record<string, string> = {
  januar: '01',
  februar: '02',
  märz: '03',
  maerz: '03',
  april: '04',
  mai: '05',
  juni: '06',
  juli: '07',
  august: '08',
  september: '09',
  oktober: '10',
  november: '11',
  dezember: '12',
};

/** „2019-05", „05/2019", „05.2019", „Mai 2019", „2019" → „2019-05" / „2019"; else `null`. */
export function normaliseOutput(raw: string): string | null {
  const t = raw.trim().toLowerCase();
  let m = /^(\d{4})-(\d{1,2})$/.exec(t);
  if (m) return `${m[1]}-${(m[2] as string).padStart(2, '0')}`;
  m = /^(\d{1,2})[/.](\d{4})$/.exec(t);
  if (m) return `${m[2]}-${(m[1] as string).padStart(2, '0')}`;
  m = /^([a-zäöü]+)\s+(\d{4})$/.exec(t);
  if (m && MONTHS[m[1] as string]) return `${m[2]}-${MONTHS[m[1] as string]}`;
  m = /^(\d{4})$/.exec(t);
  if (m) return m[1] as string;
  return null;
}

const OUTPUT_VALUE = String.raw`\d{4}-\d{1,2}|\d{1,2}[/.]\d{4}|(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s+\d{4}|\d{4}`;
const OUTPUT = String.raw`(?:\s*:\s*(?<a1>\d{4}(?:-\d{1,2})?)|\s*\(\s*(?:Ausgabe\s+|Ausg\.\s*)?(?<a2>${OUTPUT_VALUE})\s*\)|,?\s+(?:Ausgabe|Ausg\.)\s*(?<a3>${OUTPUT_VALUE}))?`;

const STANDARD_RE = new RegExp(
  String.raw`(?<![A-Za-zÄÖÜäöü])(?<atv>ATV\s+)?(?<art>DIN\s+EN\s+ISO|DIN\s+EN|DIN\s+ISO|DIN|VDI)\s+(?<nr>\d{1,5})(?:\s*-\s*(?<t1>\d{1,3}(?:-\d{1,3})*)|\s+(?:Teil|Blatt)\s+(?<t2>\d{1,3}))?${OUTPUT}`,
  'g',
);

const VOB_RE =
  /(?<![A-Za-z])VOB\s*(?:\/\s*|\s+Teil\s+)(?<teil>[ABC])(?![A-Za-z])(?:\s*(?:,\s*)?(?:Ausgabe\s+)?(?<jahr>\d{4})(?!\d)|\s*\(\s*(?:Ausgabe\s+)?(?<jahr2>\d{4})\s*\))?/g;

/** Every reference in a text, in order. */
export function readStandardReferences(text: string): StandardReference[] {
  const out: StandardReference[] = [];
  for (const m of text.matchAll(STANDARD_RE)) {
    const g = m.groups ?? {};
    const raw = g.a1 ?? g.a2 ?? g.a3;
    out.push({
      art: (g.art as string).replace(/\s+/g, ' ') as StandardKind,
      nummer: g.nr as string,
      teil: g.t1 ?? g.t2 ?? null,
      ausgabe: raw ? normaliseOutput(raw) : null,
      atv: g.atv != null,
      fundstelle: m[0].trim(),
      index: m.index ?? 0,
    });
  }
  for (const m of text.matchAll(VOB_RE)) {
    const g = m.groups ?? {};
    const year = g.jahr ?? g.jahr2;
    out.push({
      art: 'VOB',
      nummer: g.teil as string,
      teil: null,
      ausgabe: year ?? null,
      atv: false,
      fundstelle: m[0].trim(),
      index: m.index ?? 0,
    });
  }
  return out.sort((a, b) => a.index - b.index);
}

/* ------------------------------------------------------------------ *
 * The own Normenliste (eigene Einstellungen).
 * ------------------------------------------------------------------ */

export interface StandardEntry {
  /** As the office writes it: „DIN EN 13501-1" or „DIN 18202" (part optional). */
  norm: string;
  /** Valid edition per the office („2019-05", „2019"); `null`: not recorded. */
  ausgabeGueltig: string | null;
  /** What replaced it, as written by the office; `null` or absent: not replaced. */
  ersetztDurch?: string | null;
}

/** Ships empty: no standard and no edition is recalled from memory. */
export const STANDARD_LIST_EMPTY: readonly StandardEntry[] = [];

interface ListEntry extends StandardEntry {
  schluessel: string;
  stamm: string;
  mitTeil: boolean;
  ausgabe: string | null;
}

function prepareList(list: readonly StandardEntry[]): {
  eintraege: ListEntry[];
  unlesbar: string[];
} {
  const entries: ListEntry[] = [];
  const unreadable: string[] = [];
  for (const e of list) {
    const v = readStandardReferences(e.norm)[0];
    if (!v) {
      unreadable.push(e.norm);
      continue;
    }
    entries.push({
      ...e,
      schluessel: standardKey(v),
      stamm: standardStem(v),
      mitTeil: v.teil != null,
      ausgabe: e.ausgabeGueltig ? normaliseOutput(e.ausgabeGueltig) : null,
    });
  }
  return { eintraege: entries, unlesbar: unreadable };
}

/** -1 older, 0 same, 1 newer, `null` not comparable (same year, one without month). */
export function compareOutput(a: string, b: string): -1 | 0 | 1 | null {
  if (a === b) return 0;
  const [yes, ma] = a.split('-');
  const [jb, mb] = b.split('-');
  if (yes !== jb) return Number(yes) < Number(jb) ? -1 : 1;
  if (ma == null || mb == null) return null;
  return Number(ma) < Number(mb) ? -1 : 1;
}

export interface StandardSource {
  positionKey: string;
  oz: string;
  text: string;
}

export function standardSources(
  positions: readonly Position[],
  further: readonly { name: string; text: string }[] = [],
): StandardSource[] {
  return [
    ...positions
      .filter((p) => !p.flags.isRemoved)
      .map((p) => ({ positionKey: p.key, oz: p.oz, text: `${shortTextOf(p)}\n${longTextOf(p)}` })),
    ...further.map((w) => ({ positionKey: `text:${w.name}`, oz: '', text: w.text })),
  ];
}

export interface StandardCheckOptions {
  liste?: readonly StandardEntry[];
}

export interface StandardCheck extends PartResult<StandardCheckId> {
  /** Every reference found, per source. */
  verweise: (StandardReference & { positionKey: string; oz: string })[];
  /** List rows whose `norm` could not be read as a designation. */
  unlesbareListeneintraege: string[];
}

export function checkStandardReferences(
  sources: readonly StandardSource[],
  options: StandardCheckOptions = {},
): StandardCheck {
  const { eintraege: entries, unlesbar: unreadable } = prepareList(options.liste ?? []);
  const withList = entries.length > 0;
  const findings: QualityFinding[] = [];
  const references: StandardCheck['verweise'] = [];
  const seen = new Set<string>();

  for (const q of sources) {
    for (const v of readStandardReferences(q.text)) {
      references.push({ ...v, positionKey: q.positionKey, oz: q.oz });
      const key = standardKey(v);
      const once = `${q.positionKey}|${key}|${v.ausgabe ?? ''}`;
      if (seen.has(once)) continue;
      seen.add(once);
      const at = { positionKey: q.positionKey, oz: q.oz };
      const where = q.oz || q.positionKey.replace(/^text:/, '');
      const add = (b: Omit<QualityFinding, 'id' | 'quelle' | 'at'>) =>
        findings.push({ ...b, id: `${b.check}:${q.positionKey}:${key}`, quelle: 'norm', at });

      if (v.ausgabe == null) {
        add({
          check: 'normOhneAusgabe',
          severity: 'hinweis',
          text: `${where}: ${key} ohne Ausgabe`,
          hint: 'Ohne Ausgabe gilt, was bei Vertragsschluss gültig ist — oder was der Bieter dafür hält. Ausgabe ergänzen, wenn eine bestimmte gemeint ist.',
          evidence: [
            { label: 'Fundstelle', value: `„${v.fundstelle}"` },
            { label: 'Ausgabe', value: 'nicht angegeben' },
          ],
        });
      }
      if (!withList) continue;

      const hits =
        entries.find((e) => e.schluessel === key) ??
        entries.find((e) => !e.mitTeil && e.stamm === standardStem(v));
      if (!hits) {
        add({
          check: 'normUnbekannt',
          severity: 'hinweis',
          text: `${where}: ${key} nicht in der eigenen Normenliste`,
          hint: 'Die Liste kennt diesen Verweis nicht — Tippfehler, oder die Liste ist zu ergänzen.',
          evidence: [
            { label: 'Fundstelle', value: `„${v.fundstelle}"` },
            { label: 'Einträge in der Liste', value: String(entries.length) },
          ],
        });
        continue;
      }
      const listEvidence = {
        label: 'eigene Normenliste',
        value: `${hits.norm}, gültig ${hits.ausgabe ?? 'nicht eingetragen'}${hits.ersetztDurch ? `, ersetzt durch ${hits.ersetztDurch}` : ''}`,
      };
      if (hits.ersetztDurch && hits.ersetztDurch.trim() !== '') {
        add({
          check: 'normErsetzt',
          severity: 'auffaellig',
          text: `${where}: ${key} laut eigener Normenliste ersetzt durch ${hits.ersetztDurch}`,
          hint: 'Ein Verweis auf eine ersetzte Norm — prüfen, ob die alte bewusst gemeint ist.',
          evidence: [{ label: 'Fundstelle', value: `„${v.fundstelle}"` }, listEvidence],
        });
        continue;
      }
      if (v.ausgabe == null || hits.ausgabe == null) continue;
      const comparison = compareOutput(v.ausgabe, hits.ausgabe);
      if (comparison === -1) {
        add({
          check: 'normAusgabeAelter',
          severity: 'auffaellig',
          text: `${where}: ${key} Ausgabe ${v.ausgabe}, eigene Normenliste nennt ${hits.ausgabe}`,
          hint: 'Die genannte Ausgabe ist älter als die, die die eigene Normenliste als gültig führt.',
          evidence: [
            { label: 'Fundstelle', value: `„${v.fundstelle}"` },
            { label: 'Ausgabe im Text', value: v.ausgabe },
            listEvidence,
          ],
        });
      } else if (comparison === 1) {
        add({
          check: 'normAusgabeNeuer',
          severity: 'hinweis',
          text: `${where}: ${key} Ausgabe ${v.ausgabe} ist neuer als die eigene Normenliste (${hits.ausgabe})`,
          hint: 'Der Text ist aktueller als die Liste — vermutlich ist die Liste nachzuführen.',
          evidence: [
            { label: 'Fundstelle', value: `„${v.fundstelle}"` },
            { label: 'Ausgabe im Text', value: v.ausgabe },
            listEvidence,
          ],
        });
      }
    }
  }

  const ran: StandardCheckId[] = ['normOhneAusgabe'];
  const notRun: { check: StandardCheckId; grund: string }[] = [];
  const listChecks: StandardCheckId[] = [
    'normAusgabeAelter',
    'normAusgabeNeuer',
    'normErsetzt',
    'normUnbekannt',
  ];
  for (const c of listChecks) {
    if (withList) ran.push(c);
    else notRun.push({ check: c, grund: 'nicht geprüft: keine eigene Normenliste' });
  }
  return { befunde: findings, ran, notRun, verweise: references, unlesbareListeneintraege: unreadable };
}

/* ------------------------------------------------------------------ *
 * Writing a reference.
 * ------------------------------------------------------------------ */

/**
 * The format a reference is written in. `{norm}` is „DIN EN 13501", `{teil}`
 * and `{ausgabe}` as stored. A segment in `[ ]` is dropped when a token inside
 * it is empty — never half a designation. The own settings may set another; this one is
 * `vorbelegt` (designation:edition, as references are commonly cited).
 */
export const STANDARD_PATTERNS_PRESET = '{norm}[-{teil}][:{ausgabe}]';

export interface WrittenReference {
  text: string;
  /** Tokens that were empty and dropped with their segment. */
  fehlt: ('teil' | 'ausgabe')[];
  /** Set when the list says the standard is replaced; the text is still written as asked. */
  warnung?: string;
}

export function writeStandardReference(
  v: Pick<StandardReference, 'art' | 'nummer'> & { teil?: string | null; ausgabe?: string | null },
  pattern: string = STANDARD_PATTERNS_PRESET,
): WrittenReference {
  const values: Record<string, string> = {
    norm: standardStem(v),
    teil: v.teil?.trim() ?? '',
    ausgabe: v.ausgabe?.trim() ?? '',
  };
  const isMissing = new Set<'teil' | 'ausgabe'>();
  const replace = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');
  const withoutSegments = pattern.replace(/\[([^\]]*)\]/g, (_, seg: string) => {
    const tokens = [...seg.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string);
    const empty = tokens.filter((t) => (values[t] ?? '') === '');
    if (empty.length > 0) {
      for (const t of empty) if (t === 'teil' || t === 'ausgabe') isMissing.add(t);
      return '';
    }
    return replace(seg);
  });
  for (const t of ['teil', 'ausgabe'] as const) {
    if (withoutSegments.includes(`{${t}}`) && values[t] === '') isMissing.add(t);
  }
  return { text: replace(withoutSegments).replace(/\s+/g, ' ').trim(), fehlt: [...isMissing] };
}

/** A reference to a list row, with its valid edition. */
export function standardReferenceFromList(
  entry: StandardEntry,
  pattern: string = STANDARD_PATTERNS_PRESET,
): WrittenReference | null {
  const v = readStandardReferences(entry.norm)[0];
  if (!v) return null;
  const written = writeStandardReference(
    { ...v, ausgabe: entry.ausgabeGueltig ? normaliseOutput(entry.ausgabeGueltig) : null },
    pattern,
  );
  if (entry.ersetztDurch && entry.ersetztDurch.trim() !== '') {
    written.warnung = `laut eigener Normenliste ersetzt durch ${entry.ersetztDurch}`;
  }
  return written;
}

/** The text with the reference inserted at `index`. Pure: the caller applies it through core. */
export function insertStandardReference(text: string, index: number, reference: string): string {
  const i = Math.max(0, Math.min(index, text.length));
  const before = text.slice(0, i);
  const after = text.slice(i);
  const left = before === '' || /\s$/.test(before) ? '' : ' ';
  const right = after === '' || /^[\s.,;:)]/.test(after) ? '' : ' ';
  return `${before}${left}${reference}${right}${after}`;
}
