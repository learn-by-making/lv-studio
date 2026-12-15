/**
 * The block definition format `lvstudio-baustein/1`.
 *
 * An own block is **data, not code**: a header (id, name, author, version,
 * ports) and a pipeline of parts the interpreter knows. Nothing in a
 * definition is ever evaluated — no expression, no regular expression, no
 * script. A condition compares a cell with a value, a template replaces
 * `{Spalte}`, and that is all a file can ask for. This is what makes sharing a
 * block between offices safe without a sandbox („Weg A"); a code SDK („Weg B")
 * needs its own security decision and is not built.
 *
 * Reading is strict: an unknown field is refused, not ignored, so nothing can
 * ride along in a shared file that the review page does not show. A newer
 * format is refused with a German message rather than half-read.
 */
import { ownInsteadOfOffice, type PositionKind, positionKinds, type AlternativeRole } from '@lv-studio/lv-model';
import type { ConfirmableValue } from '@lv-studio/module-api';
import type { BlockPhase, PortKind } from '@lv-studio/workflow';

export const BLOCK_FORMAT = 'lvstudio-baustein/1';
export const BLOCK_FORMAT_VERSION = 1;
/** File ending of a shared block. */
export const BLOCK_ENDING = '.lvbaustein.json';

/**
 * What an own block may read. Everything else arrives through other blocks. Both arrive on the one
 * `list` wire since KA2: `rooms` is a Liste of Räume, `list` any other Liste (`asBlockDefinition`).
 * The words stay, because files of `lvstudio-baustein/1` already write them.
 */
export const ALLOWED_INPUTS = ['list', 'rooms'] as const;
/** What an own block may produce. Never `lv`: the LV is written by core's merge. */
export const ALLOWED_OUTPUTS = [
  'positions',
  'list',
  'findings',
] as const satisfies readonly PortKind[];
export type Input = (typeof ALLOWED_INPUTS)[number];
export type Output = (typeof ALLOWED_OUTPUTS)[number];

/* ---------------- conditions ---------------- */

/** One comparison of a cell. Three verdicts: ja, nein, unklar (a missing value). */
export type Condition =
  | { spalte: string; op: 'gleich' | 'ungleich'; wert: string | number }
  | { spalte: string; op: 'enthaelt' | 'enthaeltNicht'; wert: string }
  | { spalte: string; op: 'zwischen'; von: number | null; bis: number | null }
  | { spalte: string; op: 'gesetzt' | 'fehlt' };

export type ConditionOp = Condition['op'];
export const CONDITION_OPS: readonly ConditionOp[] = [
  'gleich',
  'ungleich',
  'enthaelt',
  'enthaeltNicht',
  'zwischen',
  'gesetzt',
  'fehlt',
];

/** Where a position's quantity comes from: one column's value per row, or one per row. */
export type QuantityDetail = { art: 'spalte'; spalte: string } | { art: 'anzahl' };

/** A title of the LV: number part („01") and name. */
export interface TitleDetail {
  nummer: string;
  name: string;
}

/* ---------------- parts (Bausteinteile) ---------------- */

/** One target field of a table mapping. */
export interface ColumnField {
  /** The name the rest of the block uses, e.g. `breite`. */
  feld: string;
  /** Headings that mean this field (compared without unit, case and punctuation). */
  ueberschriften: string[];
  /** Without it the rows of that table cannot be read (they are dropped and named). */
  pflicht?: boolean;
  /** The unit the block expects. A heading with another unit is not taken. */
  einheit?: string;
}

export interface PartColumns {
  art: 'spalten';
  felder: ColumnField[];
  /** Keep the columns no field claims (under their own heading). Default: false. */
  andereBehalten?: boolean;
}

export interface PartFilter {
  art: 'filter';
  bedingungen: Condition[];
  /** How several conditions combine. Default `und`. */
  verknuepfung?: 'und' | 'oder';
  /** Rows the filter cannot judge (a silent field) are kept only when ticked. Counted either way. */
  unklarMitnehmen?: boolean;
}

export interface RuleThen {
  titel?: TitleDetail;
  kurztext?: string;
  langtext?: string;
  einheit?: string;
  menge?: QuantityDetail;
  positionsart?: PositionKind;
  /** Group of a Wahlposition („A"); only with `positionsart: 'wahl'`. */
  wahlGruppe?: string;
  /** Role of a Wahlposition (gbn/11); only with `positionsart: 'wahl'`. */
  wahlRolle?: AlternativeRole;
  /** Bedarfsposition mit (default) or ohne GP (gbn/11); only with `positionsart: 'bedarf'`. */
  mitGp?: boolean;
}

