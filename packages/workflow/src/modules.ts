import { type BlockId, blockById } from './catalogue.js';
import { sharedKinds } from './ports.js';
import {
  type BlockInstance,
  blockNamesToEnglish,
  type Connection,
  connect,
  connectionProblem,
  instanceLabel,
  nextInstanceId,
  removeBlock,
  renameKey,
  type Workflow,
} from './workflow.js';

/**
 * Modules and the blocks they bring.
 *
 * A module of the plan („Flächengewerke", „Mengencheck") is what a planner
 * switches on or off per project; a block is what the chain runs. Both apps
 * kept their own table of which module brings which blocks, and switching a
 * module off was done in a component. This is the one table, and
 * `switchModules()` is the one way a switch changes a workflow: every
 * connection it makes goes through `connectionProblem()`, and every one it
 * cannot make is reported with that reason — nothing is wired silently.
 */

export interface ModuleEntry {
  id: string;
  name: string;
  /** Catalogue block ids the module brings. */
  blocks: BlockId[];
}

/** Modules with blocks, keyed by the module id the apps use. */
export const MODULE_BLOCKS: Readonly<Record<string, ModuleEntry>> = {
  quellen: { id: 'quellen', name: 'Quellen lesen', blocks: [] },
  raeume: { id: 'raeume', name: 'Räume', blocks: ['modell-liste'] },
  projektdaten: {
    id: 'projektdaten',
    name: 'Projektbeschreibung',
    blocks: ['projektbeschreibung'],
  },
  flaechen: {
    id: 'flaechen',
    name: 'Flächengewerke',
    // KA2.7: the own rule set is in the Eigene Einstellungen, no block of the module.
    blocks: ['flaechengewerke'],
  },
  listen: { id: 'listen', name: 'Listen → Positionen', blocks: ['list2lv'] },
  mengenfaecher: { id: 'mengenfaecher', name: 'Mengenfächer', blocks: ['mengenfaecher'] },
  leistungsfaecher: {
    id: 'leistungsfaecher',
    name: 'Leistungsfächer',
    blocks: ['leistungsfaecher'],
  },
  mengencheck: { id: 'mengencheck', name: 'Mengencheck', blocks: ['mengencheck'] },
  texteditor: { id: 'texteditor', name: 'Texteditor', blocks: ['vorbemerkungen'] },
  // KA2.7: the catalogue is in the Eigene Einstellungen, no block of the module.
  bauteilvorgaben: { id: 'bauteilvorgaben', name: 'Bauteilvorgaben', blocks: [] },
  neutralisieren: { id: 'neutralisieren', name: 'Neutralisieren', blocks: ['produktcheck'] },
  gliederung: { id: 'gliederung', name: 'LV-Strukturierung / Gliederung', blocks: ['lv-morph'] },
  'lv-pruefen': { id: 'lv-pruefen', name: 'LV prüfen', blocks: ['lv-qualitaet'] },
  aufmassvorlage: { id: 'aufmassvorlage', name: 'Messliste', blocks: ['aufmassvorlage'] },
  'bim-pruefung': {
    id: 'bim-pruefung',
    name: 'BIM-Prüfung',
    blocks: ['bim-pruefung', 'modellvergleich'],
  },
  wandler: {
    id: 'wandler',
    name: 'Wandler',
    // KA2.4: „GAEB schreiben“ went into „LV ausgeben“; a table to GAEB is the Wandler's.
    // KA2.8: the Wandler is a Werkzeug in the right rail, no block of the module.
    // KA3: „LV lesen“ went (IN reads a GAEB file as an LV).
    blocks: [],
  },
  termine: { id: 'termine', name: 'Terminplan', blocks: ['vergabeterminplan'] },
};

/** The module a block belongs to, or undefined. */
export function moduleOfBlock(definition: string): ModuleEntry | undefined {
  return Object.values(MODULE_BLOCKS).find((m) => m.blocks.some((b) => b === definition));
}

