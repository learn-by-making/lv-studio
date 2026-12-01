/**
 * LV-Terminplan: the deadlines the LV Spuren work against, derived from the
 * Vergabeterminplan (latest dates). Keyed by Gewerk id (packages/stapel).
 */
import type { IsoDate } from './calendar.js';
import type { Calculation } from './calculation.js';

export interface LvDate {
  gewerk: string;
  gewerkName: string;
  /** All Lose of this Gewerk; the earliest deadlines win. */
  lose: string[];
  lvBearbeitungVon: IsoDate | null;
  lvBearbeitungBis: IsoDate | null;
  /** Hand-over of the LV to the client for review (= end of LV-Bearbeitung). */
  lvAnAg: IsoDate | null;
  /** Dispatch / publication. */
  versand: IsoDate | null;
  /** Earliest possible end of the LV work from today (for the Spur's own view). */
  fruehestBis: IsoDate | null;
  pufferAT: number | null;
  /** `false` when the Los could not be computed; the dates are then `null`. */
  berechnet: boolean;
}

function earlier(a: IsoDate | null, b: IsoDate | null): IsoDate | null {
  if (a === null) return b;
  if (b === null) return a;
  return a < b ? a : b;
}

export function lvDates(b: Calculation): Record<string, LvDate> {
  const out: Record<string, LvDate> = {};
  for (const l of b.lose) {
    const lv = l.schritte.find((s) => s.art === 'lv-bearbeitung');
    const dispatch = l.schritte.find((s) => s.art === 'versand');
    const isNew: LvDate = {
      gewerk: l.gewerk,
      gewerkName: l.gewerkName,
      lose: [l.losId],
      lvBearbeitungVon: lv?.spaetestBeginn ?? null,
      lvBearbeitungBis: lv?.spaetestEnde ?? null,
      lvAnAg: lv?.spaetestEnde ?? null,
      versand: dispatch?.spaetestEnde ?? null,
      fruehestBis: lv?.fruehestEnde ?? null,
      pufferAT: l.pufferAT,
      berechnet: l.berechnet,
    };
    const old = out[l.gewerk];
    if (!old) {
      out[l.gewerk] = isNew;
      continue;
    }
    out[l.gewerk] = {
      ...old,
      lose: [...old.lose, l.losId],
      lvBearbeitungVon: earlier(old.lvBearbeitungVon, isNew.lvBearbeitungVon),
      lvBearbeitungBis: earlier(old.lvBearbeitungBis, isNew.lvBearbeitungBis),
      lvAnAg: earlier(old.lvAnAg, isNew.lvAnAg),
      versand: earlier(old.versand, isNew.versand),
      fruehestBis: earlier(old.fruehestBis, isNew.fruehestBis),
      pufferAT:
        old.pufferAT === null || isNew.pufferAT === null
          ? null
          : Math.min(old.pufferAT, isNew.pufferAT),
      berechnet: old.berechnet && isNew.berechnet,
    };
  }
  return out;
}
