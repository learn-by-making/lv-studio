import type { Position, Title } from '@lv-studio/lv-model';
import type { CostGroupSource, CostGroupResult } from './cost-groups.js';
import { readCostGroups } from './cost-calculation.js';
import { lvFromPositions } from './lv.js';
import { type AssignmentLevel, type AssignmentEntry, assign } from './assignment.js';

/**
 * The Kostengruppe a position **has** (0054, handoff point 5): what the planner decided, never a
 * proposal. The planner's table of 0028 (`kostenZuordnung`, ebene position / titel / lv) is where
 * a KG is stored; this resolves it per position and writes entries into it.
 *
 * A proposal (Kostenberechnung, IFC class, keyword) becomes a position's KG only when the planner
 * takes it over (`kgVorschlaegeUebernehmen`): the entry is then the planner's, with the proposal's
 * source in `grund`. Until then the position has no KG — „vorgeschlagen" and „entschieden" stay
 * apart, here and in every export that asks.
 */

export interface PositionCostGroups {
  kg: string;
  /** Where the planner set it: on the position, its title or the whole LV. */
  ebene: AssignmentLevel;
}

/** Each position's decided KG, `null` where nobody decided one. Removed positions are left out. */
export function costGroupPerPosition(
  positions: readonly Position[],
  titles: readonly Title[],
  lvName: string,
  table: readonly AssignmentEntry[],
): Record<string, PositionCostGroups | null> {
  const lv = lvFromPositions(positions, titles, { name: lvName });
  const plannerOnly = table.filter((e) => e.herkunft === 'planer');
  const out: Record<string, PositionCostGroups | null> = {};
  for (const z of assign([lv], plannerOnly).positionen) {
    const level = z.kgAus?.ebene;
    out[z.position.key] = z.kg && level && level !== 'feld' ? { kg: z.kg, ebene: level } : null;
  }
  return out;
}

/** Set (or with `kg: null` remove) the planner's KG on one position. */
export function setCostGroup(
  table: readonly AssignmentEntry[],
  lvName: string,
  positionKey: string,
  kg: string | null,
  reason?: string,
): { ok: true; tabelle: AssignmentEntry[] } | { ok: false; grund: string } {
  const without = table.filter(
    (e) => !(e.ebene === 'position' && e.lv === lvName && e.schluessel === positionKey),
  );
  if (kg === null) return { ok: true, tabelle: without };
  const readResult = readCostGroups(kg);
  if (!readResult.kg || readResult.unklar || readResult.rest)
    return { ok: false, grund: `„${kg}“ ist keine Kostengruppe (dreistellig, z. B. 337).` };
  const soFar = table.find(
    (e) => e.ebene === 'position' && e.lv === lvName && e.schluessel === positionKey,
  );
  return {
    ok: true,
    tabelle: [
      ...without,
      {
        ebene: 'position',
        lv: lvName,
        schluessel: positionKey,
        kg: readResult.kg,
        gewerk: soFar?.gewerk ?? null,
        herkunft: 'planer',
        ...(reason ? { grund: reason } : {}),
      },
    ],
  };
}

const SOURCE_WORD: Record<CostGroupSource, string> = {
  kostenberechnung: 'Kostenberechnung',
  'bim-klasse': 'IFC-Klasse',
  stichwort: 'Stichwort',
};

/**
 * The proposals of a Kostengruppen result as the planner's entries per position — for the
 * positions named (default: every one with a proposal and no decided KG yet). A position the
 * planner already gave a KG keeps it: taking over proposals never overwrites a decision.
 */
export function costGroupProposalsAsEntries(
  result: CostGroupResult,
  table: readonly AssignmentEntry[],
  lvName: string,
  only?: readonly string[],
): { tabelle: AssignmentEntry[]; uebernommen: string[]; behalten: string[] } {
  const decided = new Set(
    table
      .filter((e) => e.herkunft === 'planer' && e.ebene === 'position' && e.lv === lvName)
      .map((e) => e.schluessel),
  );
  const out = [...table];
  const adopted: string[] = [];
  const keep: string[] = [];
  for (const z of result.zuordnung.positionen) {
    if (z.lv !== lvName || z.kgAus?.herkunft !== 'vorschlag' || !z.kg) continue;
    const key = z.position.key;
    if (only && !only.includes(key)) continue;
    if (decided.has(key)) {
      keep.push(key);
      continue;
    }
    const v = result.vorschlaege.eintraege.find(
      (x) =>
        x.lv === z.lv &&
        x.ebene === z.kgAus?.ebene &&
        x.kg === z.kg &&
        (x.ebene === 'position'
          ? x.schluessel === key
          : x.ebene === 'titel'
            ? x.schluessel === z.position.titel
            : true),
    );
    const sources = (v?.quellen ?? []).map((q) => SOURCE_WORD[q]).join(', ');
    out.push({
      ebene: 'position',
      lv: lvName,
      schluessel: key,
      kg: z.kg,
      gewerk: null,
      herkunft: 'planer',
      grund: `Vorschlag übernommen${sources ? ` (${sources})` : ''}`,
    });
    adopted.push(key);
  }
  return { tabelle: out, uebernommen: adopted, behalten: keep };
}
