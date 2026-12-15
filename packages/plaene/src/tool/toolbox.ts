import type { Calibration } from '../quantities/calibration.js';
import { type ColumnKind, columnNamed, type MarkupColumn } from './columns.js';
import { formulaNumber } from './formula.js';
import {
  type ColumnValue,
  isQuantityKind,
  KIND_WORD,
  LINE_KINDS,
  type LineKind,
  MARK_COLOURS,
  type MarkColour,
  MARKUP_KINDS,
  type Markup,
  type MarkupKind,
  markupRow,
  type QuantityChoice,
  quantityChoices,
  takesHeight,
  withQuantity,
} from './markup.js';
import type { Region } from './region.js';
import { groupSums, groupSumText } from './sums.js';

/**
 * The Werkzeugkasten of the PDF tool (PW5): a marking set up once — its kind, Betreff, Ebene, OZ, height and
 * which quantity counts, the count's symbol, its colour and line by name, the values of the planner's
 * own columns — kept as a **tool**, so one click draws the next marking with all of it. Tools stand in named
 * **sets**; the sets are the **chest**. Pure: where the chest is kept (this browser) is the view's business.
 *
 * - A tool keeps its column values **by column name**, because column ids belong to one marking file. Used on
 *   another file, each value goes to the column of that name (case ignored) when the column's kind takes it; a
 *   value whose column is missing, is a formula, or does not take it (a text in a number column, an option the
 *   column does not offer) is not applied and is said in one sentence each — never dropped silently, and no
 *   column is made silently.
 * - A set is saved and loaded as a file `<set>.werkzeuge.json` (own format, version 1, a strict reader that
 *   never throws and refuses with one German sentence, like the marking file). The chest is kept in the browser
 *   in the same shape, all sets in one text.
 * - A set loaded under a name the chest already has is **added beside it** under the next free name
 *   („Bodenbelag (2)“), never merged or replaced; the caller says the new name. A tool id the chest already
 *   has is replaced by a fresh one (the markings drawn with the other tool keep theirs).
 * - A marking drawn with a tool remembers it (`Markup.werkzeug`, id and name); a **Legende** set to
 *   `ausWerkzeugen` lists the tools used on its page, each with its sign, name and sum (`toolLegend`), computed
 *   each time it is drawn, never stored: it stays live.
 */

/** One value of an own column, by the column's name. */
export interface ToolValue {
  spalte: string;
  wert: ColumnValue;
}

export interface MarkupTool {
  id: string;
  /** The planner's name for the tool (at first the Betreff of the marking it was saved from). */
  name: string;
  art: MarkupKind;
  /** The Betreff a new marking gets; empty = the usual „Länge 3“. */
  bezeichnung: string;
  ebene?: string;
  /** An OZ from an older tool file: kept as it came and written back, never applied (PF, 13 Dec 2026: no LV-Position for now). */
  oz?: string;
  /** Länge, Polylinie, Umfang and Fläche only. */
  hoehe?: number;
  /** Which quantity counts (one of `quantityChoices(art)`, not the first). */
  menge?: QuantityChoice;
  /** Zählen only. */
  symbol?: string;
  farbe?: MarkColour;
  linie?: LineKind;
  /** The values of the planner's own columns, by column name; missing = none. */
  werte?: readonly ToolValue[];
}

export interface ToolSet {
  id: string;
  name: string;
  werkzeuge: readonly MarkupTool[];
}

export interface ToolChest {
  saetze: readonly ToolSet[];
}

export const EMPTY_CHEST: ToolChest = { saetze: [] };

/* ---------- a tool from a marking, a marking from a tool ---------- */

