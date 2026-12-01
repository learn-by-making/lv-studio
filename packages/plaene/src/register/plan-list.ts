import {
  csvToTable,
  excelToTable,
  type Message,
  type ConvertedTable,
  type ConverterResult,
} from '@lv-studio/wandler';
import { readGermanNumber } from '../quantities/count.js';
import { type FoundationsRegister, type RegisterEntry, compareIndex } from './register.js';

/**
 * A Planliste (the office's or the plan server's list of current plans),
 * read through @lv-studio/wandler, and its comparison with the register.
 * Headings are matched by exact synonym; Plannummer and Index are required.
 * Cells are read as text (`zahlenErkennen: false`), so „101" stays „101".
 */

export interface PlanListRow {
  plannummer: string;
  index: string | null;
  titel: string | null;
  massstab: number | null;
  datum: string | null;
  planverfasser: string | null;
  zeile: number | null;
}

export interface PlanList {
  name: string;
  zeilen: PlanListRow[];
}

const SYNONYMS: Record<keyof Omit<PlanListRow, 'zeile'>, string[]> = {
  plannummer: [
    'plannummer',
    'plan-nr.',
    'plan-nr',
    'plannr.',
    'plannr',
    'plan nr.',
    'nummer',
    'plan',
  ],
  index: ['index', 'idx', 'rev', 'rev.', 'revision', 'planindex'],
  titel: ['titel', 'bezeichnung', 'planinhalt', 'inhalt', 'planbezeichnung'],
  massstab: ['maßstab', 'massstab', 'm', 'm.'],
  datum: ['datum', 'stand', 'plandatum', 'indexdatum'],
  planverfasser: ['planverfasser', 'verfasser', 'büro', 'buero', 'ersteller'],
};

function columnFor(t: ConvertedTable, field: keyof typeof SYNONYMS): string | null {
  const s = t.spalten.find((columnIndex) => SYNONYMS[field].includes(columnIndex.label.trim().toLowerCase()));
  return s?.key ?? null;
}

export function planListFromTable(t: ConvertedTable): ConverterResult<PlanList> {
  const report: Message[] = [];
  const keys = Object.fromEntries(
    (Object.keys(SYNONYMS) as (keyof typeof SYNONYMS)[]).map((f) => [f, columnFor(t, f)]),
  ) as Record<keyof typeof SYNONYMS, string | null>;
  if (!keys.plannummer || !keys.index) {
    return {
      ok: false,
      fehler: `Die Planliste „${t.name}" braucht die Spalten Plannummer und Index (gefunden: ${t.spalten.map((s) => s.label).join(', ')}).`,
      bericht: report,
    };
  }
  const text = (row: Record<string, unknown>, key: string | null): string | null => {
    if (!key) return null;
    const v = row[key];
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s === '' ? null : s;
  };
  const lines: PlanListRow[] = [];
  t.zeilen.forEach((row, i) => {
    const no = text(row, keys.plannummer);
    const line = t.zeilennummern?.[i] ?? null;
    if (!no) {
      if (Object.values(row).some((v) => v !== null && String(v).trim() !== ''))
        report.push({
          art: 'verworfen',
          text: 'Zeile ohne Plannummer nicht übernommen.',
          ...(line ? { zeile: line } : {}),
        });
      return;
    }
    const m = text(row, keys.massstab);
    const mz = m ? /^(?:1\s*:\s*)?(\d+(?:,\d+)?)$/.exec(m) : null;
    if (m && !mz)
      report.push({
        art: 'unklar',
        text: `${no}: Maßstab „${m}" nicht gelesen.`,
        ...(line ? { zeile: line } : {}),
      });
    lines.push({
      plannummer: no,
      index: text(row, keys.index),
      titel: text(row, keys.titel),
      massstab: mz ? readGermanNumber(mz[1] as string) : null,
      datum: text(row, keys.datum),
      planverfasser: text(row, keys.planverfasser),
      zeile: line,
    });
  });
  const duplicate = lines.map((z) => z.plannummer).filter((n, i, a) => a.indexOf(n) !== i);
  if (duplicate.length > 0)
    report.push({
      art: 'unklar',
      text: `Plannummer mehrfach in der Liste: ${[...new Set(duplicate)].join(', ')}; der höchste Index zählt.`,
    });
  return { ok: true, ergebnis: { name: t.name, zeilen: lines }, bericht: report };
}

