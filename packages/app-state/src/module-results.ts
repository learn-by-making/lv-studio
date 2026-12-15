/**
 * The runnable module blocks: Produkte, LV-Vergleich,
 * Kosten, Rückimport, Lese-LV — their payloads and results. Their runners are
 * in their behaviour records (`blocks/<id>.ts`), the helpers those share in
 * module-results-run.ts.
 *
 * Every block here either **holds** a file (the `dateien` mechanism,
 * filled per block instance by the store) or reads what arrives on its wires,
 * and returns a tagged payload. None of them writes the LV: the one that
 * proposes positions (Übernehmen) emits a `ProposalResult` the
 * `lv` block merges, and the ones that would change values (Schätzpreise,
 * Rückimport, Einarbeiten) only produce the list of what *could* change — the
 * planner applies it through a store action and the core's manual-value paths.
 *
 * Findings payloads carry a `findings` array so a generic summary that counts
 * `findings.length` keeps working; `checkResultsOf()` leaves every tagged
 * payload out (it collects the Mengencheck's `CheckResult` only).
 */

import type { Ingest, AwardInfo, AdoptionPreview } from '@lv-studio/preisdatenbank';
import { pickSheet, readCsv, readXlsx } from '@lv-studio/import';
import { isListe } from '@lv-studio/wandler';
import { costPayloadOf, isCostGroupsListe, productPayloadOf } from './liste-read.js';
import type {
  CostComparison,
  CostCalculation,
  KeyFigureComparison,
  PriceFan,
  EstimatedPrice,
  CostProposals,
  AssignmentEntry,
} from '@lv-studio/kosten';
import type { IncorporateTarget, HintRow, ReadComment } from '@lv-studio/leselv';
import type { OutlineText, Position, Title } from '@lv-studio/lv-model';
import type { ComparisonFinding, Structure, LvComparison } from '@lv-studio/lv-vergleich';
import type { ProposalResult } from '@lv-studio/module-api';
import type {
  ManufacturerText,
  ReferenceProduct,
  Neutralisation,
  ProductCheckResult,
} from '@lv-studio/produkte';
import type {
  Application,
  AvaFile,
  BidComparison,
  ReimportComparison as RueckimportVergleich,
} from '@lv-studio/rueckimport';
import type { ProjectStack } from '@lv-studio/stapel';
import type { Message } from '@lv-studio/wandler';
import { type Bundle, type PortKind, type RunReport, valuesOf } from '@lv-studio/workflow';
import { EMPTY_M3_RESULTS, type M3Results, m3ResultsOf } from './areas/index.js';
import { bytesOf, tagged } from './module-results-run.js';
import type { StoreState } from './store.js';

// Moved to a leaf file with the runners that use them, which import them without a cycle through here.
export { bidderLabel, lvStateFrom, lvStateFromFile } from './module-results-run.js';

/** A file a block holds. `rolle` says what it is for where a block holds several. */
export interface ModuleFile {
  name: string;
  inhalt: string | Uint8Array;
  /** `vorlage` / `fremd` (LV-Vergleich), a bidder's name (Preisspiegel), … */
  rolle?: string;
}

/** What the module runners read from the store, beside the core context. */
export interface ModuleContext {
  existing: readonly Position[];
  existingTitles?: readonly Title[];
  /** The texts beside the Gliederungspunkte of the project's LV (GL.5); the main LV hands them on. */
  existingOutlineTexts?: readonly OutlineText[];
  /** Every file the block instance holds, in the order they were loaded. */
  fileList?: (instanceId: string) => ModuleFile[];
  /** The office's equivalence phrase (project setting, empty by default). */
  equivalent?: string;
  /** The Hinweistabelle so far: its rows keep Nr, answer and status. */
  hints?: readonly HintRow[];
  /** The planner's KG/Gewerk assignments for the Kostenabgleich. */
  costsAssignment?: readonly AssignmentEntry[];
  /** The LV's name and the Spur's Gewerk, for Kosten (`Lv.name`, `Lv.gewerk`). */
  lvName?: string;
  trade?: string | null;
  /** The open Spur, for the Hinweistabelle's `spur` column. */
  track?: string | null;
  /** ISO timestamp for operations (`wendeAn` reads no clock). */
  now?: () => string;
  /**
   * The store state at run time, for the area blocks that read their
   * own slice (register, matrix, IFC selection …). Optional: a test may pass
   * none, and a block that needs it then says so.
   */
  state?: () => StoreState;
  /** The project stack, read-only (Bauzeit from the Terminplan, Gewerke, Lose). */
  stack?: () => ProjectStack | null;
}

