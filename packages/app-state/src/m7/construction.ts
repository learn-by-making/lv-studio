/**
 * Abrechnung (Aufmaß, Nachtrag, Aufmaßprüfung, Rechnungsprüfung, Nachtragsprüfung …
 * Kostenverfolgung): the store side of `@lv-studio/abrechnung`.
 *
 * - Everything belongs to the **Spur** (one Vergabe): Auftrags-LV, Aufmaße, Nachträge,
 *   Rechnungen, the project values. It is kept in the Spur's Arbeitsstand (`bau`), so it travels
 *   in the project file; nothing writes the LV — the LV quantity stays the planner's tender.
 * - Every change that is a decision (a contract taken over, a Nachtrag approved, an invoice signed
 *   off, a correction) goes into the log with its reason.
 * - The cost tracking reads all Spuren of the stack (their stored Arbeitsstand) plus the open one.
 */
import { sha256Text } from '@lv-studio/archive';
import { appendLog } from '@lv-studio/core';
import { decode, detectCharset, encode, type Charset, CHARSET_NAME } from '@lv-studio/datei';
import {
  type Measurement,
  type MeasurementAssignment,
  measurementFromTable,
  measurementColumnsProposal,
  calculate,
  costTracking,
  costTrackingTable,
  readDa11,
  type ChangeOrder,
  type ChangeOrderStatus,
  changeOrderStatus,
  newMeasurement,
  checkMeasurement,
  checkChangeOrder,
  checkInvoice,
  type CalculationApproach,
  type Invoice,
  type InvoiceValues,
  writeDa11,
  defaultQuantityBand,
  defaultInvoiceValues,
  type AwardStage,
  type Agreement,
  agreementFromBidComparison,
  agreementFromX86,
} from '@lv-studio/abrechnung';
import { DEFAULT_OZ_MASK, gbnNamesToEnglish } from '@lv-studio/lv-model';
import { type BandValue, readAvaFile } from '@lv-studio/rueckimport';
import { publish } from '@lv-studio/stapel';
import { csvToTable, excelToTable, type ConvertedTable, tableToCsv, tableToPdf, tableToXlsx } from '@lv-studio/wandler';
import type { Read, SetState } from '../m3/typen.js';
import type { BlockFile } from '../runners.js';

export interface ConstructionWorkState {
  vertrag: Agreement | null;
  aufmasse: Measurement[];
  nachtraege: ChangeOrder[];
  rechnungen: Invoice[];
  werte: InvoiceValues;
  mengenBand: BandValue;
  /** Budget of this Vergabe (from the Kostenberechnung or entered); `null` = none. */
  budget: number | null;
  kg: string | null;
}

export function emptyConstruction(): ConstructionWorkState {
  return { vertrag: null, aufmasse: [], nachtraege: [], rechnungen: [], werte: defaultInvoiceValues(), mengenBand: defaultQuantityBand(), budget: null, kg: null };
}

/** A table waiting for the planner to confirm its columns (the intermediate step). */
export interface MeasurementTableOpen {
  name: string;
  table: ConvertedTable;
  assignment: MeasurementAssignment;
}

export type ConstructionResult = { ok: true; text: string; id?: string } | { ok: false; reason: string };
export type ConstructionFile =
  | { ok: true; name: string; inhalt: Uint8Array | string; mime: string; /** Something the planner should know about the file. */ hinweis?: string }
  | { ok: false; grund: string };

