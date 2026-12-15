import {
  kindOf,
  compareOz,
  longTextOf,
  quantityOrNull,
  type Position,
  positionKinds,
  round2,
  shortTextOf,
  type Title,
} from '@lv-studio/lv-model';
import { SIMILAR_MIN, OZ_SIMILAR_MIN, pairPositions, type AssignmentKind } from '@lv-studio/lv-vergleich';
import { type StoredAssignment, storedFits, ozKey } from '@lv-studio/rueckimport';
import { normalText, textHash } from './fingerprint.js';
import {
  DRAFT_HINT,
  LEADING_WORD,
  type LeadingSystem,
  type LvVersion,
  type LvContent,
} from './types.js';

/**
 * The three-way comparison of an LV that comes back from the AVA:
 * BASE = what LV-Studio last exchanged with the AVA (the content of the
 * dispatch, or of the last returned LV the planner worked through), THEIRS =
 * the file, MINE = the LV in LV-Studio now.
 *
 * Per field: unchanged · only the AVA changed it → a proposal · only
 * LV-Studio changed it → kept, reported · both changed it the same way →
 * nothing · both changed it differently → **Konflikt**. Without a base the
 * comparison is two-way and every difference is „Basis unbekannt“.
 *
 * Nothing here writes the LV. The result is a review model; `abgleichPlan`
 * turns the planner's selection into operations, and the store applies them
 * through core's paths (manual values, price layer, lvedit) in one undo step.
 */

/* ----------------------------------------------------------------- types */

export const COMPARISON_FIELDS = [
  'OZ',
  'Kurztext',
  'Langtext',
  'Menge',
  'Einheit',
  'EP',
  'Positionsart',
  'Titel',
] as const;
export type ComparisonField = (typeof COMPARISON_FIELDS)[number];

export const OUTPUTS = [
  'konflikt',
  'ohneBasis',
  'nurAva',
  'nurLvStudio',
  'gleichGeaendert',
  'unveraendert',
] as const;
export type AvaOutput = (typeof OUTPUTS)[number];

/** The words. A layout shows `wort` and `zeichen` — never a colour alone. */
export const OUTPUT_WORD: Readonly<
  Record<AvaOutput, { wort: string; kurz: string; zeichen: string; erklaerung: string }>
> = {
  konflikt: {
    wort: 'Konflikt — beide Seiten verschieden geändert',
    kurz: 'Konflikt',
    zeichen: '!',
    erklaerung:
      'Die AVA und LV-Studio haben denselben Wert seit dem letzten Austausch verschieden geändert. Vorausgewählt ist, was das führende System sagt; übernommen wird nur, was der Planer bestätigt.',
  },
  ohneBasis: {
    wort: 'verschieden, Basis unbekannt',
    kurz: 'ohne Basis',
    zeichen: '?',
    erklaerung:
      'Für diesen Wert ist nicht bekannt, was zuletzt ausgetauscht wurde (Versand vor 0048 oder ohne Versand) — wer ihn geändert hat, lässt sich nicht sagen. Zwei-Wege-Vergleich.',
  },
  nurAva: {
    wort: 'nur in der AVA geändert',
    kurz: 'AVA',
    zeichen: '↩',
    erklaerung: 'Die AVA hat den Wert geändert, LV-Studio nicht — Vorschlag zur Übernahme.',
  },
  nurLvStudio: {
    wort: 'nur in LV-Studio geändert',
    kurz: 'LV-Studio',
    zeichen: 'Δ',
    erklaerung:
      'LV-Studio hat den Wert geändert, die AVA nicht — bleibt, die AVA kennt ihn noch nicht.',
  },
  gleichGeaendert: {
    wort: 'auf beiden Seiten gleich geändert',
    kurz: 'gleich',
    zeichen: '≡',
    erklaerung: 'Beide Seiten haben denselben neuen Wert — nichts zu tun.',
  },
  unveraendert: {
    wort: 'unverändert',
    kurz: 'unverändert',
    zeichen: '=',
    erklaerung: 'Seit dem letzten Austausch auf keiner Seite geändert.',
  },
};

/** One side's value of one field. */
export interface AvaValue {
  /** What a layout shows. */
  anzeige: string;
  /** What is compared (normalised text, hash, rounded number). */
  schluessel: string;
}

export interface FieldComparison {
  feld: ComparisonField;
  /** `null` = the base does not know this field (fingerprint only, or no base). */
  basis: AvaValue | null;
  /** `null` = the file says nothing here (no `<UP>` in X83, no kind readable, empty text). */
  ava: AvaValue | null;
  /** `null` = the position is not (or no longer) in LV-Studio. */
  lv: AvaValue | null;
  ausgang: AvaOutput;
  grund: string;
  vorschlag?: string;
}

export type RowKind =
  | 'beide'
  | 'neuInAva'
  | 'entferntInAva'
  | 'neuInLvStudio'
  | 'entferntInLvStudio'
  | 'beideNeu';

export const ROWS_WORD: Readonly<Record<RowKind, string>> = {
  beide: 'in beiden',
  neuInAva: 'neu in der AVA',
  entferntInAva: 'in der AVA entfernt',
  neuInLvStudio: 'neu in LV-Studio (die AVA kennt sie nicht)',
  entferntInLvStudio: 'in LV-Studio entfernt',
  beideNeu: 'auf beiden Seiten neu',
};

export type { AssignmentKind as ZuordnungsArt };

export interface Assignment3 {
  wie: AssignmentKind;
  /** „gleiche OZ“, „Kurztext zu 92 % gleich, Einheit m² gleich“ … */
  grund: string;
}

export interface AvaComparisonLine {
  id: string;
  art: RowKind;
  /** The position in LV-Studio, `null` for one only in the file. */
  positionKey: string | null;
  oz: { basis: string | null; ava: string | null; lv: string | null };
  kurztext: string;
  /** Generated in LV-Studio (quantity from sources): AVA values become manual values, never a replacement. */
  erzeugt: boolean;
  /** How the AVA's item was found for the base (or for the LV in a two-way comparison). */
  zuordnung: Assignment3 | null;
  felder: FieldComparison[];
  /** The most significant outcome of the row. */
  ausgang: AvaOutput;
  vorschlaege: string[];
  hinweise: string[];
}

export type ProposalKind =
  | 'wert'
  | 'einfuegen'
  | 'entfernen'
  | 'wiederherstellen'
  | 'umnummerieren'
  | 'titelEinfuegen'
  | 'titelUmbenennen';

/** A position the AVA added, as it would be inserted. */
export interface NewPositionFromAva {
  titel: string;
  oz: string;
  kurztext: string;
  langtext: string;
  menge: number | null;
  einheit: string;
  /** Proposed kind (the reader reads none — see `artHinweis`). */
  art: string;
  artHinweis: string;
}

