import { COLUMN_USES, type ColumnUse, type FanChoice, type FanList, type PositionTemplate, type TemplatePart } from '@lv-studio/list-lv';
import { type Library, positionTemplates } from '@lv-studio/vorlagen';
import { headingOf, type ListType, listeCell } from '@lv-studio/wandler';
import { LIST_TYPE_NAME, type ListeOnWire, standardColumns } from './liste-read.js';

/**
 * „Listen → Positionen“ reads the Liste on its wire with the planner's choices of its own block
 * (KA6, KA3.6): no table is held in the store, and two such blocks in one project each read their
 * own Liste. Everything here is pure; the runner (`blocks/list2lv.ts`) and the block's page read
 * the same answers.
 *
 * The choices live in the block's config, as the block „Liste“ keeps its `listType`:
 * `uses` (per column name: `trennt` | `eigene` | `zulage` | `text`), `base` (the base execution of
 * each Zulage column, one of its values), `template` (the Positionsvorlage as parts: text, `{ field }`
 * — with `writtenOut` its value written out by the column's Legende, NE13 — and `{ unit }`), `quantityBy`,
 * `unit`, `title` and `liste`
 * (the name of the Liste it reads when several arrive). Without `uses` the Listenart's standard
 * columns are pre-ticked (`defaultFanChoice`); the first change stores the whole choice.
 */

/** What the standard columns of a Listenart are set to before the planner chooses. */
interface Preset {
  /** The standard column that names a row. */
  id?: string;
  /** Standard columns that separate positions. */
  separating: readonly string[];
  /** A standard column whose numbers are the quantity; without it rows are counted. */
  quantity?: string;
}

const PRESETS: Partial<Record<ListType, Preset>> = {
  tueren: { id: 'id', separating: ['type', 'width', 'height'] },
  bauteile: { separating: ['component'], quantity: 'count' },
  raeume: { id: 'number', separating: [] },
};

/** What the positions of a Listenart are called, plural; a list of no kind gives „Positionen“. */
export function fanSubject(listType: ListType): string {
  return listType === 'andere' ? 'Positionen' : LIST_TYPE_NAME[listType];
}

/** The column of the Liste a standard column of its Listenart is, by name. */
function standardColumn(liste: ListeOnWire, field: string): string | undefined {
  const standard = standardColumns(liste.listType).find((s) => s.field === field);
  if (!standard) return undefined;
  return liste.spalten.find((s) => standard.matches(headingOf(s)) || standard.matches(s.label))?.label;
}

/** The Liste as the Positionsfächer reads it: columns by their name, cells as the file wrote them. */
export function fanListOf(liste: ListeOnWire): FanList {
  const id = PRESETS[liste.listType]?.id;
  const idColumn = id ? standardColumn(liste, id) : undefined;
  return {
    name: liste.name,
    subject: fanSubject(liste.listType),
    // NE13: a column's Legende goes with it; the cells stay as the file wrote them.
    columns: liste.spalten.map((s) => ({
      name: s.label,
      key: s.key,
      type: s.type,
      ...(s.einheit ? { unit: s.einheit } : {}),
      ...(s.legende && s.legende.length > 0 ? { legend: s.legende } : {}),
    })),
    rows: liste.zeilen.map((_, index) => Object.fromEntries(liste.spalten.map((s) => [s.key, listeCell(liste, index, s.key)]))),
    ...(idColumn ? { idColumn } : {}),
  };
}

/** The pre-ticked choice of a Liste: its Listenart's standard columns, nothing else. */
export function defaultFanChoice(liste: ListeOnWire): FanChoice {
  const preset = PRESETS[liste.listType];
  if (!preset) return { uses: {} };
  const uses: Record<string, ColumnUse> = {};
  for (const field of preset.separating) {
    const name = standardColumn(liste, field);
    if (name) uses[name] = 'trennt';
  }
  const quantityBy = preset.quantity ? standardColumn(liste, preset.quantity) : undefined;
  return { uses, ...(quantityBy ? { quantityBy } : {}) };
}

