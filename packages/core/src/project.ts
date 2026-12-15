import {
  billingInsteadOfBau,
  gbnNamesToEnglish,
  ownInsteadOfOffice,
  Project,
  type Project as ProjectType,
  SCHEMA_VERSION,
  SourceStand,
  type SourceStand as SourceStandType,
  type SourceRef,
  SourceTable,
  sameSource,
} from '@lv-studio/lv-model';
import { blockById, holdsOneFile, readConnections, type StoredConnection } from '@lv-studio/workflow';
import { releaseLvLayer } from './lv-layers.js';

/**
 * Reading and writing `.gbn` project files.
 *
 * A saved project outlives the build that wrote it, so the version is checked
 * explicitly and an unknown one is refused rather than coerced. Every change to
 * the schema adds a migration below together with a test — a project a user
 * cannot reopen is the worst failure this app has.
 */

export const FILE_EXTENSION = '.gbn';

export interface Migration {
  /** Version this migration reads. */
  from: string;
  /** Version it produces. */
  to: string;
  migrate: (data: Record<string, unknown>) => Record<string, unknown>;
}

/**
 * Ordered migration chain, oldest first, up to gbn/22.
 *
 * A project saved by an older build opened in a newer one, without the planner doing anything,
 * until gbn/23: the outline of four levels (decision 0070, 09.12.2026) is not migrated. The
 * chain still runs, and a file it brings only to gbn/22 is refused with `OLDER_PROJECT_REFUSAL`.
 * `gbn/24` (the Stände of the LV, decision 0071, 09.12.2026) is not migrated either: a `gbn/23`
 * project is refused with `STANDS_PROJECT_REFUSAL`. The steps stay as the record of what each format was.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    from: 'gbn/1',
    to: 'gbn/2',
    /**
     * `gbn/2` records which files a project consumed and produced, so that a
     * sent GAEB file stays identifiable later. Projects written before that
     * have no such record — and an empty list is the truthful answer, not a
     * reconstructed one.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/2',
      inputs: Array.isArray(data.inputs) ? data.inputs : [],
      outputs: Array.isArray(data.outputs) ? data.outputs : [],
    }),
  },
  {
    from: 'gbn/2',
    to: 'gbn/3',
    /**
     * `gbn/3` makes openings objects of the building model, with the rooms
     * they belong to. Older projects have them flat on each room, so they are
     * lifted — and each one keeps **one** room reference, because that is all
     * the room book ever said. The second room stays unknown rather than being
     * inferred from an adjacency nobody wrote down: a guessed relation would
     * produce a quantity nobody could check.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/3',
      openings: Array.isArray(data.openings) ? data.openings : liftOpenings(data.rooms),
    }),
  },
  {
    from: 'gbn/3',
    to: 'gbn/4',
    /**
     * `gbn/4` lets a breakdown row say what it is about. Everything written
     * before this came from a room, so that is what the rows get — stated
     * rather than left to a schema default, because a file should not need the
     * reader's defaults to be understood.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/4',
      positions: stampSubjects(data.positions),
    }),
  },
  {
    from: 'gbn/4',
    to: 'gbn/5',
    /**
     * `gbn/5` adds the fixtures of the building model. Nothing before it
     * recorded any, and an empty list is the truthful answer — floor drains
     * cannot be reconstructed from a room book.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/5',
      fixtures: Array.isArray(data.fixtures) ? data.fixtures : [],
    }),
  },
  {
    from: 'gbn/5',
    to: 'gbn/6',
    /**
     * `gbn/6` carries the project's master data — client, trade, award number,
     * deadlines. An older project has none, and an empty record is the
     * truthful answer: a cover sheet cannot be reconstructed from a room list.
     *
     * The project name is **not** copied into `info.bauvorhaben`. It usually
     * came from a file name, and a file name on a cover sheet under
     * „Bauvorhaben" is exactly the plausible-wrong value this app refuses to
     * produce. The field stays empty and the screen says it is missing.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/6',
      info:
        data.info !== null && typeof data.info === 'object' && !Array.isArray(data.info)
          ? data.info
          : {},
    }),
  },
  {
    from: 'gbn/6',
    to: 'gbn/7',
    /**
     * `gbn/7` brings the LV editing layer: a Positionsart per position, fixed
     * and planner-set OZ, deletions that survive a regeneration, an undo stack
     * and the blocks' working state (`arbeitsstand`).
     *
     * Every position written before was a Grundposition — the format had no
     * other kind — so that is stated on each one rather than left to a
     * reader's default. Nothing was deleted by a planner in the gbn/7 sense
     * (`flags.isRemoved` came from a source update and stays as it is), no
     * OZ was fixed, and there is no undo history to reconstruct: empty is the
     * truthful answer for all three.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/7',
      positions: stampKind(data.positions),
      arbeitsstand:
        data.arbeitsstand !== null &&
        typeof data.arbeitsstand === 'object' &&
        !Array.isArray(data.arbeitsstand)
          ? data.arbeitsstand
          : {},
      verlauf: { zurueck: [], vor: [] },
    }),
  },
  {
    from: 'gbn/7',
    to: 'gbn/8',
    /**
     * `gbn/8` marks a missing quantity structurally (`mengeFehlt`) and gives
     * the unit price a manual-value path (`preisManuell`, `preisKonflikt`).
     *
     * Before, a missing quantity was a 0 with a skip note — the GAEB reader's
     * or a template's. Those notes are read here **once**, so the migrated
     * file says it in the format and nothing has to read prose again. A
     * position the planner already gave a quantity is not marked. No price
     * was manual in the gbn/8 sense: the log has the earlier price changes,
     * and inventing an original for them would be a reconstruction.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/8',
      positions: stampQuantityMissing(data.positions),
    }),
  },
  {
    from: 'gbn/8',
    to: 'gbn/9',
    /**
     * `gbn/9` lets a breakdown row be about a component (`subjectKind:
     * 'bauteil'`, a façade or wall — the Gerüst rows). Nothing before it
     * wrote that kind, so no row changes; the bump exists because an older
     * reader would refuse the wider enum, and a file must say which reader it
     * needs.
     */
    migrate: (data) => ({ ...data, schemaVersion: 'gbn/9' }),
  },
  {
    from: 'gbn/9',
    to: 'gbn/10',
    /**
     * `gbn/10` lets a generator propose a Positionsart (an own block's
     * rule): `artQuelle` records what it said, `artKonflikt` a change under
     * the planner's choice. Before gbn/10 no generator set one, so every
     * `art` in an older file is the planner's — which is exactly how a
     * position without `artQuelle` reads. No position changes.
     */
    migrate: (data) => ({ ...data, schemaVersion: 'gbn/10' }),
  },
  {
    from: 'gbn/10',
    to: 'gbn/11',
    /**
     * `gbn/11` widens the Positionsart: Stundenlohn,
     * Ausführungsbeschreibung, Dokument; `mitGp` on a Bedarfsposition,
     * `wahlRolle` on a Wahlposition, `zulageZu` and `ausfuehrungWie` as
     * references by key. Before gbn/11 every Bedarfsposition counted in the
     * total, which is „mit GP" — the migration states that on each one (and
     * on a generator's `artQuelle`), so the file does not need the reader's
     * default. A Wahlposition's role is **not** stated: which of a group is
     * the Grundposition nobody said, and guessing it would put a number in
     * the total or take one out. It stays open and the check reports it.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/11',
      positions: stampWithTotalPrice(data.positions),
      verlauf: stampWithTotalPriceInHistory(data.verlauf),
    }),
  },
  {
    from: 'gbn/11',
    to: 'gbn/12',
    /**
     * `gbn/12` drops Stundenlohn as a Positionsart: Stundenlohnarbeiten are a Grund- or a Bedarfsposition, and
     * which one is the planner's call. A gbn/11 Stundenlohnposition counted in
     * the total like a Grundposition, so it becomes one — the total does not
     * move; the planner turns it into a Bedarfsposition where that is meant.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/12',
      positions: withoutHourlyKind(data.positions),
      verlauf: inHistory(data.verlauf, withoutHourlyKind),
    }),
  },
  {
    from: 'gbn/12',
    to: 'gbn/13',
    /**
     * `gbn/13` lets a breakdown row name the model component it was measured from
     * (`elementId`, e.g. an IFC GlobalId), its construction section (`bauabschnitt`) and further
     * properties (`merkmale`) — the link an outside 4D/5D tool needs. All three are
     * optional and nothing before gbn/13 wrote them, so no row changes; the bump exists because
     * an older reader would drop them, and a file must say which reader it needs.
     */
    migrate: (data) => ({ ...data, schemaVersion: 'gbn/13' }),
  },
  {
    from: 'gbn/13',
    to: 'gbn/14',
    /**
     * `gbn/14` names the ports of every wire in the workflow the project keeps
     * (`arbeitsstand.workflow`). A wire without ports carried every
     * kind both blocks shared, so it becomes one wire per kind they share in the
     * current catalogue — a Kostenberechnung into the Kostenabgleich travels as
     * `costs`, a kind of its own beside `list`. A wire touching a block the catalogue does not know
     * (an own block, whose copy the app registers later) is left as it was; the
     * app gives it ports once the block is known. Nothing is dropped.
     */
    migrate: (data) => ({
      ...data,
      schemaVersion: 'gbn/14',
      arbeitsstand: withPortsOf(data.arbeitsstand),
    }),
  },
  {
    from: 'gbn/14',
    to: 'gbn/15',
    /**
     * `gbn/15` lets a door of the building model carry its wall thickness and frame type as the
     * door list writes them (the painter's reveals). Both are optional and
     * nothing before gbn/15 wrote them, so no opening changes; the bump exists because an older
     * reader would drop the fields of a newer file.
     */
    migrate: (data) => ({ ...data, schemaVersion: 'gbn/15' }),
  },
  {
    from: 'gbn/15',
    to: 'gbn/16',
    /**
     * `gbn/16` names the middle level of settings „eigene“ instead of „Büro“:
     * a value, note or hint that came from the own settings says `'eigene'` where it said
     * `'buero'`, and `vorlaufBuero` / `bueroVergleichsregeln` are `vorlaufEigene` /
     * `eigeneVergleichsregeln`. Only the names change; every value stays.
     */
    migrate: (data) => ({ ...ownInsteadOfOffice(data), schemaVersion: 'gbn/16' }),
  },
  {
    from: 'gbn/16',
    to: 'gbn/17',
    /**
     * `gbn/17` names the Abrechnung's working state after the tool: `arbeitsstand.bau` becomes
     * `arbeitsstand.abrechnung`. Only the name changes; Aufmaße,
     * Nachträge, Rechnungen and the Auftrags-LV stay as they were.
     */
    migrate: (data) => ({ ...billingInsteadOfBau(data), schemaVersion: 'gbn/17' }),
  },
  {
    from: 'gbn/17',
    to: 'gbn/18',
    /**
     * `gbn/18` stores its field names in English: a position's `art` is
     * `kind`, `arbeitsstand` is `workState`, the undo stack's `zurueck`/`vor` are `undo`/`redo`, and
     * so on (`GBN18_RENAMES` in `packages/lv-model`). Only the names change; every value stays, and
     * the planner's own keys (`info`, a row's `merkmale`) are not touched.
     */
    migrate: (data) => ({ ...gbnNamesToEnglish(data), schemaVersion: 'gbn/18' }),
  },
  {
    from: 'gbn/18',
    to: 'gbn/19',
    /**
     * `gbn/19` keeps the Stände of the imported inputs per source (`stands`).
     * Every source that has data gets Stand 1, marked active, from what the project holds;
     * the data itself (`rooms`, `openings`, `fixtures`, the list tables, the block files) stays where
     * it is, because it is the active Stand's. A fact the project never recorded — a door list's
     * checksum, a load time without a record, the room list's read table — stays absent: a made-up
     * time or an empty checksum would read as a statement about the file.
     */
    migrate: (data) => ({ ...data, schemaVersion: 'gbn/19', stands: standsFromSources(data) }),
  },
  {
    from: 'gbn/19',
    to: 'gbn/20',
    /**
     * `gbn/20` lets a Stand name its copy in the project folder (`SourceStand.file`: the path inside
     * the folder, the SHA-256 of the copied bytes, the size).
     * Nothing is added: a Stand written before had no folder to be copied into, and a link made up
     * from its file name would point at a file nobody put there.
     */
    migrate: (data) => ({ ...data, schemaVersion: 'gbn/20' }),
  },
  {
    from: 'gbn/20',
    to: 'gbn/21',
    /**
     * `gbn/21` lets a position carry Prüfmarken set by hand (`Position.marks`: „!“ on the position
     * or on one of its values, with an optional note, open or done).
     * Nothing is added: a position written before had no mark, and none is made up.
     */
    migrate: (data) => ({ ...data, schemaVersion: 'gbn/21' }),
  },
  {
    from: 'gbn/21',
    to: 'gbn/22',
    /**
     * `gbn/22` lets a Prüfmarke say that the app set it (`CheckMark.kind`): `duplikat` on a position
     * made by copying or duplicating, gone with its first change. Nothing is added: a mark written
     * before was set by hand, and a copy made before carried no mark.
     */
    migrate: (data) => ({ ...data, schemaVersion: 'gbn/22' }),
  },
];

