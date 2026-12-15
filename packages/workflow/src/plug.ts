import { PORT_KINDS, type PortKind } from './catalogue.js';
import { isPlugRole, type PlugRole } from './plug-role.js';
import { PORT_NAME } from './ports.js';

/**
 * A plug („Stecker“) of a Workflow node's Eingang or Ausgang. Eingang and
 * Ausgang are neutral: they hold a list of plugs (`config.plugs`), and a plug has no data kind until
 * the first cable reaches it; it then takes the kind of that cable. Its name is the kind's name
 * („Räume“, „LV“) unless renamed by hand. The Workflow node outside shows the same
 * plugs, in the same order, as its inputs and outputs.
 *
 * Wires stay keyed by kind (`Connection.fromPort`/`toPort`), so a block holds **one plug per kind**:
 * run, Fahrplan, result files and checks read the kinds as before; the plugs add order, names and
 * the free places to plug into.
 *
 * This file only reads; changing plugs is `plugs.ts`.
 */
export interface Plug {
  /** The data kind, from the first cable; missing while the plug is free. */
  kind?: PortKind;
  /** Its name, given by hand; missing: the kind's name („Räume“). */
  name?: string;
  /** The name was given by hand; a name without this mark is not read (see `readPlugs`). */
  renamed?: boolean;
  /**
   * The plug's one source when it is a file of the Ablage (KA3): the file's name. The file decides
   * the kind (`kindOfFile`); the Eingang reads the file on every run and hands it on at this plug.
   * A plug with a file takes no cable from outside. Several plugs of one kind may each hold a file
   * (a room list and a door list are two Listen); a wire from such a plug names it (`Connection.plug`).
   */
  source?: PlugSource;
  /**
   * The plug's Rolle (NE14): what its file or cable is for — Ausschreibung, Angebot, Vorlage, Vergleich —
   * chosen by the planner, never guessed. Only a plug of IN has one; missing: no Rolle, as before. It
   * stays with the plug when the plug gets another file or is renamed, and travels with the value.
   */
  role?: PlugRole;
}

/** Where a plug of an Eingang takes its data from, beside a cable: a file of the Ablage. */
export interface PlugSource {
  file: string;
}

function sourceOf(v: unknown): PlugSource | undefined {
  if (!isRecord(v) || typeof v.file !== 'string' || v.file.trim() === '') return undefined;
  return { file: v.file };
}

function isKind(v: unknown): v is PortKind {
  return typeof v === 'string' && (PORT_KINDS as readonly string[]).includes(v);
}

/** A kind as an older file wrote it, under today's name (`gaeb` → `lv`, `register` → `pdf`, KA3). */
function today(v: unknown): unknown {
  return v === 'gaeb' ? 'lv' : v === 'register' ? 'pdf' : v === 'rooms' || v === 'products' || v === 'costs' ? 'list' : v;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Does this configuration list its plugs (`plugs`, or `kinds` as files before `lvstudio/5` wrote it)? */
export function hasPlugList(config: Record<string, unknown>): boolean {
  return Array.isArray(config.plugs) || Array.isArray(config.kinds);
}

/**
 * The plugs of an Eingang or Ausgang configuration, in order. A `kinds` list (before `lvstudio/5`)
 * reads as one plug per kind. A second plug of a kind already taken reads as free: one plug per kind.
 * Only a name given by hand (`renamed`) is read: a name a plug once took from the port at the other
 * end („LV mit Preisen“) is dropped, so the plug shows its kind's name again.
 */
export function readPlugs(config: Record<string, unknown>): Plug[] {
  const seen = new Set<PortKind>();
  if (Array.isArray(config.plugs)) {
    return config.plugs.filter(isRecord).map((p): Plug => {
      const source = sourceOf(p.source);
      // A plug with a file keeps its kind beside another of the same kind; one plug per kind holds for cables.
      const named = today(p.kind);
      const kind = isKind(named) && (source || !seen.has(named)) ? named : undefined;
      if (kind && !source) seen.add(kind);
      const name = p.renamed === true && typeof p.name === 'string' && p.name.trim() ? p.name.trim() : undefined;
      const role = isPlugRole(p.role) ? p.role : undefined;
      return { ...(kind ? { kind } : {}), ...(name ? { name, renamed: true } : {}), ...(source && kind ? { source } : {}), ...(role ? { role } : {}) };
    });
  }
  if (Array.isArray(config.kinds)) {
    return config.kinds.map(today).filter(isKind).flatMap((k): Plug[] => {
      if (seen.has(k)) return [];
      seen.add(k);
      return [{ kind: k }];
    });
  }
  return [];
}

/** The kinds of the plugs that have one, in plug order, each once. */
export function plugKinds(plugs: readonly Plug[]): PortKind[] {
  return [...new Set(plugs.flatMap((p) => (p.kind ? [p.kind] : [])))];
}

/** The plug's name as shown: its own, else its file's, else its kind's; null for a free plug without a name. */
export function plugLabel(p: Plug): string | null {
  return p.name ?? p.source?.file ?? (p.kind ? PORT_NAME[p.kind] : null);
}

/** The plugs of an Eingang that hold a file, with their place in the plug list. */
export function filePlugs(config: Record<string, unknown>): { index: number; kind: PortKind; file: string }[] {
  return readPlugs(config).flatMap((p, index) => (p.kind && p.source ? [{ index, kind: p.kind, file: p.source.file }] : []));
}

/** The names the plugs give their kinds, where they differ from the kind's own name. */
export function plugLabels(plugs: readonly Plug[]): Partial<Record<PortKind, string>> | undefined {
  const out: Partial<Record<PortKind, string>> = {};
  for (const p of plugs) if (p.kind && !p.source && p.name && p.name !== PORT_NAME[p.kind]) out[p.kind] = p.name;
  return Object.keys(out).length > 0 ? out : undefined;
}