/** An XLSX or CSV plan list → Planliste. */
export async function readPlanList(
  bytes: Uint8Array,
  fileName: string,
): Promise<ConverterResult<PlanList>> {
  const r = /\.xlsx$/i.test(fileName)
    ? await excelToTable(bytes, { zahlenErkennen: false })
    : csvToTable(bytes, fileName, { zahlenErkennen: false });
  if (!r.ok) return r;
  const p = planListFromTable({ ...r.ergebnis, name: fileName });
  return p.ok
    ? { ...p, bericht: [...r.bericht, ...p.bericht] }
    : { ...p, bericht: [...r.bericht, ...p.bericht] };
}

export type PlanListStatus =
  | 'gleich'
  | 'fehlt im Register'
  | 'neuerer Index auf der Liste'
  | 'Register neuer als Liste'
  | 'Index nicht vergleichbar'
  | 'nur im Register';

export interface PlanListComparison {
  plannummer: string;
  status: PlanListStatus;
  indexListe: string | null;
  indexRegister: string | null;
  eintrag: string | null;
  text: string;
}

/**
 * Register ↔ Planliste per Plannummer. Only current (not „überholt")
 * entries count for the register side. A report: nothing is added or marked.
 */
export function compareWithPlanList(
  register: FoundationsRegister,
  list: PlanList,
): { zeilen: PlanListComparison[]; ohnePlannummer: number } {
  const current = new Map<string, RegisterEntry>();
  for (const e of register.eintraege) {
    if (!e.plannummer || e.status === 'ueberholt') continue;
    const there = current.get(e.plannummer);
    if (!there || (compareIndex(e.index ?? '', there.index ?? '') ?? 0) > 0)
      current.set(e.plannummer, e);
  }
  const listHighest = new Map<string, PlanListRow>();
  for (const z of list.zeilen) {
    const there = listHighest.get(z.plannummer);
    if (!there || (compareIndex(z.index ?? '', there.index ?? '') ?? 0) > 0)
      listHighest.set(z.plannummer, z);
  }
  const lines: PlanListComparison[] = [];
  for (const [no, z] of listHighest) {
    const e = current.get(no);
    if (!e) {
      lines.push({
        plannummer: no,
        status: 'fehlt im Register',
        indexListe: z.index,
        indexRegister: null,
        eintrag: null,
        text: `${no}${z.index ? ` Index ${z.index}` : ''} steht in der Planliste, aber nicht im Register.`,
      });
      continue;
    }
    const c = z.index && e.index ? compareIndex(z.index, e.index) : null;
    const status: PlanListStatus =
      c === null
        ? 'Index nicht vergleichbar'
        : c > 0
          ? 'neuerer Index auf der Liste'
          : c < 0
            ? 'Register neuer als Liste'
            : 'gleich';
    const text =
      status === 'neuerer Index auf der Liste'
        ? `${no}: Planliste nennt Index ${z.index}, im Register ist Index ${e.index} (${e.name}).`
        : status === 'Register neuer als Liste'
          ? `${no}: Register hat Index ${e.index}, die Planliste erst ${z.index} — Liste veraltet?`
          : status === 'Index nicht vergleichbar'
            ? `${no}: Index Liste „${z.index ?? '–'}" und Register „${e.index ?? '–'}" lassen sich nicht vergleichen.`
            : `${no} Index ${e.index}: gleich.`;
    lines.push({
      plannummer: no,
      status,
      indexListe: z.index,
      indexRegister: e.index,
      eintrag: e.id,
      text,
    });
  }
  for (const [no, e] of current) {
    if (!listHighest.has(no))
      lines.push({
        plannummer: no,
        status: 'nur im Register',
        indexListe: null,
        indexRegister: e.index,
        eintrag: e.id,
        text: `${no} (${e.name}) steht im Register, aber nicht in der Planliste.`,
      });
  }
  return {
    zeilen: lines.sort((a, b) => a.plannummer.localeCompare(b.plannummer, 'de')),
    ohnePlannummer: register.eintraege.filter((e) => !e.plannummer).length,
  };
}