type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** A Stand as the data of a project gives it, before it is numbered and marked active. */
export type FirstStand = Omit<SourceStandType, 'id' | 'active'>;

/**
 * Stand 1 of every source a gbn/18 project has data for, in a fixed order (room list, door list,
 * fixtures, free list, Mengenfächer, IFC, then the block files), numbered `stand-1`, `stand-2` …
 */
function standsFromSources(data: Raw): SourceStandType[] {
  return firstStands(data).map((stand, i) => ({ id: `stand-${i + 1}`, active: true, ...stand }));
}

/**
 * Stand 1 of `source` exactly as the migration to gbn/19 makes it from a project's data (raw, with
 * its working state folded in), or undefined when the project has no data for that source. The app
 * asks this before it appends a Stand to a source that has data but no Stand yet (a project saved
 * between gbn/19 and the Stände of the imports, the demo).
 */
export function firstStandOf(data: Record<string, unknown>, source: SourceRef): FirstStand | undefined {
  return firstStands(data).find((stand) => sameSource(stand.source, source));
}

/**
 * The first Stand of every source the data has, in the migration's order.
 *
 * A file's record (`inputs`) is taken only when exactly one record fits by name **and** by the kind
 * that import writes (`csv`/`xlsx` for the room list, the block's definition for a block file); with
 * none or several, the Stand has no load time, checksum or size. Door list, fixtures, free list,
 * Mengenfächer and IFC write no record, so theirs have none.
 */