export interface Rule {
  name?: string;
  /** All must hold. Empty = every row. */
  wenn: Condition[];
  dann: RuleThen;
}

export interface PartRules {
  art: 'regeln';
  /** The first rule that says „ja" wins. A row no rule takes is reported, never invented. */
  regeln: Rule[];
}

export interface PartTemplate {
  art: 'vorlage';
  /** One statement per line; a line whose placeholder has no value is dropped and reported. */
  kurztext: string;
  langtext: string;
  titel?: TitleDetail;
  einheit?: string;
  menge?: QuantityDetail;
  /** Column whose value identifies a row (door number) — keeps position keys stable. */
  kennung?: string;
  /** What a breakdown row is about. Default `einbau`. */
  gegenstand?: 'raum' | 'tuer' | 'einbau' | 'bauteil';
  /** Product columns whose names may reach the text — ticked per column, empty by default. */
  produktNennen?: string[];
}

export interface PartGroup {
  art: 'gruppieren';
  /** Rows equal in these columns become one position. Empty: nothing is merged. */
  spalten: string[];
  /** Sum of the row quantities (default) or the number of rows. */
  menge?: 'summe' | 'anzahl';
}

export interface PartFaktor {
  art: 'faktor';
  /** The measured column, e.g. `flaeche`. */
  spalte: string;
  /** The planner's factor. `value: null` = no quantity for these rows, reported. */
  faktor: ConfirmableValue;
  /** Name of the derived column. */
  ziel: string;
  /** Unit of the derived column, e.g. `m³`. */
  einheit: string;
}

export interface Check {
  name: string;
  /** All must hold for a finding. At least one: a finding carries the numbers it rests on. */
  wenn: Condition[];
  /** Headline, may use `{Spalte}`. */
  text: string;
  hinweis: string;
  schwere?: 'auffaellig' | 'hinweis';
}

export interface PartCheck {
  art: 'pruefen';
  pruefungen: Check[];
}

export type BlockPart =
  | PartColumns
  | PartFilter
  | PartRules
  | PartTemplate
  | PartGroup
  | PartFaktor
  | PartCheck;

export type PartKind = BlockPart['art'];
export const PART_KINDS: readonly PartKind[] = [
  'spalten',
  'filter',
  'regeln',
  'vorlage',
  'gruppieren',
  'faktor',
  'pruefen',
];

export const PART_LABEL: Readonly<Record<PartKind, string>> = {
  spalten: 'Spalten zuordnen',
  filter: 'Zeilen auswählen',
  regeln: 'Regeln (wenn … dann)',
  vorlage: 'Textvorlage',
  gruppieren: 'Zusammenfassen',
  faktor: 'Abgeleitete Menge (Faktor)',
  pruefen: 'Prüfen (Befunde)',
};

/* ---------------- sharing (Teilen in drei Stufen) ---------------- */

/** Who a block is meant for. Absent = `privat`. */
export const VISIBILITIES = ['privat', 'team', 'oeffentlich'] as const;
export type Visibility = (typeof VISIBILITIES)[number];
/**
 * Old names of the levels, still accepted for one release —
 * in a file and on the command line — with a hint: `buero` and `intern`
 * → `team`, `gemeinschaft` → `oeffentlich`. Never written.
 */
export const VISIBILITY_OLD: Readonly<Record<string, Visibility>> = {
  buero: 'team',
  intern: 'team',
  gemeinschaft: 'oeffentlich',
};

/** The current level for an old name; undefined for anything else. */
export function newTier(old: string): Visibility | undefined {
  return Object.hasOwn(VISIBILITY_OLD, old) ? VISIBILITY_OLD[old] : undefined;
}

/** „‚buero‘ heißt jetzt ‚team‘." */
export function tierRenamed(old: string): string {
  return `‚${old}‘ heißt jetzt ‚${newTier(old) ?? old}‘.`;
}
/** Licences a community block may carry (SPDX ids). */
export const LICENCES = ['Apache-2.0', 'CC0-1.0', 'CC-BY-4.0'] as const;
export type Licence = (typeof LICENCES)[number];

/**
 * How far a block is meant to travel. Information only — nothing in it is
 * evaluated, and it changes nothing the interpreter does.
 */
export interface Sharing {
  sichtbarkeit: Visibility;
  lizenz?: Licence;
  schlagworte?: string[];
  gewerke?: string[];
  /** Optional, deliberately published by the author (a pseudonym or a project page is fine). */
  kontakt?: string;
  /** The example table that travels with a community package; must be invented. */
  beispiel?: { datei: string; fiktiv: boolean };
}

