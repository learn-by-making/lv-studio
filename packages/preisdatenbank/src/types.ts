/**
 * The own price database (own settings).
 *
 * Every price keeps where it came from: which file (by checksum), which
 * project and Gewerk, which bidder, which price date, and whether it was an
 * offer or the award. A price without that is a number nobody can weigh —
 * 14,50 € from a 2019 award in a small town and 14,50 € from a 2026 offer
 * nobody took are different facts.
 *
 * Nothing in this package reads a clock or a store: the app passes `jetzt`
 * and keeps the database (local, per browser, exchanged as a
 * `lvstudio-preisdatenbank/2` file through the office folder; `/1` files are still read).
 */

/** Since the index chain (4d3): several index series instead of one. */
export const PRICE_DATABASE_FORMAT = 'lvstudio-preisdatenbank/2';
/** One index series (`index`), before the chain; read, never written. */
export const PRICE_DATABASE_FORMAT_1 = 'lvstudio-preisdatenbank/1';

/**
 * What a source was. `preisspiegel`: the block „In Preisdatenbank übernehmen", one bidder of a
 * Preisspiegel that ran in LV-Studio. (A PDF Preisspiegel is not read yet — a known gap.)
 */
export type SourceKind = 'x84' | 'x86' | 'preisspiegel-tabelle' | 'preisspiegel' | 'lv';

export const SOURCE_WORD: Record<SourceKind, string> = {
  x84: 'Angebot (X84)',
  x86: 'Auftrag (X86)',
  'preisspiegel-tabelle': 'Preisspiegel (Tabelle)',
  preisspiegel: 'Preisspiegel (LV-Studio)',
  lv: 'LV (LV-Studio)',
};

export interface PriceSource {
  /** The file's checksum: the same file twice is one source. */
  id: string;
  art: SourceKind;
  datei: string;
  projekt: string;
  gewerk: string | null;
  /** The lot of the Vergabe, where the planner named one. Absent in older files = unknown. */
  los?: string | null;
  /**
   * Price level: a date `JJJJ-MM-TT` (the offer date, not the day it was put in here), a quarter
   * `JJJJ-Qn` or a year `JJJJ`. `null` = unknown — then nothing is indexed and the planner is asked.
   */
  preisstand: string | null;
  /** When it was put in (ISO), from the app's clock. */
  aufgenommen: string;
  /** Bidders in this source, in the order given. */
  bieter: string[];
  /** How the source was read, for the record. */
  bericht: string[];
}

export interface PriceEntry {
  id: string;
  quelle: string;
  bieter: string;
  /** OZ in its own project; never used to match another project's LV. */
  oz: string | null;
  kurztext: string;
  langtext: string | null;
  /** Required: a price without a unit compares with nothing. */
  einheit: string;
  menge: number | null;
  /** Only real prices are entries; a missing price is counted at intake, never stored as 0. */
  ep: number;
  /**
   * Where this EP came from inside its source (NE8.5, an LV's prices): „von Hand: …“ with the planner's
   * reason, „aus <Datei>“, „vorbelegt“. Absent for a bidder's offer, whose source says it all.
   */
  herkunft?: string;
}

/** The award of one Vergabe (project + Gewerk). Set by the planner, or by an X86. */
export interface Surcharge {
  projekt: string;
  gewerk: string | null;
  bieter: string;
  datum: string;
  /** `x86` when it came with an order file, `planer` when ticked. */
  herkunft: 'x86' | 'planer';
}

/**
 * Words the office treats as the same in a search („GK" and „Gipskarton").
 * Ships **empty**: which words are synonyms is the office's vocabulary, and a
 * list recalled from memory would quietly merge things that differ (T30 and
 * EI30 are not the same claim).
 */
export type SynonymGroup = string[];

/**
 * A construction price index the planner enters, by year. Ships empty: an
 * index series is a published table somebody must copy with its source, not
 * a number to recall. Empty = not applied, and the result says so.
 */
export interface PriceIndex {
  name: string;
  /** Source and base year as the planner wrote them, e.g. „Destatis, 2021 = 100". */
  quelle: string;
  werte: Record<string, number>;
}

/** One series of the own settings: a Preisindex with a stable key (`hand:…`, `destatis:…`). */
export interface IndexSeries extends PriceIndex {
  schluessel: string;
}

/**
 * The index part of the own settings (4d3): every series read in or typed, which one is the
 * **Standard** (the overall index every price falls back to), and which series a Gewerk uses.
 * Ships empty: no series, no Standard, no Gewerk assignment — an index value is a published number
 * somebody copies with its source, never one recalled.
 */
export interface IndexSettings {
  reihen: IndexSeries[];
  /** Key of the eigener Standard-Index; `null` = none chosen. */
  standard: string | null;
  /** eigene Einstellung · Gewerk: Gewerk name (as written) → series key. */
  gewerke: Record<string, string>;
}

export function emptyIndexSettings(): IndexSettings {
  return { reihen: [], standard: null, gewerke: {} };
}

export interface PriceDatabaseData {
  format: typeof PRICE_DATABASE_FORMAT;
  quellen: PriceSource[];
  eintraege: PriceEntry[];
  zuschlaege: Surcharge[];
  synonyme: SynonymGroup[];
  indizes: IndexSettings;
}

export function emptyPriceDatabase(): PriceDatabaseData {
  return {
    format: PRICE_DATABASE_FORMAT,
    quellen: [],
    eintraege: [],
    zuschlaege: [],
    synonyme: [],
    indizes: emptyIndexSettings(),
  };
}

/** One intake, before it is added: the source, its prices and what was left out. */
export interface Ingest {
  quelle: PriceSource;
  eintraege: PriceEntry[];
  /** Rows not taken, with their reason — counted, never silent. */
  ausgelassen: string[];
  /** Set when the source carries an award (X86). */
  zuschlag?: Surcharge;
}