function firstStands(data: Raw): FirstStand[] {
  const workState = isRaw(data.workState) ? data.workState : {};
  const inputs = (Array.isArray(data.inputs) ? data.inputs : []).filter(isRaw);
  const out: FirstStand[] = [];
  const add = (stand: FirstStand) => {
    out.push(stand);
  };
  const recordFacts = (fileName: string | undefined, fits: (kind: unknown) => boolean) => {
    if (fileName === undefined) return {};
    const found = inputs.filter((r) => r.fileName === fileName && fits(r.kind));
    const r = found.length === 1 ? found[0] : undefined;
    if (!r) return {};
    return {
      ...(nonEmpty(r.importedAt) ? { loadedAt: r.importedAt } : {}),
      ...(nonEmpty(r.checksum) ? { checksum: r.checksum } : {}),
      ...(typeof r.byteLength === 'number' ? { size: r.byteLength } : {}),
    };
  };
  const tableOf = (v: unknown) => {
    const parsed = SourceTable.safeParse(v);
    return parsed.success ? { table: parsed.data } : {};
  };
  const mappingOf = (v: unknown) => {
    if (Array.isArray(v) && v.length === 0) return {};
    const parsed = SourceStand.shape.mapping.safeParse(v);
    return parsed.success && parsed.data !== undefined ? { mapping: parsed.data } : {};
  };
  // The free list's kind: stored as the kind object (`ListKind`) or its id.
  const listKindOf = (v: unknown) => {
    const id = isRaw(v) ? v.id : v;
    return nonEmpty(id) ? { listKind: id } : {};
  };
  const bim = isRaw(workState.bim) ? workState.bim : {};
  const ifcFile = nonEmpty(bim.fileName) ? bim.fileName : undefined;

  // The room list: `rooms`. `sourceFile` names it unless an IFC adoption or opening a `.gbn` wrote
  // another name there (`adoptBimRooms`, `loadProject`); then the name is not the room list's.
  if (Array.isArray(data.rooms) && data.rooms.length > 0) {
    const named = nonEmpty(data.sourceFile) ? data.sourceFile : undefined;
    const fileName = named !== undefined && named !== ifcFile && !named.toLowerCase().endsWith(FILE_EXTENSION) ? named : undefined;
    add({
      source: { kind: 'raumliste' },
      ...(fileName !== undefined ? { fileName } : {}),
      ...recordFacts(fileName, (kind) => kind === 'csv' || kind === 'xlsx'),
      ...mappingOf(data.mapping),
    });
  }
  // Door list and fixtures: a file name in the working state, no record.
  for (const [kind, key] of [['tuerliste', 'doors'], ['einbauten', 'fixtures']] as const) {
    const slot = isRaw(workState[key]) ? workState[key] : {};
    if (nonEmpty(slot.file)) add({ source: { kind }, fileName: slot.file });
  }
  // The free list and the Mengenfächer: the read table and the mapping are in the working state.
  for (const [kind, key] of [['liste', 'list'], ['mengenfaecher', 'fans']] as const) {
    const slot = isRaw(workState[key]) ? workState[key] : undefined;
    if (!slot || (slot.table == null && !nonEmpty(slot.file))) continue;
    add({
      source: { kind },
      ...(nonEmpty(slot.file) ? { fileName: slot.file } : {}),
      ...tableOf(slot.table),
      ...mappingOf(slot.mapping),
      ...(kind === 'liste' ? listKindOf(slot.kind) : {}),
    });
  }
  // The IFC model is never stored; its name is.
  if (ifcFile !== undefined) add({ source: { kind: 'ifc' }, fileName: ifcFile });
  // Block files: per block instance and name; a block that holds one file is one source, and the
  // file it holds is the last of its list (the one its runner reads). The record is matched by the
  // block's definition.
  const definitions = blockDefinitions(workState.workflow);
  const files = isRaw(workState.blockFiles) ? workState.blockFiles : {};
  const pairs = Object.entries(files).flatMap(([block, list]) => {
    const named = (Array.isArray(list) ? list : []).filter(isRaw).flatMap((f) => (nonEmpty(f.name) ? [{ block, file: f.name }] : []));
    const definition = definitions.get(block);
    return definition !== undefined && holdsOneFile(definition) ? named.slice(-1) : named;
  });
  for (const { block, file } of pairs) {
    const definition = definitions.get(block);
    const single = definition !== undefined && holdsOneFile(definition);
    // Two blocks of one definition holding a file of the same name: a record cannot say whose it is.
    const shared = pairs.filter((p) => p.file === file && definitions.get(p.block) === definition).length > 1;
    add({
      source: single ? { kind: 'bausteindatei', block } : { kind: 'bausteindatei', block, file },
      fileName: file,
      ...(definition === undefined || shared ? {} : recordFacts(file, (kind) => kind === definition)),
    });
  }
  return out;
}