/* ---------------- the definition ---------------- */

export interface OwnBlock {
  format: typeof BLOCK_FORMAT;
  /** Namespaced, lower case: `buero.tueren-zu-lv`. */
  id: string;
  name: string;
  beschreibung: string;
  autor: string;
  buero?: string;
  /** `1.0.0`. Same id and a higher version is an update, offered — never silently applied. */
  version: string;
  phase?: BlockPhase;
  /** Sharing level, licence and tags. Absent = privat. */
  teilen?: Sharing;
  eingaenge: Input[];
  ausgaenge: Output[];
  teile: BlockPart[];
}

/* ---------------- reading ---------------- */

export type ReadResult =
  | { ok: true; block: OwnBlock; hints?: string[] }
  | { ok: false; error: string; reasons: string[] };

const ID_PATTERN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const VERSION_PATTERN = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
const PHASES = new Set<string>([
  'grundlagen',
  'produkte',
  'vorlagen',
  'mengen',
  'texte',
  'uebergeordnet',
  'export',
  'leselv',
  'offen',
]);
const POSITION_KINDS = new Set<string>(positionKinds);
const SOURCES = new Set<string>(['vorbelegt', 'eigene', 'planer']);
/** Longest text field; a definition is a description, not a document. */
const MAX_TEXT = 4000;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TEXT;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function onlyFields(o: Obj, allowed: readonly string[], where: string, reasons: string[]): void {
  for (const k of Object.keys(o)) {
    if (!allowed.includes(k)) reasons.push(`${where}: unbekanntes Feld „${k}“ (nicht übernommen).`);
  }
}

function text(o: Obj, k: string, where: string, reasons: string[], required = true): void {
  if (o[k] === undefined && !required) return;
  if (!isText(o[k])) reasons.push(`${where}: Feld „${k}“ fehlt oder ist kein Text.`);
}

function checkCondition(b: unknown, where: string, reasons: string[]): void {
  if (!isObj(b)) {
    reasons.push(`${where}: keine Bedingung.`);
    return;
  }
  if (!isText(b.spalte) || b.spalte.trim() === '') reasons.push(`${where}: Spalte fehlt.`);
  const op = b.op;
  if (typeof op !== 'string' || !(CONDITION_OPS as readonly string[]).includes(op)) {
    reasons.push(`${where}: Vergleich „${String(op)}“ unbekannt.`);
    return;
  }
  if (op === 'gleich' || op === 'ungleich') {
    onlyFields(b, ['spalte', 'op', 'wert'], where, reasons);
    if (!isText(b.wert) && !isNumber(b.wert)) reasons.push(`${where}: Vergleichswert fehlt.`);
  } else if (op === 'enthaelt' || op === 'enthaeltNicht') {
    onlyFields(b, ['spalte', 'op', 'wert'], where, reasons);
    if (!isText(b.wert) || b.wert.trim() === '') reasons.push(`${where}: Suchtext fehlt.`);
  } else if (op === 'zwischen') {
    onlyFields(b, ['spalte', 'op', 'von', 'bis'], where, reasons);
    const from = b.von ?? null;
    const until = b.bis ?? null;
    if ((from !== null && !isNumber(from)) || (until !== null && !isNumber(until))) {
      reasons.push(`${where}: „von“ und „bis“ müssen Zahlen oder leer sein.`);
    } else if (from === null && until === null) {
      reasons.push(`${where}: „zwischen“ braucht mindestens eine Grenze.`);
    } else if (from !== null && until !== null && from > until) {
      reasons.push(`${where}: „von“ ist größer als „bis“.`);
    }
  } else {
    onlyFields(b, ['spalte', 'op'], where, reasons);
  }
}

function checkConditions(v: unknown, where: string, reasons: string[]): void {
  if (!Array.isArray(v)) {
    reasons.push(`${where}: Bedingungen fehlen.`);
    return;
  }
  v.forEach((b, i) => {
    checkCondition(b, `${where}, Bedingung ${i + 1}`, reasons);
  });
}

function checkQuantity(v: unknown, where: string, reasons: string[]): void {
  if (v === undefined) return;
  if (!isObj(v)) {
    reasons.push(`${where}: Mengenangabe ungültig.`);
    return;
  }
  if (v.art === 'anzahl') onlyFields(v, ['art'], where, reasons);
  else if (v.art === 'spalte') {
    onlyFields(v, ['art', 'spalte'], where, reasons);
    if (!isText(v.spalte) || v.spalte.trim() === '') reasons.push(`${where}: Mengenspalte fehlt.`);
  } else reasons.push(`${where}: Mengenangabe „${String(v.art)}“ unbekannt.`);
}

