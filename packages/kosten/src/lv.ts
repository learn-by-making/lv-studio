import type { ImportedLv } from '@lv-studio/gaeb';
import { type Position, quantityOf, shortTextOf, type Title } from '@lv-studio/lv-model';

/**
 * The LV as this package reads it: plain positions with a quantity and a
 * price that may each be missing. `null` is „nobody said", never 0.
 *
 * The project format has no cost group on a position; `kg`/`gewerk` here are
 * for LVs that carry one (a table, a future field). Otherwise the
 * assignment table (`zuordnung.ts`) supplies them.
 */
export interface CostLvPosition {
  key: string;
  oz: string;
  kurztext: string;
  einheit: string | null;
  menge: number | null;
  ep: number | null;
  /** Title key (`02`) and its name. */
  titel: string | null;
  titelName: string | null;
  kg?: string | null;
  gewerk?: string | null;
}

export interface Lv {
  /** Unique among the LVs passed together; usually the Gewerk's LV name. */
  name: string;
  /** The Gewerk the LV belongs to (the Spur's Gewerk), when known. */
  gewerk: string | null;
  positionen: CostLvPosition[];
}

/** The project's positions → `Lv`. Removed positions are left out (they are not in the tender). */
export function lvFromPositions(
  positions: readonly Position[],
  titles: readonly Title[],
  header: { name: string; gewerk?: string | null },
  withoutQuantity: ReadonlySet<string> = new Set(),
): Lv {
  const names = new Map(titles.map((t) => [t.key, t.name]));
  return {
    name: header.name,
    gewerk: header.gewerk ?? null,
    positionen: positions
      .filter((p) => !p.flags.isRemoved)
      .map((p) => ({
        key: p.key,
        oz: p.oz,
        kurztext: shortTextOf(p),
        einheit: p.unit.trim() === '' ? null : p.unit,
        // An imported position without a quantity carries 0 as the data
        // model's placeholder; `ohneMenge` (ImportedLv.missingQuantity) says so.
        menge: withoutQuantity.has(p.key) ? null : quantityOf(p),
        ep: p.unitPrice,
        titel: p.title || null,
        titelName: names.get(p.title) ?? null,
      })),
  };
}

/** A GAEB import → `Lv`, with missing quantities kept missing. */
export function lvFromImport(lv: ImportedLv, trade: string | null = null): Lv {
  return lvFromPositions(
    lv.positions,
    lv.titles,
    { name: lv.projectName, gewerk: trade },
    new Set(lv.missingQuantity),
  );
}
