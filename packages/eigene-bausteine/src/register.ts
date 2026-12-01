/**
 * Where own blocks live, and how the catalogue finds them.
 *
 * Two places, one lookup:
 * - the **own library** (own settings: the app's storage key, exportable as a file):
 *   the blocks the planner has built or taken in;
 * - the **project copy** (`arbeitsstand.eigeneBausteine`): exactly the
 *   definitions the project's workflow uses, so a project shared with
 *   another office still runs there.
 *
 * A workflow instance names a block by `eigen:<id>@<version>`. The version is
 * part of the name on purpose: an update is a different block, and swapping
 * it under a running project would change its LV without anybody deciding
 * so. Same id with a higher version in the library is therefore *offered*
 * (`aktualisierungen`), never applied silently. A block whose definition is
 * nowhere on this machine appears as „Baustein fehlt: <id> v<version>" —
 * planned-style, not runnable, with the reason.
 */
import { ownInsteadOfOffice } from '@lv-studio/lv-model';
import { type BlockDefinition, innerWorkflow, type Workflow } from '@lv-studio/workflow';
import {
  BLOCK_FORMAT,
  blockFromObject,
  type OwnBlock,
  PART_LABEL,
  compareVersion,
} from './format.js';

export const OWN_PREFIX = 'eigen:';

/** The catalogue id of a definition: `eigen:buero.tueren-zu-lv@1.0.0`. */
export function blockIdOf(b: Pick<OwnBlock, 'id' | 'version'>): string {
  return `${OWN_PREFIX}${b.id}@${b.version}`;
}

/** `eigen:x.y@1.0.0` → { id, version }, or null for any other catalogue id. */
export function readBlockId(blockId: string): { id: string; version: string } | null {
  if (!blockId.startsWith(OWN_PREFIX)) return null;
  const rest = blockId.slice(OWN_PREFIX.length);
  const at = rest.lastIndexOf('@');
  if (at <= 0) return null;
  return { id: rest.slice(0, at), version: rest.slice(at + 1) };
}

export function isOwnBlock(blockId: string): boolean {
  return readBlockId(blockId) !== null;
}

/** What the catalogue card lists: the parts in order, and that there is no code. */
export function contentRows(b: OwnBlock): string[] {
  return [
    ...b.teile.map((t, i) => `${i + 1}. ${PART_LABEL[t.art]}`),
    `Von ${b.autor}${b.buero ? ` (${b.buero})` : ''}, Version ${b.version}`,
    'Enthält keinen Programmcode: nur Spaltenzuordnung, Bedingungen und Textvorlagen',
  ];
}

/** The definition as a catalogue entry. Ports are the definition's — `connectionProblem` works unchanged. */
export function asBlockDefinition(b: OwnBlock): BlockDefinition {
  const check = b.ausgaenge.includes('findings');
  return {
    id: blockIdOf(b),
    name: b.name,
    description: b.beschreibung,
    maturity: 'experimental',
    available: true,
    icon: check ? 'check' : 'puzzle',
    inputs: [...b.eingaenge],
    outputs: [...b.ausgaenge],
    steps: b.teile.map((t) => PART_LABEL[t.art]),
    contains: contentRows(b),
    ...(b.phase ? { phase: b.phase } : {}),
    // A list block may also hold a dropped table (0024/0029 files per block).
    ...(b.eingaenge.includes('list')
      ? { files: { inputs: [{ label: 'xlsx/csv', format: 'liste' as const }], outputs: [] } }
      : {}),
  };
}

/** The placeholder for a block whose definition is not on this machine. */
export function missingBlock(blockId: string): BlockDefinition | undefined {
  const k = readBlockId(blockId);
  if (!k) return undefined;
  return {
    id: blockId,
    name: `Baustein fehlt: ${k.id} v${k.version}`,
    description: `Die Definition von „${k.id}“ in Version ${k.version} ist weder im Projekt noch in den eigenen Bausteinen. Die Datei (.lvbaustein.json) vom Absender einlesen, dann läuft er.`,
    maturity: 'experimental',
    available: false,
    icon: 'puzzle',
    inputs: [],
    outputs: [],
    contains: [
      'Definition fehlt auf diesem Rechner',
      'Lässt sich nicht ausführen und nicht neu verbinden',
    ],
  };
}

/* ---------------- the registry ---------------- */

export interface Register {
  /** The own library: one entry per id (the newest one taken in). */
  library: readonly OwnBlock[];
  /** The definitions the open project's workflow uses (any version). */
  project: readonly OwnBlock[];
}

export const EMPTY_REGISTER: Register = { library: [], project: [] };

