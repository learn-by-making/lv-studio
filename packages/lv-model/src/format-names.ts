/**
 * The field names of `gbn/18` (format step): a `.gbn` up to gbn/17 stored its
 * field names in German, gbn/18 stores them in English. Only **names** change; every stored string
 * value stays as it was (`'bedarf'`, `'grund'`, `'vorbelegt'` …).
 *
 * `gbnNamesToEnglish()` is the migration gbn/17 → gbn/18 (`packages/core/src/project.ts`), and the
 * readers that look into a stored project without parsing it use it too. It is
 * - **path-aware**: a name is renamed only where the format has it (a position's `art`, a deletion's
 *   `am`), never by walking the whole tree: the keys of `info` and of a row's `merkmale` are the
 *   planner's data, and a key there that happens to read `art` stays `art`;
 * - **idempotent**: a field is renamed only where the old name is there and the new one is not, so a
 *   project read twice, or one already under the new names, comes out the same.
 */

type Table = Readonly<Record<string, string>>;

/** Old name → new name, per stored type. The source of truth with `scripts/rename/maps/format-lv-model.json`. */
export const GBN18_RENAMES = {
  Project: { arbeitsstand: 'workState', verlauf: 'history' },
  Position: {
    art: 'kind',
    artQuelle: 'kindSource',
    artKonflikt: 'kindConflict',
    wahlGruppe: 'alternativeGroup',
    wahlRolle: 'alternativeRole',
    mitGp: 'withTotal',
    zulageZu: 'addOnTo',
    ausfuehrungWie: 'executionAs',
    ozFest: 'ozFixed',
    ozGesetzt: 'ozSet',
    geloescht: 'deleted',
    mengeFehlt: 'quantityMissing',
    preisManuell: 'manualPrice',
    preisKonflikt: 'priceConflict',
  },
  Deletion: { am: 'at', grund: 'reason' },
  PriceConflict: { grund: 'reason' },
  Title: { herkunft: 'origin', manuell: 'manual' },
  Contribution: { bauabschnitt: 'section', merkmale: 'properties' },
  Room: { bauabschnitt: 'section' },
  History: { zurueck: 'undo', vor: 'redo' },
  HistoryEntry: { am: 'at', vorher: 'before', nachher: 'after' },
  LvState: { reihenfolge: 'order', positionen: 'positions' },
  AiProvenance: { pfad: 'path', modell: 'model', am: 'at' },
} as const satisfies Readonly<Record<string, Table>>;

/**
 * Old name → new name inside `workState` (the blocks' working state, `packages/app-state/src/work-state.ts`),
 * per stored type. The source of truth with `scripts/rename/maps/format-app-state.json`,
 * `format-source-values.json` and `format-workflow-facts.json`. The inner shapes of `m3`,
 * `formSheets`, `billing`, `contract` and `ownBlocks` keep their names for now.
 */
export const GBN18_WORK_STATE_RENAMES = {
  WorkState: {
    liste: 'list',
    faecher: 'fans',
    tueren: 'doors',
    einbauten: 'fixtures',
    quellwerte: 'sourceValues',
    lvOptionen: 'lvOptions',
    bausteinDateien: 'blockFiles',
    hinweise: 'hints',
    gleichwertig: 'equivalent',
    kostenZuordnung: 'costAssignment',
    preisermittlung: 'priceDetermination',
    zuordnungen: 'assignments',
    modulFakten: 'moduleFacts',
    eigeneBausteine: 'ownBlocks',
    formblaetter: 'formSheets',
    abrechnung: 'billing',
    auftrag: 'contract',
  },
  SavedFile: { rolle: 'role' },
  LvOptions: { autoNummer: 'autoNumber', summenRegel: 'sumRule' },
  ModuleFacts: {
    leitfabrikate: 'referenceProducts',
    produktnamenOffen: 'productNamesOpen',
    vergleiche: 'comparisons',
    kostenabgleich: 'costCheck',
    uebergeordnetJe: 'overarchingPer',
    preisspiegelBieter: 'bidComparisonBidders',
  },
  /** `ModuleFacts.costCheck`, twin of `WorkflowFacts.costCheck` in packages/stapel. */
  CostCheck: { zustand: 'state', zahl: 'count' },
  SourceValuesState: { datei: 'file', vorher: 'before', offen: 'open' },
  SourceValueChange: {
    kurztext: 'shortText',
    feld: 'field',
    vorher: 'before',
    neu: 'next',
    differenz: 'difference',
    art: 'kind',
  },
} as const satisfies Readonly<Record<string, Table>>;

/** The part of a position's table its `kindSource` (gbn/10) carries. */
const KIND_SOURCE: Table = {
  art: 'kind',
  wahlGruppe: 'alternativeGroup',
  wahlRolle: 'alternativeRole',
  mitGp: 'withTotal',
};

/**
 * Where each table applies. `fields` are reached under their **new** name: forward, the parent is
 * renamed first; backward, they are walked first and the parent is renamed last.
 */