/** What was taken out when a module was switched off, so switching it on restores it. */
export interface ModuleMemory {
  blocks: BlockInstance[];
  /** Connections that touched the removed blocks. */
  connections: Connection[];
  /** Bridges made while the module was off; removed again when it comes back. */
  bridges?: Connection[];
  /**
   * The Workflow nodes, outermost first, the blocks were taken out of (`lvprojekt/4`: the old LV
   * kinds became nodes of one graph). Missing: the top level.
   */
  path?: string[];
}

/**
 * A module's memory as a file wrote it, under today's names: `bruecken` (before lvprojekt/3) is
 * `bridges`, and its blocks are read as `blockNamesToEnglish()` reads them. Idempotent.
 */
export function moduleMemoryNamesToEnglish<M>(memory: M): M {
  if (typeof memory !== 'object' || memory === null || Array.isArray(memory)) return memory;
  let out = renameKey(memory as Record<string, unknown>, 'bruecken', 'bridges');
  if (Array.isArray(out.blocks)) {
    out = {
      ...out,
      blocks: out.blocks.map((b: unknown) =>
        typeof b === 'object' && b !== null && typeof (b as BlockInstance).definition === 'string'
          ? blockNamesToEnglish(b as BlockInstance)
          : b,
      ),
    };
  }
  return out as M;
}

export interface ModuleSwitchResult {
  workflow: Workflow;
  /** One German sentence per thing done or refused. */
  report: string[];
  /** Set when switching off removed something: keep it for switching on. */
  remembered?: ModuleMemory;
}

function name(workflow: Workflow, id: string): string {
  const b = workflow.blocks.find((x) => x.id === id);
  return b ? `„${instanceLabel(b)}“` : `„${id}“`;
}

function wireUp(
  workflow: Workflow,
  from: string,
  to: string,
  report: string[],
  done?: Connection[],
  port?: Connection['fromPort'],
): Workflow {
  const problem = connectionProblem(workflow, from, to, port);
  if (problem !== null) {
    if (problem !== 'Diese Verbindung besteht bereits.') {
      report.push(`${name(workflow, from)} → ${name(workflow, to)} nicht verbunden: ${problem}`);
    }
    return workflow;
  }
  report.push(`${name(workflow, from)} → ${name(workflow, to)} verbunden.`);
  const next = connect(workflow, from, to, port);
  done?.push(...next.connections.slice(workflow.connections.length));
  return next;
}

/**
 * Switch a module on or off in one workflow. Pure, never throws.
 *
 * Off: the module's block instances leave the chain, and each removed block's
 * upstream is bridged to its downstream where `connectionProblem()` allows it
 * (a refused bridge is reported with the reason). On: remembered blocks and
 * connections come back through the same check and the bridges go; without a
 * memory the blocks are added and wired from every block whose output meets
 * their input, and into every block that takes their output.
 */