/** The tool that draws markings like `m` (its id `id`, named by its Betreff, or by its kind when it has none). */
export function toolFromMarkup(m: Markup, columns: readonly MarkupColumn[], id: string): MarkupTool {
  const werte: ToolValue[] = [];
  for (const [columnId, wert] of Object.entries(m.werte ?? {})) {
    const c = columns.find((x) => x.id === columnId);
    if (c && c.art !== 'formel') werte.push({ spalte: c.name, wert });
  }
  const choices = quantityChoices(m.art);
  return {
    id,
    name: m.bezeichnung.trim() || KIND_WORD[m.art],
    art: m.art,
    bezeichnung: m.bezeichnung,
    ...(m.ebene ? { ebene: m.ebene } : {}),
    ...(takesHeight(m.art) && m.hoehe !== undefined ? { hoehe: m.hoehe } : {}),
    ...(choices && m.menge !== undefined && m.menge !== choices[0] && choices.includes(m.menge) ? { menge: m.menge } : {}),
    ...(m.art === 'zaehlen' && m.symbol ? { symbol: m.symbol } : {}),
    ...(m.farbe ? { farbe: m.farbe } : {}),
    ...(m.linie ? { linie: m.linie } : {}),
    ...(werte.length > 0 ? { werte } : {}),
  };
}

/** A new marking with a tool's presets, and one sentence for each preset that could not be applied. */
export interface ToolApplied {
  markup: Markup;
  /** German, one sentence each (a column value without its column, of the wrong kind, not an option); empty when all went. */
  missed: string[];
}

const valueWords = (v: ColumnValue): string => `„${typeof v === 'number' ? formulaNumber(v) : v}“`;

const KIND_OF_COLUMN: Record<ColumnKind, string> = { text: 'eine Textspalte', zahl: 'eine Zahlenspalte', auswahl: 'eine Auswahlspalte', formel: 'eine Formelspalte' };

/**
 * The marking `m` (just drawn, of the tool's kind) with the tool's presets: Betreff (when the tool has one),
 * Ebene, height, which quantity counts, symbol, colour, line, the column values mapped by name onto `columns` (the
 * open file's), and which tool drew it — not an OZ an older tool may carry. What could not be applied is said in
 * `missed`.
 */
export function applyTool(m: Markup, tool: MarkupTool, columns: readonly MarkupColumn[]): ToolApplied {
  if (m.art !== tool.art) return { markup: m, missed: [`Das Werkzeug „${tool.name}“ zeichnet „${KIND_WORD[tool.art]}“, nicht „${KIND_WORD[m.art]}“; nichts übernommen.`] };
  let out: Markup = {
    ...m,
    ...(tool.bezeichnung.trim() !== '' ? { bezeichnung: tool.bezeichnung } : {}),
    ...(tool.ebene ? { ebene: tool.ebene } : {}),
    ...(takesHeight(m.art) && tool.hoehe !== undefined ? { hoehe: tool.hoehe } : {}),
    ...(m.art === 'zaehlen' && tool.symbol ? { symbol: tool.symbol } : {}),
    ...(tool.farbe ? { farbe: tool.farbe } : {}),
    ...(tool.linie ? { linie: tool.linie } : {}),
    werkzeug: { id: tool.id, name: tool.name },
  };
  if (tool.menge) out = withQuantity(out, tool.menge);
  const missed: string[] = [];
  const werte: Record<string, ColumnValue> = { ...(out.werte ?? {}) };
  for (const { spalte, wert } of tool.werte ?? []) {
    const c = columnNamed(columns, spalte);
    const away = `der Wert ${valueWords(wert)} des Werkzeugs bleibt weg.`;
    if (!c) missed.push(`Eine Spalte „${spalte}“ hat diese Datei nicht; ${away}`);
    else if (c.art === 'formel') missed.push(`„${c.name}“ ist hier ${KIND_OF_COLUMN.formel}, die selbst rechnet; ${away}`);
    else if (c.art === 'zahl' && typeof wert !== 'number') missed.push(`„${c.name}“ ist hier ${KIND_OF_COLUMN.zahl}; ${valueWords(wert)} ist keine Zahl und bleibt weg.`);
    else if (c.art !== 'zahl' && typeof wert !== 'string') missed.push(`„${c.name}“ ist hier ${KIND_OF_COLUMN[c.art]}; ${away}`);
    else if (c.art === 'auswahl' && !(c.optionen ?? []).includes(wert as string)) missed.push(`${valueWords(wert)} steht nicht in der Auswahl der Spalte „${c.name}“; der Wert bleibt weg.`);
    else werte[c.id] = wert;
  }
  if (Object.keys(werte).length > 0) out = { ...out, werte };
  return { markup: out, missed };
}