function checkTitle(v: unknown, where: string, reasons: string[]): void {
  if (v === undefined) return;
  if (!isObj(v) || !isText(v.nummer) || !isText(v.name) || v.nummer.trim() === '') {
    reasons.push(`${where}: Titel braucht Nummer und Name.`);
    return;
  }
  onlyFields(v, ['nummer', 'name'], where, reasons);
  if (!/^\d{1,4}$/.test(v.nummer)) reasons.push(`${where}: Titelnummer „${v.nummer}“ ist keine Zahl.`);
}

function checkFaktor(v: unknown, where: string, reasons: string[]): void {
  if (!isObj(v)) {
    reasons.push(`${where}: Faktor fehlt.`);
    return;
  }
  onlyFields(v, ['label', 'value', 'unit', 'source', 'confirmed', 'reference'], where, reasons);
  if (!isText(v.label)) reasons.push(`${where}: Bezeichnung des Faktors fehlt.`);
  if (!isText(v.unit)) reasons.push(`${where}: Einheit des Faktors fehlt.`);
  if (v.value !== null && !isNumber(v.value))
    reasons.push(`${where}: Faktor ist keine Zahl und nicht leer.`);
  if (typeof v.source !== 'string' || !SOURCES.has(v.source)) {
    reasons.push(`${where}: Herkunft „${String(v.source)}“ nicht erlaubt (vorbelegt, eigene, planer).`);
  }
  if (typeof v.confirmed !== 'boolean') reasons.push(`${where}: „confirmed“ fehlt.`);
  if (v.value === null && v.confirmed === true) {
    reasons.push(`${where}: ein leerer Faktor kann nicht bestätigt sein.`);
  }
}