/** Block instance id → definition, on every level of a stored workflow (raw, as the file has it). */
function blockDefinitions(workflow: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const open: unknown[] = [workflow];
  for (let i = 0; i < open.length; i += 1) {
    const w = open[i];
    if (!isRaw(w) || !Array.isArray(w.blocks)) continue;
    for (const b of w.blocks) {
      if (!isRaw(b) || !nonEmpty(b.id) || !nonEmpty(b.definition)) continue;
      if (!out.has(b.id)) out.set(b.id, b.definition);
      if (isRaw(b.config)) open.push(b.config.workflow);
    }
  }
  return out;
}

/** The project's workflow with ports on every wire whose two blocks the catalogue knows (gbn/14). */
function withPortsOf(workState: unknown): unknown {
  if (typeof workState !== 'object' || workState === null) return workState;
  const wf = (workState as { workflow?: unknown }).workflow as
    | { blocks?: unknown; connections?: unknown }
    | undefined;
  if (!wf || !Array.isArray(wf.blocks) || !Array.isArray(wf.connections)) return workState;
  const blocks = wf.blocks as { id: string; definition: string; config: Record<string, unknown> }[];
  const knownOnes = (id: string) => {
    const b = blocks.find((x) => x.id === id);
    return b !== undefined && blockById(b.definition) !== undefined;
  };
  const connections = (wf.connections as StoredConnection[]).flatMap((c) =>
    knownOnes(c.from) && knownOnes(c.to) ? readConnections(blocks, [c]) : [c],
  );
  return { ...workState, workflow: { ...wf, connections } };
}