/* ---------- the chest: sets and their tools ---------- */

const fold = (s: string): string => s.trim().toLocaleLowerCase('de-DE');

/** Why `name` cannot name a set (`id`: the set being renamed), or `null`. */
export function setNameProblem(chest: ToolChest, name: string, id?: string): string | null {
  const n = name.trim();
  if (n === '') return 'Ein Satz braucht einen Namen.';
  if (chest.saetze.some((s) => s.id !== id && fold(s.name) === fold(n))) return `Einen Satz „${n}“ gibt es schon.`;
  return null;
}

/** Why `name` cannot name a tool, or `null`. */
export const toolNameProblem = (name: string): string | null => (name.trim() === '' ? 'Ein Werkzeug braucht einen Namen.' : null);

/** `base` when no set has it, else the first free „<base> (2)“, „<base> (3)“ … */
export function freeSetName(chest: ToolChest, base: string): string {
  const b = base.trim() || 'Werkzeuge';
  if (!setNameProblem(chest, b)) return b;
  for (let i = 2; ; i += 1) {
    const name = `${b} (${i})`;
    if (!setNameProblem(chest, name)) return name;
  }
}

const withSet = (chest: ToolChest, id: string, change: (s: ToolSet) => ToolSet): ToolChest => {
  let changed = false;
  const saetze = chest.saetze.map((s) => {
    if (s.id !== id) return s;
    const next = change(s);
    if (next !== s) changed = true;
    return next;
  });
  return changed ? { saetze } : chest;
};

/** The chest with an empty set named `name` (or the next free name after it) at the end. */
export function addSet(chest: ToolChest, id: string, name: string): ToolChest {
  if (chest.saetze.some((s) => s.id === id)) return chest;
  return { saetze: [...chest.saetze, { id, name: freeSetName(chest, name), werkzeuge: [] }] };
}

/** The chest with set `id` named `name`; a name that cannot be (`setNameProblem`) changes nothing. */
export function renameSet(chest: ToolChest, id: string, name: string): ToolChest {
  if (setNameProblem(chest, name, id)) return chest;
  return withSet(chest, id, (s) => (s.name === name.trim() ? s : { ...s, name: name.trim() }));
}

/** The chest without set `id` and its tools. */
export function removeSet(chest: ToolChest, id: string): ToolChest {
  return chest.saetze.some((s) => s.id === id) ? { saetze: chest.saetze.filter((s) => s.id !== id) } : chest;
}

/** The chest with `tool` at the end of set `setId`; a tool id the chest has already changes nothing. */
export function addTool(chest: ToolChest, setId: string, tool: MarkupTool): ToolChest {
  if (findTool(chest, tool.id)) return chest;
  return withSet(chest, setId, (s) => ({ ...s, werkzeuge: [...s.werkzeuge, tool] }));
}

/** The chest with tool `toolId` of set `setId` named `name`; an empty name changes nothing. */
export function renameTool(chest: ToolChest, setId: string, toolId: string, name: string): ToolChest {
  if (toolNameProblem(name)) return chest;
  return withSet(chest, setId, (s) =>
    s.werkzeuge.some((w) => w.id === toolId && w.name !== name.trim()) ? { ...s, werkzeuge: s.werkzeuge.map((w) => (w.id === toolId ? { ...w, name: name.trim() } : w)) } : s,
  );
}

/** The chest without tool `toolId` of set `setId` (the markings drawn with it keep its name). */
export function removeTool(chest: ToolChest, setId: string, toolId: string): ToolChest {
  return withSet(chest, setId, (s) => (s.werkzeuge.some((w) => w.id === toolId) ? { ...s, werkzeuge: s.werkzeuge.filter((w) => w.id !== toolId) } : s));
}

