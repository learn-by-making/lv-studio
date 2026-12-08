/**
 * What the project pages show, derived from the engine state: which blocks the workflow
 * has, its sources and whether they are loaded, the live positions and findings, the counts —
 * and the rule rows of the surface trades. Both layouts read these from here (their
 * `lib/derive.ts` and `lib/rules.ts` pass them on). Nothing here writes anything.
 */
import type { useStore } from '@lv-studio/app-state';
import type { Finding } from '@lv-studio/check';
import type { RuleKey, RuleSet } from '@lv-studio/flaechen';
import { countConflicts, netTotalOrMissing, type Position } from '@lv-studio/lv-model';
import type { ConfirmableValue } from '@lv-studio/module-api';
import { allBlocks, blockById, INPUT_NODE_ID, OUTPUT_NODE_ID, hasBlock, isSource, type Workflow } from '@lv-studio/workflow';
import { TEXTS_PROJECT_PAGES } from './texts-project-pages.js';

export type EngineState = ReturnType<typeof useStore.getState>;

/** The tables a source list is read from (CSV and Excel). */
export const ACCEPT_TABLE = '.csv,.txt,.xlsx,.xlsm';

/** On any level: a block inside a Workflow node still has its page. */
export function has(workflow: Workflow, definition: string): boolean {
  return hasBlock(workflow, definition);
}

export interface SourceInfo {
  id: string;
  definition: string;
  name: string;
  description: string;
  loaded: boolean;
  file: string | null;
  summary: string;
}

/**
 * The sources of the workflow, built-in and module sources, in chain order — on every
 * level: in the LV track they sit inside „Planung auswerten“, the page of its stations.
 */
/** The source of the project a „Liste“ of a Listenart stands for while it holds no file. */
const PROJECT_LIST: Readonly<Record<string, string>> = { raeume: 'raumliste', tueren: 'tuerliste', bauteile: 'einbauten' };

export function sources(s: EngineState): SourceInfo[] {
  const t = TEXTS_PROJECT_PAGES.sources;
  return allBlocks(s.workflow)
    .map((f) => f.block)
    .filter((b) => b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID)
    .filter((b) => isSource(blockById(b.definition) ?? { id: b.definition }))
    .map((b) => {
      const def = blockById(b.definition);
      // A „Liste“ without a file of its own reads the list of its kind loaded into the project
      // (KA2, until KA3): it is shown as that source, with the page Quellen's columns.
      // „Modell → Liste“ (KA2.3) reads the model loaded into the project: shown as the IFC source.
      const kind =
        b.definition === 'modell-liste'
          ? 'bim'
          : b.definition === 'liste' && (s.blockFiles[b.id] ?? []).length === 0
            ? PROJECT_LIST[String(b.config.listType)]
            : undefined;
      const base = {
        id: b.id,
        definition: kind ?? b.definition,
        name: def?.name ?? b.definition,
        description: def?.description ?? '',
      };
      switch (kind ?? b.definition) {
        case 'raumliste':
          return { ...base, loaded: s.rooms.length > 0, file: s.project?.sourceFile ?? null, summary: t.rooms(s.rooms.length) };
        case 'tuerliste': {
          const doors = s.openings.filter((o) => o.source !== 'ifc');
          return { ...base, loaded: doors.length > 0, file: s.doorFile, summary: t.doors(doors.length) };
        }
        case 'einbauten':
          return { ...base, loaded: s.fixtures.length > 0, file: s.fixtureFile, summary: t.fixtures(s.fixtures.length) };
        case 'bim':
          return {
            ...base,
            loaded: s.bim.data !== null,
            file: s.bim.fileName,
            summary: s.bim.data ? t.ifcSpaces(s.bim.data.spaces.length, s.bim.data.source.schema) : '',
          };
        default: {
          // A module source: loaded when it holds a file or ran in the last chain run.
          const files = s.blockFiles[b.id] ?? [];
          const ran = s.runReport?.ran.includes(b.id) === true;
          return { ...base, loaded: files.length > 0 || ran, file: files.map((f) => f.name).join(', ') || null, summary: '' };
        }
      }
    });
}

export function livePositions(s: EngineState): Position[] {
  return (s.project?.positions ?? []).filter((p) => !p.flags.isRemoved);
}

export function liveFindings(s: EngineState): Finding[] {
  const live = new Set(livePositions(s).map((p) => p.key));
  return (s.checkResult?.findings ?? []).filter((f) => live.has(f.at.positionKey));
}

export function unconfirmedPresets(s: EngineState): number {
  const rules = Object.values(s.settings.rules).filter((r) => r.value != null && !r.confirmed);
  const checks = has(s.workflow, 'mengencheck') ? Object.values(s.checkRules).filter((r) => r.value != null && !r.confirmed).length : 0;
  return rules.length + checks;
}

export interface Counts {
  positions: number;
  conflicts: number;
  findings: number;
  presets: number;
  srcLoaded: number;
  srcTotal: number;
  /** `null` when no position has a price yet: shown as such, never as 0,00 €. */
  sum: number | null;
  unpriced: number;
}

export function counts(s: EngineState): Counts {
  const live = livePositions(s);
  const src = sources(s);
  return {
    positions: live.length,
    conflicts: countConflicts(live),
    findings: liveFindings(s).length,
    presets: unconfirmedPresets(s),
    srcLoaded: src.filter((x) => x.loaded).length,
    srcTotal: src.length,
    sum: netTotalOrMissing(live),
    unpriced: live.filter((p) => p.unitPrice == null).length,
  };
}

/* ---------- the rule values of the surface trades ---------- */

/** The trade is named after the standard the value orients on (its own `reference` field). */
const TRADE_BY_REFERENCE: Record<string, string> = {
  'DIN 18350': 'Putz',
  'DIN 18352': 'Fliesen',
  'DIN 18353': 'Estrich',
  'DIN 18363': 'Maler',
  'DIN 18365': 'Bodenbelag',
};

export interface RuleRow {
  key: RuleKey;
  rule: ConfirmableValue;
  trade: string;
}

/** The rule values in display order, each with its trade. */
export function RULE_DEFS(rules: RuleSet): RuleRow[] {
  return (Object.entries(rules) as [RuleKey, ConfirmableValue][]).map(([key, rule]) => ({
    key,
    rule,
    trade: TRADE_BY_REFERENCE[rule.reference ?? ''] ?? rule.reference ?? '—',
  }));
}

/** Three states, never interchangeable. */
export type RuleState = 'bestaetigt' | 'zu-bestaetigen' | 'leer';

export function ruleState(rule: ConfirmableValue): RuleState {
  if (rule.value == null) return 'leer';
  return rule.confirmed ? 'bestaetigt' : 'zu-bestaetigen';
}