/** A gbn/11 Stundenlohnposition (and a generator's proposal of one) becomes a Grundposition. */
function withoutHourlyKind(positions: unknown): unknown {
  if (!Array.isArray(positions)) return positions;
  return positions.map((position) => {
    if (typeof position !== 'object' || position === null) return position;
    const entry = position as Record<string, unknown>;
    let out = entry;
    if (entry.art === 'stundenlohn') out = { ...out, art: 'normal' };
    const quelle = entry.artQuelle as Record<string, unknown> | undefined;
    if (quelle && quelle.art === 'stundenlohn')
      out = { ...out, artQuelle: { ...quelle, art: 'normal' } };
    return out;
  });
}

/** Every Bedarfsposition before gbn/11 counted in the total: „mit GP", stated. */
function stampWithTotalPrice(positions: unknown): unknown {
  if (!Array.isArray(positions)) return positions;
  return positions.map((position) => {
    if (typeof position !== 'object' || position === null) return position;
    const entry = position as Record<string, unknown>;
    let out = entry;
    if (entry.art === 'bedarf' && entry.mitGp === undefined) out = { ...out, mitGp: true };
    const quelle = entry.artQuelle as Record<string, unknown> | undefined;
    if (quelle && quelle.art === 'bedarf' && quelle.mitGp === undefined) {
      out = { ...out, artQuelle: { ...quelle, mitGp: true } };
    }
    return out;
  });
}