/* ---------------- payloads ---------------- */

export interface ManufacturerTextPayload {
  kind: 'herstellertext';
  herstellertext: ManufacturerText;
}
export interface NeutralisedPayload {
  kind: 'neutralisiert';
  quelle: string;
  neutralisierung: Neutralisation;
}
export interface ReferenceProductsPayload {
  kind: 'leitfabrikate';
  datei: string;
  liste: ReferenceProduct[];
  meldungen: Message[];
}
export interface CostCalculationPayload {
  kind: 'kostenberechnung';
  datei: string;
  kb: CostCalculation;
}
export interface EstimatedPricesPayload {
  kind: 'schaetzpreise';
  /** The block that made them (plain id): where a confirmation is kept. */
  block?: string;
  vorschlaege: EstimatedPrice[];
  /** The same candidates as a table: one column per reference, the own EP against the range. */
  auffaecherung?: PriceFan;
  ansaetze: number;
  bericht: Message[];
}
export interface CommentsPayload {
  kind: 'kommentare';
  datei: string;
  kommentare: ReadComment[];
  bericht: Message[];
}
export interface HintsPayload {
  kind: 'hinweise';
  zeilen: HintRow[];
  bericht: Message[];
}
export interface ProductCheckPayload {
  kind: 'produktcheck';
  ergebnis: ProductCheckResult;
  findings: ProductCheckResult['befunde'];
}
export interface LvComparisonPayload {
  kind: 'lv-vergleich';
  vergleich: LvComparison;
  /** Every difference as a Befund (NE8.4): what the block's page and its result file show. */
  findings: ComparisonFinding[];
}
export interface CostCheckPayload {
  kind: 'kostenabgleich';
  abgleich: CostComparison;
  /** Quantities and prices per cost group with a Kennwert: the difference split into quantity and price. */
  kennwerte?: KeyFigureComparison;
  vorschlaege: CostProposals;
  findings: CostComparison['befunde'];
}
export interface ReimportPayload {
  kind: 'rueckimport';
  /** The block instance, so `rueckimportAnwenden` finds the file again. */
  block: string;
  datei: AvaFile;
  vergleich: RueckimportVergleich;
  /** What applying would do with the block's options — nothing is applied yet. */
  vorschau: Application;
  findings: Application['konflikte'];
}
/** The Preisspiegel on the `prices` wire (PRS): the offers' prices beside the LV. */
export interface BidComparisonPayload {
  kind: 'preisspiegel';
  spiegel: BidComparison;
}
/**
 * What „In Preisdatenbank übernehmen" would put in, per bidder — computed by the run, written
 * only by `preiseInDatenbankUebernehmen` on the planner's click.
 */
export interface PriceAdoptionPayload {
  kind: 'preisuebernahme';
  /** The block instance, so the click finds its preview. */
  block: string;
  vergabe: AwardInfo;
  aufnahmen: Ingest[];
  vorschau: Omit<AdoptionPreview, 'aufnahmen'>;
}
export interface IncorporatePayload {
  kind: 'einarbeiten';
  ziele: IncorporateTarget[];
  findings: IncorporateTarget[];
}
/** The positions port of „Übernehmen": a ProposalResult with the Gliederung beside it. */
export type StructureResult = ProposalResult & { kind: 'gliederung'; gliederung: Structure };

/** What one positions file (`lvstudio-positionen/1`) brought, for the block's report. */
export interface PositionsFileReport {
  datei: string;
  werkzeug: string;
  positionen: number;
  verworfen: { nr: number; key: string | null; grund: string }[];
  ohneMengenzeilen: string[];
  /** Positions of this file whose key an earlier file already brought: left out. */
  doppelt: string[];
}

export type PositionsFileResult = ProposalResult & {
  kind: 'positionsdatei';
  berichte: PositionsFileReport[];
};

/* ---------------- results reachable from the store ---------------- */

/** Everything the module blocks of the last run produced, for the UI. Empty lists: did not run. */
export interface ModuleResults extends M3Results {
  herstellertexte: ManufacturerText[];
  leitfabrikate: ReferenceProductsPayload[];
  neutralisierungen: NeutralisedPayload[];
  produktchecks: ProductCheckResult[];
  vergleiche: LvComparison[];
  gliederungen: Structure[];
  /** Reports of the „Positionen aus Datei" blocks. */
  positionsdateien: PositionsFileReport[][];
  kostenberechnungen: CostCalculationPayload[];
  kostenabgleiche: CostCheckPayload[];
  schaetzpreise: EstimatedPricesPayload[];
  rueckimporte: ReimportPayload[];
  preisspiegel: BidComparison[];
  /** What „In Preisdatenbank übernehmen" would put in; nothing is written by a run. */
  preisuebernahmen: PriceAdoptionPayload[];
  kommentare: CommentsPayload[];
  hinweistabellen: HintsPayload[];
  einarbeiten: IncorporatePayload[];
}