export interface AvaProposal {
  id: string;
  art: ProposalKind;
  /** The row (`AbgleichZeile.id` or `TitelZeile.id`). */
  zeile: string;
  positionKey: string | null;
  /** OZ to show: the LV's, or the AVA's for a position that is new there. */
  oz: string;
  feld?: ComparisonField;
  lvWert: string;
  avaWert: string;
  /** For `wert`: the AVA's raw value (number for Menge/EP, text otherwise). */
  wert?: string | number | null;
  neu?: NewPositionFromAva;
  titel?: { key: string; name: string };
  ozNeu?: string;
  ausgang: AvaOutput;
  vorauswahl: boolean;
  vorauswahlGrund: string;
  /** Needs the planner's explicit tick (a deletion is never pre-selected). */
  bestaetigen: boolean;
  uebernehmbar: boolean;
  nichtUebernehmbar?: string;
  /** Proposals this one needs (a new title for a position in it). */
  braucht: string[];
  grund: string;
}

export interface TitleRow {
  id: string;
  key: string;
  art: RowKind;
  name: FieldComparison;
  vorschlag?: string;
  hinweise: string[];
}

export interface OzAssignmentRow {
  /** OZ at the last exchange (or in LV-Studio, two-way). */
  alt: string;
  /** OZ in the AVA's file. */
  neu: string;
  /** OZ in LV-Studio now. */
  lv: string | null;
  kurztext: string;
  wie: AssignmentKind;
  grund: string;
  vorschlag?: string;
}

export type BaseKind = 'voll' | 'fingerabdruck' | 'keine';

export interface ComparisonBase {
  vorgangId: string;
  datei: string;
  am: string;
  /** `versand`: a dispatch; `ruecklauf`: a returned LV the planner already worked through. */
  quelle: 'versand' | 'ruecklauf';
  inhalt?: LvContent;
  fassung?: LvVersion | null;
}

export interface ComparisonInput {
  /** THEIRS: the file as read. */
  datei: { name: string; phase: string; inhalt: LvContent };
  /** BASE, or `null` (two-way). */
  basis: ComparisonBase | null;
  /** MINE: the LV in LV-Studio now (removed positions included — a deletion is information). */
  lv: { positions: readonly Position[]; titles: readonly Title[] };
  fuehrend: { einstellung: LeadingSystem; versandtVorher: boolean };
  importId?: string | null;
  /**
   * Pairs the planner confirmed earlier: a „bitte prüfen“ match of the same file position
   * to the same LV position is then certain, as long as OZ and short text in the file stay.
   */
  bestaetigt?: readonly StoredAssignment[];
}

/** The source under which confirmed pairs of a returned LV are stored. */
export const AVA_ASSIGNMENT_SOURCE = 'AVA-Rücklauf';

export interface AvaComparison {
  importId: string | null;
  datei: string;
  phase: string;
  basis: {
    art: BaseKind;
    vorgangId: string | null;
    datei: string | null;
    am: string | null;
    quelle: ComparisonBase['quelle'] | null;
    text: string;
  };
  fuehrend: { einstellung: LeadingSystem; wirksam: 'lvstudio' | 'ava'; text: string };
  zeilen: AvaComparisonLine[];
  titel: TitleRow[];
  ozZuordnung: OzAssignmentRow[];
  vorschlaege: AvaProposal[];
  zahlen: Record<AvaOutput, number> & Record<RowKind, number> & { vorschlaege: number };
  zusammenfassung: string;
  /** What our GAEB reader cannot see — its limit, not the file's. */
  grenzen: string[];
  hinweis: typeof DRAFT_HINT;
}

export { SIMILAR_MIN as AEHNLICH_MIN, OZ_SIMILAR_MIN as OZ_AEHNLICH_MIN };

/** The reason every manual value from a returned LV carries. */
export function returnReason(file: string): string {
  return `aus AVA-Rücklauf ${file}`;
}

/** What our GAEB reader cannot see — said with every result. */
export const READER_LIMITS: readonly string[] = [
  'Positionsart: der GAEB-Leser liest keine Art (Bedarf, Wahl, Zulage, Ausführungsbeschreibung …); nur ein Text (`Remark`) kommt als Text zurück. Eine in der AVA geänderte Art wird nicht erkannt; neue Positionen bekommen eine vorgeschlagene Art nach Inhalt.',
  'Gliederung: der Leser liest bis zu vier Ebenen (ein Los ist Ebene 1) und die Texte neben Gliederungspunkten (`Remark`); ein leerer Bereich der AVA ist unsichtbar, eine Datei mit fünf Ebenen lehnt er ab.',
  'Wahlgruppen, Zulage-Bezüge, „Ausführung wie AB“, Stoppstellen und Textergänzungen werden nicht gelesen.',
  'Ein Text geht als `Remark` ohne OZ hinaus; seine OZ vergibt der Leser neu, wie beim Einfügen zwischen den Positionen davor und danach.',
];

/* ------------------------------------------------------------- the sides */

/** One side's view of a position; `undefined` = this side does not know the field. */
interface Side {
  oz: string;
  key?: string;
  titel: string;
  art?: string | null;
  kurztext?: string;
  langtext?: string;
  langtextHash?: string;
  menge?: number | null;
  einheit?: string;
  ep?: number | null;
  erzeugt?: boolean;
  entfernt?: boolean;
  /** Open source conflicts on these fields (LV side). */
  offen?: ComparisonField[];
}

/** The key of the Gliederungspunkt an OZ stands in (gbn/23: the OZ without its position part). */
function titleOf(oz: string): string {
  const parts = oz.trim().split('.');
  return parts.length >= 2 && parts.every((x) => /^[0-9]+$/.test(x)) ? parts.slice(0, -1).join('.') : '';
}

function fromContent(content: LvContent): Side[] {
  return content.positionen.map((p) => ({
    oz: p.oz,
    ...(p.key ? { key: p.key } : {}),
    titel: p.titel,
    art: p.art,
    kurztext: p.kurztext,
    langtext: p.langtext,
    langtextHash: p.langtextHash,
    menge: p.menge,
    einheit: p.einheit,
    ep: p.ep,
    ...(p.erzeugt ? { erzeugt: true } : {}),
  }));
}

function fromVersion(versionEntry: LvVersion): Side[] {
  return versionEntry.positionen.map((f) => ({
    oz: f.oz,
    titel: titleOf(f.oz),
    art: f.art,
    kurztext: f.shortText,
    langtextHash: f.langtext,
    menge: f.mengeFehlt ? null : f.quantity,
    einheit: f.unit,
  }));
}

