import type { Message, ConvertedTable, ConverterResult } from '@lv-studio/wandler';
import {
  type CostFinding,
  type CostEvidence,
  finding,
  eur,
  type NotChecked,
  round2,
  type CostSeverity,
  findColumns,
  stateFrom,
  textFrom,
  numberFrom,
} from './base.js';
import { headerTexts, readTables } from './read.js';

/**
 * Reading a Kostenberechnung (DIN 276 cost groups, Gewerk, Los).
 *
 * Only the *numbers* of DIN 276 are used: a three-digit cost group and the
 * hierarchy that follows from its digits (352 → 350 → 300). The *names* of the
 * groups are a standard's content; this package ships none and takes a name
 * only from the file it reads. A group the file does not name stays unnamed.
 *
 * Sums are checked bottom-up and reported with both numbers — never corrected.
 * A row without an amount stays empty and makes its group's sum incomplete.
 */

export type KbField =
  | 'kg'
  | 'bezeichnung'
  | 'gewerk'
  | 'los'
  | 'menge'
  | 'einheit'
  | 'ep'
  | 'betrag';

export const KB_SYNONYMS: Record<KbField, readonly string[]> = {
  kg: ['kg', 'kostengruppe', 'kg_nr', 'kg_din_276', 'din_276', 'kostengruppe_din_276', 'kgr'],
  bezeichnung: [
    'bezeichnung',
    'kostengruppe_bezeichnung',
    'kg_bezeichnung',
    'beschreibung',
    'kurztext',
    'leistung',
    'benennung',
    'text',
  ],
  gewerk: ['gewerk', 'gewerke', 'leistungsbereich', 'vergabeeinheit', 'lb', 'trade'],
  los: ['los', 'los_nr', 'losnummer', 'los_nummer', 'vergabelos'],
  menge: ['menge', 'anzahl', 'qty', 'quantity'],
  einheit: ['einheit', 'eh', 'me', 'mengeneinheit', 'unit'],
  ep: ['ep', 'ep_netto', 'einheitspreis', 'einheitspreis_netto', 'kostenkennwert', 'kkw'],
  betrag: [
    'betrag',
    'betrag_netto',
    'gesamtbetrag',
    'gesamtbetrag_netto',
    'gp',
    'gp_netto',
    'gesamtpreis',
    'kosten',
    'kosten_netto',
    'schaetzung',
    'schaetzung_netto',
    'netto',
    'summe',
    'summe_netto',
  ],
};

export type KbRowKind = 'kosten' | 'gruppe' | 'summe' | 'gesamt' | 'teilsumme';

export interface KbRow {
  /** 1-based row in the source file. */
  zeile: number;
  art: KbRowKind;
  kg: string | null;
  bezeichnung: string | null;
  gewerk: string | null;
  los: string | null;
  menge: number | null;
  einheit: string | null;
  ep: number | null;
  /** Net amount as written; `null` when the row has none — never 0. */
  betrag: number | null;
  /** For sum rows: the text that made it one (it may stand in the Gewerk column). */
  text?: string;
}

export interface CostGroupNode {
  kg: string;
  ebene: 1 | 2 | 3;
  eltern: string | null;
  /** From the file only (a group row's designation); `null` when the file names none. */
  name: string | null;
  /** True when no row of the file carries this number; it exists because a child does. */
  abgeleitet: boolean;
  kinder: string[];
  /** Cost rows booked directly on this group. */
  zeilen: number[];
  /** The sum the file states for this group (sum row or group row). */
  angegeben: number | null;
  angegebenZeile: number | null;
  /** Own rows + each child (its stated sum where present, else its computed one). */
  berechnet: number;
  /** Rows (directly or below) without an amount: the computed sum is then incomplete. */
  ohneBetrag: number;
  /** What the comparison uses: stated, else computed when complete, else `null`. */
  wert: number | null;
}

export interface TradeCosts {
  gewerk: string;
  lose: string[];
  kgs: string[];
  summe: number;
  zeilen: number[];
  ohneBetrag: number;
}

export interface CostCalculation {
  name: string;
  /** „Stand …" read from a line above the header, when there is one. */
  stand: string | null;
  zeilen: KbRow[];
  /** All groups, sorted by number. */
  gruppen: CostGroupNode[];
  gewerke: TradeCosts[];
  /** Cost rows without a cost group. */
  ohneKg: number[];
  gesamt: { angegeben: number | null; berechnet: number; ohneBetrag: number };
  befunde: CostFinding[];
  nichtGeprueft: NotChecked[];
  bericht: Message[];
  spalten: Partial<Record<KbField, string>>;
}