function checkPart(t: unknown, where: string, reasons: string[]): void {
  if (!isObj(t)) {
    reasons.push(`${where}: kein Bausteinteil.`);
    return;
  }
  switch (t.art) {
    case 'spalten': {
      onlyFields(t, ['art', 'felder', 'andereBehalten'], where, reasons);
      if (t.andereBehalten !== undefined && typeof t.andereBehalten !== 'boolean') {
        reasons.push(`${where}: „andereBehalten“ ist kein Ja/Nein.`);
      }
      if (!Array.isArray(t.felder) || t.felder.length === 0) {
        reasons.push(`${where}: keine Felder.`);
        return;
      }
      t.felder.forEach((f, i) => {
        const w = `${where}, Feld ${i + 1}`;
        if (!isObj(f)) {
          reasons.push(`${w}: kein Feld.`);
          return;
        }
        onlyFields(f, ['feld', 'ueberschriften', 'pflicht', 'einheit'], w, reasons);
        if (!isText(f.feld) || f.feld.trim() === '') reasons.push(`${w}: Feldname fehlt.`);
        if (!Array.isArray(f.ueberschriften) || !f.ueberschriften.every(isText)) {
          reasons.push(`${w}: Überschriften fehlen.`);
        }
        if (f.pflicht !== undefined && typeof f.pflicht !== 'boolean') {
          reasons.push(`${w}: „pflicht“ ist kein Ja/Nein.`);
        }
        text(f, 'einheit', w, reasons, false);
      });
      return;
    }
    case 'filter':
      onlyFields(t, ['art', 'bedingungen', 'verknuepfung', 'unklarMitnehmen'], where, reasons);
      checkConditions(t.bedingungen, where, reasons);
      if (t.verknuepfung !== undefined && t.verknuepfung !== 'und' && t.verknuepfung !== 'oder') {
        reasons.push(`${where}: Verknüpfung „${String(t.verknuepfung)}“ unbekannt.`);
      }
      if (t.unklarMitnehmen !== undefined && typeof t.unklarMitnehmen !== 'boolean') {
        reasons.push(`${where}: „unklarMitnehmen“ ist kein Ja/Nein.`);
      }
      return;
    case 'regeln':
      onlyFields(t, ['art', 'regeln'], where, reasons);
      if (!Array.isArray(t.regeln)) {
        reasons.push(`${where}: Regeln fehlen.`);
        return;
      }
      t.regeln.forEach((r, i) => {
        const w = `${where}, Regel ${i + 1}`;
        if (!isObj(r)) {
          reasons.push(`${w}: keine Regel.`);
          return;
        }
        onlyFields(r, ['name', 'wenn', 'dann'], w, reasons);
        text(r, 'name', w, reasons, false);
        checkConditions(r.wenn, w, reasons);
        if (!isObj(r.dann)) {
          reasons.push(`${w}: „dann“ fehlt.`);
          return;
        }
        const d = r.dann;
        onlyFields(
          d,
          [
            'titel',
            'kurztext',
            'langtext',
            'einheit',
            'menge',
            'positionsart',
            'wahlGruppe',
            'wahlRolle',
            'mitGp',
          ],
          w,
          reasons,
        );
        checkTitle(d.titel, w, reasons);
        for (const k of ['kurztext', 'langtext', 'einheit', 'wahlGruppe']) {
          text(d, k, w, reasons, false);
        }
        if (d.wahlGruppe !== undefined && d.positionsart !== 'wahl') {
          reasons.push(`${w}: eine Wahlgruppe gibt es nur bei Positionsart „wahl“.`);
        }
        if (d.wahlRolle !== undefined) {
          if (d.positionsart !== 'wahl') {
            reasons.push(`${w}: eine Wahlrolle gibt es nur bei Positionsart „wahl“.`);
          } else if (d.wahlRolle !== 'grund' && d.wahlRolle !== 'alternativ') {
            reasons.push(
              `${w}: Wahlrolle „${String(d.wahlRolle)}“ unbekannt (grund oder alternativ).`,
            );
          }
        }
        if (d.mitGp !== undefined) {
          if (d.positionsart !== 'bedarf') {
            reasons.push(`${w}: „mitGp“ gibt es nur bei Positionsart „bedarf“.`);
          } else if (typeof d.mitGp !== 'boolean') {
            reasons.push(`${w}: „mitGp“ ist ja oder nein (true/false).`);
          }
        }
        checkQuantity(d.menge, w, reasons);
        if (
          d.positionsart !== undefined &&
          (typeof d.positionsart !== 'string' || !POSITION_KINDS.has(d.positionsart))
        ) {
          reasons.push(
            d.positionsart === 'stundenlohn'
              ? `${w}: „stundenlohn“ ist keine eigene Positionsart mehr — „normal“ oder „bedarf“ angeben.`
              : d.positionsart === 'dokument'
                ? `${w}: „dokument“ ist keine eigene Positionsart mehr — „text“ angeben.`
                : `${w}: Positionsart „${String(d.positionsart)}“ unbekannt.`,
          );
        }
      });
      return;
    case 'vorlage':
      onlyFields(
        t,
        [
          'art',
          'kurztext',
          'langtext',
          'titel',
          'einheit',
          'menge',
          'kennung',
          'gegenstand',
          'produktNennen',
        ],
        where,
        reasons,
      );
      text(t, 'kurztext', where, reasons);
      text(t, 'langtext', where, reasons);
      text(t, 'einheit', where, reasons, false);
      text(t, 'kennung', where, reasons, false);
      checkTitle(t.titel, where, reasons);
      checkQuantity(t.menge, where, reasons);
      if (
        t.gegenstand !== undefined &&
        !['raum', 'tuer', 'einbau', 'bauteil'].includes(t.gegenstand as string)
      ) {
        reasons.push(`${where}: Gegenstand „${String(t.gegenstand)}“ unbekannt.`);
      }
      if (
        t.produktNennen !== undefined &&
        (!Array.isArray(t.produktNennen) || !t.produktNennen.every(isText))
      ) {
        reasons.push(`${where}: „produktNennen“ ist keine Liste von Spalten.`);
      }
      return;
    case 'gruppieren':
      onlyFields(t, ['art', 'spalten', 'menge'], where, reasons);
      if (!Array.isArray(t.spalten) || !t.spalten.every(isText)) {
        reasons.push(`${where}: Spalten fehlen.`);
      }
      if (t.menge !== undefined && t.menge !== 'summe' && t.menge !== 'anzahl') {
        reasons.push(`${where}: Menge „${String(t.menge)}“ unbekannt (summe, anzahl).`);
      }
      return;
    case 'faktor':
      onlyFields(t, ['art', 'spalte', 'faktor', 'ziel', 'einheit'], where, reasons);
      text(t, 'spalte', where, reasons);
      text(t, 'ziel', where, reasons);
      text(t, 'einheit', where, reasons);
      checkFaktor(t.faktor, where, reasons);
      return;
    case 'pruefen':
      onlyFields(t, ['art', 'pruefungen'], where, reasons);
      if (!Array.isArray(t.pruefungen) || t.pruefungen.length === 0) {
        reasons.push(`${where}: keine Prüfungen.`);
        return;
      }
      t.pruefungen.forEach((p, i) => {
        const w = `${where}, Prüfung ${i + 1}`;
        if (!isObj(p)) {
          reasons.push(`${w}: keine Prüfung.`);
          return;
        }
        onlyFields(p, ['name', 'wenn', 'text', 'hinweis', 'schwere'], w, reasons);
        text(p, 'name', w, reasons);
        text(p, 'text', w, reasons);
        text(p, 'hinweis', w, reasons);
        checkConditions(p.wenn, w, reasons);
        if (p.schwere !== undefined && p.schwere !== 'auffaellig' && p.schwere !== 'hinweis') {
          reasons.push(`${w}: Schwere „${String(p.schwere)}“ unbekannt.`);
        }
      });
      return;
    default:
      reasons.push(`${where}: Bausteinteil „${String(t.art)}“ unbekannt.`);
  }
}

