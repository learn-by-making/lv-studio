/**
 * Runners of the module blocks made runnable in decision 0029: Produkte,
 * LV-Vergleich, Kosten, Rückimport, Lese-LV.
 *
 * Every block here either **holds** a file (the `dateien` mechanism of 0024,
 * filled per block instance by the store) or reads what arrives on its wires,
 * and returns a tagged payload. None of them writes the LV: the one that
 * proposes positions (Übernehmen und bewerten) emits a `ProposalResult` the
 * `lv` block merges, and the ones that would change values (Schätzpreise,
 * Rückimport, Einarbeiten) only produce the list of what *could* change — the
 * planner applies it through a store action and the core's manual-value paths.
 *
 * Findings payloads carry a `findings` array so a generic summary that counts
 * `findings.length` keeps working; `checkResultsOf()` leaves every tagged
 * payload out (it collects the Mengencheck's `CheckResult` only).
 */

import {
  type Ingest,
  asPriceApproaches,
  fromBidComparison,
  indexSet,
  indexGone,
  emptyPriceDatabase,
  type ProjectIndexChoice,
  bidComparisonPreview,
  readProjectIndexChoice,
  type AwardInfo,
  type AdoptionPreview,
} from '@lv-studio/preisdatenbank';
import type { GenerationResult } from '@lv-studio/core';
import { priceLocks } from '@lv-studio/core';
import { importGaeb } from '@lv-studio/gaeb';
import { pickSheet, readCsv, readXlsx } from '@lv-studio/import';
import {
  type CostComparison,
  type CostCalculation,
  type Lv as KostenLv,
  type CostRules,
  keyFigureComparison,
  type KeyFigureComparison,
  costCheck,
  priceFan,
  type PriceFan,
  costCalculationFromFile,
  lvFromPositions,
  type PriceApproach,
  priceBasisFromFile,
  priceBasisFromLv,
  type EstimatedPrice,
  estimatedPrices,
  defaultRules,
  type CostProposals,
  type AssignmentEntry,
  assign,
  proposeAssignment,
} from '@lv-studio/kosten';
import {
  type IncorporateTarget,
  incorporateTargets,
  type HintRow,
  hintTable,
  commentsFromCsv,
  commentsFromExcel,
  type ReadResult,
  type ReadComment,
  readAnnotations,
} from '@lv-studio/leselv';
import { longTextOf, type Position, shortTextOf, type Title } from '@lv-studio/lv-model';
import {
  type Selection,
  type Structure,
  structureFrom,
  type ComparedLv,
  type LvComparison,
  STANDARD_OZ_MASK,
  standardThresholds,
  compareLv,
} from '@lv-studio/lv-vergleich';
import { type ProposalResult, readPositionsFile } from '@lv-studio/module-api';
import {
  knownFrom,
  type ManufacturerText,
  manufacturerTextFromFile,
  type ReferenceProduct,
  referenceProductsFromExcel,
  referenceProductsFromRows,
  type Neutralisation,
  neutralise,
  type ProductCheckResult,
  productCheck,
} from '@lv-studio/produkte';
import {
  type Application,
  type AvaFile,
  type BandValue,
  bidderNameOf,
  type Discount,
  readAvaFile,
  type BidComparison,
  bidComparison,
  type ReferencePrice,
  defaultOutlierRule,
  defaultReferenceBand,
  type ReimportDecision as RueckimportEntscheidung,
  type ReimportOptions,
  type ReimportComparison as RueckimportVergleich,
  compare as rueckimportVergleiche,
  apply,
} from '@lv-studio/rueckimport';
import type { ProjectStack } from '@lv-studio/stapel';
import type { Message } from '@lv-studio/wandler';
import { type Bundle, type PortKind, type Runners, type RunReport, valuesOf } from '@lv-studio/workflow';
import { EMPTY_M3_RESULTS, type M3Results, m3ResultsOf } from './m3/index.js';
import { pricedLvOut } from './price-fill.js';
import type { StoreState } from './store.js';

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
   * The store state at run time, for the round-3 blocks (0040) that read their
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
  findings: LvComparison['pairs'];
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
/** The Preisspiegel on the `prices` wire (PRS since 0058 Nr. 3): the offers' prices beside the LV. */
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
/** The positions port of „Übernehmen und bewerten": a ProposalResult with the Gliederung beside it. */
export type StructureResult = ProposalResult & { kind: 'gliederung'; gliederung: Structure };

/** What one positions file (`lvstudio-positionen/1`, 0054) brought, for the block's report. */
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

type Tagged = { kind: string };

function tagged<T extends Tagged>(values: readonly unknown[], kind: T['kind']): T[] {
  return values.filter(
    (v): v is T => typeof v === 'object' && v !== null && (v as Tagged).kind === kind,
  );
}

/* ---------------- helpers ---------------- */

function bytesOf(file: ModuleFile): Uint8Array {
  return typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
}

function textOf(file: ModuleFile): string {
  if (typeof file.inhalt === 'string') return file.inhalt;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file.inhalt);
  } catch {
    throw new Error(`„${file.name}“ ist nicht UTF-8 — die Kodierung wird nicht geraten.`);
  }
}