function fromLv(p: Position): Side {
  const longText = longTextOf(p);
  const open: ComparisonField[] = [];
  if (p.conflicts.quantity) open.push('Menge');
  if (p.conflicts.shortText) open.push('Kurztext');
  if (p.conflicts.longText) open.push('Langtext');
  if (p.priceConflict) open.push('EP');
  return {
    oz: p.oz,
    key: p.key,
    titel: p.title,
    art: String(kindOf(p)),
    kurztext: shortTextOf(p),
    langtext: longText,
    langtextHash: textHash(longText),
    menge: quantityOrNull(p),
    einheit: p.unit,
    ep: p.unitPrice,
    erzeugt: p.manual !== true,
    ...(p.flags.isRemoved ? { entfernt: true } : {}),
    ...(open.length > 0 ? { offen: open } : {}),
  };
}

function numberText(n: number): string {
  return String(Math.round(n * 1000) / 1000).replace('.', ',');
}

/** A quantity of 0 without a unit is a text item's placeholder, not a quantity. */
function normalQuantity(s: Side): number | null | undefined {
  if (s.menge === undefined) return undefined;
  if (s.menge === 0 && (s.einheit ?? '').trim() === '') return null;
  return s.menge;
}

type Role = 'basis' | 'ava' | 'lv';

/** The value of a field on one side; `null` where that side does not know it or (the AVA) says nothing. */
function valueFrom(field: ComparisonField, s: Side | null, role: Role): AvaValue | null {
  if (!s) return null;
  const silent = role === 'ava';
  switch (field) {
    case 'OZ':
      return { anzeige: s.oz, schluessel: ozKey(s.oz) };
    case 'Titel':
      return { anzeige: s.titel, schluessel: s.titel };
    case 'Kurztext': {
      if (s.kurztext === undefined || (silent && s.kurztext.trim() === '')) return null;
      return { anzeige: s.kurztext, schluessel: normalText(s.kurztext) };
    }
    case 'Langtext': {
      const hash = s.langtextHash ?? (s.langtext !== undefined ? textHash(s.langtext) : undefined);
      if (hash === undefined) return null;
      if (silent && (s.langtext ?? '').trim() === '') return null;
      return { anzeige: s.langtext ?? '(Text nicht gespeichert)', schluessel: hash };
    }
    case 'Menge': {
      const m = normalQuantity(s);
      if (m === undefined || (silent && m === null)) return null;
      return m === null
        ? { anzeige: 'fehlt', schluessel: 'null' }
        : { anzeige: numberText(m), schluessel: m.toFixed(3) };
    }
    case 'Einheit': {
      if (s.einheit === undefined || (silent && s.einheit.trim() === '')) return null;
      return { anzeige: s.einheit.trim() || '—', schluessel: s.einheit.trim() };
    }
    case 'EP': {
      if (s.ep === undefined || (silent && s.ep === null)) return null;
      return s.ep === null
        ? { anzeige: 'kein Preis', schluessel: 'null' }
        : {
            anzeige: `${s.ep.toFixed(2).replace('.', ',')} €`,
            schluessel: round2(s.ep).toFixed(2),
          };
    }
    case 'Positionsart': {
      if (s.art === undefined || s.art === null) return null;
      return { anzeige: s.art, schluessel: s.art };
    }
  }
}

/** The outcome of one field. */
export function outputOf(
  baseValue: AvaValue | null,
  ava: AvaValue | null,
  lv: AvaValue | null,
  baseKnown: boolean,
): { ausgang: AvaOutput; grund: string } {
  if (!lv) return { ausgang: 'unveraendert', grund: 'nicht in LV-Studio' };
  if (!ava) {
    if (!baseValue) return { ausgang: 'unveraendert', grund: 'die Datei sagt hierzu nichts' };
    return baseValue.schluessel === lv.schluessel
      ? { ausgang: 'unveraendert', grund: 'die Datei sagt hierzu nichts' }
      : { ausgang: 'nurLvStudio', grund: 'in LV-Studio geändert; die Datei sagt hierzu nichts' };
  }
  if (!baseValue || !baseKnown) {
    return ava.schluessel === lv.schluessel
      ? { ausgang: 'unveraendert', grund: 'gleich (ohne Basis verglichen)' }
      : {
          ausgang: 'ohneBasis',
          grund: 'verschieden; was zuletzt ausgetauscht wurde, ist unbekannt',
        };
  }
  const a = ava.schluessel !== baseValue.schluessel;
  const l = lv.schluessel !== baseValue.schluessel;
  if (!a && !l) return { ausgang: 'unveraendert', grund: 'auf beiden Seiten wie ausgetauscht' };
  if (a && !l) return { ausgang: 'nurAva', grund: 'nur in der AVA geändert' };
  if (!a && l) return { ausgang: 'nurLvStudio', grund: 'nur in LV-Studio geändert' };
  return ava.schluessel === lv.schluessel
    ? { ausgang: 'gleichGeaendert', grund: 'auf beiden Seiten gleich geändert' }
    : { ausgang: 'konflikt', grund: 'auf beiden Seiten verschieden geändert' };
}

/* ---------------------------------------------------------- the matching */

// The pairing itself lives in `@lv-studio/lv-vergleich`, shared with the Rückimport.
function pairUp(as: readonly Side[], bs: readonly Side[], withKey: boolean) {
  return pairPositions(as, bs, withKey);
}

/* ------------------------------------------------------------ proposals */

function knowsKind(kindValue: string): boolean {
  return (positionKinds as readonly string[]).includes(kindValue);
}

const FROM_PATTERN = /^\s*(Ausführungsbeschreibung|AB\s*\d+\s*[:.–-])/i;

/** The kind proposed for an item the AVA added. The reader reads none, so it is read from the content. */
export function kindForNew(s: {
  kurztext: string;
  menge: number | null;
  einheit: string;
  ep: number | null;
  art?: string | null;
}): { art: string; hinweis: string } {
  if (s.art && knowsKind(s.art)) return { art: s.art, hinweis: 'Positionsart aus der Datei.' };
  const withoutQuantity = (s.menge === null || s.menge === 0) && s.einheit.trim() === '' && s.ep === null;
  if (!withoutQuantity) {
    return {
      art: 'normal',
      hinweis: 'Positionsart aus der Datei nicht lesbar — als Grundposition vorgeschlagen.',
    };
  }
  if (FROM_PATTERN.test(s.kurztext)) {
    return knowsKind('ausfuehrungsbeschreibung')
      ? {
          art: 'ausfuehrungsbeschreibung',
          hinweis:
            'Ohne Menge und Einheit, Kurztext „Ausführungsbeschreibung …“ — als Ausführungsbeschreibung vorgeschlagen (Art aus der Datei nicht lesbar).',
        }
      : {
          art: 'text',
          hinweis:
            'Ohne Menge und Einheit, Kurztext „Ausführungsbeschreibung …“ — diese Positionsart gibt es in diesem Stand nicht; als Text vorgeschlagen.',
        };
  }
  return {
    art: 'text',
    hinweis:
      'Ohne Menge und Einheit — als Text vorgeschlagen (Art aus der Datei nicht lesbar).',
  };
}