/** Exact lookup by catalogue id. The project copy wins: it is what this project was built with. */
export function findInRegister(register: Register, blockId: string): OwnBlock | undefined {
  const k = readBlockId(blockId);
  if (!k) return undefined;
  const fits = (b: OwnBlock) => b.id === k.id && b.version === k.version;
  return register.project.find(fits) ?? register.library.find(fits);
}

/** Catalogue lookup: the block, the „fehlt" placeholder, or undefined for a foreign id. */
export function catalogueBlock(register: Register, blockId: string): BlockDefinition | undefined {
  if (!isOwnBlock(blockId)) return undefined;
  const b = findInRegister(register, blockId);
  return b ? asBlockDefinition(b) : missingBlock(blockId);
}

export interface CatalogueEntry {
  ownBlock: OwnBlock;
  block: BlockDefinition;
  provenance: 'eigene' | 'projekt' | 'beide';
}

/** The „Eigene Bausteine" section of the catalogue: library entries, then project-only ones. */
export function ownInCatalogue(register: Register): CatalogueEntry[] {
  const out: CatalogueEntry[] = [];
  for (const b of register.library) {
    const alsoProject = register.project.some((p) => p.id === b.id && p.version === b.version);
    out.push({
      ownBlock: b,
      block: asBlockDefinition(b),
      provenance: alsoProject ? 'beide' : 'eigene',
    });
  }
  for (const p of register.project) {
    if (out.some((e) => e.ownBlock.id === p.id && e.ownBlock.version === p.version)) continue;
    out.push({ ownBlock: p, block: asBlockDefinition(p), provenance: 'projekt' });
  }
  return out.sort((a, b) => a.ownBlock.name.localeCompare(b.ownBlock.name, 'de'));
}

/** Every definition with a runner: project copies and library, all versions present. */
export function allInRegister(register: Register): OwnBlock[] {
  const out: OwnBlock[] = [...register.project];
  for (const b of register.library) {
    if (!out.some((x) => x.id === b.id && x.version === b.version)) out.push(b);
  }
  return out;
}

/**
 * The definitions a workflow uses — what travels in the project's Arbeitsstand. Inside Workflow
 * nodes too (0058): a node put in from the palette carries own blocks one level down.
 */
export function forWorkflow(workflow: Workflow, register: Register, out: OwnBlock[] = []): OwnBlock[] {
  for (const inst of workflow.blocks) {
    const b = findInRegister(register, inst.definition);
    if (b && !out.some((x) => x.id === b.id && x.version === b.version)) out.push(b);
    const inside = innerWorkflow(inst);
    if (inside) forWorkflow(inside, register, out);
  }
  return out;
}

/** Instances whose definition is missing on this machine. */
export function missingInWorkflow(
  workflow: Workflow,
  register: Register,
): { instance: string; id: string; version: string }[] {
  return workflow.blocks.flatMap((inst) => {
    const k = readBlockId(inst.definition);
    if (!k || findInRegister(register, inst.definition)) return [];
    return [{ instance: inst.id, ...k }];
  });
}

export interface Update {
  instance: string;
  id: string;
  name: string;
  from: string;
  to: string;
}

/** Instances for which the library holds a higher version — offered, never applied by itself. */
export function updates(workflow: Workflow, register: Register): Update[] {
  return workflow.blocks.flatMap((inst) => {
    const k = readBlockId(inst.definition);
    if (!k) return [];
    const fresh = register.library.find((b) => b.id === k.id);
    if (!fresh || compareVersion(fresh.version, k.version) <= 0) return [];
    return [{ instance: inst.id, id: k.id, name: fresh.name, from: k.version, to: fresh.version }];
  });
}

/* ---------------- the own library ---------------- */

export type Ingest =
  | { status: 'neu' | 'update'; library: OwnBlock[]; text: string }
  | { status: 'gleich'; library: OwnBlock[]; text: string }
  | { status: 'aelter' | 'konflikt'; library: readonly OwnBlock[]; text: string };