const isUse = (value: unknown): value is ColumnUse => typeof value === 'string' && (COLUMN_USES as readonly string[]).includes(value);
const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value : undefined);

/** Whether the planner has chosen in this block (`uses` stored), or the pre-ticked choice applies. */
export function fanChosen(config: Readonly<Record<string, unknown>>): boolean {
  return typeof config.uses === 'object' && config.uses !== null && !Array.isArray(config.uses);
}

/** The choice of a block for its Liste: what the config stores, well-formed only, else the pre-ticked one. */
export function fanChoiceOf(config: Readonly<Record<string, unknown>>, liste: ListeOnWire): FanChoice {
  const choice = fanChosen(config)
    ? {
        uses: Object.fromEntries(
          Object.entries(config.uses as Record<string, unknown>).filter((entry): entry is [string, ColumnUse] => isUse(entry[1])),
        ),
        ...(textOf(config.quantityBy) ? { quantityBy: textOf(config.quantityBy) as string } : {}),
      }
    : defaultFanChoice(liste);
  const base = baseOf(config);
  const template = templateOf(config);
  const unit = textOf(config.unit);
  const title = textOf(config.title);
  return {
    ...choice,
    ...(Object.keys(base).length > 0 ? { base } : {}),
    ...(template ? { template } : {}),
    ...(unit ? { unit } : {}),
    ...(title ? { title } : {}),
  };
}

/** The base executions in a config (`base`), text values only. */
function baseOf(config: Readonly<Record<string, unknown>>): Record<string, string> {
  const raw = config.base;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

/** A part of a stored Vorlage, well-formed or `null`. */
function partOf(value: unknown): TemplatePart | null {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.field === 'string' && v.field !== '') return v.writtenOut === true ? { field: v.field, writtenOut: true } : { field: v.field };
  if (typeof v.unit === 'string' && v.unit !== '') return { unit: v.unit };
  return null;
}

/**
 * The Positionsvorlage in a config (`template`), or `undefined` without one. A part that is not
 * text, a field or a unit is left out, never read as text.
 */
export function templateOf(config: Readonly<Record<string, unknown>>): PositionTemplate | undefined {
  if (!Array.isArray(config.template)) return undefined;
  const parts = config.template.map(partOf).filter((part): part is TemplatePart => part !== null);
  return parts.length > 0 ? parts : undefined;
}

/** The config patch that names the base execution of a Zulage column; `null` clears it (no Zulage then). */
export function fanBasePatch(config: Readonly<Record<string, unknown>>, column: string, value: string | null): Record<string, unknown> {
  const { [column]: _, ...rest } = baseOf(config);
  return { base: value === null ? rest : { ...rest, [column]: value } };
}

/**
 * The config patch that sets one column's use; `null` clears it (the column is then not used).
 * The first change takes the pre-ticked choice over, so nothing the planner saw changes but this.
 */
export function fanUsePatch(
  config: Readonly<Record<string, unknown>>,
  liste: ListeOnWire,
  column: string,
  use: ColumnUse | null,
): Record<string, unknown> {
  const now = fanChoiceOf(config, liste);
  const { [column]: _, ...rest } = now.uses;
  return {
    uses: use === null ? rest : { ...rest, [column]: use },
    ...(fanChosen(config) || now.quantityBy === undefined ? {} : { quantityBy: now.quantityBy }),
  };
}

/** The config patch for the quantity: a number column summed, or `null` to count the rows. */
export function fanQuantityPatch(
  config: Readonly<Record<string, unknown>>,
  liste: ListeOnWire,
  column: string | null,
): Record<string, unknown> {
  const now = fanChoiceOf(config, liste);
  return { uses: { ...now.uses }, quantityBy: column ?? undefined };
}

/**
 * The Listen on a wire this block may read, the ones the page offers when several arrive: those with
 * rows, not a Kosten list another block already read.
 */