interface Shape {
  table?: Table;
  /** A field holding one object of this shape. */
  fields?: Readonly<Record<string, Shape>>;
  /** A field holding a list of objects of this shape. */
  lists?: Readonly<Record<string, Shape>>;
  /** A field holding a record (keys are data: block ids) of lists of objects of this shape. */
  recordLists?: Readonly<Record<string, Shape>>;
  /** Walk every value below for AI provenance (`ConfirmableValue.ki`), nothing else. */
  ai?: readonly string[];
}

const R = GBN18_RENAMES;
const POSITION: Shape = {
  table: R.Position,
  fields: { kindSource: { table: KIND_SOURCE }, deleted: { table: R.Deletion }, priceConflict: { table: R.PriceConflict } },
  lists: { contributions: { table: R.Contribution } },
};
const TITLE: Shape = { table: R.Title };
const LV_STATE: Shape = { table: R.LvState, lists: { titles: TITLE, positions: POSITION } };
const HISTORY_ENTRY: Shape = { table: R.HistoryEntry, fields: { before: LV_STATE, after: LV_STATE } };
const W = GBN18_WORK_STATE_RENAMES;
const WORK_STATE: Shape = {
  table: W.WorkState,
  fields: {
    sourceValues: { table: W.SourceValuesState, lists: { open: { table: W.SourceValueChange } } },
    lvOptions: { table: W.LvOptions },
    moduleFacts: { table: W.ModuleFacts, fields: { costCheck: { table: W.CostCheck } } },
  },
  recordLists: { blockFiles: { table: W.SavedFile } },
};
const PROJECT: Shape = {
  table: R.Project,
  fields: { history: { table: R.History, lists: { undo: HISTORY_ENTRY, redo: HISTORY_ENTRY } }, workState: WORK_STATE },
  lists: { positions: POSITION, titles: TITLE, rooms: { table: R.Room } },
  ai: ['settings', 'workState'],
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Rename the keys of one object, keeping their order; only where `from` is there and `to` is not. */
function renameKeys(o: Record<string, unknown>, table: Table, back: boolean): Record<string, unknown> {
  const map = new Map<string, string>();
  for (const [old, now] of Object.entries(table)) {
    const [from, to] = back ? [now, old] : [old, now];
    if (Object.hasOwn(o, from) && !Object.hasOwn(o, to)) map.set(from, to);
  }
  if (map.size === 0) return o;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [map.get(k) ?? k, v]));
}

/** `ConfirmableValue.ki` wherever a value with `source: 'ki'` sits below; every other key stays. */
function aiProvenance(v: unknown, back: boolean): unknown {
  if (Array.isArray(v)) return v.map((x) => aiProvenance(x, back));
  if (!isRecord(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    out[k] = k === 'ki' && v.source === 'ki' && isRecord(x) ? renameKeys(x, R.AiProvenance, back) : aiProvenance(x, back);
  }
  return out;
}

function walk(v: unknown, shape: Shape, back: boolean): unknown {
  if (!isRecord(v)) return v;
  let o = !back && shape.table ? renameKeys(v, shape.table, false) : v;
  const inner = (key: string, f: (x: unknown) => unknown) => {
    if (Object.hasOwn(o, key)) o = { ...o, [key]: f(o[key]) };
  };
  for (const [key, s] of Object.entries(shape.fields ?? {})) inner(key, (x) => walk(x, s, back));
  for (const [key, s] of Object.entries(shape.lists ?? {})) {
    inner(key, (x) => (Array.isArray(x) ? x.map((e) => walk(e, s, back)) : x));
  }
  for (const [key, s] of Object.entries(shape.recordLists ?? {})) {
    inner(key, (x) =>
      isRecord(x)
        ? Object.fromEntries(Object.entries(x).map(([k, l]) => [k, Array.isArray(l) ? l.map((e) => walk(e, s, back)) : l]))
        : x,
    );
  }
  for (const key of shape.ai ?? []) inner(key, (x) => aiProvenance(x, back));
  return back && shape.table ? renameKeys(o, shape.table, true) : o;
}

/** A stored project (any object) with its gbn/17 field names under their gbn/18 ones. Idempotent. */
export function gbnNamesToEnglish<T>(raw: T): T {
  return walk(raw, PROJECT, false) as T;
}

/**
 * The other way: a project under the gbn/17 names. Only for building old files in tests (a fixture
 * from today's builders, as a file of before the format step); the app never writes old names.
 */
export function gbnNamesToGerman<T>(raw: T): T {
  return walk(raw, PROJECT, true) as T;
}

/** One position (or a list of them) as gbn/17 stored it, under the gbn/18 names. */
export function positionNamesToEnglish<T>(raw: T): T {
  return (Array.isArray(raw) ? raw.map((p) => walk(p, POSITION, false)) : walk(raw, POSITION, false)) as T;
}

/**
 * One breakdown row under the gbn/18 names (`bauabschnitt` → `section`, `merkmale` → `properties`;
 * the keys inside `merkmale` stay). For exchange formats that keep the German names, such as the
 * positions file `lvstudio-positionen/1`.
 */
export function contributionNamesToEnglish<T>(raw: T): T {
  return walk(raw, { table: R.Contribution }, false) as T;
}