const sameContent = (a: OwnBlock, b: OwnBlock) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * How a definition would enter the library — the review page states it
 * before anything is taken in. `update` replaces the older version only when
 * `aktualisieren` is passed (the planner's „Update übernehmen").
 */
export function ingestStatus(
  lib: readonly OwnBlock[],
  b: OwnBlock,
): {
  status: 'neu' | 'update' | 'gleich' | 'aelter' | 'konflikt';
  text: string;
  existing?: string;
} {
  const existing = lib.find((x) => x.id === b.id);
  if (!existing) return { status: 'neu', text: `Neu in den eigenen Bausteinen: „${b.name}“ v${b.version}.` };
  const v = compareVersion(b.version, existing.version);
  if (v > 0) {
    return {
      status: 'update',
      existing: existing.version,
      text: `Update von v${existing.version} auf v${b.version}. Projekte mit v${existing.version} behalten ihre Fassung, bis dort „Aktualisieren“ gewählt wird.`,
    };
  }
  if (v < 0) {
    return {
      status: 'aelter',
      existing: existing.version,
      text: `Älter als die Fassung in der Bibliothek (v${existing.version}) — nicht übernommen.`,
    };
  }
  return sameContent(existing, b)
    ? {
        status: 'gleich',
        existing: existing.version,
        text: `v${b.version} ist bereits in der Bibliothek.`,
      }
    : {
        status: 'konflikt',
        existing: existing.version,
        text: `Gleiche Version v${b.version}, aber anderer Inhalt — nicht übernommen. Der Absender muss die Version erhöhen.`,
      };
}

export function inLibrary(
  lib: readonly OwnBlock[],
  b: OwnBlock,
  update = false,
): Ingest {
  const s = ingestStatus(lib, b);
  if (s.status === 'neu') return { status: 'neu', library: [...lib, b], text: s.text };
  if (s.status === 'update') {
    if (!update) {
      return { status: 'konflikt', library: lib, text: `${s.text} Update bitte bestätigen.` };
    }
    return { status: 'update', library: lib.map((x) => (x.id === b.id ? b : x)), text: s.text };
  }
  if (s.status === 'gleich') return { status: 'gleich', library: [...lib], text: s.text };
  return { status: s.status, library: lib, text: s.text };
}

/* ---------------- library file ---------------- */

export const LIBRARY_FORMAT = 'lvstudio-bausteinbibliothek/1';

export function writeLibrary(lib: readonly OwnBlock[]): string {
  return `${JSON.stringify({ format: LIBRARY_FORMAT, bausteine: lib }, null, 2)}\n`;
}

/** Read a library (file or storage). One broken entry refuses the whole file, with every reason. */
export function readLibrary(
  text: string,
): { ok: true; library: OwnBlock[] } | { ok: false; error: string; reasons: string[] } {
  let raw: unknown;
  try {
    raw = ownInsteadOfOffice(JSON.parse(text));
  } catch {
    return { ok: false, error: 'Keine Bausteinbibliothek: kein gültiges JSON.', reasons: [] };
  }
  const x = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const m =
    typeof x.format === 'string' ? /^lvstudio-bausteinbibliothek\/(\d+)$/.exec(x.format) : null;
  if (!m) {
    return {
      ok: false,
      error: `Keine Bausteinbibliothek: Kennung „${LIBRARY_FORMAT}“ fehlt.`,
      reasons: [],
    };
  }
  if (Number(m[1]) > 1) {
    return {
      ok: false,
      error: `Die Bibliothek ist im Format „${x.format}“ geschrieben, dieses Programm liest bis „${LIBRARY_FORMAT}“. Bitte LV-Studio aktualisieren.`,
      reasons: [],
    };
  }
  if (!Array.isArray(x.bausteine)) return { ok: false, error: 'Bausteine fehlen.', reasons: [] };
  const reasons: string[] = [];
  const lib: OwnBlock[] = [];
  x.bausteine.forEach((b, i) => {
    const r = blockFromObject(b);
    if (r.ok) lib.push(r.block);
    else
      reasons.push(
        `Baustein ${i + 1}: ${r.error}`,
        ...r.reasons.map((g) => `Baustein ${i + 1}: ${g}`),
      );
  });
  const ids = lib.map((b) => b.id);
  if (new Set(ids).size !== ids.length) reasons.push('Eine Id steht doppelt in der Bibliothek.');
  if (reasons.length > 0) {
    return {
      ok: false,
      error: `Bibliothek nicht lesbar (${reasons.length} Grund/Gründe).`,
      reasons,
    };
  }
  return { ok: true, library: lib };
}

/** Project copies from an Arbeitsstand. Unreadable ones are reported, the rest kept. */
export function readProjectCopies(raw: unknown): {
  blocks: OwnBlock[];
  problems: string[];
} {
  if (!Array.isArray(raw)) return { blocks: [], problems: [] };
  const blocks: OwnBlock[] = [];
  const problems: string[] = [];
  for (const b of raw) {
    const r = blockFromObject(b);
    if (r.ok) blocks.push(r.block);
    else {
      const id = typeof b === 'object' && b !== null ? String((b as { id?: unknown }).id) : '?';
      problems.push(`Baustein „${id}“ im Projekt nicht lesbar: ${r.error}`);
    }
  }
  return { blocks, problems };
}

export { BLOCK_FORMAT };
