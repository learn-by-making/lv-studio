import { allBlocks, blockById, changeWorkflowAtPath, MODULE_BLOCKS, switchModules, type Workflow, workflowAtPath } from '@lv-studio/workflow';
import { workflowNodesOf } from './lv-track.js';
import { OLD_LV_KINDS } from './phases.js';
import { replaceTrack, withLog, trackTitle } from './stack.js';
import type { Result, PhaseKey, ProjectStack, Track, When } from './types.js';

/**
 * The levels of a track's graph a module's blocks sit on (`lvprojekt/4`: in the LV track they sit
 * inside its Workflow nodes), top first; empty when none.
 */
function levelsWith(workflow: Workflow, own: ReadonlySet<string>): string[][] {
  const paths = new Map<string, string[]>();
  for (const f of allBlocks(workflow)) if (own.has(f.block.definition)) paths.set(f.path.join('/'), f.path);
  return [...paths.values()];
}

/** Where a module's blocks go back in when nothing is remembered: in the LV track the node of the block's old kind. */
function levelFor(track: Track, phase: PhaseKey): string[] {
  const kind = OLD_LV_KINDS[phase];
  if (track.phase !== 'lv-erstellung' || !kind) return [];
  const node = workflowNodesOf(track).find((n) => n.kind === kind);
  return node ? [node.id] : [];
}

/** Is the module on in this project? A module nobody switched is on. */
export function moduleOn(stack: ProjectStack, module: string): boolean {
  return stack.modules?.[module] !== false;
}

export interface ModuleSwitching {
  stack: ProjectStack;
  /** Per Spur title, what the switch did — German sentences from `moduleSchalten()`. */
  report: { track: string; rows: string[] }[];
}

/**
 * Switch a module on or off for the whole project (decision 0025).
 *
 * Off: every Spur whose workflow holds one of the module's blocks loses them
 * through `moduleSchalten()`, and what was taken out is remembered per Spur —
 * on every level that holds them, each with its path (`ModuleMemory.path`).
 * On: every Spur with a memory gets it back; when no Spur has one (the module
 * was never in a chain), the blocks go into the Spuren of the phase the
 * catalogue gives the block (Mengen & Preise when it gives none) — or into
 * `nurSpuren` when the caller names them. Every connection is checked by
 * `connectionProblem()`; the report says what was wired and what was refused.
 */
export function setModule(
  stack: ProjectStack,
  module: string,
  on: boolean,
  when: When,
  onlyTracks?: string[],
): Result & { report?: ModuleSwitching['report'] } {
  const entry = MODULE_BLOCKS[module];
  if (!entry) return { ok: false, reason: `Modul „${module}“ bringt keine Bausteine mit.` };
  if (moduleOn(stack, module) === on && !onlyTracks) {
    return { ok: true, stack: stack, report: [] };
  }

  const memory = { ...(stack.moduleMemory ?? {}) };
  const ownOnes = new Set(entry.blocks);
  const targetPhase: PhaseKey = (blockById(entry.blocks[0] ?? '')?.phase ?? 'mengen') as PhaseKey;
  // A block of an old LV kind goes into the LV-Erstellung, which took that kind's place.
  const targetKind: PhaseKey = OLD_LV_KINDS[targetPhase] ? 'lv-erstellung' : targetPhase;
  const withRemembered = stack.tracks.filter((s) => memory[s.id]?.[module]);
  const targets = onlyTracks
    ? stack.tracks.filter((s) => onlyTracks.includes(s.id))
    : on
      ? withRemembered.length > 0
        ? withRemembered
        : stack.tracks.filter((s) => s.phase === targetKind)
      : stack.tracks.filter((s) => levelsWith(s.workflow, ownOnes).length > 0);

  let out = stack;
  const report: ModuleSwitching['report'] = [];
  for (const track of targets) {
    const perTrack = { ...(memory[track.id] ?? {}) };
    // One memory per level: the first under the module's id, further ones under `<module>@<path>`.
    const keys = Object.keys(perTrack).filter((k) => k === module || k.startsWith(`${module}@`));
    const jobs: { key: string; path: string[] }[] = on
      ? keys.length > 0
        ? keys.map((key) => ({ key, path: perTrack[key]?.path ?? [] }))
        : [{ key: module, path: levelFor(track, targetPhase) }]
      : levelsWith(track.workflow, ownOnes).map((path, i) => ({ key: i === 0 ? module : `${module}@${path.join('/')}`, path }));
    const rows: string[] = [];
    let workflow = track.workflow;
    for (const { key, path } of jobs) {
      const level = workflowAtPath(workflow, path);
      const r = switchModules(level, module, on, perTrack[key]);
      if (r.workflow !== level) workflow = path.length === 0 ? r.workflow : changeWorkflowAtPath(workflow, path, () => r.workflow);
      if (!on && r.remembered) perTrack[key] = path.length > 0 ? { ...r.remembered, path } : r.remembered;
      if (on) delete perTrack[key];
      rows.push(...r.report);
    }
    if (workflow !== track.workflow) {
      out = replaceTrack(out, track.id, (s) => ({ ...s, workflow, changed: when.now }));
    }
    if (Object.keys(perTrack).length > 0) memory[track.id] = perTrack;
    else delete memory[track.id];
    report.push({ track: trackTitle(stack, track), rows });
  }

  out = {
    ...out,
    modules: { ...(out.modules ?? {}), [module]: on },
    moduleMemory: memory,
  };
  const where = report.length === 0 ? 'in keinem Workflow' : `in ${report.length} Workflow(s)`;
  out = withLog(out, when, `Modul ${entry.name} ${on ? 'an' : 'aus'} (${where})`);
  return { ok: true, stack: out, report: report };
}
