import { billingInsteadOfBau, gbnNamesToEnglish } from '@lv-studio/lv-model';

/**
 * The field names of `lvprojekt/3` (format step): a `.lvprojekt` up to
 * `lvprojekt/2` stored its field names in German, `/3` stores them in English. Only **names**
 * change; every stored string value stays as it was (`'alle'`, `'erledigt'`, `'zu tun'`, phase
 * keys, output names, block ids …).
 *
 * `stackNamesToEnglish()` is the migration `/2 → /3` (`file.ts`). Like `gbnNamesToEnglish()` for
 * the `.gbn` it is
 * - **path-aware**: a name is renamed only where the format has it (a note's `von`, an inflow's
 *   `von.spur`), never by walking the whole tree: a track's `workflow` and `content`, the tools'
 *   data and the module memory have formats of their own;
 * - **idempotent**: a field is renamed only where the old name is there and the new one is not.
 */

type Table = Readonly<Record<string, string>>;

/** Old name → new name, per stored type. The source of truth with `scripts/rename/maps/format-stapel.json`. */
export const LVPROJEKT3_RENAMES = {
  ProjectStack: {
    vorlage: 'template',
    phasen: 'phases',
    gewerke: 'trades',
    spuren: 'tracks',
    zufluesse: 'inflows',
    ausgaenge: 'outputs',
    offenePunkte: 'openItems',
    zwischenstaende: 'snapshots',
    werkzeuge: 'tools',
    hinweise: 'hints',
    module: 'modules',
    modulGedaechtnis: 'moduleMemory',
    angelegt: 'created',
    geaendert: 'changed',
  },
  /** `ProjectStack.tools`; `register` keeps its name. */
  Tools: {
    termine: 'dates',
    bimPruefung: 'bimCheck',
    ablage: 'filing',
    post: 'mailbox',
    bauablauf: 'constructionPlan',
    preisindex: 'priceIndex',
  },
  ProcessPhase: { reihenfolge: 'order' },
  Trade: { losNr: 'lot', kostengruppe: 'costGroup' },
  Track: {
    gewerk: 'trade',
    inhalt: 'content',
    schritte: 'steps',
    verarbeitet: 'processed',
    notizen: 'notes',
    angelegt: 'created',
    geaendert: 'changed',
  },
  Step: { zustand: 'state', zahl: 'count' },
  Output: { spur: 'track', pruefsumme: 'checksum', anlass: 'occasion', am: 'at' },
  Inflow: { von: 'from', nach: 'to' },
  /** `Inflow.from` and `Inflow.to`. */
  InflowEnd: { spur: 'track', ausgang: 'output' },
  Note: { von: 'by', am: 'at', herkunft: 'origin', art: 'kind' },
  TrackHint: { geltung: 'scope', von: 'by', am: 'at', herkunft: 'origin' },
  /** `TrackHint.scope` when it is one Spur (`{ spur }`); `'alle'` and `{ phase }` stay. */
  HintScope: { spur: 'track' },
  OpenItem: {
    art: 'kind',
    thema: 'topic',
    spur: 'track',
    von: 'by',
    am: 'at',
    antwort: 'answer',
    erledigt: 'done',
    quelle: 'source',
  },
  Snapshot: { am: 'at', punkte: 'items' },
  LogEntry: { am: 'at', wer: 'who', was: 'what', spur: 'track' },
} as const satisfies Readonly<Record<string, Table>>;

interface Shape {
  table?: Table;
  /** A field holding one object of this shape (reached under its new name). */
  fields?: Readonly<Record<string, Shape>>;
  /** A field holding a list of objects of this shape (reached under its new name). */
  lists?: Readonly<Record<string, Shape>>;
}

const R = LVPROJEKT3_RENAMES;
const OPEN_ITEM: Shape = { table: R.OpenItem };
const END: Shape = { table: R.InflowEnd };
const STACK: Shape = {
  table: R.ProjectStack,
  fields: { tools: { table: R.Tools } },
  lists: {
    phases: { table: R.ProcessPhase },
    trades: { table: R.Trade },
    tracks: { table: R.Track, lists: { steps: { table: R.Step }, notes: { table: R.Note } } },
    inflows: { table: R.Inflow, fields: { from: END, to: END } },
    outputs: { table: R.Output },
    openItems: OPEN_ITEM,
    snapshots: { table: R.Snapshot, lists: { items: OPEN_ITEM } },
    hints: { table: R.TrackHint, fields: { scope: { table: R.HintScope } } },
    log: { table: R.LogEntry },
  },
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
  return back && shape.table ? renameKeys(o, shape.table, true) : o;
}

/** A stored stack (any object) with its `lvprojekt/2` field names under their `/3` ones. Idempotent. */
export function stackNamesToEnglish<T>(raw: T): T {
  return walk(raw, STACK, false) as T;
}

/**
 * The other way: a stack under the `lvprojekt/2` names. Only for building old files in tests (a
 * fixture from today's builders, as a file of before the format step); the app never writes old names.
 */
export function stackNamesToGerman<T>(raw: T): T {
  return walk(raw, STACK, true) as T;
}

/**
 * A Spur's content (a stored `.gbn` project) under the field names of gbn/18, so that readers that
 * look into it without parsing it find `workState.billing`. A content of gbn/16 or gbn/17 is lifted
 * to gbn/18 by the same two steps the `.gbn` migration takes (`billingInsteadOfBau`, then
 * `gbnNamesToEnglish`); an older one keeps its version and its names and is migrated in full when
 * it is parsed (`parseProject`). Idempotent.
 */
export function contentNamesToEnglish(content: unknown): unknown {
  const c = billingInsteadOfBau(content);
  if (!isRecord(c) || (c.schemaVersion !== 'gbn/16' && c.schemaVersion !== 'gbn/17')) return c;
  return { ...gbnNamesToEnglish(c), schemaVersion: 'gbn/18' };
}