/** The chest with tool `toolId` moved one place up (`-1`) or down (`1`) in its set; at the end it stays. */
export function moveTool(chest: ToolChest, setId: string, toolId: string, by: -1 | 1): ToolChest {
  return withSet(chest, setId, (s) => {
    const list = [...s.werkzeuge];
    const i = list.findIndex((w) => w.id === toolId);
    const j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return s;
    [list[i], list[j]] = [list[j] as MarkupTool, list[i] as MarkupTool];
    return { ...s, werkzeuge: list };
  });
}

/** The tool `toolId` in any set, or `undefined`. */
export const findTool = (chest: ToolChest, toolId: string): MarkupTool | undefined => chest.saetze.flatMap((s) => s.werkzeuge).find((w) => w.id === toolId);

/**
 * A set read from a file, added to the chest: under its own name, or beside a set of that name under the next
 * free one (`renamed`); with the id `setId`; a tool whose id the chest has already gets one of `newId`.
 */
export function takeToolSet(chest: ToolChest, set: ToolSet, setId: string, newId: () => string): { chest: ToolChest; set: ToolSet; renamed: boolean } {
  const name = freeSetName(chest, set.name);
  const taken = new Set(chest.saetze.flatMap((s) => s.werkzeuge.map((w) => w.id)));
  const added: ToolSet = { id: setId, name, werkzeuge: set.werkzeuge.map((w) => (taken.has(w.id) ? { ...w, id: newId() } : w)) };
  return { chest: { saetze: [...chest.saetze, added] }, set: added, renamed: name !== set.name.trim() };
}

/**
 * Tools of a set that differ only by their colour: same kind, same line, same symbol (status is never told by
 * colour alone, and neither is a tool). One sentence per pair; empty when every tool differs by more.
 */
export function colourOnlyApart(set: ToolSet): string[] {
  const out: string[] = [];
  const list = set.werkzeuge;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i] as MarkupTool;
      const b = list[j] as MarkupTool;
      const sameLook = a.art === b.art && (a.linie ?? 'durchgezogen') === (b.linie ?? 'durchgezogen') && (a.art !== 'zaehlen' || (a.symbol ?? '') === (b.symbol ?? ''));
      if (sameLook && (a.farbe ?? '') !== (b.farbe ?? '')) out.push(`„${a.name}“ und „${b.name}“ unterscheiden sich am Plan nur durch die Farbe; eine andere Linie${a.art === 'zaehlen' ? ' oder ein anderes Symbol' : ''} macht sie auch ohne Farbe kenntlich.`);
    }
  }
  return out;
}

/* ---------- the file of a set, and the chest kept in the browser ---------- */

export const TOOL_FILE_FORMAT = 'lvstudio-werkzeuge';
export const TOOL_FILE_VERSION = 1;
export const TOOL_FILE_SUFFIX = '.werkzeuge.json';
/** The chest as this browser keeps it: all sets in one text. */
export const TOOL_CHEST_FORMAT = 'lvstudio-werkzeugkasten';
export const TOOL_CHEST_VERSION = 1;

/** The file name of a set: „Bodenbelag.werkzeuge.json“ (signs a file name cannot have become „_“). */
export const toolFileName = (setName: string): string => `${setName.trim().replace(/[\\/:*?"<>|]/g, '_') || 'Werkzeuge'}${TOOL_FILE_SUFFIX}`;

function toolOut(w: MarkupTool): Record<string, unknown> {
  return {
    id: w.id,
    name: w.name,
    kind: w.art,
    subject: w.bezeichnung,
    ...(w.ebene ? { layer: w.ebene } : {}),
    ...(w.oz ? { oz: w.oz } : {}),
    ...(w.hoehe !== undefined ? { height: w.hoehe } : {}),
    ...(w.menge ? { quantity: w.menge } : {}),
    ...(w.symbol ? { symbol: w.symbol } : {}),
    ...(w.farbe ? { colour: w.farbe } : {}),
    ...(w.linie ? { line: w.linie } : {}),
    ...(w.werte && w.werte.length > 0 ? { values: w.werte.map((v) => ({ column: v.spalte, value: v.wert })) } : {}),
  };
}

const setOut = (s: ToolSet): Record<string, unknown> => ({ name: s.name, tools: s.werkzeuge.map(toolOut) });

