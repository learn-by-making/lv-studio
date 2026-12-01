/**
 * What lives in an LV and belongs on the list of Offene Punkte: open
 * conflicts, new source values not yet acknowledged, check findings, and
 * positions without a price. `collectItems()` of `@lv-studio/stapel` collects
 * the notes itself and takes these as `extra`.
 *
 * Both apps built this (Reiter `extraPunkte`, Stapel `sammle`), each a little
 * differently; this is the one version. Every point has a stable `quelle`
 * key, so collecting twice adds nothing and an answer stays on its point.
 * Pure: it reads a project (and, for the open Spur, the check result).
 */
import type { CheckResult } from '@lv-studio/check';
import type { SourceValuesState } from '@lv-studio/core';
import { hasQuantityAndPrice, type Project, shortTextOf } from '@lv-studio/lv-model';
import type { ProjectStack, ItemInput } from '@lv-studio/stapel';
import type { WorkState } from './work-state.js';
import { projectFrom } from './stack-store.js';
import type { StoreState } from './store.js';

const FIELD: Record<string, string> = {
  quantity: 'Menge',
  shortText: 'Kurztext',
  longText: 'Langtext',
};

export interface LvItemsInput {
  project: Project;
  /** The Spur the LV belongs to. */
  track: string;
  /** Findings of the last check run — only the open Spur has one; stored Spuren have none. */
  checkResult?: CheckResult | null;
  /** Unacknowledged source values; default: what the project carries in its working state. */
  sourceValues?: SourceValuesState;
}

/** The points one LV contributes. */
export function lvItems(e: LvItemsInput): ItemInput[] {
  const out: ItemInput[] = [];
  const live = e.project.positions.filter((p) => !p.flags.isRemoved);
  for (const p of live) {
    for (const field of Object.keys(p.conflicts)) {
      out.push({
        kind: 'konflikt',
        topic: `${shortTextOf(p)}: ${FIELD[field] ?? field} von Hand gesetzt, die Quelle liefert einen neuen Wert. Entscheiden.`,
        track: e.track,
        oz: p.oz,
        by: 'programm',
        source: `konflikt:${e.track}:${p.key}:${field}`,
      });
    }
  }
  const sourceValues =
    e.sourceValues ?? (e.project.workState as WorkState | undefined)?.sourceValues ?? null;
  const open = sourceValues?.open.length ?? 0;
  if (open > 0) {
    out.push({
      kind: 'hinweis',
      topic: `${open} neue ${open === 1 ? 'Quellwert' : 'Quellwerte'}${
        sourceValues?.file ? ` aus ${sourceValues.file}` : ''
      } noch nicht bestätigt.`,
      track: e.track,
      by: 'programm',
      source: `quellwerte:${e.track}`,
    });
  }
  const liveKeys = new Set(live.map((p) => p.key));
  for (const f of e.checkResult?.findings ?? []) {
    if (!liveKeys.has(f.at.positionKey)) continue;
    out.push({
      kind: 'hinweis',
      // A check says „auffällig", never „falsch".
      topic: `${f.text} (auffällig, nicht falsch)`,
      track: e.track,
      ...(f.at.oz ? { oz: f.at.oz } : {}),
      by: 'programm',
      source: `befund:${e.track}:${f.id}`,
    });
  }
  const withoutPrice = live.filter((p) => p.unitPrice == null && hasQuantityAndPrice(p)).length;
  if (withoutPrice > 0) {
    out.push({
      kind: 'hinweis',
      topic: `${withoutPrice} ${withoutPrice === 1 ? 'Position' : 'Positionen'} ohne Einheitspreis, nicht in der Summe.`,
      track: e.track,
      by: 'programm',
      source: `preise:${e.track}`,
    });
  }
  return out;
}

/**
 * The points of every Spur that holds an LV: the open one from the engine
 * (with its check findings and source values), the others from their stored
 * content. A Spur whose content cannot be read contributes nothing here; the
 * Spur switch reports that itself.
 */
export function lvItemsInTheStack(
  stack: ProjectStack,
  engine: Pick<StoreState, 'project' | 'checkResult' | 'sourceValues'>,
  activeTrack: string | null,
): ItemInput[] {
  const out: ItemInput[] = [];
  for (const track of stack.tracks) {
    if (track.id === activeTrack) {
      if (engine.project) {
        out.push(
          ...lvItems({
            project: engine.project,
            track: track.id,
            checkResult: engine.checkResult,
            sourceValues: engine.sourceValues,
          }),
        );
      }
      continue;
    }
    if (track.content === undefined) continue;
    let project: Project;
    try {
      project = projectFrom(track.content);
    } catch {
      continue;
    }
    if (project.positions.length === 0) continue;
    out.push(...lvItems({ project, track: track.id }));
  }
  return out;
}
