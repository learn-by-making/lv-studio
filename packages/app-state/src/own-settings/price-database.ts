/**
 * Preisdatenbank: the store side of `packages/preisdatenbank`.
 *
 * The database belongs to the own settings, not to a project: it lives in this
 * browser (`localStorage`, key `lv-studio:preisdatenbank`, a memory fallback
 * where there is none) and travels as a `lvstudio-preisdatenbank/2` file — to
 * back it up, or into the office folder for the team. Nothing leaves the
 * machine otherwise.
 *
 * It fills itself: after a run, every „Preisspiegel" block whose config
 * `preisdatenbank` is not `false` hands its offers over (the same file twice
 * is one source, so a second run adds nothing). The demo loader switches that
 * off for its blocks — fictional prices in the office's own database would be
 * the worst kind of data, plausible and wrong. „Beispiel ansehen" shows a
 * demo database that is never saved.
 *
 * The block „In Preisdatenbank übernehmen" writes only on the planner's click
 * (`preiseInDatenbankUebernehmen`), into the project log as well. The index chain: the own
 * series, the Standard and the Gewerk assignment live here; the project's part (Projekt · Gewerk,
 * Projekt · Bauwerksart) lives in the stack, `werkzeuge.preisindex` — no schema change.
 */
import { sha256, sha256Text } from '@lv-studio/archive';
import { appendLog } from '@lv-studio/core';
import { importGaeb } from '@lv-studio/gaeb';
import { readTables } from '@lv-studio/kosten';
import { longTextOf, type Position, shortTextOf } from '@lv-studio/lv-model';
import {
  type Ingest,
  fromBid,
  fromBidComparisonTable,
  assignTrade,
  add,
  type IndexSeries,
  type LvRow,
  emptyPriceDatabase,
  type PriceDatabaseData,
  type ProjectIndexChoice,
  readPriceDatabase,
  adoptBidComparison,
  readProjectIndexChoice,
  removeSeries,
  setSeries,
  priceDatabaseText,
  priceLevelFromName,
  priceLevelFromTable,
  type PriceSource,
  changeSource,
  removeSource,
  merge,
  setSurcharge,
} from '@lv-studio/preisdatenbank';
import {
  type PrintLayout,
  type PrintMarks,
  type PrintColumns,
  readAvaFile,
  bidComparisonOutlierPrint,
  bidComparisonPrint,
} from '@lv-studio/rueckimport';
import { withLog, type ProjectStack } from '@lv-studio/stapel';
import { tableToCsv, tableToPdf, tableToXlsx } from '@lv-studio/wandler';
import { allBlocks, blockOf } from '@lv-studio/workflow';
import type { Read, SetState } from '../areas/typen.js';
import type { BlockFile } from '../runners.js';
import { bidderLabel } from '../module-results.js';
import { roleFilesInto } from '../offers.js';

export const PRICE_DATABASE_KEY = 'lv-studio:preisdatenbank';

/** The demo folder in `beispiele/` (fictional awards, `vergaben.json` names them). */
export const EXAMPLE_FOLDER = 'preisdatenbank';

let inTheStorage: string | null = null;

/** While a demo loads, nothing goes into the own database — whatever its blocks say. */
let pause = 0;

/**
 * Pause and resume the take-over (the demo loader, around its loading). Two plain
 * calls rather than a wrapper: a wrapper adds ticks to the load, and the layouts'
 * first Spur depends on when the load ends.
 */
export function priceDatabasePause(on: boolean): void {
  pause = Math.max(0, pause + (on ? 1 : -1));
}