const SUM = /^\s*(zwischensumme|summe|gesamtsumme|gesamtwert|gesamtkosten|gesamt|total)\b/i;
const SUBTOTAL = /^\s*davon\b/i;

/** `300`, `"352"`, `"KG 352"`, `"352 Deckenbeläge"` → `{ kg: "352", rest }`. */
export function readCostGroups(value: unknown): {
  kg: string | null;
  rest: string | null;
  unklar: boolean;
} {
  if (value === null || value === undefined) return { kg: null, rest: null, unklar: false };
  const t = String(value).trim();
  if (t === '') return { kg: null, rest: null, unklar: false };
  const m = /^(?:KG\s*)?(\d{3})(?:\.0+)?(?:\s+(.*))?$/i.exec(t);
  if (m) return { kg: m[1] as string, rest: m[2]?.trim() || null, unklar: false };
  return { kg: null, rest: null, unklar: true };
}

/** 1 for x00, 2 for xy0, 3 otherwise. */
export function costGroupLevel(kg: string): 1 | 2 | 3 {
  if (kg.endsWith('00')) return 1;
  if (kg.endsWith('0')) return 2;
  return 3;
}

/** 352 → 350, 350 → 300, 300 → null. From the digits only. */
export function costGroupParents(kg: string): string | null {
  const level = costGroupLevel(kg);
  if (level === 1) return null;
  if (level === 2) return `${kg[0]}00`;
  return `${kg.slice(0, 2)}0`;
}

/** Is `kind` the same group as `vorfahr` or below it? */
export function costGroupBelow(kind: string, ancestor: string): boolean {
  let k: string | null = kind;
  while (k !== null) {
    if (k === ancestor) return true;
    k = costGroupParents(k);
  }
  return false;
}

function cents(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.005;
}