function effective(f: ComparisonInput['fuehrend']): 'lvstudio' | 'ava' {
  if (f.einstellung === 'nachVersand') return f.versandtVorher ? 'ava' : 'lvstudio';
  return f.einstellung;
}

function leadingText(f: ComparisonInput['fuehrend']): string {
  const w = effective(f);
  const who = w === 'ava' ? 'die AVA' : 'LV-Studio';
  if (f.einstellung === 'nachVersand') {
    return `Führendes System: ${LEADING_WORD.nachVersand} — ${f.versandtVorher ? 'schon versandt' : 'noch nicht versandt'}, also ${who}. Bestimmt nur die Vorauswahl bei Konflikten.`;
  }
  return `Führendes System: ${LEADING_WORD[f.einstellung]}. Bestimmt nur die Vorauswahl bei Konflikten.`;
}

function preselectionFor(
  output: AvaOutput,
  kindValue: ProposalKind,
  leads: 'lvstudio' | 'ava',
): { vorauswahl: boolean; grund: string } {
  if (kindValue === 'entfernen') {
    return { vorauswahl: false, grund: 'Entfernen wird nie vorausgewählt — bitte bestätigen.' };
  }
  if (output === 'nurAva') return { vorauswahl: true, grund: 'nur in der AVA geändert' };
  if (output === 'konflikt' || output === 'ohneBasis') {
    return leads === 'ava'
      ? { vorauswahl: true, grund: 'Konflikt — die AVA führt' }
      : { vorauswahl: false, grund: 'Konflikt — LV-Studio führt' };
  }
  return { vorauswahl: false, grund: OUTPUT_WORD[output].wort };
}

const RANK: Record<AvaOutput, number> = {
  konflikt: 0,
  ohneBasis: 1,
  nurAva: 2,
  nurLvStudio: 3,
  gleichGeaendert: 4,
  unveraendert: 5,
};

function strongest(list: readonly AvaOutput[]): AvaOutput {
  return list.reduce<AvaOutput>((m, a) => (RANK[a] < RANK[m] ? a : m), 'unveraendert');
}

const VALUE_FIELDS: readonly ComparisonField[] = [
  'OZ',
  'Kurztext',
  'Langtext',
  'Menge',
  'Einheit',
  'EP',
  'Positionsart',
];

/* ------------------------------------------------------------ the engine */