/**
 * One set as its file (JSON, two spaces):
 *
 * ```json
 * { "format": "lvstudio-werkzeuge", "version": 1,
 *   "set": { "name": "Bodenbelag", "tools": [
 *     { "id": "w1", "name": "Linoleum", "kind": "flaeche", "subject": "Linoleum", "layer": "Boden",
 *       "height": 0.005, "quantity": "volumen", "colour": "blau", "line": "gestrichelt",
 *       "values": [{ "column": "Belag", "value": "Linoleum" }] },
 *     { "id": "w2", "name": "Bodentank", "kind": "zaehlen", "subject": "Bodentank", "symbol": "×" } ] } }
 * ```
 *
 * An older file's `oz` is read and written back, never applied (PF: no LV-Position for now).
 * Field names English, values German, as in the marking file. `kind`, `quantity`, `colour` and `line` take the
 * names the marking file takes; `height` only on a Länge, Polylinie, Umfang or Fläche (there is no
 * `depth`; a file that carries one is refused), `symbol` only on Zählen. A value is a number or a text, its column named, not by id.
 */
export function writeToolFile(set: ToolSet): string {
  return `${JSON.stringify({ format: TOOL_FILE_FORMAT, version: TOOL_FILE_VERSION, set: setOut(set) }, null, 2)}\n`;
}

/** The whole chest as this browser keeps it (the same shape as the file, all sets). */
export function writeToolChest(chest: ToolChest): string {
  return JSON.stringify({ format: TOOL_CHEST_FORMAT, version: TOOL_CHEST_VERSION, sets: chest.saetze.map(setOut) });
}

/** A refusal on the way: the reader stops at the first and says it. */
class Refused extends Error {}

const refuse = (reason: string): never => {
  throw new Refused(reason);
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown, what: string): Obj => (isObj(v) ? v : refuse(`${what} ist kein Eintrag mit Feldern.`));
function text(o: Obj, key: string, what: string, optional = false): string {
  const v = o[key];
  if (v === undefined && optional) return '';
  return typeof v === 'string' ? v : refuse(`${what}: „${key}“ ist kein Text.`);
}
function num(o: Obj, key: string, what: string): number {
  const v = o[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : refuse(`${what}: „${key}“ ist keine Zahl.`);
}
function oneOf<T extends string>(o: Obj, key: string, list: readonly T[], what: string): T {
  const v = o[key];
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : refuse(`${what}: „${String(v)}“ ist als ${key} unbekannt.`);
}

function toolIn(v: unknown, i: number): MarkupTool {
  const what = `Werkzeug ${i + 1}`;
  const o = obj(v, what);
  const id = text(o, 'id', what);
  if (id === '') refuse(`${what} hat keine Kennung.`);
  const name = text(o, 'name', what);
  if (name.trim() === '') refuse(`${what} hat keinen Namen.`);
  const kind: MarkupKind = oneOf(o, 'kind', MARKUP_KINDS, what);
  const w: MarkupTool = { id, name: name.trim(), art: kind, bezeichnung: text(o, 'subject', what, true) };
  const layer = text(o, 'layer', what, true);
  if (layer) w.ebene = layer;
  const oz = text(o, 'oz', what, true);
  if (oz) w.oz = oz;
  // unknown fields are otherwise passed over; `depth` is named, so an area's height is never lost without a word
  if (o.depth !== undefined) refuse(`${what}: das Feld „depth“ gibt es nicht; die Höhe einer Fläche steht wie die einer Länge in „height“.`);
  if (o.height !== undefined) {
    if (!takesHeight(kind)) refuse(`${what}: nur eine Länge, eine Polylinie, ein Umfang oder eine Fläche hat eine Höhe.`);
    w.hoehe = num(o, 'height', what);
  }
  if (o.quantity !== undefined) {
    const choices = quantityChoices(kind);
    if (!choices) refuse(`${what}: nur Länge, Polylinie, Umfang und Fläche haben eine Wahl der Menge.`);
    w.menge = oneOf(o, 'quantity', choices as readonly QuantityChoice[], what);
  }
  if (o.symbol !== undefined) {
    if (kind !== 'zaehlen') refuse(`${what}: nur Zählen hat ein Symbol.`);
    const symbol = text(o, 'symbol', what);
    if (symbol) w.symbol = symbol;
  }
  if (o.colour !== undefined) w.farbe = oneOf(o, 'colour', MARK_COLOURS, what);
  if (o.line !== undefined) w.linie = oneOf(o, 'line', LINE_KINDS, what);
  if (o.values !== undefined) {
    if (!Array.isArray(o.values)) refuse(`${what}: „values“ ist keine Liste.`);
    const werte: ToolValue[] = [];
    for (const [k, x] of (o.values as unknown[]).entries()) {
      const e = obj(x, `${what}, Wert ${k + 1}`);
      const column = text(e, 'column', `${what}, Wert ${k + 1}`);
      if (column.trim() === '') refuse(`${what}, Wert ${k + 1}: die Spalte hat keinen Namen.`);
      if (werte.some((y) => fold(y.spalte) === fold(column))) refuse(`${what}: die Spalte „${column.trim()}“ hat zwei Werte.`);
      const value = e.value;
      if (!(typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)))) refuse(`${what}, Wert ${k + 1}: „value“ ist weder Text noch Zahl.`);
      werte.push({ spalte: column.trim(), wert: value as ColumnValue });
    }
    if (werte.length > 0) w.werte = werte;
  }
  return w;
}

