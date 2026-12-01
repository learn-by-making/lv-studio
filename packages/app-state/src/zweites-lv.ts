/**
 * What the second window can show („verschiedene LVs nebeneinander“): the LVs of
 * this project — the open one a second time, and every other Spur that has an LV — read, never
 * written. Another Spur's LV is the copy it kept at its last write-back (a switch, a save), and the
 * label says which Spur it is.
 *
 * The proposal for the open Spur is the LV it is compared with most: the same Gewerk in the phase
 * next to it (Mengen beside Vergabe, Vergabe beside Bau), else the first other LV of the Gewerk.
 */
import { trackTitle } from '@lv-studio/stapel';
import { type Position, type Project, quantityOf, shortTextOf } from '@lv-studio/lv-model';
import type { ProjectStack } from '@lv-studio/stapel';
import { projectFrom } from './stack-store.js';

export interface LvSource {
  /** `dieses` for the open LV, else the Spur id. */
  id: string;
  title: string;
  positions: Position[];
  titleList: Project['titles'];
  /** Why it could not be read (a broken Spur content); then `positionen` is empty. */
  problem: string | null;
}

const NEIGHBOURS: Record<string, readonly string[]> = {
  mengen: ['vergabe', 'export', 'bau'],
  vergabe: ['mengen', 'bau', 'export'],
  export: ['mengen', 'vergabe'],
  bau: ['vergabe', 'mengen'],
};

export function lvSources(stack: ProjectStack | null, activeTrack: string | null, open: Project | null, thisTitle: string): LvSource[] {
  const out: LvSource[] = [{ id: 'dieses', title: thisTitle, positions: open?.positions ?? [], titleList: open?.titles ?? [], problem: null }];
  if (!stack) return out;
  for (const s of stack.tracks) {
    if (s.id === activeTrack || s.content === undefined) continue;
    try {
      const p = projectFrom(s.content);
      if (p.positions.length === 0) continue;
      out.push({ id: s.id, title: trackTitle(stack, s), positions: p.positions, titleList: p.titles, problem: null });
    } catch (e) {
      out.push({ id: s.id, title: trackTitle(stack, s), positions: [], titleList: [], problem: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** The proposal for the open Spur (see the header); `dieses` when there is no other LV. */
export function proposedSource(stack: ProjectStack | null, activeTrack: string | null, sources: readonly LvSource[]): string {
  const active = stack?.tracks.find((s) => s.id === activeTrack);
  const other = sources.filter((q) => q.id !== 'dieses' && !q.problem);
  if (!active || !stack || other.length === 0) return 'dieses';
  const equal = (id: string) => stack.tracks.find((s) => s.id === id);
  for (const phase of NEIGHBOURS[active.phase] ?? []) {
    const q = other.find((x) => {
      const s = equal(x.id);
      return s?.trade === active.trade && s?.phase === phase;
    });
    if (q) return q.id;
  }
  return other.find((x) => equal(x.id)?.trade === active.trade)?.id ?? other[0]?.id ?? 'dieses';
}

export type Deviation = 'gleich' | 'abweichend' | 'nur-hier' | 'nur-dort';

/** How a position of the second LV compares with the open LV, by OZ: quantity, unit, EP, short text. */
export function comparisonsWithOpen(p: Position, open: readonly Position[]): { art: Deviation; was: string[] } {
  const q = open.find((x) => x.oz === p.oz && !x.flags.isRemoved);
  if (!q) return { art: 'nur-dort', was: [] };
  const what: string[] = [];
  if (quantityOf(p) !== quantityOf(q)) what.push('Menge');
  if (p.unit !== q.unit) what.push('Einheit');
  if ((p.unitPrice ?? null) !== (q.unitPrice ?? null)) what.push('EP');
  if (shortTextOf(p) !== shortTextOf(q)) what.push('Kurztext');
  return { art: what.length === 0 ? 'gleich' : 'abweichend', was: what };
}