export function threeWayComparison(e: ComparisonInput): AvaComparison {
  const leads = effective(e.fuehrend);
  const file = e.datei.name;
  const theirs = fromContent(e.datei.inhalt);
  const mine = e.lv.positions.map(fromLv);
  const mineLive = mine.map((m, i) => ({ m, i })).filter((x) => !x.m.entfernt);
  const baseKind: BaseKind = !e.basis
    ? 'keine'
    : e.basis.inhalt
      ? 'voll'
      : e.basis.fassung
        ? 'fingerabdruck'
        : 'keine';
  const base: Side[] =
    baseKind === 'voll'
      ? fromContent(e.basis?.inhalt as LvContent)
      : baseKind === 'fingerabdruck'
        ? fromVersion(e.basis?.fassung as LvVersion)
        : [];

  const lines: AvaComparisonLine[] = [];
  const proposals: AvaProposal[] = [];
  const ozAssignment: OzAssignmentRow[] = [];
  const report: string[] = [];
  let n = 0;
  const newRow = () => `z${++n}`;
  let v = 0;
  const newProposal = (
    x: Omit<AvaProposal, 'id' | 'vorauswahl' | 'vorauswahlGrund' | 'braucht' | 'uebernehmbar'> &
      Partial<Pick<AvaProposal, 'uebernehmbar' | 'braucht'>>,
  ): AvaProposal => {
    const choice = preselectionFor(x.ausgang, x.art, leads);
    const adoptable = x.uebernehmbar ?? true;
    const vs: AvaProposal = {
      ...x,
      id: `v${++v}`,
      braucht: x.braucht ?? [],
      uebernehmbar: adoptable,
      vorauswahl: adoptable && choice.vorauswahl,
      vorauswahlGrund: adoptable ? choice.grund : (x.nichtUebernehmbar ?? 'nicht übernehmbar'),
    };
    proposals.push(vs);
    return vs;
  };

  /* ---- titles first: a position in a new title needs it ---- */
  const titleProposal = new Map<string, string>();
  const titleValue: TitleRow[] = [];
  const tBase =
    baseKind === 'voll' ? new Map(e.basis?.inhalt?.titel.map((t) => [t.key, t.name])) : null;
  const tAva = new Map(e.datei.inhalt.titel.map((t) => [t.key, t.name]));
  const tLv = new Map(e.lv.titles.map((t) => [t.key, t.name]));
  const titleKeys = [...new Set([...(tBase?.keys() ?? []), ...tAva.keys(), ...tLv.keys()])].sort(
    (a, b) => Number(a) - Number(b) || a.localeCompare(b),
  );
  for (const key of titleKeys) {
    const b = tBase ? (tBase.get(key) ?? null) : undefined;
    const a = tAva.get(key) ?? null;
    const l = tLv.get(key) ?? null;
    const w = (x: string | null | undefined): AvaValue | null =>
      x === null || x === undefined ? null : { anzeige: x, schluessel: normalText(x) };
    const id = `t${key}`;
    const hints: string[] = [];
    let kindValue: RowKind;
    if (a !== null && l !== null) kindValue = b === null ? 'beideNeu' : 'beide';
    else if (a !== null) kindValue = b === null || b === undefined ? 'neuInAva' : 'entferntInLvStudio';
    else if (l !== null) kindValue = b === null || b === undefined ? 'neuInLvStudio' : 'entferntInAva';
    else continue;
    let result: { ausgang: AvaOutput; grund: string };
    if (kindValue === 'beide' || kindValue === 'beideNeu') {
      result = outputOf(b === null ? null : w(b), w(a), w(l), b !== undefined && b !== null);
    } else if (kindValue === 'neuInAva') {
      result =
        b === undefined
          ? { ausgang: 'ohneBasis', grund: 'nur in der Datei; Basis unbekannt' }
          : { ausgang: 'nurAva', grund: 'in der AVA neu' };
    } else if (kindValue === 'entferntInAva') {
      result = { ausgang: 'nurAva', grund: 'in der AVA nicht mehr vorhanden' };
      hints.push(
        'Für das Entfernen eines Titels gibt es keinen Weg im LV-Kern; seine Positionen stehen einzeln in der Liste. Ein Titel ohne Positionen wird nicht exportiert.',
        'Der Leser sieht einen Titel ohne Positionen nicht — er kann in der AVA auch nur leer sein.',
      );
    } else if (kindValue === 'entferntInLvStudio') {
      result = { ausgang: 'nurLvStudio', grund: 'in LV-Studio nicht mehr vorhanden' };
    } else {
      result = {
        ausgang: b === undefined ? 'ohneBasis' : 'nurLvStudio',
        grund: b === undefined ? 'nur in LV-Studio; Basis unbekannt' : 'in LV-Studio neu',
      };
    }
    const name: FieldComparison = {
      feld: 'Titel',
      basis: b === undefined ? null : w(b),
      ava: w(a),
      lv: w(l),
      ...result,
    };
    const line: TitleRow = { id, key, art: kindValue, name, hinweise: hints };
    if (kindValue === 'neuInAva' && a !== null) {
      const vs = newProposal({
        art: 'titelEinfuegen',
        zeile: id,
        positionKey: null,
        oz: key,
        feld: 'Titel',
        lvWert: '—',
        avaWert: a,
        titel: { key, name: a },
        ausgang: result.ausgang,
        bestaetigen: false,
        grund: `Titel ${key} ${a} ist in der AVA neu`,
      });
      line.vorschlag = vs.id;
      name.vorschlag = vs.id;
      titleProposal.set(key, vs.id);
    } else if (
      (kindValue === 'beide' || kindValue === 'beideNeu') &&
      a !== null &&
      (result.ausgang === 'nurAva' ||
        result.ausgang === 'konflikt' ||
        result.ausgang === 'ohneBasis')
    ) {
      const vs = newProposal({
        art: 'titelUmbenennen',
        zeile: id,
        positionKey: null,
        oz: key,
        feld: 'Titel',
        lvWert: l ?? '—',
        avaWert: a,
        titel: { key, name: a },
        ausgang: result.ausgang,
        bestaetigen: false,
        grund: `Titel ${key}: ${result.grund}`,
      });
      line.vorschlag = vs.id;
      name.vorschlag = vs.id;
    }
    titleValue.push(line);
  }
  const titleThere = (key: string) => tLv.has(key);
  const needsTitle = (key: string): { braucht: string[]; fehlt: boolean } => {
    if (titleThere(key)) return { braucht: [], fehlt: false };
    const id = titleProposal.get(key);
    return id ? { braucht: [id], fehlt: false } : { braucht: [], fehlt: true };
  };

  /* ---- matching ---- */
  // BASE ↔ THEIRS, BASE ↔ MINE; without a base THEIRS ↔ MINE directly.
  const bt = pairUp(base, theirs, false);
  const bm = pairUp(base, mine, baseKind === 'voll');
  report.push(...bt.mehrdeutig, ...bm.mehrdeutig);
  const tToB = new Map(bt.paare.map((p) => [p.b, p]));
  const bToT = new Map(bt.paare.map((p) => [p.a, p]));
  const bToM = new Map(bm.paare.map((p) => [p.a, p.b]));
  const mInBase = new Set(bm.paare.map((p) => p.b));
  // THEIRS without a base partner ↔ MINE positions the base does not know (live).
  const tFree = theirs.map((_, i) => i).filter((i) => !tToB.has(i));
  const mFree = mineLive.filter((x) => !mInBase.has(x.i));
  const tm = pairUp(
    tFree.map((i) => theirs[i] as Side),
    mFree.map((x) => x.m),
    false,
  );
  report.push(...tm.mehrdeutig);
  const tToMNew = new Map(
    tm.paare.map((p) => [tFree[p.a] as number, { m: (mFree[p.b] as { i: number }).i, p }]),
  );
  const mNewPaired = new Set([...tToMNew.values()].map((x) => x.m));

  /* ---- one row ---- */
  const buildRow = (
    kindValue: RowKind,
    b: Side | null,
    t: Side | null,
    m: Side | null,
    rawAssignment: Assignment3 | null,
    baseKnown: boolean,
  ) => {
    const confirmation =
      rawAssignment?.wie === 'ozSchwach' && t && m
        ? (e.bestaetigt ?? []).find(
            (g) => !g.abgelehnt && g.positionKey === m.key && storedFits(g, { oz: t.oz, kurztext: t.kurztext ?? '' }),
          )
        : undefined;
    const assignment: Assignment3 | null = confirmation
      ? { wie: 'oz', grund: `bestätigt am ${confirmation.am.slice(0, 10)} (${confirmation.grund})` }
      : rawAssignment;
    const id = newRow();
    const hints: string[] = [];
    const fields: FieldComparison[] = [];
    const vIds: string[] = [];
    let structureOutput: AvaOutput | null = null;
    const generated = m?.erzeugt === true;
    const shortTextValue = m?.kurztext ?? t?.kurztext ?? b?.kurztext ?? '';
    const ozLv = m && !m.entfernt ? m.oz : (m?.oz ?? null);
    const displayOz = ozLv ?? t?.oz ?? b?.oz ?? '';

    if (kindValue === 'beide' || kindValue === 'beideNeu') {
      for (const field of VALUE_FIELDS) {
        const bw = baseKnown ? valueFrom(field, b, 'basis') : null;
        const aw = valueFrom(field, t, 'ava');
        const lw = valueFrom(field, m, 'lv');
        const r = outputOf(bw, aw, lw, baseKnown && bw !== null);
        const fv: FieldComparison = { feld: field, basis: bw, ava: aw, lv: lw, ...r };
        fields.push(fv);
        if (r.ausgang !== 'nurAva' && r.ausgang !== 'konflikt' && r.ausgang !== 'ohneBasis')
          continue;
        if (!aw || !m || !t) continue;
        if (field === 'Positionsart') {
          // The reader reads no kind; a known AVA kind would be proposed through setzePositionsart.
          const vs = newProposal({
            art: 'wert',
            zeile: id,
            positionKey: m.key ?? null,
            oz: displayOz,
            feld: field,
            lvWert: lw?.anzeige ?? '—',
            avaWert: aw.anzeige,
            wert: t.art ?? null,
            ausgang: r.ausgang,
            bestaetigen: false,
            grund: `Positionsart: ${r.grund}`,
            ...(t.art && !knowsKind(t.art)
              ? {
                  uebernehmbar: false,
                  nichtUebernehmbar: `Positionsart „${t.art}“ kennt LV-Studio nicht.`,
                }
              : {}),
          });
          fv.vorschlag = vs.id;
          vIds.push(vs.id);
          continue;
        }
        if (field === 'OZ') {
          const targetTitle = t.titel;
          const tb = needsTitle(targetTitle);
          const notMatching = tb.fehlt ? `Gliederungspunkt ${targetTitle} gibt es in LV-Studio nicht.` : undefined;
          const vs = newProposal({
            art: 'umnummerieren',
            zeile: id,
            positionKey: m.key ?? null,
            oz: displayOz,
            feld: field,
            lvWert: m.oz,
            avaWert: t.oz,
            ozNeu: t.oz,
            ausgang: r.ausgang,
            bestaetigen: false,
            braucht: tb.braucht,
            grund: `OZ ${m.oz} → ${t.oz}: ${r.grund}${assignment ? ` (${assignment.grund})` : ''}`,
            ...(notMatching ? { uebernehmbar: false, nichtUebernehmbar: notMatching } : {}),
          });
          fv.vorschlag = vs.id;
          vIds.push(vs.id);
          continue;
        }
        let notMatching: string | undefined;
        if (field === 'Einheit' && generated) {
          notMatching =
            'Die Einheit einer erzeugten Position ist die Abrechnungsregel des Planers (Einstellungen) — dort ändern; der EP fiele dabei weg.';
        }
        const raw: string | number | null =
          field === 'Menge'
            ? (normalQuantity(t) ?? null)
            : field === 'EP'
              ? (t.ep ?? null)
              : field === 'Kurztext'
                ? (t.kurztext ?? '')
                : field === 'Langtext'
                  ? (t.langtext ?? '')
                  : (t.einheit ?? '').trim();
        if (field === 'Menge' && raw === null) continue;
        const open = m.offen?.includes(field);
        const vs = newProposal({
          art: 'wert',
          zeile: id,
          positionKey: m.key ?? null,
          oz: displayOz,
          feld: field,
          lvWert: lw?.anzeige ?? '—',
          avaWert: aw.anzeige,
          wert: raw,
          ausgang: r.ausgang,
          bestaetigen: false,
          grund: `${field}: ${r.grund}${generated && field !== 'Einheit' ? ' — wird manueller Wert, der Rechenweg bleibt' : ''}`,
          ...(notMatching ? { uebernehmbar: false, nichtUebernehmbar: notMatching } : {}),
        });
        if (open) {
          vs.vorauswahl = false;
          vs.vorauswahlGrund = 'offener Quellkonflikt in LV-Studio — erst dort entscheiden';
          hints.push(`${field}: in LV-Studio ist ein Konflikt mit der Quelle offen.`);
        }
        fv.vorschlag = vs.id;
        vIds.push(vs.id);
      }
      if (t && m && b && baseKnown) {
        const ozFrom = fields.find((f) => f.feld === 'OZ');
        if (ozFrom && ozFrom.ausgang !== 'unveraendert' && ozFrom.ausgang !== 'nurLvStudio') {
          ozAssignment.push({
            alt: b.oz,
            neu: t.oz,
            lv: m.oz,
            kurztext: shortTextValue,
            wie: assignment?.wie ?? 'oz',
            grund: assignment?.grund ?? '',
            ...(ozFrom.vorschlag ? { vorschlag: ozFrom.vorschlag } : {}),
          });
        }
      }
      if (assignment?.wie === 'ozSchwach') hints.push(`Zuordnung unsicher: ${assignment.grund}.`);
      if (generated)
        hints.push(
          'Erzeugte Position: Werte aus der AVA werden manuelle Werte; der Rechenweg bleibt, eine spätere Quelländerung wird ein Konflikt.',
        );
      if (m?.entfernt) hints.push('In LV-Studio als entfernt markiert.');
    } else if (kindValue === 'neuInAva' && t) {
      const k = kindForNew({
        kurztext: t.kurztext ?? '',
        menge: normalQuantity(t) ?? null,
        einheit: t.einheit ?? '',
        ep: t.ep ?? null,
        art: t.art ?? null,
      });
      const tb = needsTitle(t.titel);
      const output: AvaOutput = baseKnown ? 'nurAva' : 'ohneBasis';
      const vs = newProposal({
        art: 'einfuegen',
        zeile: id,
        positionKey: null,
        oz: t.oz,
        lvWert: '—',
        avaWert: `${t.oz} ${t.kurztext ?? ''}`.trim(),
        neu: {
          titel: t.titel,
          oz: t.oz,
          kurztext: t.kurztext ?? '',
          langtext: t.langtext ?? '',
          menge: normalQuantity(t) ?? null,
          einheit: (t.einheit ?? '').trim(),
          art: k.art,
          artHinweis: k.hinweis,
        },
        ausgang: output,
        bestaetigen: false,
        braucht: tb.braucht,
        grund: baseKnown
          ? 'in der AVA neu — als Handposition mit OZ, Titel und Art der AVA'
          : 'nur in der Datei; ob die AVA sie ergänzt oder LV-Studio sie entfernt hat, ist ohne Basis unbekannt',
        ...(tb.fehlt
          ? {
              uebernehmbar: false,
              nichtUebernehmbar: `Gliederungspunkt ${t.titel} gibt es weder in LV-Studio noch in der Datei.`,
            }
          : {}),
      });
      vIds.push(vs.id);
      hints.push(k.hinweis);
      for (const field of VALUE_FIELDS) {
        fields.push({
          feld: field,
          basis: null,
          ava: valueFrom(field, t, 'ava'),
          lv: null,
          ausgang: output,
          grund: 'nur in der Datei',
        });
      }
    } else if (kindValue === 'entferntInAva' && m && b) {
      const changed = VALUE_FIELDS.filter((field) => {
        const bw = valueFrom(field, b, 'basis');
        const lw = valueFrom(field, m, 'lv');
        return bw !== null && lw !== null && bw.schluessel !== lw.schluessel;
      });
      const output: AvaOutput = changed.length > 0 ? 'konflikt' : 'nurAva';
      for (const field of VALUE_FIELDS) {
        const bw = valueFrom(field, b, 'basis');
        const lw = valueFrom(field, m, 'lv');
        fields.push({
          feld: field,
          basis: bw,
          ava: null,
          lv: lw,
          ausgang: changed.includes(field) ? 'nurLvStudio' : 'unveraendert',
          grund: 'in der Datei nicht mehr vorhanden',
        });
      }
      const vs = newProposal({
        art: 'entfernen',
        zeile: id,
        positionKey: m.key ?? null,
        oz: m.oz,
        lvWert: `${m.oz} ${m.kurztext ?? ''}`.trim(),
        avaWert: '— (nicht mehr in der Datei)',
        ausgang: output,
        bestaetigen: true,
        grund:
          changed.length > 0
            ? `In der AVA entfernt, in LV-Studio seither geändert (${changed.join(', ')}) — Konflikt; entfernen nur nach Bestätigung`
            : 'In der AVA entfernt — entfernen nur nach Bestätigung (die Position bleibt als „entfernt“ im LV, zurück mit Rückgängig)',
      });
      vIds.push(vs.id);
    } else if (kindValue === 'entferntInLvStudio' && t) {
      const avaChanged = baseKnown
        ? VALUE_FIELDS.filter((field) => {
            const bw = valueFrom(field, b, 'basis');
            const aw = valueFrom(field, t, 'ava');
            return bw !== null && aw !== null && bw.schluessel !== aw.schluessel;
          })
        : [];
      const output: AvaOutput = avaChanged.length > 0 ? 'konflikt' : 'nurLvStudio';
      structureOutput = output;
      for (const field of VALUE_FIELDS) {
        fields.push({
          feld: field,
          basis: baseKnown ? valueFrom(field, b, 'basis') : null,
          ava: valueFrom(field, t, 'ava'),
          lv: null,
          ausgang: avaChanged.includes(field) ? 'nurAva' : 'unveraendert',
          grund: 'in LV-Studio entfernt',
        });
      }
      if (m?.entfernt && m.key && avaChanged.length > 0) {
        const vs = newProposal({
          art: 'wiederherstellen',
          zeile: id,
          positionKey: m.key,
          oz: m.oz,
          lvWert: 'entfernt',
          avaWert: `${t.oz} geändert (${avaChanged.join(', ')})`,
          ausgang: output,
          bestaetigen: false,
          grund: `In LV-Studio entfernt, in der AVA seither geändert (${avaChanged.join(', ')}) — wiederherstellen?`,
        });
        vIds.push(vs.id);
      } else {
        hints.push(
          avaChanged.length > 0
            ? `In der AVA geändert (${avaChanged.join(', ')}), in LV-Studio nicht mehr vorhanden — nur berichtet.`
            : 'In LV-Studio entfernt — bleibt entfernt; die AVA kennt das noch nicht.',
        );
      }
    } else if (kindValue === 'neuInLvStudio' && m) {
      for (const field of VALUE_FIELDS) {
        fields.push({
          feld: field,
          basis: null,
          ava: null,
          lv: valueFrom(field, m, 'lv'),
          ausgang: baseKnown ? 'nurLvStudio' : 'ohneBasis',
          grund: 'nur in LV-Studio',
        });
      }
      hints.push(
        baseKnown
          ? 'Neu in LV-Studio — bleibt; die AVA kennt sie noch nicht.'
          : 'Nur in LV-Studio; ohne Basis bleibt offen, ob die AVA sie entfernt hat — nichts wird vorgeschlagen.',
      );
    }

    const output =
      kindValue === 'neuInLvStudio'
        ? baseKnown
          ? 'nurLvStudio'
          : 'ohneBasis'
        : strongest([
            ...(structureOutput ? [structureOutput] : []),
            ...fields.map((f) => f.ausgang),
            ...vIds.map((x) => (proposals.find((y) => y.id === x) as AvaProposal).ausgang),
          ]);
    lines.push({
      id,
      art: kindValue,
      positionKey: m?.key ?? null,
      oz: { basis: b?.oz ?? null, ava: t?.oz ?? null, lv: ozLv },
      kurztext: shortTextValue,
      erzeugt: generated,
      zuordnung: assignment,
      felder: fields,
      ausgang: output,
      vorschlaege: vIds,
      hinweise: hints,
    });
  };

  const full = baseKind !== 'keine';
  // Rows of the base.
  base.forEach((b, bi) => {
    const tp = bToT.get(bi);
    const t = tp ? (theirs[tp.b] as Side) : null;
    const mi = bToM.get(bi);
    const mRaw = mi !== undefined ? (mine[mi] as Side) : null;
    const m = mRaw && !mRaw.entfernt ? mRaw : null;
    const z = tp ? { wie: tp.how, grund: tp.reason } : null;
    if (t && m) buildRow('beide', b, t, m, z, true);
    else if (t) buildRow('entferntInLvStudio', b, t, mRaw, z, true);
    else if (m) buildRow('entferntInAva', b, null, m, null, true);
  });
  // THEIRS without a base partner.
  theirs.forEach((t, ti) => {
    if (tToB.has(ti)) return;
    const pair = tToMNew.get(ti);
    if (pair) {
      buildRow(
        'beideNeu',
        null,
        t,
        mine[pair.m] as Side,
        { wie: pair.p.how, grund: pair.p.reason },
        false,
      );
    } else {
      buildRow('neuInAva', null, t, null, null, full);
    }
  });
  // MINE positions neither the base nor the file knows.
  for (const { m, i } of mineLive) {
    if (mInBase.has(i) || mNewPaired.has(i)) continue;
    buildRow('neuInLvStudio', null, null, m, null, full);
  }
  if (!full) {
    // Two-way: rows matched THEIRS ↔ MINE directly carry „ohne Basis“ per field.
    for (const z of lines) {
      if (z.art === 'beideNeu') z.art = 'beide';
    }
    for (const z of lines) {
      if (z.art !== 'beide' || !z.zuordnung) continue;
      const ozF = z.felder.find((f) => f.feld === 'OZ');
      if (z.oz.ava && z.oz.lv && ozF && ozF.ausgang === 'ohneBasis') {
        ozAssignment.push({
          alt: z.oz.lv,
          neu: z.oz.ava,
          lv: z.oz.lv,
          kurztext: z.kurztext,
          wie: z.zuordnung.wie,
          grund: z.zuordnung.grund,
          ...(ozF.vorschlag ? { vorschlag: ozF.vorschlag } : {}),
        });
      }
    }
  }

  lines.sort((a, b) =>
    compareOz(a.oz.lv ?? a.oz.ava ?? a.oz.basis ?? '', b.oz.lv ?? b.oz.ava ?? b.oz.basis ?? ''),
  );
  ozAssignment.sort((a, b) => compareOz(a.alt, b.alt));

  /* ---- numbers and words ---- */
  const numbers = Object.fromEntries([
    ...OUTPUTS.map((a) => [a, 0]),
    ...(Object.keys(ROWS_WORD) as RowKind[]).map((a) => [a, 0]),
    ['vorschlaege', proposals.length],
  ]) as AvaComparison['zahlen'];
  for (const z of lines) {
    numbers[z.ausgang] += 1;
    numbers[z.art] += 1;
  }
  const parts: string[] = [];
  if (numbers.neuInAva > 0) parts.push(`${numbers.neuInAva} neu in der AVA`);
  if (numbers.entferntInAva > 0) parts.push(`${numbers.entferntInAva} in der AVA entfernt`);
  if (ozAssignment.length > 0) parts.push(`${ozAssignment.length} umnummeriert`);
  const titleNew = titleValue.filter((t) => t.art === 'neuInAva').length;
  if (titleNew > 0) parts.push(`${titleNew} Titel neu`);
  for (const a of ['konflikt', 'ohneBasis', 'nurAva', 'nurLvStudio'] as const) {
    if (numbers[a] > 0) parts.push(`${numbers[a]} ${OUTPUT_WORD[a].kurz}`);
  }
  const baseText =
    baseKind === 'voll'
      ? `Drei-Wege-Vergleich gegen ${e.basis?.quelle === 'ruecklauf' ? 'den zuletzt durchgesehenen Rücklauf' : 'den Versand'} ${e.basis?.vorgangId} (${e.basis?.datei}).`
      : baseKind === 'fingerabdruck'
        ? `Basis ${e.basis?.vorgangId} (${e.basis?.datei}) hat nur den Fingerabdruck (Versand vor 0048): Drei-Wege-Vergleich für Menge, Einheit, Kurztext, Langtext und Positionsart; EP und Titel nur zwei Wege.`
        : 'Kein Versand als Basis — nur ein Zwei-Wege-Vergleich: jede Abweichung ist „Basis unbekannt“.';
  return {
    importId: e.importId ?? null,
    datei: file,
    phase: e.datei.phase,
    basis: {
      art: baseKind,
      vorgangId: e.basis?.vorgangId ?? null,
      datei: e.basis?.datei ?? null,
      am: e.basis?.am ?? null,
      quelle: e.basis?.quelle ?? null,
      text: baseText,
    },
    fuehrend: {
      einstellung: e.fuehrend.einstellung,
      wirksam: leads,
      text: leadingText(e.fuehrend),
    },
    zeilen: lines,
    titel: titleValue,
    ozZuordnung: ozAssignment,
    vorschlaege: proposals,
    zahlen: numbers,
    zusammenfassung: `${file}: ${parts.length > 0 ? parts.join(' · ') : 'keine Unterschiede'} — ${proposals.length} Vorschlag/Vorschläge, nichts übernommen.`,
    grenzen: [...READER_LIMITS, ...report],
    hinweis: DRAFT_HINT,
  };
}