/** A `Tabelle` (from `excelZuTabelle`/`csvZuTabelle`) → Kostenberechnung. */
export function readCostCalculation(
  table: ConvertedTable,
  options: { kopfzeilen?: readonly string[] } = {},
): CostCalculation {
  const report: Message[] = [];
  const findings: CostFinding[] = [];
  const notChecked: NotChecked[] = [];
  let run = 0;
  const fresh = (severity: CostSeverity, place: string, text: string, evidenceList: CostEvidence[]) =>
    findings.push(finding(severity, place, text, evidenceList, ++run));

  const { zuordnung: sp, ungenutzt: unused, praefix: prefix } = findColumns(table, KB_SYNONYMS);
  if (prefix.length > 0) {
    report.push({
      art: 'info',
      text: `Spalten über den Wortanfang erkannt: ${prefix.join(', ')}.`,
    });
  }
  if (unused.length > 0) {
    report.push({
      art: 'info',
      text: `Nicht ausgewertete Spalten: ${unused.map((u) => `„${u}“`).join(', ')}.`,
    });
  }
  if (!sp.betrag) {
    report.push({
      art: 'unklar',
      text: 'Keine Betragsspalte gefunden (z. B. „Betrag netto", „Kosten", „Schätzung"); alle Beträge bleiben leer.',
    });
  }
  if (!sp.kg) {
    report.push({
      art: 'unklar',
      text: 'Keine Spalte für die Kostengruppe gefunden (z. B. „KG"); es wird nur nach Gewerk ausgewertet.',
    });
  }

  // 1. Rows.
  const lines: KbRow[] = [];
  table.zeilen.forEach((raw, i) => {
    const nr = table.zeilennummern?.[i] ?? i + 2;
    const rawCostGroup = sp.kg ? raw[sp.kg] : null;
    const costGroupInfo = readCostGroups(rawCostGroup);
    let designation = sp.bezeichnung ? textFrom(raw[sp.bezeichnung]) : null;
    if (costGroupInfo.unklar) {
      report.push({
        art: 'unklar',
        text: `Zeile ${nr}: „${String(rawCostGroup)}“ ist keine dreistellige Kostengruppe; Zeile ohne KG übernommen.`,
        zeile: nr,
      });
    }
    if (!designation && costGroupInfo.rest) designation = costGroupInfo.rest;
    const trade = sp.gewerk ? textFrom(raw[sp.gewerk]) : null;
    const texts = [designation, trade, costGroupInfo.unklar ? String(rawCostGroup) : null].filter(
      (t): t is string => t !== null,
    );
    let kindWord: KbRowKind = 'kosten';
    let kg = costGroupInfo.kg;
    if (texts.some((t) => SUBTOTAL.test(t))) kindWord = 'teilsumme';
    else if (texts.some((t) => SUM.test(t))) {
      // „Summe KG 300" with an empty KG cell: the number in the text names the group.
      const named = texts.join(' ').match(/\b\d{3}\b/g) ?? [];
      if (!kg && named.length === 1) kg = named[0] as string;
      kindWord = kg ? 'summe' : 'gesamt';
    }
    const line: KbRow = {
      zeile: nr,
      art: kindWord,
      kg,
      bezeichnung: designation,
      gewerk: kindWord === 'kosten' ? trade : null,
      los: sp.los ? textFrom(raw[sp.los]) : null,
      menge: sp.menge ? numberFrom(raw[sp.menge]) : null,
      einheit: sp.einheit ? textFrom(raw[sp.einheit]) : null,
      ep: sp.ep ? numberFrom(raw[sp.ep]) : null,
      betrag: sp.betrag ? numberFrom(raw[sp.betrag]) : null,
    };
    if (kindWord !== 'kosten') line.text = texts.join(' · ');
    if (
      sp.betrag &&
      raw[sp.betrag] !== null &&
      raw[sp.betrag] !== undefined &&
      line.betrag === null
    ) {
      report.push({
        art: 'unklar',
        text: `Zeile ${nr}: Betrag „${String(raw[sp.betrag])}“ ist keine Zahl; bleibt leer.`,
        zeile: nr,
      });
    }
    if (kindWord === 'kosten' && !kg && !trade && !designation && line.betrag === null) return;
    lines.push(line);
  });

  // 2. Groups: every number in the file, plus the ancestors its digits imply.
  const nodes = new Map<string, CostGroupNode>();
  const fetch = (kg: string, derived: boolean): CostGroupNode => {
    let k = nodes.get(kg);
    if (!k) {
      k = {
        kg,
        ebene: costGroupLevel(kg),
        eltern: costGroupParents(kg),
        name: null,
        abgeleitet: derived,
        kinder: [],
        zeilen: [],
        angegeben: null,
        angegebenZeile: null,
        berechnet: 0,
        ohneBetrag: 0,
        wert: null,
      };
      nodes.set(kg, k);
    } else if (!derived) k.abgeleitet = false;
    return k;
  };
  for (const z of lines) {
    if (!z.kg) continue;
    fetch(z.kg, false);
    for (let e = costGroupParents(z.kg); e !== null; e = costGroupParents(e)) fetch(e, true);
  }
  for (const k of nodes.values()) {
    if (k.eltern) nodes.get(k.eltern)?.kinder.push(k.kg);
  }
  for (const k of nodes.values()) k.kinder.sort();

  // 3. A single cost row on a group that has sub-groups in the file is the
  //    group's heading line: its amount is the group's stated sum.
  for (const k of nodes.values()) {
    const own = lines.filter((z) => z.kg === k.kg && z.art === 'kosten');
    if (k.kinder.length > 0 && own.length === 1) {
      const g = own[0] as KbRow;
      g.art = 'gruppe';
      k.name = g.bezeichnung;
    } else if (k.kinder.length > 0 && own.length > 1) {
      report.push({
        art: 'unklar',
        text: `KG ${k.kg} hat eigene Zeilen (${own.map((z) => z.zeile).join(', ')}) und Untergruppen; die Zeilen zählen als Kosten direkt in KG ${k.kg}.`,
      });
    }
  }
  for (const z of lines) {
    if (!z.kg) continue;
    const k = nodes.get(z.kg) as CostGroupNode;
    if (z.art === 'kosten') k.zeilen.push(z.zeile);
    if (z.art === 'gruppe' || z.art === 'summe') {
      if (k.angegebenZeile !== null) {
        report.push({
          art: 'unklar',
          text: `KG ${k.kg}: mehrere Summen (Zeilen ${k.angegebenZeile} und ${z.zeile}); geprüft wird die erste.`,
          zeile: z.zeile,
        });
        continue;
      }
      k.angegeben = z.betrag;
      k.angegebenZeile = z.zeile;
    }
  }

  // 4. Bottom-up: deepest level first.
  const byLevel = [...nodes.values()].sort((a, b) => b.ebene - a.ebene);
  const rowNo = new Map(lines.map((z) => [z.zeile, z]));
  for (const k of byLevel) {
    let sum = 0;
    let without = 0;
    for (const nr of k.zeilen) {
      const z = rowNo.get(nr) as KbRow;
      if (z.betrag === null) without += 1;
      else sum += z.betrag;
    }
    for (const kind of k.kinder) {
      const c = nodes.get(kind) as CostGroupNode;
      if (c.angegeben !== null) sum += c.angegeben;
      else {
        sum += c.berechnet;
        without += c.ohneBetrag;
      }
    }
    k.berechnet = round2(sum);
    k.ohneBetrag = without;
    k.wert =
      k.angegeben ??
      (without === 0 && (k.zeilen.length > 0 || k.kinder.length > 0) ? k.berechnet : null);

    const pieces = k.zeilen.length + k.kinder.length;
    if (k.angegeben === null) continue;
    if (pieces === 0) continue; // a group stated only as a sum has nothing to check against
    if (without > 0) {
      notChecked.push({
        was: `Summe KG ${k.kg} (Zeile ${k.angegebenZeile})`,
        grund: `${without} Zeile(n) darunter ohne Betrag — Summe aus den Zeilen unvollständig.`,
      });
      continue;
    }
    if (!cents(k.angegeben, k.berechnet)) {
      fresh(
        'fehler',
        `kg:${k.kg}`,
        `Summe KG ${k.kg} in Zeile ${k.angegebenZeile} stimmt nicht mit ihren Zeilen überein.`,
        [
          { label: 'angegeben', value: eur(k.angegeben) },
          { label: 'aus den Zeilen', value: eur(k.berechnet) },
          { label: 'Differenz', value: eur(round2(k.angegeben - k.berechnet)) },
        ],
      );
    }
  }

  // 5. Menge × EP against the stated amount, per row.
  for (const z of lines) {
    if (z.art !== 'kosten' || z.menge === null || z.ep === null) continue;
    const product = round2(z.menge * z.ep);
    if (z.betrag === null) {
      report.push({
        art: 'info',
        text: `Zeile ${z.zeile}: Menge × EP = ${eur(product)}, aber kein Betrag; Betrag bleibt leer.`,
        zeile: z.zeile,
      });
    } else if (!cents(product, z.betrag)) {
      fresh('fehler', `zeile:${z.zeile}`, `Zeile ${z.zeile}: Menge × EP ergibt nicht den Betrag.`, [
        { label: 'Menge × EP', value: `${z.menge} × ${eur(z.ep)} = ${eur(product)}` },
        { label: 'Betrag', value: eur(z.betrag) },
      ]);
    }
  }

  // 6. Totals: cost rows without KG + the top-level groups.
  const withoutCostGroup = lines.filter((z) => z.art === 'kosten' && !z.kg);
  let total = 0;
  let totalWithout = 0;
  for (const z of withoutCostGroup) {
    if (z.betrag === null) totalWithout += 1;
    else total += z.betrag;
  }
  const topmost = [...nodes.values()].filter((k) => k.eltern === null || !nodes.has(k.eltern));
  for (const k of topmost) {
    if (k.angegeben !== null) total += k.angegeben;
    else {
      total += k.berechnet;
      totalWithout += k.ohneBetrag;
    }
  }
  total = round2(total);
  let totalGiven: number | null = null;
  for (const z of lines.filter((r) => r.art === 'gesamt')) {
    // „Summe KG 300 + 400" names the groups it adds up; otherwise it is everything.
    const named = (z.text ?? '').match(/\b\d{3}\b/g) ?? [];
    let targetValue = total;
    let without = totalWithout;
    if (named.length > 1) {
      targetValue = 0;
      without = 0;
      for (const g of named) {
        const k = nodes.get(g);
        if (!k) continue;
        if (k.angegeben !== null) targetValue += k.angegeben;
        else {
          targetValue += k.berechnet;
          without += k.ohneBetrag;
        }
      }
      targetValue = round2(targetValue);
    }
    if (totalGiven === null) totalGiven = z.betrag;
    if (z.betrag === null) continue;
    if (without > 0) {
      notChecked.push({
        was: `Gesamtsumme Zeile ${z.zeile}`,
        grund: `${without} Zeile(n) ohne Betrag — Summe unvollständig.`,
      });
    } else if (!cents(z.betrag, targetValue)) {
      fresh(
        'fehler',
        `zeile:${z.zeile}`,
        `Gesamtsumme in Zeile ${z.zeile} stimmt nicht mit den Zeilen überein.`,
        [
          { label: 'angegeben', value: eur(z.betrag) },
          { label: 'aus den Zeilen', value: eur(targetValue) },
          { label: 'Differenz', value: eur(round2(z.betrag - targetValue)) },
        ],
      );
    }
  }
  for (const z of lines.filter((r) => r.art === 'teilsumme')) {
    notChecked.push({
      was: `Teilsumme Zeile ${z.zeile} („${z.bezeichnung ?? z.text ?? ''}“)`,
      grund: 'Eine „davon"-Zeile nennt keine prüfbare Auswahl von Zeilen.',
    });
  }

  // 7. Per Gewerk.
  const trades = new Map<string, TradeCosts>();
  for (const z of lines) {
    if (z.art !== 'kosten') continue;
    const name = z.gewerk ?? 'ohne Gewerk';
    let g = trades.get(name);
    if (!g) {
      g = { gewerk: name, lose: [], kgs: [], summe: 0, zeilen: [], ohneBetrag: 0 };
      trades.set(name, g);
    }
    g.zeilen.push(z.zeile);
    if (z.los && !g.lose.includes(z.los)) g.lose.push(z.los);
    if (z.kg && !g.kgs.includes(z.kg)) g.kgs.push(z.kg);
    if (z.betrag === null) g.ohneBetrag += 1;
    else g.summe = round2(g.summe + z.betrag);
  }

  if (withoutCostGroup.length > 0 && sp.kg) {
    report.push({
      art: 'unklar',
      text: `${withoutCostGroup.length} Kostenzeile(n) ohne Kostengruppe: Zeilen ${withoutCostGroup.map((z) => z.zeile).join(', ')}.`,
    });
  }
  const withoutAmount = lines.filter((z) => z.art === 'kosten' && z.betrag === null);
  if (withoutAmount.length > 0) {
    report.push({
      art: 'unklar',
      text: `${withoutAmount.length} Kostenzeile(n) ohne Betrag: Zeilen ${withoutAmount.map((z) => z.zeile).join(', ')}.`,
    });
  }

  return {
    name: table.name,
    stand: stateFrom(options.kopfzeilen ?? []),
    zeilen: lines,
    gruppen: [...nodes.values()].sort((a, b) => a.kg.localeCompare(b.kg)),
    gewerke: [...trades.values()],
    ohneKg: withoutCostGroup.map((z) => z.zeile),
    gesamt: { angegeben: totalGiven, berechnet: total, ohneBetrag: totalWithout },
    befunde: findings,
    nichtGeprueft: notChecked,
    bericht: report,
    spalten: sp,
  };
}