export interface ConstructionState {
  construction: ConstructionWorkState;
  constructionTableOpen: MeasurementTableOpen | null;
  /**
   * The Auftrags-LV a Vergabe Spur chose (0058): kept as `arbeitsstand.auftrag` and handed to
   * the Gewerk's Abrechnung as the output `auftrag`. Not the Abrechnung's contract: that one is
   * taken over in the Bau Spur, so a later change of the award is reported there, never applied silently.
   */
  contract: Agreement | null;
  /** What the Bau Spur's first opening moved or left in place (0058); shown above the Abrechnung. */
  constructionHint: string | null;
  /** In a Vergabe Spur: the bidder of the last Preisspiegel becomes the Auftrag, handed on as `auftrag`. */
  contractFromBidComparison: (bidder: number, date?: string | null) => Promise<ConstructionResult>;
  /** Withdraw the Auftrag; handed on as a new revision of `auftrag`, so the Abrechnung hears of it. */
  contractRemove: () => ConstructionResult;
  /**
   * The date of the Auftrag (ISO, `null` = none entered; never today by default). Handed on
   * like a new award, so the Abrechnung takes the date over on a click.
   */
  contractDateSet: (date: string | null) => Promise<ConstructionResult>;
  /**
   * In a Bau Spur: the Vergabe's Auftrag becomes the Abrechnung's contract, logged with where it
   * came from; `vergabe` (the Spur id) lets the Abrechnung notice a later withdrawal.
   */
  constructionContractFromAward: (v: Agreement, from: string, award?: string) => ConstructionResult;
  constructionContractFromBidComparison: (bidder: number, date?: string | null) => ConstructionResult;
  constructionContractFromX86: (file: BlockFile, contractor: string) => ConstructionResult;
  constructionContractRemove: () => ConstructionResult;
  /** A DA11 file is read at once; a table waits for the column check (`bauTabelleUebernehmen`). */
  constructionMeasurementLoad: (file: BlockFile) => Promise<ConstructionResult>;
  constructionTableAssign: (field: keyof MeasurementAssignment, column: string | null) => void;
  constructionTableAdopt: () => ConstructionResult;
  constructionTableDiscard: () => void;
  constructionMeasurementNew: (name: string, date: string | null) => ConstructionResult;
  constructionMeasurementRemove: (id: string) => ConstructionResult;
  constructionRateSet: (measurementId: string, rate: CalculationApproach) => ConstructionResult;
  constructionRateRemove: (measurementId: string, rateId: string) => ConstructionResult;
  /** The Aufmaß as DA11 in the chosen code page (0063); Windows-1252 unless the planner chooses CP850. */
  constructionMeasurementDa11: (measurementId: string, charset?: Charset) => ConstructionFile;
  constructionChangeOrderSet: (nt: ChangeOrder) => ConstructionResult;
  constructionChangeOrderStatus: (id: string, status: ChangeOrderStatus, reason: string) => ConstructionResult;
  constructionChangeOrderRemove: (id: string) => ConstructionResult;
  constructionInvoiceSet: (r: Invoice) => ConstructionResult;
  constructionInvoiceTick: (id: string, oz: string) => ConstructionResult;
  constructionInvoiceCorrect: (id: string, oz: string, quantity: number | null, reason: string) => ConstructionResult;
  /** Sign off: the checked amount becomes the invoice's `geprueftNetto`, logged. */
  constructionInvoiceRelease: (id: string) => ConstructionResult;
  constructionInvoiceRemove: (id: string) => ConstructionResult;
  constructionValuesSet: (patch: Partial<InvoiceValues> & { quantitiesBand?: BandValue; budget?: number | null; costGroup?: string | null }) => void;
  /** The cost tracking over every Vergabe of the stack, as a file. */
  constructionCostTrackingFile: (format: 'xlsx' | 'pdf' | 'csv') => ConstructionFile;
  constructionMeasurementCheckFile: (format: 'xlsx' | 'pdf' | 'csv') => ConstructionFile;
  constructionInvoiceFile: (id: string, format: 'xlsx' | 'pdf') => ConstructionFile;
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const now = () => new Date().toISOString();
let running = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++running).toString(36)}`;

function textFrom(d: BlockFile): { text: string; hinweis: string | null } {
  if (typeof d.inhalt === 'string') return { text: d.inhalt, hinweis: null };
  // DA11 and GAEB 90 files from older programs come as DOS code page 850 or Windows-1252 (0063):
  // recognised by their umlauts and said, never assumed silently.
  const e = detectCharset(d.inhalt);
  return {
    text: decode(d.inhalt, e.zeichensatz),
    hinweis: e.zeichensatz === 'utf-8' ? null : `${d.name}: ${CHARSET_NAME[e.zeichensatz]} — ${e.grund}; Umlaute in den Erläuterungen prüfen`,
  };
}

function bytesFrom(d: BlockFile): Uint8Array {
  return typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
}

function file(t: ConvertedTable | ConvertedTable[], format: 'xlsx' | 'pdf' | 'csv', title: string): ConstructionFile {
  const first = Array.isArray(t) ? (t[0] as ConvertedTable) : t;
  if (format === 'xlsx') {
    const r = tableToXlsx(t);
    return r.ok ? { ok: true, name: r.ergebnis.dateiname, inhalt: r.ergebnis.bytes, mime: XLSX } : { ok: false, grund: r.fehler };
  }
  if (format === 'pdf') {
    const r = tableToPdf(first, { titel: title, quer: true, datum: new Date() });
    return r.ok ? { ok: true, name: r.ergebnis.dateiname, inhalt: r.ergebnis.bytes, mime: 'application/pdf' } : { ok: false, grund: r.fehler };
  }
  const r = tableToCsv(first);
  return r.ok ? { ok: true, name: r.ergebnis.dateiname, inhalt: r.ergebnis.text, mime: 'text/csv;charset=utf-8' } : { ok: false, grund: r.fehler };
}

export function constructionActions(set: SetState, get: Read): ConstructionState {
  /** Change the Spur's Abrechnung state, with a log line when the change is a decision. */
  function change(f: (b: ConstructionWorkState) => ConstructionWorkState, log?: string): void {
    const s = get();
    const construction = f(s.construction);
    set({
      construction,
      dirty: true,
      saved: false,
      ...(log && s.project ? { project: { ...s.project, log: appendLog(s.project.log, 'edit', `Abrechnung: ${log}`, now()) } } : {}),
    });
  }
  const finde = <T extends { id: string }>(list: readonly T[], id: string) => list.find((x) => x.id === id);

  return {
    construction: emptyConstruction(),
    constructionTableOpen: null,
    contract: null,
    constructionHint: null,

    contractFromBidComparison: async (bidder, date = null) => {
      const s = get();
      const sp = s.moduleResults.preisspiegel.at(-1);
      if (!sp) return { ok: false, reason: 'Kein Preisspiegel gelaufen.' };
      if (!sp.bieter[bidder]) return { ok: false, reason: 'Diesen Bieter gibt es im Preisspiegel nicht.' };
      const v = agreementFromBidComparison(sp, bidder, date);
      set({
        contract: v,
        dirty: true,
        saved: false,
        ...(s.project ? { project: { ...s.project, log: appendLog(s.project.log, 'edit', `Vergabe: Auftrag an ${v.auftragnehmer} (${v.positionen.length} Positionen)`, now()) } } : {}),
      });
      // Handed on with a checksum over the contract: the LV did not change, the award did.
      const access = get().stackAccess;
      const track = access?.activeTrack();
      if (access && track) {
        const checksum = await sha256Text(JSON.stringify(v));
        access.change((st, w) => publish(st, { track: track, output: 'auftrag', occasion: `Auftrag an ${v.auftragnehmer}`, checksum: checksum, at: w.now, who: w.who ?? 'planer' }));
      }
      return { ok: true, text: `Auftrag: ${v.auftragnehmer}, ${v.positionen.length} Positionen` };
    },

    contractRemove: () => {
      const s = get();
      if (!s.contract) return { ok: false, reason: 'Kein Auftrag festgelegt.' };
      const on = s.contract.auftragnehmer;
      set({
        contract: null,
        dirty: true,
        saved: false,
        ...(s.project ? { project: { ...s.project, log: appendLog(s.project.log, 'edit', `Vergabe: Auftrag an ${on} zurückgenommen`, now()) } } : {}),
      });
      // Handed on as a new revision without a checksum: the Abrechnung that took the contract
      // over is told, instead of working on with a contract nobody awarded any more.
      const access = get().stackAccess;
      const track = access?.activeTrack();
      if (access && track) {
        access.change((st, w) => publish(st, { track: track, output: 'auftrag', occasion: `Auftrag an ${on} zurückgenommen`, at: w.now, who: w.who ?? 'planer' }));
      }
      return { ok: true, text: 'Auftrag zurückgenommen' };
    },

    contractDateSet: async (date) => {
      const s = get();
      if (!s.contract) return { ok: false, reason: 'Kein Auftrag festgelegt.' };
      const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
      if (d === s.contract.datum) return { ok: true, text: 'Auftragsdatum unverändert' };
      const v: Agreement = { ...s.contract, datum: d };
      const text = d ? `Auftragsdatum ${d}` : 'Auftragsdatum entfernt';
      set({
        contract: v,
        dirty: true,
        saved: false,
        ...(s.project ? { project: { ...s.project, log: appendLog(s.project.log, 'edit', `Vergabe: ${text} (Auftrag an ${v.auftragnehmer})`, now()) } } : {}),
      });
      const access = get().stackAccess;
      const track = access?.activeTrack();
      if (access && track) {
        const checksum = await sha256Text(JSON.stringify(v));
        access.change((st, w) => publish(st, { track: track, output: 'auftrag', occasion: `${text}, Auftrag an ${v.auftragnehmer}`, checksum: checksum, at: w.now, who: w.who ?? 'planer' }));
      }
      return { ok: true, text };
    },

    constructionContractFromAward: (v, from, award) => {
      const contract: Agreement = { ...v, quelle: `${v.auftragnehmer} (aus der Vergabe ${from})`, ...(award ? { vergabe: award } : {}) };
      change((b) => ({ ...b, vertrag: contract }), `Auftrags-LV aus der Vergabe ${from} übernommen: ${v.auftragnehmer}, ${v.positionen.length} Positionen`);
      return { ok: true, text: `Auftrags-LV aus der Vergabe: ${v.auftragnehmer}` };
    },

    constructionContractFromBidComparison: (bidder, date = null) => {
      const sp = get().moduleResults.preisspiegel.at(-1);
      if (!sp) return { ok: false, reason: 'Kein Preisspiegel gelaufen.' };
      if (!sp.bieter[bidder]) return { ok: false, reason: 'Diesen Bieter gibt es im Preisspiegel nicht.' };
      const v = agreementFromBidComparison(sp, bidder, date);
      change((b) => ({ ...b, vertrag: v }), `Auftrags-LV übernommen: ${v.quelle}`);
      return { ok: true, text: `Auftrags-LV: ${v.auftragnehmer}, ${v.positionen.length} Positionen` };
    },

    constructionContractFromX86: (d, contractor) => {
      const r = readAvaFile(textFrom(d).text, d.name);
      if (!r.ok) return { ok: false, reason: r.fehler };
      if (r.datei.phase !== '86') return { ok: false, reason: `${d.name} ist X${r.datei.phase}, kein Auftrag (X86).` };
      if (contractor.trim() === '') return { ok: false, reason: 'Auftragnehmer angeben — die Datei nennt keinen, der gelesen wird.' };
      const v = agreementFromX86(r.datei, contractor.trim());
      change((b) => ({ ...b, vertrag: v }), `Auftrags-LV aus ${d.name} (${v.auftragnehmer})`);
      return { ok: true, text: `Auftrags-LV aus ${d.name}: ${v.positionen.length} Positionen` };
    },

    constructionContractRemove: () => {
      if (!get().construction.vertrag) return { ok: false, reason: 'Kein Auftrags-LV.' };
      change((b) => ({ ...b, vertrag: null }), 'Auftrags-LV entfernt');
      return { ok: true, text: 'Auftrags-LV entfernt' };
    },

    constructionMeasurementLoad: async (d) => {
      if (/\.(xlsx|xlsm|csv|txt)$/i.test(d.name) && !/\.(d11|da11|reb)$/i.test(d.name)) {
        const r = /\.csv$|\.txt$/i.test(d.name) ? csvToTable(bytesFrom(d), d.name) : await excelToTable(bytesFrom(d));
        if (!r.ok) return { ok: false, reason: r.fehler };
        const t = { ...r.ergebnis, name: d.name };
        set({ constructionTableOpen: { name: d.name, table: t, assignment: measurementColumnsProposal(t) } });
        return { ok: true, text: `${d.name}: Spalten prüfen, dann übernehmen` };
      }
      const { text, hinweis: hint } = textFrom(d);
      const l = readDa11(text, d.name);
      if (l.aufmasse.length === 0) return { ok: false, reason: `${d.name}: keine DA 11-Zeilen gefunden.` };
      for (const a of l.aufmasse) if (hint) a.meldungen.unshift(hint);
      change((b) => ({ ...b, aufmasse: [...b.aufmasse, ...l.aufmasse] }), `Aufmaß gelesen: ${d.name} (${l.aufmasse.reduce((n, a) => n + a.ansaetze.length, 0)} Rechenansätze)`);
      return { ok: true, text: `${d.name}: ${l.aufmasse.length} Berechnungsabschnitt(e)${l.meldungen.length ? `, ${l.meldungen.length} Meldung(en)` : ''}` };
    },

    constructionTableAssign: (field, column) => {
      const o = get().constructionTableOpen;
      if (!o) return;
      const z = { ...o.assignment };
      if (column) z[field] = column;
      else delete z[field];
      set({ constructionTableOpen: { ...o, assignment: z } });
    },

    constructionTableAdopt: () => {
      const o = get().constructionTableOpen;
      if (!o) return { ok: false, reason: 'Keine Tabelle offen.' };
      const a = measurementFromTable(o.table, o.assignment, { id: newId('aufmass'), name: o.name.replace(/\.[^.]+$/, ''), quelle: o.name, datum: null });
      if (a.ansaetze.length === 0) return { ok: false, reason: a.meldungen.join(' ') || 'Keine Zeile gelesen.' };
      change((b) => ({ ...b, aufmasse: [...b.aufmasse, a] }), `Aufmaß aus Tabelle ${o.name}: ${a.ansaetze.length} Zeilen`);
      set({ constructionTableOpen: null });
      return { ok: true, text: `${a.ansaetze.length} Zeilen übernommen${a.meldungen.length ? `, ${a.meldungen.length} nicht gelesen` : ''}`, id: a.id };
    },

    constructionTableDiscard: () => set({ constructionTableOpen: null }),

    constructionMeasurementNew: (name, date) => {
      const a = newMeasurement(newId('aufmass'), name.trim() || `Aufmaß ${get().construction.aufmasse.length + 1}`, date);
      change((b) => ({ ...b, aufmasse: [...b.aufmasse, a] }));
      return { ok: true, text: `${a.name} angelegt`, id: a.id };
    },

    constructionMeasurementRemove: (id) => {
      const a = finde(get().construction.aufmasse, id);
      if (!a) return { ok: false, reason: 'Dieses Aufmaß gibt es nicht.' };
      if (get().construction.rechnungen.some((r) => r.aufmassIds.includes(id) && r.status === 'geprüft')) return { ok: false, reason: 'Eine geprüfte Rechnung stützt sich auf dieses Aufmaß.' };
      change((b) => ({ ...b, aufmasse: b.aufmasse.filter((x) => x.id !== id), rechnungen: b.rechnungen.map((r) => ({ ...r, aufmassIds: r.aufmassIds.filter((x) => x !== id) })) }), `Aufmaß entfernt: ${a.name}`);
      return { ok: true, text: `${a.name} entfernt` };
    },

    constructionRateSet: (measurementId, rate) => {
      if (!finde(get().construction.aufmasse, measurementId)) return { ok: false, reason: 'Dieses Aufmaß gibt es nicht.' };
      if (rate.oz.trim() === '') return { ok: false, reason: 'OZ fehlt.' };
      change((b) => ({
        ...b,
        aufmasse: b.aufmasse.map((a) => {
          if (a.id !== measurementId) return a;
          const there = a.ansaetze.some((x) => x.id === rate.id);
          return { ...a, ansaetze: there ? a.ansaetze.map((x) => (x.id === rate.id ? rate : x)) : [...a.ansaetze, rate] };
        }),
      }));
      return { ok: true, text: `${rate.oz}: Rechenansatz gesetzt` };
    },

    constructionRateRemove: (measurementId, rateId) => {
      change((b) => ({ ...b, aufmasse: b.aufmasse.map((a) => (a.id === measurementId ? { ...a, ansaetze: a.ansaetze.filter((x) => x.id !== rateId) } : a)) }));
      return { ok: true, text: 'Rechenansatz entfernt' };
    },

    constructionMeasurementDa11: (measurementId, charset = 'windows-1252') => {
      const a = finde(get().construction.aufmasse, measurementId);
      if (!a) return { ok: false, grund: 'Dieses Aufmaß gibt es nicht.' };
      // The widths of the OZ parts as the contract writes them (`1.01.0010` → 1, 2, 4), else the default mask.
      const pattern = (get().construction.vertrag?.positionen[0]?.oz ?? '').split('.');
      const breiten =
        pattern.length === 3
          ? { lot: (pattern[0] as string).length, title: (pattern[1] as string).length, position: (pattern[2] as string).length }
          : { lot: DEFAULT_OZ_MASK.lot, title: DEFAULT_OZ_MASK.title, position: DEFAULT_OZ_MASK.position };
      const r = writeDa11(a, breiten);
      // Real bytes of the chosen code page; a Blob of a string would always be UTF-8 (0063).
      const k = encode(r.text, charset);
      return {
        ok: true,
        name: `${a.name.replace(/[^\wäöüÄÖÜß.-]+/g, '_')}.d11`,
        inhalt: k.bytes,
        mime: `text/plain;charset=${charset === 'cp850' ? 'ibm850' : charset}`,
        ...(k.fehlend.length > 0
          ? { hinweis: `${CHARSET_NAME[charset]} kennt ${k.fehlend.map((z) => `„${z}“`).join(', ')} nicht — als „?“ geschrieben.` }
          : {}),
      };
    },

    constructionChangeOrderSet: (nt) => {
      const before = finde(get().construction.nachtraege, nt.id);
      if (nt.nr.trim() === '') return { ok: false, reason: 'Nachtragsnummer fehlt.' };
      if (get().construction.nachtraege.some((x) => x.id !== nt.id && x.nr.trim() === nt.nr.trim())) return { ok: false, reason: `${nt.nr} gibt es schon.` };
      change((b) => ({ ...b, nachtraege: before ? b.nachtraege.map((x) => (x.id === nt.id ? nt : x)) : [...b.nachtraege, nt] }), before ? undefined : `${nt.nr} angelegt (${nt.ursache || 'ohne Ursache'})`);
      return { ok: true, text: `${nt.nr} gespeichert`, id: nt.id };
    },

    constructionChangeOrderStatus: (id, status, reason) => {
      const nt = finde(get().construction.nachtraege, id);
      if (!nt) return { ok: false, reason: 'Diesen Nachtrag gibt es nicht.' };
      if (reason.trim() === '') return { ok: false, reason: 'Ein Statuswechsel braucht einen Grund (z. B. das Schreiben des AG).' };
      change((b) => ({ ...b, nachtraege: b.nachtraege.map((x) => (x.id === id ? changeOrderStatus(x, status, reason.trim(), now()) : x)) }), `${nt.nr}: ${nt.status} → ${status} (${reason.trim()})`);
      return { ok: true, text: `${nt.nr}: ${status}` };
    },

    constructionChangeOrderRemove: (id) => {
      const nt = finde(get().construction.nachtraege, id);
      if (!nt) return { ok: false, reason: 'Diesen Nachtrag gibt es nicht.' };
      if (nt.status === 'beauftragt') return { ok: false, reason: 'Ein beauftragter Nachtrag wird nicht gelöscht — Status ändern statt löschen.' };
      change((b) => ({ ...b, nachtraege: b.nachtraege.filter((x) => x.id !== id) }), `${nt.nr} entfernt`);
      return { ok: true, text: `${nt.nr} entfernt` };
    },

    constructionInvoiceSet: (r) => {
      const before = finde(get().construction.rechnungen, r.id);
      if (before?.status === 'geprüft') return { ok: false, reason: 'Eine geprüfte Rechnung ist abgeschlossen.' };
      change((b) => ({ ...b, rechnungen: before ? b.rechnungen.map((x) => (x.id === r.id ? r : x)) : [...b.rechnungen, r] }), before ? undefined : `${r.nr} angelegt`);
      return { ok: true, text: `${r.nr} gespeichert`, id: r.id };
    },

    constructionInvoiceTick: (id, oz) => {
      const r = finde(get().construction.rechnungen, id);
      if (!r) return { ok: false, reason: 'Diese Rechnung gibt es nicht.' };
      if (r.status === 'geprüft') return { ok: false, reason: 'Die Rechnung ist schon geprüft.' };
      change((b) => ({ ...b, rechnungen: b.rechnungen.map((x) => (x.id === id ? { ...x, abgehakt: { ...x.abgehakt, [oz]: !x.abgehakt[oz] } } : x)) }));
      return { ok: true, text: `${oz} ${r.abgehakt[oz] ? 'nicht mehr abgehakt' : 'abgehakt'}` };
    },

    constructionInvoiceCorrect: (id, oz, quantity, reason) => {
      const r = finde(get().construction.rechnungen, id);
      if (!r) return { ok: false, reason: 'Diese Rechnung gibt es nicht.' };
      if (r.status === 'geprüft') return { ok: false, reason: 'Die Rechnung ist schon geprüft.' };
      if (quantity !== null && reason.trim() === '') return { ok: false, reason: 'Eine Korrektur braucht einen Grund.' };
      change(
        (b) => ({
          ...b,
          rechnungen: b.rechnungen.map((x) => {
            if (x.id !== id) return x;
            const k = { ...x.korrekturen };
            if (quantity === null) delete k[oz];
            else k[oz] = { menge: quantity, grund: reason.trim() };
            return { ...x, korrekturen: k };
          }),
        }),
        quantity === null ? `${r.nr} ${oz}: Korrektur zurückgenommen` : `${r.nr} ${oz}: Menge ${quantity} (${reason.trim()})`,
      );
      return { ok: true, text: `${oz} korrigiert` };
    },

    constructionInvoiceRelease: (id) => {
      const s = get();
      const r = finde(s.construction.rechnungen, id);
      if (!r) return { ok: false, reason: 'Diese Rechnung gibt es nicht.' };
      if (!s.construction.vertrag) return { ok: false, reason: 'Kein Auftrags-LV.' };
      const previous = s.construction.rechnungen.filter((x) => x.id !== id && x.status === 'geprüft');
      const p = checkInvoice(r, s.construction.vertrag, s.construction.aufmasse, s.construction.nachtraege, previous, s.construction.werte);
      change((b) => ({ ...b, rechnungen: b.rechnungen.map((x) => (x.id === id ? { ...x, status: 'geprüft', geprueftNetto: p.zuwachsNetto } : x)) }), `${r.nr} geprüft: ${p.zuwachsNetto.toFixed(2)} € netto (Leistung kumuliert ${p.leistungNetto.toFixed(2)} €)`);
      return { ok: true, text: `${r.nr} geprüft` };
    },

    constructionInvoiceRemove: (id) => {
      const r = finde(get().construction.rechnungen, id);
      if (!r) return { ok: false, reason: 'Diese Rechnung gibt es nicht.' };
      if (r.status === 'geprüft') return { ok: false, reason: 'Eine geprüfte Rechnung wird nicht gelöscht.' };
      change((b) => ({ ...b, rechnungen: b.rechnungen.filter((x) => x.id !== id) }), `${r.nr} entfernt`);
      return { ok: true, text: `${r.nr} entfernt` };
    },

    constructionValuesSet: (patch) => {
      const { quantitiesBand, budget, costGroup, ...values } = patch;
      change((b) => ({
        ...b,
        werte: { ...b.werte, ...values },
        ...(quantitiesBand ? { mengenBand: quantitiesBand } : {}),
        ...(budget !== undefined ? { budget } : {}),
        ...(costGroup !== undefined ? { kg: costGroup } : {}),
      }));
    },

    constructionCostTrackingFile: (format) => {
      const k = costTracking(constructionAwards(get()));
      const project = get().stackAccess?.read()?.name ?? get().project?.name ?? '';
      return file(costTrackingTable(k, [project]), format, `Kostenverfolgung ${project}`.trim());
    },

    constructionMeasurementCheckFile: (format) => {
      const s = get();
      if (!s.construction.vertrag) return { ok: false, grund: 'Kein Auftrags-LV.' };
      const p = checkMeasurement(s.construction.vertrag, s.construction.aufmasse, s.construction.mengenBand);
      const t: ConvertedTable = {
        name: 'Aufmaßprüfung',
        spalten: [
          { key: 'oz', label: 'OZ' },
          { key: 'kurztext', label: 'Kurztext' },
          { key: 'einheit', label: 'Einheit' },
          { key: 'vertrag', label: 'Vertragsmenge' },
          { key: 'aufmass', label: 'Aufmaß' },
          { key: 'abw', label: 'Abweichung', einheit: '%' },
          { key: 'befund', label: 'Befund' },
        ],
        zeilen: p.zeilen.map((z) => ({ oz: z.oz, kurztext: z.kurztext, einheit: z.einheit || null, vertrag: z.vertragsmenge, aufmass: z.aufmassmenge, abw: z.abweichungProzent, befund: z.text })),
        hinweise: [`${s.construction.vertrag.auftragnehmer} · ${s.construction.vertrag.quelle}`, 'Eine Prüfung meldet, sie ändert keine Menge.'],
      };
      return file(t, format, 'Aufmaßprüfung');
    },

    constructionInvoiceFile: (id, format) => {
      const s = get();
      const r = finde(s.construction.rechnungen, id);
      if (!r || !s.construction.vertrag) return { ok: false, grund: 'Rechnung oder Auftrags-LV fehlt.' };
      const previous = s.construction.rechnungen.filter((x) => x.id !== id && x.status === 'geprüft' && s.construction.rechnungen.indexOf(x) < s.construction.rechnungen.indexOf(r));
      const p = checkInvoice(r, s.construction.vertrag, s.construction.aufmasse, s.construction.nachtraege, previous, s.construction.werte);
      const t: ConvertedTable = {
        name: `Rechnungsprüfung ${r.nr}`,
        spalten: [
          { key: 'oz', label: 'OZ' },
          { key: 'kurztext', label: 'Kurztext' },
          { key: 'menge', label: 'Menge' },
          { key: 'einheit', label: 'Einheit' },
          { key: 'ep', label: 'EP', einheit: '€' },
          { key: 'betrag', label: 'Betrag', einheit: '€' },
          { key: 'ok', label: 'geprüft' },
          { key: 'hinweis', label: 'Hinweis' },
        ],
        zeilen: [
          ...p.zeilen.map((z) => ({ oz: z.oz, kurztext: z.kurztext, menge: z.menge, einheit: z.einheit || null, ep: z.ep, betrag: z.betrag, ok: z.abgehakt ? 'ja' : null, hinweis: z.hinweis })),
          ...p.nachtraege.map((n) => ({ oz: n.nr, kurztext: 'Nachtrag (beauftragt)', menge: null, einheit: null, ep: null, betrag: n.betrag, ok: null, hinweis: null })),
          { oz: null, kurztext: 'Leistung netto, kumuliert', menge: null, einheit: null, ep: null, betrag: p.leistungNetto, ok: null, hinweis: null },
          { oz: null, kurztext: 'abzüglich frühere Rechnungen', menge: null, einheit: null, ep: null, betrag: -p.vorherGeprueft, ok: null, hinweis: null },
          { oz: null, kurztext: 'Einbehalt', menge: null, einheit: null, ep: null, betrag: p.einbehalt === null ? null : -p.einbehalt, ok: null, hinweis: p.einbehalt === null ? 'nicht gesetzt' : null },
          { oz: null, kurztext: 'zahlbar netto', menge: null, einheit: null, ep: null, betrag: p.zahlbarNetto, ok: null, hinweis: null },
          { oz: null, kurztext: 'Umsatzsteuer', menge: null, einheit: null, ep: null, betrag: p.umsatzsteuer, ok: null, hinweis: null },
          { oz: null, kurztext: 'zahlbar brutto', menge: null, einheit: null, ep: null, betrag: p.zahlbarBrutto, ok: null, hinweis: null },
        ],
        hinweise: [`${s.construction.vertrag.auftragnehmer} · ${r.nr} · ${r.datum ?? 'ohne Datum'}`, ...p.hinweise],
      };
      return file(t, format, `Rechnungsprüfung ${r.nr}`);
    },
  };
}

/** Every Vergabe of the stack with its Abrechnung state: stored Spuren plus the open one. */
export function constructionAwards(s: {
  construction: ConstructionWorkState;
  contract?: Agreement | null;
  trackContext?: { trade?: string | null } | null;
  stackAccess?: { read: () => { tracks: { id: string; trade: string | null; name: string; content?: unknown }[] } | null; activeTrack?: () => string | null } | null;
  project?: { info: { gewerk?: string } } | null;
}): AwardStage[] {
  const out: AwardStage[] = [];
  const stack = s.stackAccess?.read();
  const active = { track: s.stackAccess?.activeTrack?.() ?? null, contract: s.contract ?? null };
  const back = (v: Agreement | null) => (stack && awardWithoutContract(v, stack.tracks, active) ? { auftragZurueckgenommen: true } : {});
  const open = s.trackContext?.trade ?? s.project?.info.gewerk ?? null;
  const openName = open || 'diese Vergabe';
  out.push({ name: openName, kg: s.construction.kg, budget: s.construction.budget, vertrag: s.construction.vertrag, nachtraege: s.construction.nachtraege, rechnungen: s.construction.rechnungen, ...back(s.construction.vertrag) });
  for (const track of stack?.tracks ?? []) {
    const construction = constructionFromContent(track.content);
    if (!construction || (!construction.vertrag && construction.nachtraege.length === 0)) continue;
    const name = track.trade ?? track.name;
    if (name === openName) continue;
    out.push({ name, kg: construction.kg, budget: construction.budget, vertrag: construction.vertrag, nachtraege: construction.nachtraege, rechnungen: construction.rechnungen, ...back(construction.vertrag) });
  }
  return out;
}

/** Per-Spur working state: `undefined` when nothing is in it. */
export function constructionSave(s: { construction: ConstructionWorkState }): ConstructionWorkState | undefined {
  const b = s.construction;
  return b.vertrag || b.aufmasse.length || b.nachtraege.length || b.rechnungen.length || b.budget !== null ? b : undefined;
}

export function constructionLoad(g: ConstructionWorkState | undefined, contract?: Agreement): Pick<ConstructionState, 'construction' | 'constructionTableOpen' | 'contract' | 'constructionHint'> {
  return { construction: g ? { ...emptyConstruction(), ...g } : emptyConstruction(), constructionTableOpen: null, contract: contract ?? null, constructionHint: null };
}

/** The Abrechnung state a stored Spur carries, or null when there is nothing in it. */
export function constructionFromContent(content: unknown): ConstructionWorkState | null {
  // A Spur's content may still be a gbn/17 project (an old `.lvprojekt`): read under today's names.
  const b = (gbnNamesToEnglish(content) as { workState?: { billing?: ConstructionWorkState } } | undefined)?.workState?.billing;
  return b ? (constructionSave({ construction: { ...emptyConstruction(), ...b } }) ?? null) : null;
}

/** The Auftrag a stored Vergabe Spur chose, or null. */
export function contractFromContent(content: unknown): Agreement | null {
  return (gbnNamesToEnglish(content) as { workState?: { contract?: Agreement } } | undefined)?.workState?.contract ?? null;
}

/**
 * The Vergabe Spur a contract was taken over from, when that Vergabe has withdrawn its Auftrag since;
 * else `null`. The open Vergabe answers from the engine (`aktiv`), a stored one from its
 * Arbeitsstand. A contract without `vergabe` (from a file, or taken over before 05.11.2026) and a
 * Vergabe that is gone answer `null`: nothing is guessed.
 */
export function awardWithoutContract(
  contract: Agreement | null,
  tracks: readonly { id: string; content?: unknown }[],
  active: { track: string | null; contract: Agreement | null },
): string | null {
  const id = contract?.vergabe;
  if (!id) return null;
  const track = tracks.find((x) => x.id === id);
  if (!track) return null;
  const activeContract = active.track === id ? active.contract : contractFromContent(track.content);
  return activeContract ? null : id;
}

/**
 * Where a Gewerk's Abrechnung lives before the Bau workflow (0058): every other Spur of the
 * Gewerk that carries one. Exactly one moves into an empty Bau Spur; more than one, or a Bau Spur
 * that has its own, moves nothing — two states are never merged, they are reported.
 */
export function constructionMoveSources(tracks: readonly { id: string; phase: string; trade: string | null; content?: unknown }[], trade: string): { id: string; bau: ConstructionWorkState }[] {
  const out: { id: string; bau: ConstructionWorkState }[] = [];
  for (const s of tracks) {
    if (s.trade !== trade || s.phase === 'bau') continue;
    const construction = constructionFromContent(s.content);
    if (construction) out.push({ id: s.id, bau: construction });
  }
  return out;
}

/** For the screens: everything computed for the open Vergabe. */
export function constructionEvaluation(b: ConstructionWorkState) {
  return {
    aufmasse: b.aufmasse.map((a) => ({ aufmass: a, ergebnis: calculate(a) })),
    pruefung: b.vertrag ? checkMeasurement(b.vertrag, b.aufmasse, b.mengenBand) : null,
    nachtraege: b.nachtraege.map((n) => ({ nachtrag: n, pruefung: checkChangeOrder(n, b.vertrag) })),
    rechnungen: b.rechnungen.map((r, i) => ({
      rechnung: r,
      pruefung: b.vertrag
        ? checkInvoice(r, b.vertrag, b.aufmasse, b.nachtraege, b.rechnungen.slice(0, i).filter((x) => x.status === 'geprüft'), b.werte)
        : null,
    })),
  };
}
