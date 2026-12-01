import { type AvaFile, ozKey } from '@lv-studio/rueckimport';
import type { LvJsonContractPrice } from './format.js';

/**
 * Awarded unit prices per OZ (handoff point 6): from the X86 (Auftrag), else from the X84
 * (Angebot) of the bidder the planner chose. Read by `leseAvaDatei` of `packages/rueckimport` —
 * no second GAEB reader.
 *
 * Matching is by the **full** OZ, lot included (`6.01.0010`): a project with several lots has the
 * same title and position number in every lot, so a match on `01.0010` alone would hand Los 1
 * the price of Los 6. No match is a missing price with a note, never a nearby one.
 *
 * Several X84 without a choice are refused: which bidder gets the award is the planner's call,
 * and the cheapest is not automatically it.
 */

export interface PriceFile {
  datei: AvaFile;
  /** The bidder as the planner names them (GAEB carries no element this reader reads). */
  bieter?: string;
}

export interface ContractInput {
  /** X86 files, e.g. one per lot. */
  x86?: readonly PriceFile[];
  /** X84 files; with more than one, `gewaehlt` names the one to use. */
  x84?: readonly PriceFile[];
  /** File name of the chosen X84. */
  gewaehlt?: string;
}

export interface PriceSource {
  /** Full OZ key (`6.1.10`) → price, or a reason why there is none. */
  preis(oz: string): { preis: LvJsonContractPrice | null; grund: string | null };
  dateien: { datei: string; quelle: 'x86' | 'x84'; bieter?: string }[];
  hinweise: string[];
}

export type PriceSourceResult = { ok: true; quelle: PriceSource } | { ok: false; grund: string };

interface Entry {
  ep: number | null;
  datei: string;
  quelle: 'x86' | 'x84';
  bieter?: string;
  doppelt: boolean;
}

function index(files: readonly PriceFile[], source: 'x86' | 'x84'): Map<string, Entry[]> {
  const out = new Map<string, Entry[]>();
  for (const d of files) {
    for (const p of d.datei.positionen) {
      const k = ozKey(p.oz);
      const e: Entry = {
        ep: p.ep,
        datei: d.datei.dateiName,
        quelle: source,
        doppelt: p.doppelt,
        ...(d.bieter ? { bieter: d.bieter } : {}),
      };
      out.set(k, [...(out.get(k) ?? []), e]);
    }
  }
  return out;
}

function phaseMatches(d: PriceFile, phase: '84' | '86'): string | null {
  return d.datei.phase === phase
    ? null
    : `${d.datei.dateiName} ist X${d.datei.phase}, erwartet X${phase}.`;
}

/** Build the price lookup, or refuse with the reason. */
export function priceSource(e: ContractInput): PriceSourceResult {
  const x86 = e.x86 ?? [];
  const allX84 = e.x84 ?? [];
  for (const d of x86) {
    const f = phaseMatches(d, '86');
    if (f) return { ok: false, grund: f };
  }
  for (const d of allX84) {
    const f = phaseMatches(d, '84');
    if (f) return { ok: false, grund: f };
  }
  let x84: PriceFile[] = [];
  if (e.gewaehlt !== undefined) {
    const g = allX84.find((d) => d.datei.dateiName === e.gewaehlt);
    if (!g) {
      return {
        ok: false,
        grund: `Das gewählte Angebot „${e.gewaehlt}“ ist nicht unter den X84-Dateien (${allX84.map((d) => d.datei.dateiName).join(', ') || 'keine'}).`,
      };
    }
    x84 = [g];
  } else if (allX84.length > 1) {
    return {
      ok: false,
      grund: `${allX84.length} Angebote (X84) ohne Wahl: ${allX84.map((d) => d.datei.dateiName).join(', ')}. Welches Angebot gilt, entscheidet der Planer — bitte eines wählen (--wahl). Das günstigste wird nicht von selbst genommen.`,
    };
  } else {
    x84 = [...allX84];
  }
  const i86 = index(x86, 'x86');
  const i84 = index(x84, 'x84');
  const hints: string[] = [];
  for (const d of [...x86, ...x84]) {
    hints.push(`${d.datei.dateiName}: ${d.datei.hinweis}`);
  }

  const from = (
    hits: Entry[] | undefined,
  ): { preis: LvJsonContractPrice | null; grund: string | null } | null => {
    if (!hits || hits.length === 0) return null;
    if (hits.length > 1 || hits.some((t) => t.doppelt)) {
      return {
        preis: null,
        grund: `OZ kommt mehrfach vor (${[...new Set(hits.map((t) => t.datei))].join(', ')}) — kein Preis übernommen`,
      };
    }
    const t = hits[0] as Entry;
    if (t.ep === null) return { preis: null, grund: `${t.datei} hat keinen Einheitspreis` };
    return {
      preis: {
        wert: t.ep,
        quelle: t.quelle,
        datei: t.datei,
        ...(t.bieter ? { bieter: t.bieter } : {}),
      },
      grund: null,
    };
  };

  return {
    ok: true,
    quelle: {
      preis: (oz) => {
        const k = ozKey(oz);
        const a = from(i86.get(k));
        // X86 beats X84; an X86 entry without a price falls back to the chosen X84.
        if (a?.preis) return a;
        const b = from(i84.get(k));
        if (b?.preis) return b;
        return { preis: null, grund: a?.grund ?? b?.grund ?? 'in keiner Preisdatei' };
      },
      dateien: [...x86, ...x84].map((d) => ({
        datei: d.datei.dateiName,
        quelle: d.datei.phase === '86' ? ('x86' as const) : ('x84' as const),
        ...(d.bieter ? { bieter: d.bieter } : {}),
      })),
      hinweise: hints,
    },
  };
}