/** `.xlsx` (first sheet with a KG or amount column, or `blatt`) or `.csv` → Kostenberechnung. */
export async function costCalculationFromFile(
  bytes: Uint8Array,
  fileName: string,
  options: { blatt?: string | number } = {},
): Promise<ConverterResult<CostCalculation>> {
  const readResult = await readTables(bytes, fileName, KB_SYNONYMS, ['betrag'], options.blatt);
  if (!readResult.ok) return readResult;
  const table =
    readResult.ergebnis.find((t) => {
      const { zuordnung: assignment } = findColumns(t, KB_SYNONYMS);
      return (
        assignment.betrag !== undefined &&
        (assignment.kg !== undefined || assignment.gewerk !== undefined)
      );
    }) ?? (readResult.ergebnis[0] as ConvertedTable);
  const others = readResult.ergebnis.filter((t) => t !== table).map((t) => `„${t.name}“`);
  const upfront: Message[] =
    others.length > 0
      ? [{ art: 'verworfen', text: `Weitere Blätter nicht ausgewertet: ${others.join(', ')}.` }]
      : [];
  const kb = readCostCalculation(table, {
    kopfzeilen: headerTexts(readResult.bericht, table.name),
  });
  const own = readResult.bericht.filter((m) => m.text.startsWith(`„${table.name}“:`));
  return { ok: true, ergebnis: kb, bericht: [...upfront, ...own, ...kb.bericht] };
}