/* ------------------------------------------------------------- the plan */

export type ComparisonOperation =
  | { art: 'titelEinfuegen'; vorschlag: string; key: string; name: string }
  | { art: 'titelUmbenennen'; vorschlag: string; key: string; name: string }
  | { art: 'wiederherstellen'; vorschlag: string; positionKey: string; oz: string }
  | { art: 'umnummerieren'; vorschlag: string; positionKey: string; oz: string; ozNeu: string }
  | {
      art: 'wert';
      vorschlag: string;
      positionKey: string;
      oz: string;
      feld: ComparisonField;
      wert: string | number | null;
      vorher: string;
      /** For an Einheit: an EP from the AVA follows in the same step (else the EP goes, 14,50 €/m is wrong as €/m³). */
      epFolgt?: boolean;
    }
  | { art: 'einfuegen'; vorschlag: string; neu: NewPositionFromAva }
  | { art: 'entfernen'; vorschlag: string; positionKey: string; oz: string };

export interface ComparisonPlan {
  /** In the order the store applies them: titles, restore, renumber, values, inserts, deletions. */
  operationen: ComparisonOperation[];
  /** Per proposal looked at: „aus AVA übernommen“ or „LV-Studio behalten“. */
  entscheidungen: { vorschlag: AvaProposal; wahl: 'ava' | 'lvstudio' }[];
  /** Chosen but not applicable, with the reason. */
  abgelehnt: { vorschlag: AvaProposal; grund: string }[];
  /** The reason every manual value carries. */
  grund: string;
}