/** The undo stack holds positions too; they must read the same after an undo. */
function stampWithTotalPriceInHistory(history: unknown): unknown {
  return inHistory(history, stampWithTotalPrice);
}

/** Apply a positions migration to every state on the undo and redo stacks. */
function inHistory(history: unknown, stampWithTotalPrice: (positions: unknown) => unknown): unknown {
  if (typeof history !== 'object' || history === null) return history;
  const v = history as Record<string, unknown>;
  const snapshot = (s: unknown) =>
    typeof s === 'object' && s !== null
      ? {
          ...(s as Record<string, unknown>),
          positionen: stampWithTotalPrice((s as Record<string, unknown>).positionen),
        }
      : s;
  const steps = (liste: unknown) =>
    Array.isArray(liste)
      ? liste.map((e) =>
          typeof e === 'object' && e !== null
            ? {
                ...(e as Record<string, unknown>),
                vorher: snapshot((e as Record<string, unknown>).vorher),
                nachher: snapshot((e as Record<string, unknown>).nachher),
              }
            : e,
        )
      : liste;
  return { ...v, zurueck: steps(v.zurueck), vor: steps(v.vor) };
}

/** The skip notes that meant „no quantity" before gbn/8 (the GAEB reader's and a template's). */
export const QUANTITY_MISSING_NOTES: readonly string[] = [
  'Menge fehlt in der GAEB-Datei (nicht gesetzt — keine 0)',
  'Menge offen — aus einer Vorlage übernommen, nicht gesetzt (keine 0)',
];

