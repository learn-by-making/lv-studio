/**
 * Shared types of the AVA re-import (X84 Angebot, X86 Auftrag, X82).
 *
 * Every result here is a **draft**: the GAEB reader is not validated, and the
 * structure of phases 84 and 86 is an assumption (see
 * decision 0026 in `docs/ENTSCHEIDUNGEN.md` and
 * `docs/open-questions-gaeb.md`). `ENTWURF_HINWEIS` travels with every result
 * so no screen can show the numbers without it.
 */

import type { AssignmentKind } from '@lv-studio/lv-vergleich';
import type { Message } from '@lv-studio/wandler';

export type { Message as Meldung };

/** Shown with every result of this package; the name is older than the sentence. */
export const DRAFT_HINT = 'Gelesen mit dem eigenen GAEB-Leser; an Dateien aus einem AVA-Programm geprüft, an anderen nicht — Ergebnis prüfen.';

/**
 * The phases a re-import reads. `leseAvaDatei` refuses 83 (no prices); only
 * `leseBearbeitetesLv` (decision 0048) reads an X83 coming back from the AVA
 * as an LV the AVA has worked on.
 */
export type ReimportPhase = '82' | '83' | '84' | '86';

export const PHASE_NAME: Record<ReimportPhase, string> = {
  '82': 'X82',
  '83': 'X83 (bearbeitetes LV)',
  '84': 'X84 Angebot',
  '86': 'X86 Auftrag',
};

/** One item of the returned file, as the reader understood it. */
export interface FilePosition {
  /** OZ as the gaeb reader composes it (`1.TT.PPPP`; the reader drops the lot). */
  oz: string;
  /** Title part of the OZ. */
  titel: string;
  kurztext: string;
  /** Long text **without** the lines read as a bidder comment. */
  langtext: string;
  /** Long text exactly as in the file. */
  langtextRoh: string;
  /** `null` when the file has no readable quantity — never 0. */
  menge: number | null;
  /** Empty when the file has no unit. */
  einheit: string;
  /** `<UP>`, or `null`. */
  ep: number | null;
  /** `<IT>` when it could be paired with the item, else `null`. */
  gp: number | null;
  /** Lines of the long text read as the bidder's comment (see `BIETERKOMMENTAR_MUSTER`). */
  bieterkommentar: string | null;
  /** Second, third … item with the same OZ: not compared, reported. */
  doppelt: boolean;
}

/** A re-import file after reading. */
export interface AvaFile {
  dateiName: string;
  phase: ReimportPhase;
  /** Project or BoQ name from the file. */
  name: string;
  /** `<ProgSystem>` text, for the record (no element for the bidder is read). */
  programm: string;
  positionen: FilePosition[];
  bericht: Message[];
  hinweis: typeof DRAFT_HINT;
}

export type ReadResult =
  | { ok: true; datei: AvaFile; bericht: Message[] }
  | { ok: false; fehler: string; bericht: Message[] };

export interface ValuePair<T> {
  vorher: T;
  nachher: T;
  geaendert: boolean;
}

export type RowKind = 'beide' | 'nurDatei' | 'nurLv';

/** One row of the comparison between the own LV and a returned file. */
export interface ComparisonLine {
  /** Stable id of the row: `oz:<OZ>` (the OZ of the LV where matched). */
  id: string;
  art: RowKind;
  /** OZ of the LV position, or of the file where there is none. */
  oz: string;
  /** Position key in the LV, `null` for a row only in the file. */
  positionKey: string | null;
  kurztextAnzeige: string;
  einheit: ValuePair<string>;
  ep: ValuePair<number | null>;
  /** GP: own = quantity × EP of the LV; file = `<IT>` or computed (see `gpQuelle`). */
  gp: ValuePair<number | null>;
  gpQuelle: 'datei' | 'berechnet' | null;
  menge: ValuePair<number | null>;
  kurztext: ValuePair<string>;
  langtext: ValuePair<string>;
  bieterkommentar: string | null;
  /** Remarks on this row, e.g. a unit that differs or how it was matched. */
  hinweise: string[];
  /** How a row in both was matched (0064). Absent on rows only in one of them. */
  zuordnung?: RowAssignment;
}

/**
 * How a file position found its LV position (0064). Same OZ with a like text is certain;
 * a match over the short text, or the same OZ with a rewritten text, is a **proposal** and
 * counts only once the planner confirmed it — confirmations are stored (`GespeicherteZuordnung`)
 * and taken again on the next return of the same file position.
 */
export interface RowAssignment {
  wie: AssignmentKind | 'titelPosition' | 'gespeichert';
  grund: string;
  /** `false`: a proposal, applied and priced only after „bestätigen“. */
  bestaetigt: boolean;
  /** OZ as in the file, for storing the confirmation. */
  dateiOz: string;
  /** Short text as in the file, for storing the confirmation. */
  dateiKurztext: string;
}

/** A confirmed pair (0064 B): valid as long as OZ and short text of the file position stay the same. */
export interface StoredAssignment {
  /** Whose file: the bidder's name, or the file name where there is none. */
  quelle: string;
  dateiOz: string;
  dateiKurztext: string;
  positionKey: string;
  /** How it was found before the planner confirmed it. */
  wie: AssignmentKind;
  grund: string;
  am: string;
  /** `true`: the planner said „not this position“ — the proposal is not made again. */
  abgelehnt?: boolean;
}

export interface ReimportComparison {
  dateiName: string;
  phase: ReimportPhase;
  zeilen: ComparisonLine[];
  zahlen: {
    beide: number;
    nurDatei: number;
    nurLv: number;
    epGeaendert: number;
    mengeGeaendert: number;
    kurztextGeaendert: number;
    langtextGeaendert: number;
    einheitAbweichend: number;
    bieterkommentare: number;
  };
  bericht: Message[];
  hinweis: typeof DRAFT_HINT;
}

/** What is taken from the file — chosen at import, per file. */
export interface ReimportOptions {
  preise: boolean;
  mengen: boolean;
  texte: boolean;
}

/** Default: prices only. */
export const DEFAULT_OPTIONS: Readonly<ReimportOptions> = Object.freeze({
  preise: true,
  mengen: false,
  texte: false,
});

export type ReimportDecision = 'annehmen' | 'ablehnen';
