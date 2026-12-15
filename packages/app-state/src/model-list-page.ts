/**
 * What the page of „Modell → Liste“ reads and writes (NE8.2): which rows the Liste has (Räume, Türen or the
 * elements of one IFC class), which classes the model holds and how many of each, which fields a class
 * offers with how many of its elements fill each, and which of them are the Liste's columns.
 *
 * Pure: the model's text in, the block's config out. The runner (`blocks/modell-liste.ts`) reads the same
 * config: `rows`, `klasse` (an IFC class: every field of it, as the Wandler reads it) and `definition`
 * (the columns the planner ticked, read by `evaluation()` of the BIM-Prüfung). The fields come from the
 * shared IFC reader of `modules/bim`, unchanged.
 */
import {
  defaultFields,
  type ElementField,
  elementFields,
  elementTypes,
  type IfcElementType,
  parseSpf,
  type SpfModel,
  typeLabel,
} from '@lv-studio/bim';
import type { ItoDefinition } from '@lv-studio/bim-pruefung';
import { type ModelRows, modelRowsOf } from './liste-read.js';

/** The IFC class Türen read unless the planner names another. */
export const DOOR_TYPE = 'IFCDOOR';
/** The GlobalId: always a column, so a view or a check finds each row's element again. */
export const GLOBAL_ID_FIELD = 'attr:GlobalId';

/** The last models parsed, keyed by their text (two: the page and „Eigenschaften“ ask for the same). */
const PARSED: { text: string; model: SpfModel }[] = [];

function parsed(text: string): SpfModel {
  const there = PARSED.find((p) => p.text === text);
  if (there) return there.model;
  const model = parseSpf(text);
  PARSED.push({ text, model });
  if (PARSED.length > 2) PARSED.shift();
  return model;
}

export interface ModelListChoice {
  rows: ModelRows;
  /** Every listable class of the model, most common first, with its count. */
  types: IfcElementType[];
  /** The class of the rows (upper case); Räume have none, Türen IFCDOOR unless named. */
  klasse: string | null;
  /** The fields the class offers, with how many of its elements fill each. Empty for Räume. */
  fields: ElementField[];
  /** The columns: the ticked fields in order, else every field the class gives (the Wandler's reading). */
  columns: string[];
  /** The planner ticked the columns (`definition`); otherwise the Liste has every field. */
  ticked: boolean;
}

const text = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;

function definitionOf(config: Readonly<Record<string, unknown>>): ItoDefinition | null {
  const d = config.definition as Partial<ItoDefinition> | undefined;
  return d && typeof d.klasse === 'string' && Array.isArray(d.spalten)
    ? (d as ItoDefinition)
    : null;
}

/** The choice of the block now, read from the model's text and its config; null when the text is no model. */
export function modelListChoiceOf(
  modelText: string,
  config: Readonly<Record<string, unknown>>,
): ModelListChoice | null {
  let model: SpfModel;
  try {
    model = parsed(modelText);
  } catch {
    return null;
  }
  const rows = modelRowsOf(config);
  const types = elementTypes(model, { acceptInvalidGlobalId: true });
  const definition = definitionOf(config);
  const named = definition?.klasse ?? text(config.klasse);
  const klasse =
    rows === 'raeume' ? null : (named?.toUpperCase() ?? (rows === 'tueren' ? DOOR_TYPE : null));
  const fields = klasse ? elementFields(model, klasse) : [];
  const ticked = definition !== null && definition.klasse.toUpperCase() === klasse;
  const columns = ticked ? [...definition.spalten] : fields.map((f) => f.key);
  return { rows, types, klasse, fields, columns, ticked };
}

/** The config after choosing the rows: another kind of row starts without a class and without ticked columns. */
export function modelListRows(
  config: Readonly<Record<string, unknown>>,
  rows: ModelRows,
): Record<string, unknown> {
  const { klasse: _k, definition: _d, ...rest } = config;
  return { ...rest, rows };
}

/** The config after choosing the class of the rows: its columns start as every field again. */
export function modelListClass(
  config: Readonly<Record<string, unknown>>,
  klasse: string,
): Record<string, unknown> {
  const { definition: _d, ...rest } = config;
  return { ...rest, klasse: typeLabel(klasse.toUpperCase()) };
}

/**
 * The config after ticking or unticking a column. The first tick starts from the proposed columns
 * (`defaultFields`: those every element fills); the GlobalId stays a column. Unticking the last field
 * leaves the GlobalId alone.
 */
export function modelListColumn(
  config: Readonly<Record<string, unknown>>,
  choice: ModelListChoice,
  key: string,
  on: boolean,
): Record<string, unknown> {
  if (!choice.klasse) return { ...config };
  const start = choice.ticked ? choice.columns : defaultFields(choice.fields);
  const without = start.filter((k) => k !== key && k !== GLOBAL_ID_FIELD);
  const order = choice.fields.map((f) => f.key);
  const picked = on ? [...without, key] : without;
  const spalten = [
    ...(order.includes(GLOBAL_ID_FIELD) ? [GLOBAL_ID_FIELD] : []),
    ...order.filter((k) => k !== GLOBAL_ID_FIELD && picked.includes(k)),
  ];
  const label = typeLabel(choice.klasse);
  const definition: ItoDefinition = {
    id: 'modell-liste',
    name: label,
    klasse: choice.klasse,
    spalten,
  };
  return { ...config, klasse: label, definition };
}

/** Back to every field of the class (the ticks go). */
export function modelListAllColumns(
  config: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const { definition: _d, ...rest } = config;
  return { ...rest };
}