export const EMPTY_MODULE_RESULTS: ModuleResults = {
  ...EMPTY_M3_RESULTS,
  herstellertexte: [],
  leitfabrikate: [],
  neutralisierungen: [],
  produktchecks: [],
  vergleiche: [],
  gliederungen: [],
  positionsdateien: [],
  kostenberechnungen: [],
  kostenabgleiche: [],
  schaetzpreise: [],
  rueckimporte: [],
  preisspiegel: [],
  preisuebernahmen: [],
  kommentare: [],
  hinweistabellen: [],
  einarbeiten: [],
};

/** The module results of a run, in run order (like `checkResultsOf` / `bimBerichteOf`). */
export function moduleResultsOf(
  outputs: ReadonlyMap<string, Bundle | undefined> | RunReport['outputs'],
  ran: readonly string[],
): ModuleResults {
  const all = (kind: PortKind) => ran.flatMap((id) => valuesOf<unknown>(outputs.get(id), kind));
  // Every payload is tagged, so the results are read from all table-like kinds at once;
  // prices, costs, notes, products and registers (on the Dokument wire, KA3) have their own wires, and a block without an
  // output port (a viewer, the Vergabeterminplan) still hands its result over on `list`.
  const list = [...all('list'), ...all('prices'), ...all('notes'), ...all('pdf')];
  // The Listen of Produkte and Kosten (KA2) read as the pages of the Leitfabrikate and the
  // Kostenabgleich show them, as the Leitfabrikat-Liste and „Kostenberechnung lesen“ handed them on.
  const listen = list.filter(isListe);
  const text = all('text');
  const findings = all('findings');
  return {
    ...m3ResultsOf({
      list,
      text,
      findings,
      positions: all('positions'),
      lv: ran.flatMap((id) => valuesOf<unknown>(outputs.get(id), 'lv')),
    }),
    herstellertexte: tagged<ManufacturerTextPayload>(text, 'herstellertext').map(
      (p) => p.herstellertext,
    ),
    leitfabrikate: listen.filter((l) => l.listType === 'produkte').map(productPayloadOf),
    neutralisierungen: tagged<NeutralisedPayload>(text, 'neutralisiert'),
    produktchecks: tagged<ProductCheckPayload>(findings, 'produktcheck').map((p) => p.ergebnis),
    vergleiche: tagged<LvComparisonPayload>(findings, 'lv-vergleich').map((p) => p.vergleich),
    gliederungen: tagged<StructureResult>(all('positions'), 'gliederung').map(
      (p) => p.gliederung,
    ),
    positionsdateien: tagged<PositionsFileResult>(all('positions'), 'positionsdatei').map(
      (p) => p.berichte,
    ),
    kostenberechnungen: listen.filter((l) => l.listType === 'kosten' && !isCostGroupsListe(l)).flatMap((l) => {
      // A Liste that is no Kostenberechnung is reported at the Kostenabgleich, not here.
      try {
        return [costPayloadOf(l)];
      } catch {
        return [];
      }
    }),
    kostenabgleiche: tagged<CostCheckPayload>(findings, 'kostenabgleich'),
    schaetzpreise: tagged<EstimatedPricesPayload>(list, 'schaetzpreise'),
    rueckimporte: tagged<ReimportPayload>(findings, 'rueckimport'),
    preisspiegel: tagged<BidComparisonPayload>(list, 'preisspiegel').map((p) => p.spiegel),
    preisuebernahmen: tagged<PriceAdoptionPayload>(list, 'preisuebernahme'),
    kommentare: tagged<CommentsPayload>(list, 'kommentare'),
    hinweistabellen: tagged<HintsPayload>(list, 'hinweise'),
    einarbeiten: tagged<IncorporatePayload>(findings, 'einarbeiten'),
  };
}

/** True when the run produced any module result (a Spur without an LV block still ran). */
export function hasModuleResults(e: ModuleResults): boolean {
  return Object.values(e).some((v) => (v as unknown[]).length > 0);
}

/** Rows of a CSV or the first sheet of a workbook, for answer tables. */
export function rowsFromFile(file: ModuleFile): string[][] {
  const lower = file.name.toLowerCase();
  return lower.endsWith('.xlsx')
    ? pickSheet(readXlsx(bytesOf(file))).rows
    : readCsv(bytesOf(file)).rows;
}