export function switchModules(
  workflow: Workflow,
  moduleEntry: string,
  switchedOn: boolean,
  stored?: ModuleMemory,
): ModuleSwitchResult {
  const remembered = stored ? moduleMemoryNamesToEnglish(stored) : undefined;
  const item = MODULE_BLOCKS[moduleEntry];
  if (!item) {
    return { workflow, report: [`Modul „${moduleEntry}“ bringt keine Bausteine mit.`] };
  }
  const report: string[] = [];
  const ownBlocks = new Set<string>(item.blocks);

  if (!switchedOn) {
    const removed = workflow.blocks.filter((b) => ownBlocks.has(b.definition));
    if (removed.length === 0) {
      return { workflow, report: [`${item.name}: kein Baustein im Workflow.`] };
    }
    const removedIds = new Set(removed.map((b) => b.id));
    const touched = workflow.connections.filter((c) => removedIds.has(c.from) || removedIds.has(c.to));
    // Upstream and downstream outside the module, following through module blocks.
    const outsideFrom = (id: string, seen = new Set<string>()): string[] => {
      if (seen.has(id)) return [];
      seen.add(id);
      return workflow.connections
        .filter((c) => c.to === id)
        .flatMap((c) => (removedIds.has(c.from) ? outsideFrom(c.from, seen) : [c.from]));
    };
    const outsideTo = (id: string, seen = new Set<string>()): string[] => {
      if (seen.has(id)) return [];
      seen.add(id);
      return workflow.connections
        .filter((c) => c.from === id)
        .flatMap((c) => (removedIds.has(c.to) ? outsideTo(c.to, seen) : [c.to]));
    };
    const pairs: { from: string; to: string }[] = [];
    for (const b of removed) {
      for (const from of outsideFrom(b.id)) {
        for (const to of outsideTo(b.id)) {
          if (!pairs.some((p) => p.from === from && p.to === to)) pairs.push({ from, to });
        }
      }
    }
    let out = workflow;
    for (const b of removed) {
      report.push(`${name(workflow, b.id)} aus dem Workflow genommen (${item.name} aus).`);
    }
    for (const b of removed) out = removeBlock(out, b.id);
    const bridges: Connection[] = [];
    for (const p of pairs) {
      // Report the bridge with the names from before removal; `name` reads `out`.
      out = wireUp(out, p.from, p.to, report, bridges);
    }
    return {
      workflow: out,
      report: report,
      remembered: { blocks: removed, connections: touched, bridges },
    };
  }

  // On.
  if (workflow.blocks.some((b) => ownBlocks.has(b.definition))) {
    return { workflow, report: [`${item.name}: schon im Workflow.`] };
  }
  let out = workflow;
  if (remembered && remembered.blocks.length > 0) {
    for (const bridge of remembered.bridges ?? []) {
      const same = (c: Connection) =>
        c.from === bridge.from && c.to === bridge.to && c.fromPort === bridge.fromPort;
      if (out.connections.some(same)) {
        out = { ...out, connections: out.connections.filter((c) => !same(c)) };
        report.push(`Überbrückung ${name(out, bridge.from)} → ${name(out, bridge.to)} gelöst.`);
      }
    }
    for (const b of remembered.blocks) {
      const id = out.blocks.some((x) => x.id === b.id) ? nextInstanceId(out, b.definition) : b.id;
      out = { ...out, blocks: [...out.blocks, { ...b, id }] };
      report.push(`${name(out, id)} wieder im Workflow (${item.name} an).`);
    }
    for (const c of remembered.connections) {
      if (!out.blocks.some((b) => b.id === c.from) || !out.blocks.some((b) => b.id === c.to)) {
        report.push(`Verbindung ${c.from} → ${c.to} nicht wiederhergestellt: Baustein fehlt.`);
        continue;
      }
      out = wireUp(out, c.from, c.to, report, undefined, c.fromPort);
    }
    return { workflow: out, report: report };
  }

  const fresh: string[] = [];
  for (const def of item.blocks) {
    if (!blockById(def)) {
      report.push(`Baustein „${def}“ ist im Baukasten nicht bekannt.`);
      continue;
    }
    const id = nextInstanceId(out, def);
    out = { ...out, blocks: [...out.blocks, { id, definition: def, config: {} }] };
    fresh.push(id);
    report.push(`${name(out, id)} in den Workflow gesetzt (${item.name} an).`);
  }
  const previous = workflow.blocks.map((b) => b.id);
  for (const id of fresh) {
    const def = blockById(out.blocks.find((b) => b.id === id)?.definition ?? '');
    if (!def) continue;
    for (const other of previous) {
      const otherDefinition = blockById(out.blocks.find((b) => b.id === other)?.definition ?? '');
      if (!otherDefinition) continue;
      if (sharedKinds(otherDefinition, def).length > 0) out = wireUp(out, other, id, report);
      if (sharedKinds(def, otherDefinition).length > 0) out = wireUp(out, id, other, report);
    }
  }
  if (fresh.length > 0 && !out.connections.some((c) => fresh.includes(c.from) || fresh.includes(c.to))) {
    report.push(`${item.name}: nichts im Workflow passt an die neuen Bausteine.`);
  }
  return { workflow: out, report: report };
}