/**
 * A bidder's name in the Preisspiegel: the planner's (config `bieter`, then `rolle`), else the
 * name in the X84 (`<CTR>` `Name1`), else „Angebot n (file)“.
 */
export function bidderLabel(file: ModuleFile & { rolle?: string }, index: number, names: Readonly<Record<string, string>>): string {
  const own = names[file.name] ?? file.rolle;
  if (own) return own;
  let inFile: string | null = null;
  try {
    inFile = bidderNameOf(textOf(file));
  } catch {
    /* not UTF-8: the reader says so; here the file name stands in */
  }
  return inFile ?? `Angebot ${index + 1} (${file.name})`;
}

function configText(config: Record<string, unknown>, key: string): string | undefined {
  const v = config[key];
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

/**
 * Budget prices per OZ from the file the planner marked: a priced GAEB (X82/X84/X86 or an X83 with
 * prices) or a table with OZ and EP. An OZ without a price has no budget — never 0.
 */
async function budgetPrices(d: ModuleFile): Promise<Map<string, number | null>> {
  const map = new Map<string, number | null>();
  if (/\.(x8\d|xml)$/i.test(d.name)) {
    const ava = readAvaFile(textOf(d), d.name);
    if (ava.ok) {
      for (const p of ava.datei.positionen) if (!p.doppelt) map.set(p.oz, p.ep);
      return map;
    }
    for (const p of importGaeb(textOf(d), d.name).positions) map.set(p.oz, p.unitPrice);
    return map;
  }
  const r = await priceBasisFromFile(bytesOf(d), d.name);
  if (!r.ok) throw new Error(`Budget ${d.name}: ${r.fehler}`);
  for (const a of r.ergebnis.ansaetze) if (a.oz) map.set(a.oz, a.ep);
  if (map.size === 0) throw new Error(`Budget ${d.name}: keine Spalte OZ gefunden — Budgetpreise brauchen die OZ.`);
  return map;
}

/**
 * Which of the office's prices count, from a block's config: `seitJahr` (only prices dated from
 * then on — older ones water a statistic down) and `indexieren` (every price indexed to `zielJahr`,
 * default this year, with the office's Preisindex where it covers both years).
 */
function priceFilter(config: Record<string, unknown>): { seitJahr: number | null; zielJahr: number | null } {
  const since = typeof config.seitJahr === 'number' && Number.isFinite(config.seitJahr) ? config.seitJahr : null;
  const target =
    config.indexieren === true
      ? typeof config.zielJahr === 'number'
        ? config.zielJahr
        : new Date().getFullYear()
      : null;
  return { seitJahr: since, zielJahr: target };
}

/** The Schätzpreise proposals from the Preisdatenbank as reference prices per OZ. */
function referencePrices(proposals: readonly EstimatedPrice[]): Map<string, ReferencePrice> {
  const map = new Map<string, ReferencePrice>();
  for (const v of proposals) {
    if (v.median === null || v.min === null || v.max === null) continue;
    map.set(v.oz, { median: v.median, min: v.min, max: v.max, anzahl: v.kandidaten.length, quelle: v.grund });
  }
  return map;
}

function configNumberOrNull(
  config: Record<string, unknown>,
  key: string,
): number | null | undefined {
  const v = config[key];
  if (v === null) return null;
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** The open project's part of the index chain (4d3), from the stack; `null` without one. */
function projectIndex(context: ModuleContext): ProjectIndexChoice | null {
  const s = context.stack?.();
  return s ? readProjectIndexChoice(s.tools.priceIndex) : null;
}

/** The LV that arrived on the wire, else the project's own. */
function lvFrom(inputs: Bundle, context: ModuleContext): { titles: Title[]; positions: Position[] } {
  const lv = valuesOf<GenerationResult>(inputs, 'lv');
  if (lv.length > 0) {
    return {
      titles: lv.flatMap((entry) => entry.titles),
      positions: lv.flatMap((entry) => entry.positions),
    };
  }
  return { titles: [...(context.existingTitles ?? [])], positions: [...context.existing] };
}

function withoutQuantityKeys(positions: readonly Position[]): Set<string> {
  return new Set(
    positions
      .filter((p) => p.quantityMissing === true && p.overrides.quantity === undefined)
      .map((p) => p.key),
  );
}

/** The project's positions as a GAEB-like LvStand, missing quantities kept missing. */
export function lvStateFrom(
  name: string,
  titles: readonly Title[],
  positions: readonly Position[],
): ComparedLv {
  return { name, titles, positions, missingQuantity: [...withoutQuantityKeys(positions)] };
}

/** A held GAEB file as an LvStand. */
export function lvStateFromFile(file: ModuleFile): ComparedLv {
  const lv = importGaeb(textOf(file), file.name);
  return {
    name: file.name,
    titles: lv.titles,
    positions: lv.positions,
    missingQuantity: lv.missingQuantity,
  };
}

function costsLv(
  positions: readonly Position[],
  titles: readonly Title[],
  context: ModuleContext,
): KostenLv {
  return lvFromPositions(
    positions,
    titles,
    { name: context.lvName ?? 'LV', gewerk: context.trade ?? null },
    withoutQuantityKeys(positions),
  );
}

async function readComments(file: ModuleFile, knownOz: string[]): Promise<ReadResult> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return readAnnotations(bytesOf(file), { bekannteOz: knownOz });
  if (lower.endsWith('.csv') || lower.endsWith('.txt'))
    return commentsFromCsv(bytesOf(file), file.name);
  if (lower.endsWith('.xlsx')) return commentsFromExcel(bytesOf(file));
  return { ok: false, fehler: `„${file.name}“: PDF, CSV oder xlsx erwartet.`, bericht: [] };
}

/** The neutraliser „Übernehmen und bewerten" passes to lv-vergleich: names not ticked go. */
function neutraliserFor(equivalent: string, name: readonly string[]) {
  return (text: string) => {
    const r = neutralise(text, { gleichwertig: equivalent, nennen: name });
    return { text: r.text, names: r.namen.filter((n) => !n.nennen).map((n) => n.name) };
  };
}

/* ---------------- runners ---------------- */

export function moduleRunners(context: ModuleContext): Runners {
  const all = (instanceId: string): ModuleFile[] => context.fileList?.(instanceId) ?? [];
  const a = (instanceId: string, config: Record<string, unknown>, what: string): ModuleFile => {
    const files = all(instanceId);
    if (files.length === 0) throw new Error(`Keine ${what} im Baustein geladen.`);
    const wished = configText(config, 'datei');
    if (wished !== undefined) {
      const found = files.find((d) => d.name === wished);
      if (!found) throw new Error(`„${wished}“ ist im Baustein nicht geladen.`);
      return found;
    }
    if (files.length > 1) {
      throw new Error(
        `Mehrere Dateien geladen (${files.map((d) => d.name).join(', ')}) — im Baustein eine wählen.`,
      );
    }
    return files[0] as ModuleFile;
  };
  const equivalent = (config: Record<string, unknown>) =>
    configText(config, 'gleichwertig') ?? context.equivalent ?? '';

  return {
    /* ---------- Grundlagen ---------- */
    'kostenberechnung-lesen': async ({ instance }) => {
      const file = a(instance.id, instance.config, 'Kostenberechnung');
      const sheet = instance.config.blatt;
      const r = await costCalculationFromFile(bytesOf(file), file.name, {
        ...(typeof sheet === 'string' || typeof sheet === 'number' ? { blatt: sheet } : {}),
      });
      if (!r.ok) throw new Error(r.fehler);
      const payload: CostCalculationPayload = {
        kind: 'kostenberechnung',
        datei: file.name,
        kb: r.ergebnis,
      };
      return { costs: [payload] };
    },

    /* ---------- Produkte ---------- */
    herstellertexte: ({ instance }) => {
      const files = all(instance.id);
      if (files.length === 0) throw new Error('Keine Herstellertexte im Baustein geladen.');
      const text = files.map(
        (d): ManufacturerTextPayload => ({
          kind: 'herstellertext',
          herstellertext: manufacturerTextFromFile(bytesOf(d), d.name),
        }),
      );
      return { text };
    },

    'leitfabrikat-liste': ({ instance }) => {
      const file = a(instance.id, instance.config, 'Leitfabrikat-Liste');
      const lower = file.name.toLowerCase();
      const read = lower.endsWith('.csv')
        ? referenceProductsFromRows(readCsv(bytesOf(file)).rows, file.name)
        : referenceProductsFromExcel(bytesOf(file));
      if (read.liste.length === 0) {
        throw new Error(
          `„${file.name}“: keine Leitfabrikate gelesen${read.meldungen[0] ? ` (${read.meldungen[0].text})` : ''}.`,
        );
      }
      const payload: ReferenceProductsPayload = {
        kind: 'leitfabrikate',
        datei: file.name,
        liste: read.liste,
        meldungen: read.meldungen,
      };
      return { products: [payload] };
    },

    /**
     * Text in, text out. Every name not ticked in the block's config
     * (`nennen: string[]`) is removed; a ticked one keeps its place and gets
     * the office phrase once. Nothing is written anywhere: the result is a
     * proposal on the `text` port.
     */
    neutralisieren: ({ instance, inputs }) => {
      const texts: { quelle: string; text: string }[] = [];
      for (const value of valuesOf<unknown>(inputs, 'text')) {
        if (typeof value === 'string') texts.push({ quelle: 'Text', text: value });
        else if (tagged<ManufacturerTextPayload>([value], 'herstellertext').length > 0) {
          const h = (value as ManufacturerTextPayload).herstellertext;
          texts.push({ quelle: h.quelle, text: h.text });
        }
      }
      if (texts.length === 0) throw new Error('Kein Text angekommen.');
      const fromList = tagged<ReferenceProductsPayload>(
        valuesOf(inputs, 'products'),
        'leitfabrikate',
      ).flatMap((p) => p.liste);
      // The planner's choice in the Produktmatrix (0037, 0040): its row joins the
      // list, and every candidate's names are known, so all of them are removed.
      const choice = instance.config.matrixWahl as
        | { leitfabrikat?: ReferenceProduct; bekannt?: { hersteller?: string[]; produkte?: string[] } }
        | undefined;
      const list = choice?.leitfabrikat ? [...fromList, choice.leitfabrikat] : fromList;
      const fromListKnown = knownFrom(list);
      const known = {
        hersteller: [...(fromListKnown.hersteller ?? []), ...(choice?.bekannt?.hersteller ?? [])],
        produkte: [...(fromListKnown.produkte ?? []), ...(choice?.bekannt?.produkte ?? [])],
      };
      const name = Array.isArray(instance.config.nennen)
        ? (instance.config.nennen as unknown[]).filter((n): n is string => typeof n === 'string')
        : [];
      const text = texts.map(
        (t): NeutralisedPayload => ({
          kind: 'neutralisiert',
          quelle: t.quelle,
          neutralisierung: neutralise(t.text, {
            bekannt: known,
            leitfabrikate: list,
            nennen: name,
            gleichwertig: equivalent(instance.config),
          }),
        }),
      );
      return { text };
    },

    /** Reports, never changes: the registry lets it produce `findings` only. */
    produktcheck: ({ instance, inputs }) => {
      const lv = valuesOf<GenerationResult>(inputs, 'lv');
      const results = valuesOf<ProposalResult>(inputs, 'positions');
      const positions =
        lv.length > 0
          ? lv.flatMap((entry) => entry.positions)
          : results.length > 0
            ? results.flatMap((r) =>
                r.proposals.map(
                  (p) =>
                    ({
                      key: p.key,
                      oz: `${p.titleKey}.${p.positionNumber}`,
                      title: p.titleKey,
                      unit: p.unit,
                      source: {
                        shortText: p.shortText,
                        longText: p.longText,
                        quantity: p.quantity,
                      },
                      unitPrice: p.unitPrice,
                      contributions: p.contributions,
                      skipped: p.skipped,
                      formula: p.formula,
                      overrides: {},
                      unlocked: {},
                      conflicts: {},
                      changes: {},
                      flags: {},
                    }) as Position,
                ),
              )
            : [...context.existing];
      if (positions.length === 0) throw new Error('Keine Positionen zum Prüfen angekommen.');
      const list = tagged<ReferenceProductsPayload>(valuesOf(inputs, 'products'), 'leitfabrikate').flatMap(
        (p) => p.liste,
      );
      const result = productCheck(positions, {
        ...(list.length > 0 ? { leitfabrikate: list } : {}),
        gleichwertig: equivalent(instance.config),
      });
      const payload: ProductCheckPayload = {
        kind: 'produktcheck',
        ergebnis: result,
        findings: result.befunde,
      };
      return { findings: [payload] };
    },

    /* ---------- Vorlagen ---------- */
    /**
     * Two LVs side by side. Candidates are the LV on the wire („Eigenes LV")
     * and the GAEB files the block holds (Vorlage before Fremd-LV). Exactly
     * two, or the config names them (`links`, `rechts`: a file name or
     * `lv`) — the first two of a longer list are not „the" two.
     */
    'lv-vergleich': ({ instance, inputs }) => {
      const candidates = new Map<string, () => ComparedLv>();
      const lv = valuesOf<GenerationResult>(inputs, 'lv');
      if (lv.length > 0) {
        candidates.set('lv', () =>
          lvStateFrom(
            context.lvName ?? 'Eigenes LV',
            lv.flatMap((e) => e.titles),
            lv.flatMap((e) => e.positions),
          ),
        );
      }
      const rank = (d: ModuleFile) => (d.rolle === 'vorlage' ? 0 : d.rolle === 'fremd' ? 1 : 2);
      for (const d of [...all(instance.id)].sort((a, b) => rank(a) - rank(b))) {
        candidates.set(d.name, () => lvStateFromFile(d));
      }
      const linksName = configText(instance.config, 'links');
      const rechtsName = configText(instance.config, 'rechts');
      let pair: [string, string];
      if (linksName !== undefined && rechtsName !== undefined) {
        pair = [linksName, rechtsName];
      } else if (candidates.size === 2) {
        pair = [...candidates.keys()] as [string, string];
      } else if (candidates.size < 2) {
        throw new Error(
          'Zum Vergleich braucht es zwei LVs (eigenes LV am Eingang und/oder GAEB-Dateien).',
        );
      } else {
        throw new Error(
          `${candidates.size} LVs vorhanden (${[...candidates.keys()].join(', ')}) — im Baustein links und rechts wählen.`,
        );
      }
      if (pair[0] === pair[1]) throw new Error('Links und rechts ist dasselbe LV.');
      const [links, rechts] = pair.map((name) => {
        const load = candidates.get(name);
        if (!load) throw new Error(`„${name}“ ist nicht geladen.`);
        return load();
      }) as [ComparedLv, ComparedLv];
      const comparison = compareLv(links, rechts, standardThresholds());
      const payload: LvComparisonPayload = {
        kind: 'lv-vergleich',
        vergleich: comparison,
        findings: comparison.pairs.filter((p) => p.status !== 'gleich'),
      };
      return { findings: [payload] };
    },

    /**
     * The selection (config `auswahl`, built with `markieren()`) becomes a
     * Gliederung: positions with an **empty quantity** (`mengeFehlt`), no
     * price, numbered by the mask (config `maske`, default 1.01.0010). The
     * `lv` block merges them like every other proposal.
     */
    'uebernehmen-bewerten': ({ instance }) => {
      const selection = instance.config.auswahl as Selection | undefined;
      if (!selection || !Array.isArray(selection.eintraege) || selection.eintraege.length === 0) {
        throw new Error('Noch keine Position markiert (übernehmen, prüfen, verwerfen).');
      }
      const name = Array.isArray(instance.config.nennen)
        ? (instance.config.nennen as unknown[]).filter((n): n is string => typeof n === 'string')
        : [];
      const structure = structureFrom(
        selection,
        configText(instance.config, 'maske') ?? STANDARD_OZ_MASK,
        {
          neutralise: neutraliserFor(equivalent(instance.config), name),
        },
      );
      if (structure.proposals.length === 0) {
        throw new Error(
          structure.messages[0] ??
            `Nichts zu übernehmen: ${structure.open.length} offen, ${structure.discarded} verworfen.`,
        );
      }
      const result: StructureResult = {
        kind: 'gliederung',
        gliederung: structure,
        titles: structure.titles.map((t) => ({ key: t.key, name: t.name })),
        proposals: structure.proposals.map((p) => ({
          key: p.key,
          titleKey: p.titleKey,
          titleName: p.titleName,
          positionNumber: p.positionNumber,
          unit: p.unit,
          shortText: p.shortText,
          longText: p.longText,
          quantity: 0,
          mengeFehlt: true,
          unitPrice: null,
          contributions: [],
          skipped: p.skipped,
          formula: p.formula,
        })),
        warnings: [
          ...structure.open.map((o) => ({
            kind: 'vorlage-offen',
            text: `${o.oz} ${o.kurztext}: ${o.reason}`,
            hint: 'Nicht übernommen, bis der Planer entscheidet.',
          })),
          ...structure.messages.map((m) => ({ kind: 'vorlage', text: m, hint: '' })),
        ],
      };
      return { positions: [result] };
    },

    /**
     * Positions an outside tool wrote (`lvstudio-positionen/1`, 0054). Every held file is read;
     * the proposals go to the `lv` block like any module's, so the merge — manual values, locks,
     * conflicts — is the one in core. A file that cannot be read stops the block with its reason;
     * a broken position inside a readable file is left out and named.
     */
    'positionen-aus-datei': ({ instance }) => {
      const files = all(instance.id);
      if (files.length === 0) throw new Error('Keine Positionsdatei im Baustein geladen.');
      const reports: PositionsFileReport[] = [];
      const titles = new Map<string, { key: string; name: string }>();
      const proposals: ProposalResult['proposals'][number][] = [];
      const warnings: ProposalResult['warnings'][number][] = [];
      const seen = new Set<string>();
      for (const file of files) {
        const r = readPositionsFile(textOf(file));
        if (!r.ok) throw new Error(`„${file.name}“: ${r.grund}`);
        const duplicate: string[] = [];
        for (const t of r.ergebnis.titles) if (!titles.has(t.key)) titles.set(t.key, t);
        for (const p of r.ergebnis.proposals) {
          if (seen.has(p.key)) {
            duplicate.push(p.key);
            continue;
          }
          seen.add(p.key);
          proposals.push(p);
        }
        warnings.push(
          ...r.ergebnis.warnings.map((w) => ({ ...w, text: `${file.name}: ${w.text}` })),
        );
        if (duplicate.length > 0)
          warnings.push({
            kind: 'extern-doppelt',
            text: `${file.name}: ${duplicate.length} Position(en) schon aus einer früheren Datei: ${duplicate.join(', ')}.`,
            hint: 'Die erste Datei gilt; die späteren Einträge sind nicht übernommen.',
          });
        reports.push({
          datei: file.name,
          werkzeug: r.werkzeug.version
            ? `${r.werkzeug.name} ${r.werkzeug.version}`
            : r.werkzeug.name,
          positionen: r.ergebnis.proposals.length - duplicate.length,
          verworfen: r.verworfen,
          ohneMengenzeilen: r.ohneMengenzeilen,
          doppelt: duplicate,
        });
      }
      if (proposals.length === 0)
        throw new Error('Die Positionsdatei enthält keine übernehmbare Position.');
      const result: PositionsFileResult = {
        kind: 'positionsdatei',
        berichte: reports,
        titles: [...titles.values()],
        proposals,
        warnings,
      };
      return { positions: [result] };
    },

    /* ---------- Mengen & Preise ---------- */
    /** Proposals only: applying one is `schaetzpreiseUebernehmen` in the store, as a manual EP. */
    schaetzpreise: async ({ instance, inputs }) => {
      const { titles, positions } = lvFrom(inputs, context);
      if (positions.length === 0) throw new Error('Kein LV angekommen.');
      const files = all(instance.id);
      // The office's Preisdatenbank is a price basis too (0051), unless the block says no.
      const db =
        instance.config.preisdatenbank === false ? null : context.state?.().priceDatabase;
      const fromDb = db
        ? asPriceApproaches(db, { nurBeauftragt: instance.config.nurBeauftragt === true, ...priceFilter(instance.config), projektIndex: projectIndex(context) })
        : [];
      if (files.length === 0 && fromDb.length === 0) {
        throw new Error(
          'Keine Preisbasis: weder eine Datei im Baustein noch Preise in der Preisdatenbank.',
        );
      }
      const rates: PriceApproach[] = [...fromDb];
      const report: Message[] = [];
      if (fromDb.length > 0) {
        report.push({
          art: 'info',
          text: `Preisdatenbank: ${fromDb.length} Preis(e)${instance.config.nurBeauftragt === true ? ' (nur beauftragte)' : ''} als Preisbasis.`,
        });
      }
      for (const d of files) {
        if (/\.x8\d$/i.test(d.name)) {
          const base = priceBasisFromLv(
            importGaeb(textOf(d), d.name),
            d.name.replace(/\.[^.]+$/, ''),
            null,
          );
          rates.push(...base.ansaetze);
          report.push(...base.bericht);
        } else {
          const r = await priceBasisFromFile(bytesOf(d), d.name);
          if (!r.ok) {
            report.push({ art: 'verworfen', text: `${d.name}: ${r.fehler}` });
            continue;
          }
          rates.push(...r.ergebnis.ansaetze);
          report.push(...r.ergebnis.bericht);
        }
      }
      // The index chain (4d3) also for the files loaded here, where their date is known (0063);
      // their Gewerk is the open Spur's.
      const { zielJahr: targetYear } = priceFilter(instance.config);
      const pIndex = projectIndex(context);
      const withIndex = db != null && targetYear !== null && indexSet(db.indizes, pIndex);
      if (db && withIndex && targetYear !== null) {
        let indexed = 0;
        for (let i = fromDb.length; i < rates.length; i += 1) {
          const a = rates[i] as PriceApproach;
          if (a.ep === null) continue;
          const ix = indexGone(db, a.ep, a.datum, targetYear, { gewerk: context.trade ?? null, projekt: pIndex });
          if (ix.indexiert) indexed += 1;
          rates[i] = { ...a, ep: ix.preis, epQuelle: a.ep, index: ix.text, gruppe: a.gruppe ?? a.quelle };
        }
        report.push({ art: 'info', text: `${indexed} Preis(e) aus den Dateien des Bausteins auf ${targetYear} indexiert (Indexkette).` });
      } else if (targetYear !== null) {
        report.push({ art: 'info', text: 'Kein Preisindex gewählt (Werkzeug Preisdatenbank) — Preise wie angeboten.' });
      }
      const factor = configNumberOrNull(instance.config, 'indexFaktor');
      if (factor != null && withIndex) {
        report.push({ art: 'unklar', text: 'Index und Indexfaktor sind beide gesetzt — die Preise sind zweimal angepasst. Eines davon ausschalten.' });
      }
      const lv = costsLv(positions, titles, context);
      const proposals = estimatedPrices([lv], rates, {
        indexFaktor: factor ?? null,
        auchMitPreis: instance.config.auchMitPreis === true,
      });
      const payload: EstimatedPricesPayload = {
        kind: 'schaetzpreise',
        block: instance.id,
        vorschlaege: proposals,
        auffaecherung: priceFan([lv], rates, { indexFaktor: factor ?? null }),
        ansaetze: rates.length,
        bericht: report,
      };
      return pricedLvOut(inputs, payload);
    },

    /**
     * LV against the Kostenberechnung that arrives on `costs`. The planner's
     * assignments win; proposals by Gewerk name are used and counted (0028).
     */
    kostenabgleich: ({ instance, inputs }) => {
      const costCalculations = tagged<CostCalculationPayload>(valuesOf(inputs, 'costs'), 'kostenberechnung');
      if (costCalculations.length === 0) {
        throw new Error(
          'Keine Kostenberechnung angekommen — „Kostenberechnung lesen“ davor schalten.',
        );
      }
      if (costCalculations.length > 1)
        throw new Error(`${costCalculations.length} Kostenberechnungen angekommen — eine wählen.`);
      const costCalculation = (costCalculations[0] as CostCalculationPayload).kb;
      const { titles, positions } = lvFrom(inputs, context);
      if (positions.length === 0) throw new Error('Kein LV angekommen.');
      const lv = costsLv(positions, titles, context);
      const proposals = proposeAssignment([lv], costCalculation);
      const assignment = assign(
        [lv],
        [...(context.costsAssignment ?? []), ...proposals.eintraege],
        costCalculation,
      );
      const rules: CostRules = defaultRules();
      const toleranz = configNumberOrNull(instance.config, 'toleranzProzent');
      if (toleranz !== undefined) {
        rules.toleranzProzent = { ...rules.toleranzProzent, value: toleranz, source: 'planer' };
      }
      const comparison = costCheck(costCalculation, assignment, rules);
      const lead = instance.config.leitpositionen;
      const leadPositions =
        lead && typeof lead === 'object'
          ? Object.fromEntries(Object.entries(lead as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'))
          : {};
      const payload: CostCheckPayload = {
        kind: 'kostenabgleich',
        abgleich: comparison,
        kennwerte: keyFigureComparison(costCalculation, assignment, { leitpositionen: leadPositions, regeln: rules, eigeneRegeln: ownComparisonRules(instance.config.eigeneVergleichsregeln) }),
        vorschlaege: proposals,
        findings: comparison.befunde,
      };
      return { findings: [payload] };
    },

    /* ---------- Export ---------- */
    /**
     * One AVA file against the LV. Options (`optionen`: preise/mengen/texte,
     * default prices only) and per-row decisions (`entscheidungen`) are block
     * config; the payload carries what applying *would* do. Prices that are
     * the planner's (`preisSperren` of core) become conflicts.
     */
    'ava-rueckimport': ({ instance, inputs }) => {
      const file = a(instance.id, instance.config, 'AVA-Datei (X82/X84/X86)');
      const read = readAvaFile(textOf(file), file.name);
      if (!read.ok) throw new Error(read.fehler);
      const { positions } = lvFrom(inputs, context);
      if (positions.length === 0) throw new Error('Kein LV zum Abgleich vorhanden.');
      // Pairs the planner confirmed for this file earlier (0064 B); the file name is the source.
      const saved = (context.state?.().assignments ?? []).filter((g) => g.quelle === read.datei.dateiName);
      const comparison = rueckimportVergleiche(positions, read.datei, saved);
      const preview = apply({
        lvPositionen: positions,
        vergleich: comparison,
        optionen: (instance.config.optionen ?? {}) as Partial<ReimportOptions>,
        entscheidungen: (instance.config.entscheidungen ?? {}) as Record<
          string,
          RueckimportEntscheidung
        >,
        jetzt: context.now?.() ?? new Date().toISOString(),
        preisSperren: priceLocks(positions),
      });
      const payload: ReimportPayload = {
        kind: 'rueckimport',
        block: instance.id,
        datei: read.datei,
        vergleich: comparison,
        vorschau: preview,
        findings: preview.konflikte,
      };
      return { findings: [payload] };
    },

    /**
     * Several offers side by side; the bidder's name is the planner's (`rolle` or config `bieter`).
     * Beside the offers: the budget file the planner marked (`config.budget`), the office's earlier
     * prices (Preisdatenbank, unless `config.referenz === false`) and the band around both.
     */
    preisspiegel: async ({ instance, inputs }) => {
      const budgetName = typeof instance.config.budget === 'string' ? instance.config.budget : null;
      const files = all(instance.id).filter((d) => d.name !== budgetName);
      if (files.length === 0) throw new Error('Keine Angebote (X84) im Baustein geladen.');
      const names = (instance.config.bieter ?? {}) as Record<string, string>;
      // Discounts typed by the planner, per bidder (0063); from the X84 only once checked against the XSD.
      const discounts = (instance.config.nachlaesse ?? {}) as Record<string, Partial<Discount>>;
      const countOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
      const bids = files.map((d, i) => {
        const read = readAvaFile(textOf(d), d.name);
        if (!read.ok) throw new Error(`${d.name}: ${read.fehler}`);
        const bidder = bidderLabel(d, i, names);
        const n = discounts[bidder];
        const discount: Discount | undefined = n
          ? { prozent: countOrNull(n.prozent), betrag: countOrNull(n.betrag), skontoProzent: countOrNull(n.skontoProzent), skontoTage: countOrNull(n.skontoTage), quelle: 'hand' }
          : undefined;
        const assignments = (context.state?.().assignments ?? []).filter((g) => g.quelle === bidder);
        return { bieter: bidder, datei: read.datei, zuordnungen: assignments, ...(discount ? { nachlass: discount } : {}) };
      });
      const { titles, positions } = lvFrom(inputs, context);
      if (positions.length === 0) throw new Error('Kein LV zum Vergleich vorhanden.');
      const budgetFile = budgetName ? all(instance.id).find((d) => d.name === budgetName) : undefined;
      const budget = budgetFile ? await budgetPrices(budgetFile) : null;
      const db = instance.config.referenz === false ? null : context.state?.().priceDatabase;
      const reference =
        db && db.eintraege.length > 0
          ? referencePrices(
              estimatedPrices([costsLv(positions, titles, context)], asPriceApproaches(db, { ...priceFilter(instance.config), projektIndex: projectIndex(context) }), {
                auchMitPreis: true,
              }),
            )
          : null;
      const band = instance.config.bezugsBand as BandValue | undefined;
      const payload: BidComparisonPayload = {
        kind: 'preisspiegel',
        spiegel: bidComparison(positions, bids, defaultOutlierRule(), {
          budget,
          budgetQuelle: budgetFile?.name ?? null,
          referenz: reference,
          bezugsBand: band && 'value' in band ? band : defaultReferenceBand(),
        }),
      };
      return { prices: [payload] };
    },

    /**
     * „In Preisdatenbank übernehmen": reads the prices a Preisspiegel hands on (PRS) and says
     * what would go in, per bidder. **Writes nothing** — the click does (`preiseInDatenbankUebernehmen`).
     */
    'preisdatenbank-uebernehmen': ({ instance, inputs }) => {
      const mirror = tagged<BidComparisonPayload>(valuesOf(inputs, 'prices'), 'preisspiegel').map((p) => p.spiegel);
      if (mirror.length === 0) {
        throw new Error('Kein Preisspiegel angekommen — den Ausgang „Preise“ eines Preisspiegels anschließen.');
      }
      const z = context.state?.();
      const s = context.stack?.() ?? null;
      const trade = context.trade ?? null;
      const lotConfig = typeof instance.config.los === 'string' && instance.config.los.trim() !== '' ? instance.config.los.trim() : null;
      const award: AwardInfo = {
        projekt: s?.name ?? z?.project?.name ?? context.lvName ?? 'ohne Projekt',
        los: lotConfig ?? s?.trades.find((g) => trade !== null && g.name === trade)?.lot ?? null,
        gewerk: trade,
      };
      const bidDate = (instance.config.angebotsdatum ?? {}) as Record<string, string | null>;
      const lv = lvFrom(inputs, context).positions.map((p) => ({ oz: p.oz, kurztext: shortTextOf(p), langtext: longTextOf(p) || null }));
      const intakes = mirror.flatMap((sp) =>
        fromBidComparison(sp, { vergabe: award, angebotsdatum: bidDate, jetzt: context.now?.() ?? new Date().toISOString(), lv }),
      );
      const { aufnahmen: _alle, ...preview } = bidComparisonPreview(z?.priceDatabase ?? emptyPriceDatabase(), intakes);
      const payload: PriceAdoptionPayload = { kind: 'preisuebernahme', block: instance.id, vergabe: award, aufnahmen: intakes, vorschau: preview };
      return { list: [payload] };
    },

    /* ---------- Lese-LV ---------- */
    'pdf-kommentare': async ({ instance }) => {
      const file = a(instance.id, instance.config, 'PDF- oder Anmerkungsdatei');
      const r = await readComments(
        file,
        context.existing.filter((p) => !p.flags.isRemoved).map((p) => p.oz),
      );
      if (!r.ok) throw new Error(r.fehler);
      const payload: CommentsPayload = {
        kind: 'kommentare',
        datei: file.name,
        kommentare: r.ergebnis.kommentare,
        bericht: r.ergebnis.bericht,
      };
      return { notes: [payload] };
    },

    /** Existing rows keep Nr, answer and status; the same comment twice is not added twice. */
    hinweistabelle: ({ inputs }) => {
      const comments = tagged<CommentsPayload>(valuesOf(inputs, 'notes'), 'kommentare').flatMap(
        (p) => p.kommentare,
      );
      if (comments.length === 0 && (context.hints ?? []).length === 0) {
        throw new Error('Keine Kommentare angekommen.');
      }
      const r = hintTable(comments, {
        spur: context.track ?? null,
        positionen: context.existing,
        bestehend: context.hints ?? [],
      });
      const payload: HintsPayload = { kind: 'hinweise', zeilen: r.zeilen, bericht: r.bericht };
      return { notes: [payload] };
    },

    /** The target per open row; marking one done is the planner's (`hinweisEingearbeitet`). */
    einarbeiten: ({ inputs }) => {
      const arrived = tagged<HintsPayload>(valuesOf(inputs, 'notes'), 'hinweise').flatMap(
        (p) => p.zeilen,
      );
      const rows = arrived.length > 0 ? arrived : [...(context.hints ?? [])];
      if (rows.length === 0) throw new Error('Keine Hinweistabelle angekommen.');
      const targets = incorporateTargets(rows);
      const payload: IncorporatePayload = { kind: 'einarbeiten', ziele: targets, findings: targets };
      return { findings: [payload] };
    },
  };
}

/* ---------------- results reachable from the store ---------------- */

/** Everything the module blocks of the last run produced, for the UI. Empty lists: did not run. */
export interface ModuleResults extends M3Results {
  herstellertexte: ManufacturerText[];
  leitfabrikate: ReferenceProductsPayload[];
  neutralisierungen: NeutralisedPayload[];
  produktchecks: ProductCheckResult[];
  vergleiche: LvComparison[];
  gliederungen: Structure[];
  /** Reports of the „Positionen aus Datei" blocks (0054). */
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
  // Every payload is tagged, so the results are read from all table-like kinds at once; since 0058
  // prices, costs, notes, products and registers have their own wires, and a block without an
  // output port (a viewer, the Vergabeterminplan) still hands its result over on `list`.
  const list = [...all('list'), ...all('prices'), ...all('costs'), ...all('notes'), ...all('products'), ...all('register')];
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
    leitfabrikate: tagged<ReferenceProductsPayload>(list, 'leitfabrikate'),
    neutralisierungen: tagged<NeutralisedPayload>(text, 'neutralisiert'),
    produktchecks: tagged<ProductCheckPayload>(findings, 'produktcheck').map((p) => p.ergebnis),
    vergleiche: tagged<LvComparisonPayload>(findings, 'lv-vergleich').map((p) => p.vergleich),
    gliederungen: tagged<StructureResult>(all('positions'), 'gliederung').map(
      (p) => p.gliederung,
    ),
    positionsdateien: tagged<PositionsFileResult>(all('positions'), 'positionsdatei').map(
      (p) => p.berichte,
    ),
    kostenberechnungen: tagged<CostCalculationPayload>(list, 'kostenberechnung'),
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

/** The own comparison rules kept in the block config (item 5, 03.11.2026); malformed rows are dropped. */
function ownComparisonRules(raw: unknown): { kg: string; leitWort: string; notiz?: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (r): r is { kg: string; leitWort: string; notiz?: string } =>
      typeof r === 'object' && r !== null && typeof (r as { kg?: unknown }).kg === 'string' && typeof (r as { leitWort?: unknown }).leitWort === 'string',
  );
}