function stampQuantityMissing(positions: unknown): unknown {
  if (!Array.isArray(positions)) return positions;
  return positions.map((position) => {
    if (typeof position !== 'object' || position === null) return position;
    const entry = position as Record<string, unknown>;
    const skipped = Array.isArray(entry.skipped) ? entry.skipped : [];
    const overrides = (entry.overrides ?? {}) as Record<string, unknown>;
    const isMissing =
      skipped.some((s) => typeof s === 'string' && QUANTITY_MISSING_NOTES.includes(s)) &&
      overrides.quantity === undefined;
    return isMissing ? { ...entry, mengeFehlt: true } : position;
  });
}

/** Every position of a `gbn/6` project was a Grundposition. */
function stampKind(positions: unknown): unknown {
  if (!Array.isArray(positions)) return positions;
  return positions.map((position) =>
    typeof position === 'object' && position !== null
      ? { art: 'normal', ...(position as Record<string, unknown>) }
      : position,
  );
}

/** Every contribution of a `gbn/3` project was about a room. */
function stampSubjects(positions: unknown): unknown {
  if (!Array.isArray(positions)) return positions;
  return positions.map((position) => {
    if (typeof position !== 'object' || position === null) return position;
    const entry = position as Record<string, unknown>;
    if (!Array.isArray(entry.contributions)) return position;
    return {
      ...entry,
      contributions: entry.contributions.map((contribution) =>
        typeof contribution === 'object' && contribution !== null
          ? { subjectKind: 'raum', ...(contribution as Record<string, unknown>) }
          : contribution,
      ),
    };
  });
}

/** Flat per-room openings of a `gbn/2` project, as building-model objects. */
function liftOpenings(rooms: unknown): unknown[] {
  if (!Array.isArray(rooms)) return [];
  const lifted: unknown[] = [];
  for (const room of rooms) {
    if (typeof room !== 'object' || room === null) continue;
    const entry = room as Record<string, unknown>;
    const roomId = typeof entry.id === 'string' ? entry.id : '';
    const openings = Array.isArray(entry.openings) ? entry.openings : [];
    openings.forEach((opening, index) => {
      if (typeof opening !== 'object' || opening === null) return;
      const flat = opening as Record<string, unknown>;
      const kind = flat.kind === 'window' ? 'window' : 'door';
      lifted.push({
        // Derived from the room, so re-running the migration is stable.
        id: `${roomId}-${kind === 'door' ? 'T' : 'F'}${index + 1}`,
        kind,
        width: null,
        height: null,
        area: typeof flat.area === 'number' ? flat.area : null,
        rooms: roomId === '' ? [] : [roomId],
        source: 'raumbuch',
        type: '',
      });
    });
  }
  return lifted;
}