export function fanListenOf(listen: readonly ListeOnWire[]): ListeOnWire[] {
  return listen.filter((l) => l.zeilen.length > 0 && l.read?.costGroups === undefined);
}

/**
 * The Liste this block reads:the one named in its config (`liste`), else the only one on its wire
 * that has rows. Rooms or doors a source already read for another block (`read` without rows) are
 * not a list to turn into positions. Several: refused by their names, never guessed.
 */
export function fanListeOf(listen: readonly ListeOnWire[], config: Readonly<Record<string, unknown>>): ListeOnWire {
  const wished = textOf(config.liste);
  const candidates = fanListenOf(listen);
  if (wished) {
    const found = candidates.find((l) => l.name === wished || l.file?.name === wished);
    if (found) return found;
    throw new Error(`Die Liste „${wished}“ kommt nicht am Eingang an.`);
  }
  if (candidates.length === 1) return candidates[0] as ListeOnWire;
  if (candidates.length === 0) throw new Error('Keine Liste am Eingang: einen Baustein „Liste“ anschließen.');
  throw new Error(
    `Mehrere Listen am Eingang (${candidates.map((l) => `„${l.name}“`).join(', ')}): im Baustein eine wählen.`,
  );
}

/* ---------- Positionsvorlagen in the library (KA6.4) ---------- */

/** The Positionsvorlagen of the library a block of this Listenart may take: id and title, current Fassungen only. */
export function fanTemplatesIn(library: Library, listType: ListType): { id: string; titel: string }[] {
  return positionTemplates(library, listType).map((e) => ({ id: e.id, titel: e.titel }));
}

/** A field part under another name, written out where it was (NE13). */
const field = (name: string, part: { writtenOut?: true }): TemplatePart => (part.writtenOut ? { field: name, writtenOut: true } : { field: name });

/** The standard column of the Listenart that a column of the Liste is, by its name; or `undefined`. */
export function standardNameOf(liste: ListeOnWire, column: string): string | undefined {
  const spalte = liste.spalten.find((s) => s.label === column);
  if (!spalte) return undefined;
  return standardColumns(liste.listType).find((s) => s.matches(headingOf(spalte)) || s.matches(spalte.label))?.name;
}

/**
 * A block's Vorlage as the library keeps it, for every project: a field (or unit) of a column that
 * is a standard column of the Listenart is named by that standard column („Typ“ → „Türtyp“), so it
 * finds its column in any list of the kind. Another column keeps its own name and is said.
 */
export function templateToLibrary(template: PositionTemplate, liste: ListeOnWire): { parts: TemplatePart[]; ownNames: string[] } {
  const ownNames: string[] = [];
  const named = (name: string): string => {
    const standard = standardNameOf(liste, name);
    if (standard) return standard;
    if (!ownNames.includes(name)) ownNames.push(name);
    return name;
  };
  const parts = template.map((part): TemplatePart => (typeof part === 'string' ? part : 'field' in part ? field(named(part.field), part) : { unit: named(part.unit) }));
  return { parts, ownNames };
}

/**
 * A Vorlage of the library for the Liste of a block: a field keeps a column of its own name; a
 * standard column's name becomes the column of the Liste that is that standard column. A name that
 * matches no column stays and is said: the run reports it as a missing column, never guesses one.
 */
export function templateForListe(parts: readonly TemplatePart[], liste: ListeOnWire): { template: TemplatePart[]; missing: string[] } {
  const missing: string[] = [];
  const column = (name: string): string => {
    if (liste.spalten.some((s) => s.label === name)) return name;
    const standard = standardColumns(liste.listType).find((s) => s.name === name);
    const found = standard ? liste.spalten.find((s) => standard.matches(headingOf(s)) || standard.matches(s.label)) : undefined;
    if (found) return found.label;
    if (!missing.includes(name)) missing.push(name);
    return name;
  };
  const template = parts.map((part): TemplatePart => (typeof part === 'string' ? part : 'field' in part ? field(column(part.field), part) : { unit: column(part.unit) }));
  return { template, missing };
}