const MAX_LIST = 30;

function textList(v: unknown, where: string, reasons: string[]): void {
  if (v === undefined) return;
  if (
    !Array.isArray(v) ||
    v.length > MAX_LIST ||
    !v.every((x) => typeof x === 'string' && x.trim() !== '' && x.length <= 80)
  ) {
    reasons.push(`${where}: keine Liste kurzer Wörter (höchstens ${MAX_LIST}, je bis 80 Zeichen).`);
  }
}

function checkSharing(v: unknown, reasons: string[]): void {
  if (v === undefined) return;
  const where = 'Teilen';
  if (!isObj(v)) {
    reasons.push(`${where}: kein Objekt.`);
    return;
  }
  onlyFields(
    v,
    ['sichtbarkeit', 'lizenz', 'schlagworte', 'gewerke', 'kontakt', 'beispiel'],
    where,
    reasons,
  );
  if (
    typeof v.sichtbarkeit !== 'string' ||
    !(VISIBILITIES as readonly string[]).includes(v.sichtbarkeit)
  ) {
    reasons.push(
      `${where}: Sichtbarkeit „${String(v.sichtbarkeit)}“ unbekannt (privat, team, oeffentlich).`,
    );
  }
  if (
    v.lizenz !== undefined &&
    (typeof v.lizenz !== 'string' || !(LICENCES as readonly string[]).includes(v.lizenz))
  ) {
    reasons.push(`${where}: Lizenz „${String(v.lizenz)}“ nicht vorgesehen (${LICENCES.join(', ')}).`);
  }
  textList(v.schlagworte, `${where}, Schlagworte`, reasons);
  textList(v.gewerke, `${where}, Gewerke`, reasons);
  text(v, 'kontakt', where, reasons, false);
  if (v.beispiel !== undefined) {
    const b = v.beispiel;
    if (!isObj(b)) {
      reasons.push(`${where}: Beispiel ist kein Objekt.`);
      return;
    }
    onlyFields(b, ['datei', 'fiktiv'], `${where}, Beispiel`, reasons);
    if (!isText(b.datei) || b.datei.trim() === '' || /[\\/]/.test(b.datei)) {
      reasons.push(`${where}, Beispiel: Dateiname fehlt oder enthält einen Pfad.`);
    }
    if (typeof b.fiktiv !== 'boolean') reasons.push(`${where}, Beispiel: „fiktiv“ ist kein Ja/Nein.`);
  }
}

/** Structure only: is this object shaped like a definition? Reasons in German. */
export function structureError(raw: unknown): string[] {
  const reasons: string[] = [];
  if (!isObj(raw)) return ['Keine Bausteindefinition: kein Objekt.'];
  onlyFields(
    raw,
    [
      'format',
      'id',
      'name',
      'beschreibung',
      'autor',
      'buero',
      'version',
      'phase',
      'teilen',
      'eingaenge',
      'ausgaenge',
      'teile',
    ],
    'Baustein',
    reasons,
  );
  checkSharing(raw.teilen, reasons);
  if (!isText(raw.id) || !ID_PATTERN.test(raw.id)) {
    reasons.push(
      `Id „${String(raw.id)}“ ungültig: klein geschrieben und mit Namensraum, z. B. „buero.tueren-zu-lv“.`,
    );
  }
  for (const k of ['name', 'beschreibung', 'autor']) text(raw, k, 'Baustein', reasons);
  if (isText(raw.name) && raw.name.trim() === '') reasons.push('Baustein: Name ist leer.');
  text(raw, 'buero', 'Baustein', reasons, false);
  if (!isText(raw.version) || !VERSION_PATTERN.test(raw.version)) {
    reasons.push(`Version „${String(raw.version)}“ ungültig: drei Zahlen, z. B. „1.0.0“.`);
  }
  if (raw.phase !== undefined && (typeof raw.phase !== 'string' || !PHASES.has(raw.phase))) {
    reasons.push(`Phase „${String(raw.phase)}“ unbekannt.`);
  }
  if (!Array.isArray(raw.eingaenge) || !Array.isArray(raw.ausgaenge)) {
    reasons.push('Eingänge und Ausgänge fehlen.');
  }
  if (!Array.isArray(raw.teile)) reasons.push('Bausteinteile fehlen.');
  else
    raw.teile.forEach((t, i) => {
      checkPart(t, `Teil ${i + 1}`, reasons);
    });
  return reasons;
}

