import { type LegendEntry, legendFrom, legendKey, withLegendEntry } from '@lv-studio/lv-model';
import { type Entry, type Library, legendsIn } from '@lv-studio/vorlagen';
import { headingOf, isListe } from '@lv-studio/wandler';
import type { Bundle } from '@lv-studio/workflow';
import type { ListeOnWire } from './liste-read.js';
import { standardNameOf } from './positionsfaecher.js';

/**
 * The Legenden of a block „Liste“ (NE13): what the abbreviations in its columns mean, filled by the
 * planner on the block's page in the view of a column's values. They live in the block's config
 * (`legenden`: per column key, the lines `{ short, word }`), so they stay with the Liste they were
 * written for, by node id; the block's run puts each beside its column (`listeWithLegends`), and the
 * Liste on the wire keeps every value as the file said it. Everything here is pure.
 *
 * In the library of the own settings a Legende is kept as a Positionsvorlage is: named by the standard
 * column of the Listenart its column is („Belag“ of a room list), or by the column's own name, so it
 * finds its column in any Liste of the kind.
 */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The legends in a config (`legenden`), by column key, well-formed lines only; a column without a line is left out. */
export function legendsOf(
  config: Readonly<Record<string, unknown>>,
): Record<string, LegendEntry[]> {
  const raw = config.legenden;
  if (!isRecord(raw)) return {};
  const out: Record<string, LegendEntry[]> = {};
  for (const [key, value] of Object.entries(raw)) {
    const lines = legendFrom(value);
    if (lines.length > 0) out[key] = lines;
  }
  return out;
}

/** The config patch that sets one line of a column's legend; an empty word removes the line. */
export function legendLinePatch(
  config: Readonly<Record<string, unknown>>,
  column: string,
  short: string,
  word: string,
): Record<string, unknown> {
  const all = legendsOf(config);
  return legendColumnPatch(config, column, withLegendEntry(all[column], short, word));
}

/** The config patch that puts a whole legend at a column (an empty one removes it). */
export function legendColumnPatch(
  config: Readonly<Record<string, unknown>>,
  column: string,
  legend: readonly LegendEntry[],
): Record<string, unknown> {
  const { [column]: _, ...rest } = legendsOf(config);
  return {
    legenden:
      legend.length === 0
        ? rest
        : { ...rest, [column]: legend.map((e) => ({ short: e.short, word: e.word })) },
  };
}

/** The Liste a block „Liste“ put out in the last run (by report id), or undefined. */
export function listeOfBlock(
  outputs: ReadonlyMap<string, Bundle> | undefined,
  reportId: string,
): ListeOnWire | undefined {
  return (outputs?.get(reportId)?.list ?? []).find((v): v is ListeOnWire => isListe(v));
}

/** The name a column's legend is kept under in the library: its standard column, or the column's own name. */
export function legendColumnName(
  liste: ListeOnWire,
  key: string,
): { spalte: string; standard: boolean } | undefined {
  const column = liste.spalten.find((s) => s.key === key);
  if (!column) return undefined;
  const standard = standardNameOf(liste, column.label);
  return standard
    ? { spalte: standard, standard: true }
    : { spalte: column.label, standard: false };
}

/** A legend of the library offered for a column: `fits` when it was kept for this column (by its name). */
export interface LegendOffer {
  id: string;
  titel: string;
  spalte: string;
  fits: boolean;
}

/**
 * The legends of the library a column may take, those kept for its column first (the same standard
 * column of the same Listenart, or the column's own name), then the others with their column named.
 */
export function legendsOffered(library: Library, liste: ListeOnWire, key: string): LegendOffer[] {
  const column = liste.spalten.find((s) => s.key === key);
  if (!column) return [];
  const named = legendColumnName(liste, key);
  const fits = (e: Entry): boolean => {
    if (e.inhalt.art !== 'legende') return false;
    const own = legendKey(e.inhalt.spalte);
    if (own === legendKey(column.label) || own === legendKey(headingOf(column))) return true;
    return (
      named?.standard === true &&
      e.inhalt.listenart === liste.listType &&
      own === legendKey(named.spalte)
    );
  };
  const all = legendsIn(library).map((e) => ({
    id: e.id,
    titel: e.titel,
    spalte: e.inhalt.art === 'legende' ? e.inhalt.spalte : '',
    fits: fits(e),
  }));
  return [...all.filter((o) => o.fits), ...all.filter((o) => !o.fits)];
}

/** The lines of a library legend as a column's legend. */
export function legendFromLibrary(e: Entry): LegendEntry[] {
  return e.inhalt.art === 'legende'
    ? legendFrom(e.inhalt.zeilen.map((z) => ({ short: z.kurz, word: z.wort })))
    : [];
}
