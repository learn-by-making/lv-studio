import { assignQuantities, type GenerationResult, type QuantityAssignment } from '@lv-studio/core';
import type { Position, Title } from '@lv-studio/lv-model';
import type { ProposalResult } from '@lv-studio/module-api';
import { valuesOf } from '@lv-studio/workflow';
import type { AssignedLv, AssignedQuantitiesFindings } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

export const assignQuantitiesBehaviour = defineBehaviour('assign-quantities', {
  kind: 'quantities',
  // Kern als Baukasten: the Positionsliste and the calculated positions.
  wireFrom: ['lv', 'flaechengewerke', 'list2lv', 'mengenfaecher'],
  /**
   * Mengen zuordnen (MZU): the Positionsliste on `lv`, the calculated positions on
   * `positions`; matched by the block's assignments (`config.assignments`, list key → calculated
   * key) or the same key, never by text. The list goes on with its quantities, tagged so it never
   * becomes the project's LV by itself; what found no partner goes out as findings.
   */
  runner: () => ({ instance, inputs }) => {
    const lists = valuesOf<GenerationResult>(inputs, 'lv');
    if (lists.length === 0) throw new Error('Keine Positionsliste angekommen (Eingang LV).');
    const results = valuesOf<ProposalResult>(inputs, 'positions');
    if (results.length === 0) throw new Error('Keine gerechneten Positionen angekommen (Eingang Positionen).');
    const titles = new Map<string, Title>();
    const positions: Position[] = [];
    const seen = new Set<string>();
    const twice: string[] = [];
    for (const l of lists) {
      for (const t of l.titles) if (!titles.has(t.key)) titles.set(t.key, t);
      for (const p of l.positions) {
        if (seen.has(p.key)) twice.push(p.key);
        else {
          seen.add(p.key);
          positions.push(p);
        }
      }
    }
    // One calculated key, or several whose sum the position takes; `open`: list key → why no
    // quantity is calculated.
    const raw = instance.config.assignments;
    const assignments: Record<string, QuantityAssignment> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof v === 'string') assignments[k] = v;
        else if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string')) assignments[k] = v as string[];
      }
    }
    const rawOpen = instance.config.open;
    const open: Record<string, string> = {};
    if (rawOpen && typeof rawOpen === 'object' && !Array.isArray(rawOpen)) {
      for (const [k, v] of Object.entries(rawOpen as Record<string, unknown>)) if (typeof v === 'string' && v.trim() !== '') open[k] = v.trim();
    }
    const r = assignQuantities({ titles: [...titles.values()], positions }, results.flatMap((x) => [...x.proposals]), assignments, open);
    const payload: AssignedQuantitiesFindings = {
      kind: 'mengen-zuordnen',
      block: instance.id,
      findings: r.findings,
      assigned: r.assigned,
      total: positions.length,
      bericht: [
        `${r.assigned} von ${positions.length} Position(en) mit Menge.`,
        ...(twice.length > 0 ? [`${twice.length} Position(en) kamen doppelt an, die erste gilt: ${twice.join(', ')}.`] : []),
      ],
    };
    const lv: AssignedLv = { kind: 'mengen-zugeordnet', titles: r.titles, positions: r.positions };
    return { lv: [lv], findings: [payload] };
  },
});