/**
 * Read a definition from text (a shared file or the own library).
 *
 * Refused whole with every reason, never half-read: a block missing a filter
 * condition it was shared with produces a different LV than it says.
 */
export function readBlock(textContent: string): ReadResult {
  let raw: unknown;
  try {
    raw = ownInsteadOfOffice(JSON.parse(textContent));
  } catch {
    return { ok: false, error: 'Keine Bausteindatei: kein gültiges JSON.', reasons: [] };
  }
  return blockFromObject(raw);
}

/** The same as `bausteinLesen` for an already parsed object (library entries, project copies). */
export function blockFromObject(input: unknown): ReadResult {
  const old = oldSharing(input);
  const raw: unknown = old?.raw ?? input;
  const x = isObj(raw) ? raw : {};
  const m = typeof x.format === 'string' ? /^lvstudio-baustein\/(\d+)$/.exec(x.format) : null;
  if (!m) {
    return {
      ok: false,
      error: `Keine Bausteindatei: Kennung „${BLOCK_FORMAT}“ fehlt.`,
      reasons: [],
    };
  }
  const version = Number(m[1]);
  if (version > BLOCK_FORMAT_VERSION) {
    return {
      ok: false,
      error: `Der Baustein ist im Format „${x.format}“ geschrieben, dieses Programm liest bis „${BLOCK_FORMAT}“. Bitte LV-Studio aktualisieren — ein halb gelesener Baustein würde ein anderes LV liefern, als er verspricht.`,
      reasons: [],
    };
  }
  const reasons = [...structureError(raw), ...contentError(raw as OwnBlock)];
  if (reasons.length > 0) {
    return {
      ok: false,
      error: `Baustein nicht lesbar (${reasons.length} Grund/Gründe).`,
      reasons,
    };
  }
  return old
    ? {
        ok: true,
        block: raw as OwnBlock,
        hints: [`Teilen: ${tierRenamed(old.name)} Gelesen als „${newTier(old.name)}“.`],
      }
    : { ok: true, block: raw as OwnBlock };
}

/** A copy with an old level name read as the current one; null when there is nothing to translate. */
function oldSharing(raw: unknown): { raw: Record<string, unknown>; name: string } | null {
  if (!isObj(raw) || !isObj(raw.teilen)) return null;
  const name = raw.teilen.sichtbarkeit;
  const fresh = typeof name === 'string' ? newTier(name) : undefined;
  if (typeof name !== 'string' || !fresh) return null;
  return { raw: { ...raw, teilen: { ...raw.teilen, sichtbarkeit: fresh } }, name };
}

/**
 * What makes a well-shaped definition still unusable: ports, part order, a
 * check that would change something. Shared by reading and by the editor.
 */