function setIn(v: unknown, what: string, id: string): ToolSet {
  const o = obj(v, what);
  const name = text(o, 'name', what);
  if (name.trim() === '') refuse(`${what} hat keinen Namen.`);
  if (!Array.isArray(o.tools)) refuse(`${what}: „tools“ ist keine Liste.`);
  const werkzeuge = (o.tools as unknown[]).map(toolIn);
  const ids = new Set<string>();
  for (const w of werkzeuge) {
    if (ids.has(w.id)) refuse(`Die Kennung „${w.id}“ steht für zwei Werkzeuge.`);
    ids.add(w.id);
  }
  return { id, name: name.trim(), werkzeuge };
}

function parse(raw: string): { ok: true; data: unknown } | { ok: false } {
  try {
    return { ok: true, data: JSON.parse(raw.replace(/^﻿/, '')) };
  } catch {
    return { ok: false };
  }
}

export type ToolFileRead = { ok: true; set: ToolSet } | { ok: false; reason: string };

/** A set from its file, or the one reason it is refused. Never throws. The set's id is `id` (ids of sets are the chest's own). */
export function readToolFile(raw: string, id = 'satz'): ToolFileRead {
  const parsed = parse(raw);
  if (!parsed.ok) return { ok: false, reason: 'Die Datei ist kein lesbares JSON.' };
  try {
    const o = obj(parsed.data, 'Die Datei');
    if (o.format !== TOOL_FILE_FORMAT) return { ok: false, reason: 'Die Datei ist keine Werkzeugdatei des PDF-Werkzeugs.' };
    if (o.version !== TOOL_FILE_VERSION) return { ok: false, reason: `Die Werkzeugdatei hat die Fassung ${String(o.version)}; dieses Programm liest die Fassung ${TOOL_FILE_VERSION}.` };
    return { ok: true, set: setIn(o.set, 'Der Satz', id) };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, reason: e.message };
    return { ok: false, reason: 'Die Werkzeugdatei ließ sich nicht lesen.' };
  }
}

export type ToolChestRead = { ok: true; chest: ToolChest } | { ok: false; reason: string };