export class ProjectFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectFormatError';
  }
}

/**
 * Why a project before gbn/23 is not opened: one German sentence (decision 0070). It names what the
 * file is, never the version that will carry the new format.
 */
export const OLDER_PROJECT_REFUSAL =
  'Dieses Projekt stammt aus einer LV-Studio-Version bis Beta 0.2 und lässt sich mit dieser Version nicht öffnen, weil die Gliederung des LV seitdem neu aufgebaut ist (bis zu vier Ebenen, kein eigenes Los).';

/**
 * Why a `gbn/23` project is not opened (decision 0071): it was written by a version under
 * development before the LV kept its Stände. One German sentence, no version named.
 */
export const STANDS_PROJECT_REFUSAL =
  'Dieses Projekt stammt aus einer Vorabfassung von LV-Studio und lässt sich mit dieser Version nicht öffnen, weil ein LV seitdem seine Stände im Projekt führt.';

/** The format before `gbn/24`: refused with `STANDS_PROJECT_REFUSAL`, not migrated. */
const BEFORE_STANDS = 23;

function gbnNumber(version: string): number | null {
  const m = /^gbn\/(\d+)$/.exec(version);
  return m ? Number(m[1]) : null;
}

function versionOf(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const v = (data as Record<string, unknown>).schemaVersion;
  return typeof v === 'string' ? v : null;
}

/** Run the migration chain until the data is at the current version. */
export function migrate(input: Record<string, unknown>): Record<string, unknown> {
  let data = input;
  let version = versionOf(data);
  const seen = new Set<string>();

  while (version !== null && version !== SCHEMA_VERSION) {
    if (seen.has(version)) {
      throw new ProjectFormatError(`Migrationsschleife bei Version ${version}.`);
    }
    seen.add(version);
    const step = MIGRATIONS.find((m) => m.from === version);
    const n = gbnNumber(version);
    if (!step && n !== null && n < (gbnNumber(SCHEMA_VERSION) ?? 0)) {
      // gbn/23: refused, not migrated (decision 0071); older: decision 0070.
      throw new ProjectFormatError(n === BEFORE_STANDS ? STANDS_PROJECT_REFUSAL : OLDER_PROJECT_REFUSAL);
    }
    if (!step) {
      throw new ProjectFormatError(
        `Projektversion ${version} ist unbekannt. Diese Datei wurde mit einer neueren LV-Studio-Version gespeichert.`,
      );
    }
    data = step.migrate(data);
    version = versionOf(data);
  }

  return data;
}

export function serializeProject(project: ProjectType): string {
  // Written as it is kept: the main LV's layer in the LV fields, never a Teil-LV held (NE10).
  return `${JSON.stringify(releaseLvLayer(project), null, 2)}\n`;
}

/** Parse, migrate and validate. Throws `ProjectFormatError` with a readable reason. */
export function parseProject(text: string): ProjectType {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectFormatError('Die Datei ist kein gültiges JSON.');
  }
  if (typeof raw !== 'object' || raw === null) {
    throw new ProjectFormatError('Die Datei enthält kein Projekt.');
  }
  if (versionOf(raw) === null) {
    throw new ProjectFormatError('Die Datei hat keine Versionsangabe (schemaVersion).');
  }

  const migrated = migrate(raw as Record<string, unknown>);
  const parsed = Project.safeParse(migrated);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path.join('.') || 'Projekt';
    throw new ProjectFormatError(
      `Projekt ungültig bei „${where}“: ${first?.message ?? 'unbekannt'}`,
    );
  }
  return parsed.data;
}

/** File name for a project, without a path. */
export function projectFileName(name: string): string {
  const base =
    name
      .trim()
      .replace(/[^\w äöüÄÖÜß.-]+/g, '_')
      .replace(/\s+/g, '_') || 'Projekt';
  return `${base}${FILE_EXTENSION}`;
}