export function contentError(b: OwnBlock): string[] {
  const reasons: string[] = [];
  if (!Array.isArray(b.eingaenge) || !Array.isArray(b.ausgaenge) || !Array.isArray(b.teile)) {
    return reasons;
  }
  if (b.eingaenge.length === 0)
    reasons.push('Der Baustein braucht einen Eingang (list oder rooms).');
  for (const e of b.eingaenge) {
    if (!(ALLOWED_INPUTS as readonly string[]).includes(e)) {
      reasons.push(`Eingang „${e}“ ist für eigene Bausteine nicht möglich (list, rooms).`);
    }
  }
  if (b.ausgaenge.length === 0) reasons.push('Der Baustein braucht einen Ausgang.');
  for (const a of b.ausgaenge) {
    if (a === ('lv' as string)) {
      reasons.push(
        'Ausgang „lv“ ist nicht erlaubt: ein Baustein schreibt nie das LV, er liefert Positionen — zusammengeführt wird im LV-Baustein.',
      );
    } else if (!(ALLOWED_OUTPUTS as readonly string[]).includes(a)) {
      reasons.push(
        `Ausgang „${a}“ ist für eigene Bausteine nicht möglich (positions, list, findings).`,
      );
    }
  }
  if (new Set(b.eingaenge).size !== b.eingaenge.length) reasons.push('Ein Eingang steht doppelt.');
  if (new Set(b.ausgaenge).size !== b.ausgaenge.length) reasons.push('Ein Ausgang steht doppelt.');

  const kinds = b.teile.map((t) => (isObj(t) ? t.art : undefined));
  const numeric = (a: PartKind) => kinds.filter((x) => x === a).length;
  for (const a of ['spalten', 'vorlage', 'gruppieren', 'pruefen'] as const) {
    if (numeric(a) > 1) reasons.push(`„${PART_LABEL[a]}“ darf nur einmal vorkommen.`);
  }
  const columnsOn = kinds.indexOf('spalten');
  if (columnsOn > 0) reasons.push('„Spalten zuordnen“ muss das erste Bausteinteil sein.');

  const check = numeric('pruefen') > 0;
  if (check) {
    if (b.ausgaenge.some((a) => a !== 'findings')) {
      reasons.push(
        'Ein Prüfbaustein ändert nichts: mit „Prüfen“ ist nur der Ausgang „findings“ möglich.',
      );
    }
    for (const a of ['regeln', 'vorlage', 'gruppieren', 'faktor'] as const) {
      if (numeric(a) > 0) {
        reasons.push(
          `„${PART_LABEL[a]}“ gehört nicht in einen Prüfbaustein (er erzeugt keine Positionen).`,
        );
      }
    }
    for (const t of b.teile) {
      if (isObj(t) && t.art === 'pruefen') {
        (t as PartCheck).pruefungen?.forEach((p, i) => {
          if (Array.isArray(p.wenn) && p.wenn.length === 0) {
            reasons.push(
              `Prüfung ${i + 1}: braucht mindestens eine Bedingung — ein Befund trägt die Werte, auf denen er beruht.`,
            );
          }
        });
      }
    }
  } else if (b.ausgaenge.includes('findings')) {
    reasons.push('Ausgang „findings“ braucht das Teil „Prüfen“.');
  }
  if (b.ausgaenge.includes('positions') && numeric('vorlage') === 0 && numeric('regeln') === 0) {
    reasons.push('Für Positionen braucht der Baustein eine Textvorlage oder Regeln.');
  }
  return reasons;
}

/** The definition as a file: stable key order, two-space indent, trailing newline. */
export function writeBlock(b: OwnBlock): string {
  const ordered: OwnBlock = {
    format: BLOCK_FORMAT,
    id: b.id,
    name: b.name,
    beschreibung: b.beschreibung,
    autor: b.autor,
    ...(b.buero !== undefined ? { buero: b.buero } : {}),
    version: b.version,
    ...(b.phase !== undefined ? { phase: b.phase } : {}),
    ...(b.teilen !== undefined ? { teilen: sharingOrdered(b.teilen) } : {}),
    eingaenge: b.eingaenge,
    ausgaenge: b.ausgaenge,
    teile: b.teile,
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

function sharingOrdered(t: Sharing): Sharing {
  return {
    sichtbarkeit: t.sichtbarkeit,
    ...(t.lizenz !== undefined ? { lizenz: t.lizenz } : {}),
    ...(t.schlagworte !== undefined ? { schlagworte: t.schlagworte } : {}),
    ...(t.gewerke !== undefined ? { gewerke: t.gewerke } : {}),
    ...(t.kontakt !== undefined ? { kontakt: t.kontakt } : {}),
    ...(t.beispiel !== undefined
      ? { beispiel: { datei: t.beispiel.datei, fiktiv: t.beispiel.fiktiv } }
      : {}),
  };
}

/** `1.2.0` → [1, 2, 0]. */
export function versionParts(v: string): [number, number, number] {
  const [a, b, c] = v.split('.').map((x) => Number(x));
  return [a ?? 0, b ?? 0, c ?? 0];
}

/** < 0 when a is older than b. */
export function compareVersion(a: string, b: string): number {
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < 3; i += 1) {
    const d = (x[i] as number) - (y[i] as number);
    if (d !== 0) return d;
  }
  return 0;
}