function storage(): Storage | null {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

export function priceDatabaseFromStorage(): { db: PriceDatabaseData; meldung: string | null } {
  let text: string | null = inTheStorage;
  try {
    text = storage()?.getItem(PRICE_DATABASE_KEY) ?? inTheStorage;
  } catch {
    // A locked-down browser: the session copy is all there is.
  }
  if (!text) return { db: emptyPriceDatabase(), meldung: null };
  const r = readPriceDatabase(text);
  if (!r.ok) {
    return { db: emptyPriceDatabase(), meldung: `Gespeicherte Preisdatenbank nicht lesbar: ${r.fehler}` };
  }
  return {
    db: r.db,
    meldung: r.verworfen > 0 ? `${r.verworfen} gespeicherte Einträge waren unvollständig und fehlen.` : null,
  };
}

/** `null` when saved; else why not (a full browser store says so, it does not drop prices). */
function save(db: PriceDatabaseData): string | null {
  const text = priceDatabaseText(db);
  inTheStorage = text;
  try {
    storage()?.setItem(PRICE_DATABASE_KEY, text);
    return null;
  } catch {
    return 'Der Browserspeicher ist voll: die Preisdatenbank gilt nur bis zum Schließen. Bitte als Datei sichern.';
  }
}

export interface PriceResult {
  ok: boolean;
  text: string;
  created?: number;
}

export interface PriceIntakeInput {
  datei: { name: string; inhalt: Uint8Array | string };
  projekt: string;
  gewerk: string | null;
  /** Required for an X84/X86 (the file names no bidder). */
  bieter?: string;
  /** `JJJJ-MM-TT`; default from the file name, else unknown. */
  preisstand?: string | null;
  /** An LV beside a Preisspiegel table (X81/X83/X84 or a short-text list xlsx/csv). */
  lv?: { name: string; inhalt: Uint8Array | string };
  /** Column key → bidder, where the headings name none. */
  bieterSpalten?: Record<string, string>;
}

export type BidComparisonFormat = 'pdf' | 'xlsx' | 'csv';

export type BidComparisonFile =
  | { ok: true; name: string; content: Uint8Array | string }
  | { ok: false; reason: string };

/** Which Preisspiegel print: the whole spiegel, or only the outliers. */
export type BidComparisonPrintKind = 'spiegel' | 'ausreisser';

export interface BidComparisonPrintChoice {
  art?: BidComparisonPrintKind;
  /** Indexes into the bidders; default all. */
  bieter?: readonly number[];
  marken?: Partial<PrintMarks>;
  /** The Rangfolge row (default on). */
  wertung?: boolean;
}

export interface PriceDatabaseState {
  priceDatabase: PriceDatabaseData;
  /** Storage problem or unreadable saved copy; `null` = fine. */
  priceDatabaseMessage: string | null;
  /** The demo database is shown: nothing is saved while it is. */
  priceDatabaseExample: boolean;
  pricesTake: (e: PriceIntakeInput) => Promise<PriceResult>;
  /** The offers of the Preisspiegel blocks of the open Spur; `still`: no toast when nothing is new. */
  pricesFromBidComparison: (options?: { still?: boolean }) => Promise<PriceResult>;
  priceSourceRemove: (id: string) => PriceResult;
  priceSourceChange: (id: string, details: Partial<Pick<PriceSource, 'preisstand' | 'projekt' | 'gewerk'>>) => PriceResult;
  priceSurchargeSet: (award: { projekt: string; gewerk: string | null }, bidder: string | null) => PriceResult;
  priceSynonymsSet: (groups: string[][]) => PriceResult;
  /** Index series into the own settings (typed, or every series of a Destatis file); same key replaces. */
  priceIndexRowsSet: (rows: IndexSeries[]) => PriceResult;
  priceIndexRowRemove: (key: string) => PriceResult;
  /** eigener Standard-Index; `null` = none. */
  priceIndexStandardSet: (key: string | null) => PriceResult;
  /** eigene Einstellung · Gewerk; `null` takes it back. */
  priceIndexTradeSet: (trade: string, key: string | null) => PriceResult;
  /** Projekteinstellungen of the chain, in the stack: Bauwerksart and Projekt · Gewerk. */
  projectIndexSet: (change: { bauwerksart?: string | null; trade?: { name: string; key: string | null } }) => PriceResult;
  /**
   * The click of „In Preisdatenbank übernehmen": what its last run prepared goes in, bidders
   * already in are reported, not doubled; one line in the project log. Never called by a run.
   */
  pricesInDatabaseAdopt: (blockId: string) => PriceResult;
  /** Everything out (the UI asks first and offers the file before). Not while the demo is shown. */
  priceDatabaseClear: () => PriceResult;
  /** The whole database as a file (backup, team folder). */
  priceDatabaseFile: () => { name: string; content: string };
  /** A database file merged into this one (by checksum; awards reported, never overwritten). */
  priceDatabaseRead: (text: string) => PriceResult;
  /** dateien: the same demo map ladeBeispiel takes (folder preisdatenbank/). Never saved. */
  priceDatabaseExampleShow: (
    on: boolean,
    files?: Readonly<Record<string, Uint8Array | string>>,
  ) => Promise<PriceResult>;
  /** The open Preisspiegel for print or a spreadsheet: columns, bidders, marks, or only the outliers. */
  bidComparisonFile: (
    layout: PrintLayout,
    format: BidComparisonFormat,
    columns?: Partial<PrintColumns>,
    choice?: BidComparisonPrintChoice,
  ) => BidComparisonFile;
  /**
   * A budget file (priced GAEB, or a table with OZ and EP) into the Preisspiegel block, marked as
   * the budget — it is no offer and never goes into the Preisdatenbank. Replaces an earlier one.
   */
  bidComparisonBudgetLoad: (file: BlockFile) => Promise<PriceResult>;
  bidComparisonBudgetRemove: () => PriceResult;
}

/** The project's part of the index chain, from a stack; empty without one. */
export function projectIndexFrom(stack: ProjectStack | null | undefined): ProjectIndexChoice | null {
  return stack ? readProjectIndexChoice(stack.tools.priceIndex) : null;
}

function textFrom(content: Uint8Array | string): string {
  return typeof content === 'string' ? content : new TextDecoder('utf-8').decode(content);
}

function bytesFrom(content: Uint8Array | string): Uint8Array {
  return typeof content === 'string' ? new TextEncoder().encode(content) : content;
}

async function checksum(content: Uint8Array | string): Promise<string> {
  return typeof content === 'string' ? sha256Text(content) : sha256(content);
}

const GAEB = /\.(x8[1-6]|d8[1-6])$/i;

/** An LV beside a Preisspiegel → rows by OZ: a GAEB file, or a short-text list. */
async function lvRows(lv: { name: string; inhalt: Uint8Array | string }): Promise<LvRow[] | { fehler: string }> {
  if (GAEB.test(lv.name)) {
    try {
      const g = importGaeb(textFrom(lv.inhalt), lv.name);
      const missing = new Set(g.missingQuantity);
      return g.positions.map((p) => ({
        oz: p.oz,
        kurztext: shortTextOf(p),
        langtext: longTextOf(p) || null,
        einheit: p.unit || null,
        menge: missing.has(p.key) ? null : p.source.quantity,
      }));
    } catch (error) {
      return { fehler: `${lv.name}: ${error instanceof Error ? error.message : 'unlesbar'}` };
    }
  }
  const r = await readTables<'oz' | 'kurztext' | 'langtext' | 'einheit' | 'menge'>(
    bytesFrom(lv.inhalt),
    lv.name,
    {
      oz: ['oz', 'pos', 'pos_nr', 'position', 'ordnungszahl'],
      kurztext: ['kurztext', 'bezeichnung', 'leistung', 'text'],
      langtext: ['langtext', 'beschreibung'],
      einheit: ['einheit', 'eh', 'me'],
      menge: ['menge', 'vordersatz'],
    },
    ['oz', 'kurztext'],
  );
  if (!r.ok) return { fehler: `${lv.name}: ${r.fehler}` };
  const t = r.ergebnis[0];
  if (!t) return { fehler: `${lv.name}: leer` };
  const key = (label: RegExp) => t.spalten.find((s) => label.test(s.label))?.key;
  const oz = key(/^(oz|pos|position|ordnungszahl)/i);
  const short = key(/^(kurztext|bezeichnung|leistung|text)/i);
  if (!oz || !short) return { fehler: `${lv.name}: Spalten OZ und Kurztext nicht gefunden.` };
  const long = key(/^(langtext|beschreibung)/i);
  const anyway = key(/^(einheit|eh|me)$/i);
  const quantity = key(/^(menge|vordersatz)/i);
  return t.zeilen.flatMap((z) => {
    const o = z[oz];
    const k = z[short];
    if (o == null || k == null) return [];
    const m = quantity ? z[quantity] : null;
    return [
      {
        oz: String(o),
        kurztext: String(k),
        langtext: long && z[long] != null ? String(z[long]) : null,
        einheit: anyway && z[anyway] != null ? String(z[anyway]) : null,
        menge: typeof m === 'number' ? m : null,
      },
    ];
  });
}

function lvFromPositions(positions: readonly Position[]): LvRow[] {
  return positions
    .filter((p) => !p.flags.isRemoved)
    .map((p) => ({ oz: p.oz, kurztext: shortTextOf(p), langtext: longTextOf(p) || null, einheit: p.unit || null }));
}

export function priceDatabaseActions(set: SetState, get: Read): PriceDatabaseState {
  const saved = priceDatabaseFromStorage();
  const now = () => new Date().toISOString();

  /** Every change goes through here: saved unless the demo is shown. */
  function setDb(db: PriceDatabaseData): void {
    if (get().priceDatabaseExample) {
      set({ priceDatabase: db });
      return;
    }
    set({ priceDatabase: db, priceDatabaseMessage: save(db) });
  }

  function award(): { projekt: string; gewerk: string | null } {
    const s = get();
    return {
      projekt: s.stackAccess?.read()?.name ?? s.project?.name ?? 'ohne Projekt',
      gewerk: s.trackContext?.trade ?? (s.project?.info.gewerk || null),
    };
  }

  /**
   * Which database is shown: counted up on every switch between the own one
   * and the demo. Reading a file takes time; an intake that started under one
   * and ends under the other is dropped — otherwise demo prices land in the
   * own database, or an own file in a demo that is thrown away.
   */
  let view = 0;

  /** lvDirekt: the open Spur's LV, when the offers come from its Preisspiegel. */
  async function take(e: PriceIntakeInput, lvDirect: LvRow[] = []): Promise<PriceResult> {
    const start = view;
    const a = await read(e, lvDirect);
    if ('ok' in a) return a;
    if (start !== view) {
      return { ok: false, text: `${e.datei.name}: Ansicht gewechselt, während die Datei gelesen wurde — nicht aufgenommen. Bitte erneut.` };
    }
    const r = add(get().priceDatabase, a);
    setDb(r.db);
    return { ok: true, text: r.text, created: r.neu };
  }

  async function read(e: PriceIntakeInput, lvDirect: LvRow[]): Promise<Ingest | PriceResult> {
    const k = {
      pruefsumme: await checksum(e.datei.inhalt),
      datei: e.datei.name,
      projekt: e.projekt.trim() || 'ohne Projekt',
      gewerk: e.gewerk?.trim() || null,
      preisstand: e.preisstand ?? priceLevelFromName(e.datei.name),
      jetzt: now(),
    };
    let lv: LvRow[] = lvDirect;
    if (e.lv) {
      const r = await lvRows(e.lv);
      if ('fehler' in r) return { ok: false, text: r.fehler };
      lv = r;
    }
    if (GAEB.test(e.datei.name)) {
      const bidder = e.bieter?.trim();
      if (!bidder) return { ok: false, text: `${e.datei.name}: Bieter angeben — die Datei nennt keinen.` };
      const read = readAvaFile(textFrom(e.datei.inhalt), e.datei.name);
      if (!read.ok) return { ok: false, text: `${e.datei.name}: ${read.fehler}` };
      return fromBid(read.datei, bidder, k, lv);
    }
    if (/\.(xlsx|csv)$/i.test(e.datei.name)) {
      const r = await readTables(bytesFrom(e.datei.inhalt), e.datei.name, { oz: ['oz', 'pos', 'position'] }, []);
      if (!r.ok) return { ok: false, text: `${e.datei.name}: ${r.fehler}` };
      const t = r.ergebnis[0];
      if (!t) return { ok: false, text: `${e.datei.name}: kein Blatt lesbar.` };
      // The price level from the table itself where the name gave none; without one the
      // source is marked and the planner is asked for year and quarter.
      const fromTable = k.preisstand === null ? priceLevelFromTable(t) : null;
      const x = fromBidComparisonTable(t, fromTable ? { ...k, preisstand: fromTable.preisstand } : k, lv, e.bieterSpalten ? { bieterSpalten: e.bieterSpalten } : {});
      if ('fehler' in x) return { ok: false, text: x.fehler };
      if (fromTable) x.quelle.bericht.push(`Preisstand ${fromTable.preisstand} aus ${fromTable.woher}`);
      return x;
    }
    return {
      ok: false,
      text: `${e.datei.name}: gelesen werden X84/X86 und Preisspiegel als xlsx oder csv (ein PDF noch nicht).`,
    };
  }

  return {
    priceDatabase: saved.db,
    priceDatabaseMessage: saved.meldung,
    priceDatabaseExample: false,

    pricesTake: (e) => take(e),

    pricesFromBidComparison: async (options = {}) => {
      if (pause > 0) return { ok: true, created: 0, text: 'Beispiel lädt — keine Übernahme' };
      const s = get();
      const blocks = allBlocks(s.workflow)
        .map((f) => f.block)
        .filter((b) => b.definition === 'preisspiegel' && b.config.preisdatenbank !== false);
      const lv = lvFromPositions(s.project?.positions ?? []);
      const { projekt: project, gewerk: trade } = award();
      let created = 0;
      const texts: string[] = [];
      for (const b of blocks) {
        const names = (b.config.bieter ?? {}) as Record<string, string>;
        // The budget file is the planner's own estimate, not an offer.
        // NE14: the offers at IN (Rolle Angebot) first, then those an older project's block still holds.
        const atIn = roleFilesInto(s.workflow, s.blockFiles, b.id, 'angebot');
        const held = (s.blockFiles[b.id] ?? []).filter((d) => d.name !== b.config.budget && !atIn.some((x) => x.name === d.name));
        const files: BlockFile[] = [...atIn, ...held];
        for (const [i, d] of files.entries()) {
          const bidder = bidderLabel(d, i, names);
          const r = await take({ datei: d, projekt: project, gewerk: trade, bieter: bidder }, lv);
          if (r.ok && (r.created ?? 0) > 0) {
            created += r.created ?? 0;
            texts.push(r.text);
          }
        }
      }
      if (created > 0 || !options.still) {
        get().toast(
          created > 0 ? `${created} Preis(e) in die Preisdatenbank übernommen` : 'Keine neuen Preise für die Preisdatenbank',
          texts.join(' · ') || undefined,
        );
      }
      return { ok: true, created, text: created > 0 ? texts.join(' · ') : 'nichts Neues' };
    },

    priceSourceRemove: (id) => {
      const r = removeSource(get().priceDatabase, id);
      setDb(r.db);
      return { ok: true, text: r.text };
    },

    priceSourceChange: (id, details) => {
      const r = changeSource(get().priceDatabase, id, details);
      if (r.db === get().priceDatabase) return { ok: false, text: r.text };
      setDb(r.db);
      return { ok: true, text: r.text };
    },

    priceSurchargeSet: (v, bidder) => {
      const r = setSurcharge(get().priceDatabase, v, bidder, now());
      setDb(r.db);
      return { ok: true, text: r.text };
    },

    priceSynonymsSet: (groups) => {
      const clean = groups.map((g) => g.map((w) => w.trim()).filter(Boolean)).filter((g) => g.length > 1);
      setDb({ ...get().priceDatabase, synonyme: clean });
      return { ok: true, text: `${clean.length} Synonymgruppe(n).` };
    },

    priceIndexRowsSet: (rows) => {
      const gut = rows.filter((r) => r.name.trim() !== '' && Object.keys(r.werte).length > 0);
      if (gut.length === 0) return { ok: false, text: 'Keine Indexwerte — nichts übernommen.' };
      const db = get().priceDatabase;
      const indices = setSeries(db.indizes, gut);
      setDb({ ...db, indizes: indices });
      const standard = indices.standard && indices.standard !== db.indizes.standard ? ' · als Standard gesetzt' : '';
      return {
        ok: true,
        text:
          gut.length === 1
            ? `${(gut[0] as IndexSeries).name}: ${Object.keys((gut[0] as IndexSeries).werte).length} Indexwert(e)${standard}.`
            : `${gut.length} Indexreihen übernommen${standard}.`,
      };
    },

    priceIndexRowRemove: (key) => {
      const db = get().priceDatabase;
      const row = db.indizes.reihen.find((r) => r.schluessel === key);
      if (!row) return { ok: false, text: 'Reihe nicht in den eigenen Einstellungen.' };
      const r = removeSeries(db.indizes, key);
      setDb({ ...db, indizes: r.ein });
      const what = [db.indizes.standard === key ? 'Standard' : '', r.geloest.length > 0 ? `Gewerk ${r.geloest.join(', ')}` : ''].filter(Boolean);
      return { ok: true, text: `${row.name} entfernt${what.length > 0 ? ` — nicht mehr gesetzt: ${what.join(', ')}` : ''}.` };
    },

    priceIndexStandardSet: (key) => {
      const db = get().priceDatabase;
      const row = key === null ? null : db.indizes.reihen.find((r) => r.schluessel === key);
      if (key !== null && !row) return { ok: false, text: 'Reihe nicht in den eigenen Einstellungen.' };
      setDb({ ...db, indizes: { ...db.indizes, standard: key } });
      return { ok: true, text: row ? `Standard-Index: ${row.name}.` : 'Kein Standard-Index — ohne Gewerkereihe Preise wie angeboten.' };
    },

    priceIndexTradeSet: (trade, key) => {
      const db = get().priceDatabase;
      if (trade.trim() === '') return { ok: false, text: 'Gewerk angeben.' };
      const row = key === null ? null : db.indizes.reihen.find((r) => r.schluessel === key);
      if (key !== null && !row) return { ok: false, text: 'Reihe nicht in den eigenen Einstellungen.' };
      setDb({ ...db, indizes: { ...db.indizes, gewerke: assignTrade(db.indizes.gewerke, trade, key) } });
      return { ok: true, text: row ? `${trade.trim()}: Reihe ${row.name} (eigene Einstellung).` : `${trade.trim()}: keine eigene Gewerkereihe.` };
    },

    projectIndexSet: (change) => {
      const z = get().stackAccess;
      if (!z) return { ok: false, text: 'Kein Projekt geöffnet — Projekteinstellungen gehören zu einem Projekt.' };
      const rows = get().priceDatabase.indizes.reihen;
      const name = (k: string | null) => (k === null ? 'keine' : (rows.find((r) => r.schluessel === k)?.name ?? k));
      let text = '';
      const error = z.change((s, w) => {
        const old = readProjectIndexChoice(s.tools.priceIndex);
        const created: ProjectIndexChoice = {
          bauwerksart: change.bauwerksart !== undefined ? change.bauwerksart : old.bauwerksart,
          gewerke: change.trade ? assignTrade(old.gewerke, change.trade.name, change.trade.key) : old.gewerke,
        };
        text =
          change.trade !== undefined
            ? `Preisindex Projekteinstellung · Gewerk ${change.trade.name}: ${name(change.trade.key)}`
            : `Preisindex Projekteinstellung · Bauwerksart: ${name(created.bauwerksart)}`;
        return withLog({ ...s, tools: { ...s.tools, priceIndex: created } }, w, text);
      });
      return error ? { ok: false, text: error } : { ok: true, text: `${text}.` };
    },

    pricesInDatabaseAdopt: (blockId) => {
      const s = get();
      if (s.priceDatabaseExample) return { ok: false, text: 'Das Beispiel wird gezeigt — nichts übernommen. Erst zur eigenen Preisdatenbank zurück.' };
      if (pause > 0) return { ok: false, text: 'Beispiel lädt — nichts übernommen.' };
      const p = s.moduleResults.preisuebernahmen.filter((x) => x.block === blockId).at(-1);
      if (!p) return { ok: false, text: 'Der Baustein ist noch nicht gelaufen: erst ein LV oder einen Preisspiegel anschließen und neu rechnen.' };
      const r = adoptBidComparison(s.priceDatabase, p.aufnahmen);
      if (r.neu > 0) setDb(r.db);
      const head = `In Preisdatenbank übernommen: ${r.neu} Preis(e)`;
      const text = [head, ...r.zeilen].join(' · ');
      const project = get().project;
      if (project) set({ project: { ...project, log: appendLog(project.log, 'edit', text, now()) }, dirty: true, saved: false });
      return { ok: r.neu > 0, created: r.neu, text };
    },

    priceDatabaseClear: () => {
      if (get().priceDatabaseExample) return { ok: false, text: 'Das Beispiel wird ohnehin nicht gespeichert.' };
      const n = get().priceDatabase.eintraege.length;
      setDb(emptyPriceDatabase());
      return { ok: true, text: `Preisdatenbank geleert (${n} Preis(e)).` };
    },

    priceDatabaseFile: () => ({
      name: `Preisdatenbank_${now().slice(0, 10)}.lvpreise.json`,
      content: priceDatabaseText(get().priceDatabase),
    }),

    priceDatabaseRead: (text) => {
      const r = readPriceDatabase(text);
      if (!r.ok) return { ok: false, text: r.fehler };
      const m = merge(get().priceDatabase, r.db);
      setDb(m.db);
      const extra = [
        ...(r.verworfen > 0 ? [`${r.verworfen} unvollständige Einträge verworfen`] : []),
        ...m.konflikte,
      ];
      return { ok: true, created: m.neu, text: [m.text, ...extra].join(' · ') };
    },

    priceDatabaseExampleShow: async (on, files = {}) => {
      view += 1;
      if (!on) {
        const back = priceDatabaseFromStorage();
        set({ priceDatabaseExample: false, priceDatabase: back.db, priceDatabaseMessage: back.meldung });
        return { ok: true, text: 'Eigene Preisdatenbank.' };
      }
      const list = files[`${EXAMPLE_FOLDER}/vergaben.json`];
      if (list === undefined) {
        return { ok: false, text: 'Die Beispiel-Preise sind in dieser Fassung nicht enthalten.' };
      }
      // The flag first: from here on nothing is saved, not even by accident.
      set({ priceDatabaseExample: true, priceDatabase: emptyPriceDatabase() });
      const my = view;
      const { dateien: eintraege } = JSON.parse(textFrom(list)) as {
        dateien: { datei: string; projekt: string; gewerk: string; bieter: string; preisstand: string }[];
      };
      // Built aside and shown at the end — never through `setzen`, which saves.
      let db = emptyPriceDatabase();
      for (const x of eintraege) {
        const content = files[`${EXAMPLE_FOLDER}/${x.datei}`];
        if (content === undefined) continue;
        const a = await read(
          { datei: { name: x.datei, inhalt: content }, projekt: x.projekt, gewerk: x.gewerk, bieter: x.bieter, preisstand: x.preisstand },
          [],
        );
        if (my !== view) return { ok: false, text: 'Beispiel abgebrochen.' };
        if (!('ok' in a)) db = add(db, a).db;
      }
      if (my !== view) return { ok: false, text: 'Beispiel abgebrochen.' };
      set({ priceDatabase: db });
      const n = db.eintraege.length;
      return { ok: true, created: n, text: `Beispiel: ${n} erfundene Preise aus ${eintraege.length} Dateien — wird nicht gespeichert.` };
    },

    bidComparisonFile: (layout, format, columns, choice = {}) => {
      const s = get();
      const mirror = s.moduleResults.preisspiegel.at(-1);
      if (!mirror) return { ok: false, reason: 'Kein Preisspiegel gelaufen — Angebote in den Baustein laden.' };
      if (choice.bieter && choice.bieter.length === 0) return { ok: false, reason: 'Keinen Bieter zum Drucken gewählt.' };
      const { projekt: project, gewerk: trade } = award();
      const head = [`${project}${trade ? ` · ${trade}` : ''}`];
      const d =
        choice.art === 'ausreisser'
          ? bidComparisonOutlierPrint(mirror, {
              ...(choice.bieter ? { bieter: choice.bieter } : {}),
              titel: `Ausreißer im Preisspiegel ${trade ?? ''}`.trim(),
              kopf: head,
            })
          : bidComparisonPrint(mirror, {
              layout,
              ...(columns ? { spalten: columns } : {}),
              ...(choice.bieter ? { bieter: choice.bieter } : {}),
              ...(choice.marken ? { marken: choice.marken } : {}),
              ...(choice.wertung === false ? { wertung: false } : {}),
              titel: `Preisspiegel ${trade ?? ''}`.trim(),
              kopf: head,
            });
      if (format === 'pdf') {
        const r = tableToPdf(d.tabelle, { titel: d.pdf.titel, quer: d.pdf.quer, datum: new Date() });
        return r.ok ? { ok: true, name: r.ergebnis.dateiname, content: r.ergebnis.bytes } : { ok: false, reason: r.fehler };
      }
      if (format === 'xlsx') {
        const r = tableToXlsx(d.tabelle);
        return r.ok ? { ok: true, name: r.ergebnis.dateiname, content: r.ergebnis.bytes } : { ok: false, reason: r.fehler };
      }
      const r = tableToCsv(d.tabelle);
      return r.ok ? { ok: true, name: r.ergebnis.dateiname, content: r.ergebnis.text } : { ok: false, reason: r.fehler };
    },

    bidComparisonBudgetLoad: async (file) => {
      const s = get();
      const before = blockOf(s.workflow, 'preisspiegel');
      const old = typeof before?.config.budget === 'string' ? before.config.budget : null;
      if (before && old && old !== file.name) s.blockFileRemove(before.id, old);
      const id = await s.blockFileLoad('preisspiegel', file, { replace: false });
      get().setBlockConfig(id, { budget: file.name });
      return { ok: true, text: `Budget: ${file.name} — kein Angebot, geht nicht in die Preisdatenbank` };
    },

    bidComparisonBudgetRemove: () => {
      const s = get();
      const b = blockOf(s.workflow, 'preisspiegel');
      const name = typeof b?.config.budget === 'string' ? b.config.budget : null;
      if (!b || !name) return { ok: false, text: 'Kein Budget geladen.' };
      s.blockFileRemove(b.id, name);
      s.setBlockConfig(b.id, { budget: null });
      return { ok: true, text: `Budget ${name} entfernt` };
    },
  };
}