/** The chest as this browser kept it (`setId(i)`: the id of the i-th set), or the one reason it cannot be read. Never throws. */
export function readToolChest(raw: string, setId: (i: number) => string = (i) => `s${i + 1}`): ToolChestRead {
  const parsed = parse(raw);
  if (!parsed.ok) return { ok: false, reason: 'Der gemerkte Werkzeugkasten ist kein lesbares JSON.' };
  try {
    const o = obj(parsed.data, 'Der gemerkte Werkzeugkasten');
    if (o.format !== TOOL_CHEST_FORMAT || o.version !== TOOL_CHEST_VERSION) return { ok: false, reason: 'Der gemerkte Werkzeugkasten hat ein Format, das dieses Programm nicht liest.' };
    if (!Array.isArray(o.sets)) refuse('„sets“ ist keine Liste.');
    const saetze = (o.sets as unknown[]).map((s, i) => setIn(s, `Satz ${i + 1}`, setId(i)));
    const ids = new Set<string>();
    for (const w of saetze.flatMap((s) => s.werkzeuge)) {
      if (ids.has(w.id)) refuse(`Die Kennung „${w.id}“ steht für zwei Werkzeuge.`);
      ids.add(w.id);
    }
    return { ok: true, chest: { saetze } };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, reason: e.message };
    return { ok: false, reason: 'Der gemerkte Werkzeugkasten ließ sich nicht lesen.' };
  }
}

/* ---------- the Legende from the tools of its page ---------- */

/** One line of a Legende filled from tools: the tool's sign (kind, symbol, colour, line), its name, its sum. */
export interface LegendEntry {
  werkzeug: string;
  name: string;
  art: MarkupKind;
  symbol?: string;
  farbe?: MarkColour;
  linie?: LineKind;
  /** How many markings of the page it drew. */
  markierungen: number;
  /** The sum of their quantities, or `null` (mixed units, none with a value, or a kind without a quantity). */
  menge: number | null;
  einheit: string | null;
  /** How many of them have no value (never counted as 0). */
  ohneWert: number;
  /** The line in words: „Sockelleiste · 24,60 m“, „… · keine Summe: Einheiten gemischt (m, m²)“, „… · 1 ohne Wert“. */
  text: string;
}

const count = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/**
 * The Legende of page `page` from the tools used on it: one entry per tool (in the order its first marking was
 * drawn), with the look of that marking, the tool's name and the sum of the quantity each marking counts — only
 * over equal units (`groupSums`); mixed units or markings without a value are said, never added as 0. A kind
 * without a quantity (Text, Wolke, Winkel …) gives the number of its markings. Markings without a tool and
 * Legenden themselves are left out.
 */
export function toolLegend(markups: readonly Markup[], calibrations: ReadonlyMap<number, Calibration>, page: number, regions: readonly Region[] = []): LegendEntry[] {
  const groups = new Map<string, Markup[]>();
  for (const m of markups) {
    if (m.seite !== page || !m.werkzeug || m.art === 'legende') continue;
    groups.set(m.werkzeug.id, [...(groups.get(m.werkzeug.id) ?? []), m]);
  }
  return [...groups.entries()].map(([id, list]) => {
    const first = list[0] as Markup;
    const name = first.werkzeug?.name ?? '';
    const look = {
      werkzeug: id,
      name,
      art: first.art,
      ...(first.symbol && first.art === 'zaehlen' ? { symbol: first.symbol } : {}),
      ...(first.farbe ? { farbe: first.farbe } : {}),
      ...(first.linie ? { linie: first.linie } : {}),
      markierungen: list.length,
    };
    const rows = list.map((m) => markupRow(m, calibrations.get(m.seite), regions)).filter((r) => isQuantityKind(r.art));
    if (rows.length === 0) return { ...look, menge: null, einheit: null, ohneWert: 0, text: `${name} · ${count(list.length, 'Markierung', 'Markierungen')}` };
    const g = groupSums(rows, 'seite')[0];
    if (!g) return { ...look, menge: null, einheit: null, ohneWert: 0, text: name };
    const apart = g.ohneWert > 0 && g.menge !== null ? ` · ${g.ohneWert} ohne Wert` : '';
    let said: string;
    if (g.einheit === null) said = `keine Summe: Einheiten gemischt (${g.einheiten.map((u) => u || 'ohne Einheit').join(', ')})`;
    else if (g.menge === null) said = `ohne Wert (${count(g.messungen, 'Messung', 'Messungen')})`;
    else said = `${groupSumText(g) ?? ''}${apart}`;
    return { ...look, menge: g.menge, einheit: g.einheit, ohneWert: g.ohneWert, text: `${name} · ${said}` };
  });
}