const ORDER: Record<ComparisonOperation['art'], number> = {
  titelEinfuegen: 0,
  titelUmbenennen: 1,
  wiederherstellen: 2,
  umnummerieren: 3,
  wert: 4,
  einfuegen: 5,
  entfernen: 6,
};

const FIELD_ORDER: Partial<Record<ComparisonField, number>> = { Einheit: 0, EP: 2 };

/**
 * The planner's selection → operations. `gewaehlt` = the proposal ids ticked;
 * without it, the pre-selection. A deletion is applied only when its id is in
 * `gewaehlt` explicitly. A proposal whose dependency (the new title) is not
 * chosen is refused with the reason.
 */
export function comparisonPlan(a: AvaComparison, chosen?: readonly string[]): ComparisonPlan {
  const yes = new Set(chosen ?? a.vorschlaege.filter((v) => v.vorauswahl).map((v) => v.id));
  const operations: ComparisonOperation[] = [];
  const decisions: ComparisonPlan['entscheidungen'] = [];
  const rejected: ComparisonPlan['abgelehnt'] = [];
  const byId = new Map(a.vorschlaege.map((v) => [v.id, v]));
  for (const v of a.vorschlaege) {
    if (!yes.has(v.id)) {
      decisions.push({ vorschlag: v, wahl: 'lvstudio' });
      continue;
    }
    if (!v.uebernehmbar) {
      rejected.push({ vorschlag: v, grund: v.nichtUebernehmbar ?? 'nicht übernehmbar' });
      decisions.push({ vorschlag: v, wahl: 'lvstudio' });
      continue;
    }
    if (v.bestaetigen && chosen === undefined) {
      decisions.push({ vorschlag: v, wahl: 'lvstudio' });
      continue;
    }
    const isMissing = v.braucht.filter((b) => !yes.has(b));
    if (isMissing.length > 0) {
      const names = isMissing.map((b) => byId.get(b)?.grund ?? b).join('; ');
      rejected.push({ vorschlag: v, grund: `braucht zuerst: ${names}` });
      decisions.push({ vorschlag: v, wahl: 'lvstudio' });
      continue;
    }
    decisions.push({ vorschlag: v, wahl: 'ava' });
    switch (v.art) {
      case 'titelEinfuegen':
      case 'titelUmbenennen':
        if (v.titel) operations.push({ art: v.art, vorschlag: v.id, ...v.titel });
        break;
      case 'wiederherstellen':
        if (v.positionKey)
          operations.push({ art: v.art, vorschlag: v.id, positionKey: v.positionKey, oz: v.oz });
        break;
      case 'umnummerieren':
        if (v.positionKey && v.ozNeu) {
          operations.push({
            art: v.art,
            vorschlag: v.id,
            positionKey: v.positionKey,
            oz: v.oz,
            ozNeu: v.ozNeu,
          });
        }
        break;
      case 'wert':
        if (v.positionKey && v.feld) {
          operations.push({
            art: 'wert',
            vorschlag: v.id,
            positionKey: v.positionKey,
            oz: v.oz,
            feld: v.feld,
            wert: v.wert ?? null,
            vorher: v.lvWert,
          });
        }
        break;
      case 'einfuegen':
        if (v.neu) operations.push({ art: 'einfuegen', vorschlag: v.id, neu: v.neu });
        break;
      case 'entfernen':
        if (v.positionKey)
          operations.push({
            art: 'entfernen',
            vorschlag: v.id,
            positionKey: v.positionKey,
            oz: v.oz,
          });
        break;
    }
  }
  const unitPriceFor = new Set(
    operations
      .filter((o) => o.art === 'wert' && o.feld === 'EP')
      .map((o) => (o as { positionKey: string }).positionKey),
  );
  for (const o of operations) {
    if (o.art === 'wert' && o.feld === 'Einheit') o.epFolgt = unitPriceFor.has(o.positionKey);
  }
  operations.sort(
    (x, y) =>
      ORDER[x.art] - ORDER[y.art] ||
      (x.art === 'wert' && y.art === 'wert'
        ? (FIELD_ORDER[x.feld] ?? 1) - (FIELD_ORDER[y.feld] ?? 1)
        : 0),
  );
  return { operationen: operations, entscheidungen: decisions, abgelehnt: rejected, grund: returnReason(a.datei) };
}
