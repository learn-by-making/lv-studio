import { type IsoDate, isIsoDate, plusKT } from './calendar.js';

/** One activity of the Bauzeitenplan. */
export interface ScheduleProcess {
  id: string;
  /** Gewerk id, as the project stack (packages/stapel) identifies Gewerke. */
  gewerk: string;
  /** Display name of the Gewerk, if the source had one. */
  gewerkName?: string;
  losNr?: string;
  beginn: IsoDate;
  /** Missing stays missing. */
  ende: IsoDate | null;
  /** Net estimate from the Kostenberechnung. `null` = not known, never 0. */
  kostenschaetzung: number | null;
}

/** Minimal table input (independent of packages/wandler on purpose). */
export interface TableInput {
  spalten: string[];
  zeilen: (string | number | null | undefined)[][];
}

export interface RowMessage {
  /** 1-based data row number (heading excluded). */
  zeile: number;
  feld: string;
  grund: string;
}

export interface ConstructionScheduleResult {
  vorgaenge: ScheduleProcess[];
  /** Rows left out, with reason. */
  ausgelassen: RowMessage[];
  /** Rows kept but with a missing or doubtful value. */
  hinweise: RowMessage[];
  /** Which column was read for which field (`null` = not found). */
  zuordnung: Record<ScheduleField, string | null>;
  /**
   * One German line per field: which column was taken and why („Gewerk ← Spalte
   * „Gewerk“ (genaue Überschrift)“, or „… (Synonym „vorgang“)“). A synonym is
   * only taken when no column carries the field's own heading — the choice is
   * reported, never silent.
   */
  spaltenWahl: string[];
}

type ScheduleField = 'id' | 'gewerkId' | 'gewerk' | 'losNr' | 'beginn' | 'ende' | 'kosten';

const FIELD_NAME: Record<ScheduleField, string> = {
  id: 'Vorgangs-Nr.',
  gewerkId: 'Gewerk-Kürzel',
  gewerk: 'Gewerk',
  losNr: 'Los',
  beginn: 'Beginn',
  ende: 'Ende',
  kosten: 'Kosten',
};

/** Heading synonyms, compared after normalising (lower case, no punctuation or spaces). */
export const HEADINGS: Record<ScheduleField, string[]> = {
  id: ['id', 'nr', 'vorgangsnr', 'vorgangnr', 'lfdnr', 'vorgangsnummer', 'vorgangsid'],
  gewerkId: ['gewerkid', 'gewerkkürzel', 'kürzel', 'kuerzel', 'gewerkschlüssel'],
  gewerk: [
    'gewerk',
    'vorgang',
    'bezeichnung',
    'leistung',
    'vergabeeinheit',
    'name',
    'vorgangsname',
  ],
  losNr: ['los', 'losnr', 'losnummer', 'vergabelos'],
  beginn: ['beginn', 'start', 'anfang', 'von', 'ausführungsbeginn', 'baubeginn', 'anfangstermin'],
  ende: ['ende', 'fertigstellung', 'bis', 'ausführungsende', 'endtermin', 'abschluss'],
  kosten: [
    'kosten',
    'kostenschätzung',
    'kostenberechnung',
    'kostennetto',
    'netto',
    'budget',
    'betrag',
    'kostenberechnungnetto',
    'auftragswert',
    'schätzwert',
  ],
};

export function normaliseHeading(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9äöüß]/g, '');
}

export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Reads a date. Accepts `TT.MM.JJJJ`, `TT.MM.JJ` (20JJ), ISO `JJJJ-MM-TT`, and a
 * number as an Excel serial date (1900 system). Anything else is `null`.
 */
export function readDate(v: string | number | null | undefined): IsoDate | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 1 || v > 2_958_465) return null;
    // Excel day 25569 = 1970-01-01 (including Excel's 1900 leap-year quirk).
    return plusKT('1970-01-01', Math.floor(v) - 25569);
  }
  const s = v.trim();
  if (s === '') return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) {
    const d = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isIsoDate(d) ? d : null;
  }
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s);
  if (de) {
    const year = de[3]!.length === 2 ? `20${de[3]}` : de[3]!;
    const d = `${year}-${de[2]!.padStart(2, '0')}-${de[1]!.padStart(2, '0')}`;
    return isIsoDate(d) ? d : null;
  }
  return null;
}

/** Reads a German amount („1.234.567,89 €"). Not a number → `null`, never 0. */
export function readAmount(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = v.replace(/€|EUR|netto|\s/gi, '');
  if (s === '' || s === '-' || s === '–') return null;
  let t = s;
  if (/,\d{1,2}$/.test(t) || (t.includes(',') && !t.includes('.'))) {
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, '');
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function cellText(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

export function readConstructionSchedule(t: TableInput): ConstructionScheduleResult {
  const standard = t.spalten.map(normaliseHeading);
  const assignment = {} as Record<ScheduleField, string | null>;
  const index = {} as Record<ScheduleField, number>;
  const awarded = new Set<number>();
  const columnsChoice: string[] = [];
  const free = (j: number) => !awarded.has(j);
  // First every field's own heading (the first synonym: „gewerk“, „los“, „beginn“ …),
  // so „Gewerk“ in column 3 wins over „Vorgang“ in column 2; then the other
  // synonyms in their priority order; then a heading that starts with one.
  const fields = Object.keys(HEADINGS) as ScheduleField[];
  for (const field of fields) index[field] = -1;
  const take = (field: ScheduleField, i: number, how: string) => {
    index[field] = i;
    awarded.add(i);
    columnsChoice.push(`${FIELD_NAME[field]} ← Spalte „${t.spalten[i] ?? ''}“ (${how})`);
  };
  for (const field of fields) {
    const own = HEADINGS[field][0] as string;
    const i = standard.findIndex((n, j) => free(j) && n === own);
    if (i >= 0) take(field, i, 'genaue Überschrift');
  }
  for (const field of fields) {
    if (index[field] >= 0) continue;
    for (const syn of HEADINGS[field].slice(1)) {
      const i = standard.findIndex((n, j) => free(j) && n === syn);
      if (i >= 0) {
        take(field, i, `Synonym „${syn}“`);
        break;
      }
    }
  }
  for (const field of fields) {
    if (index[field] >= 0) continue;
    const i = standard.findIndex(
      (n, j) => free(j) && HEADINGS[field].some((x) => n.startsWith(x)),
    );
    if (i >= 0) take(field, i, 'Überschrift beginnt mit einem Synonym');
  }
  for (const field of fields) {
    assignment[field] = index[field] >= 0 ? (t.spalten[index[field]] ?? null) : null;
    if (index[field] < 0) columnsChoice.push(`${FIELD_NAME[field]}: keine Spalte gefunden`);
  }
  const omitted: RowMessage[] = [];
  const hints: RowMessage[] = [];
  const processes: ScheduleProcess[] = [];
  const cell = (z: (string | number | null | undefined)[], f: ScheduleField) =>
    index[f] >= 0 ? z[index[f]] : undefined;
  const ids = new Set<string>();

  t.zeilen.forEach((z, k) => {
    const no = k + 1;
    if (z.every((c) => cellText(c) === '')) return;
    const name = cellText(cell(z, 'gewerk'));
    const tradeIdRaw = cellText(cell(z, 'gewerkId'));
    if (name === '' && tradeIdRaw === '') {
      omitted.push({ zeile: no, feld: 'gewerk', grund: 'Kein Gewerk angegeben' });
      return;
    }
    const startRaw = cell(z, 'beginn');
    const startDate = readDate(startRaw);
    if (!startDate) {
      omitted.push({
        zeile: no,
        feld: 'beginn',
        grund:
          cellText(startRaw) === ''
            ? 'Kein Beginn angegeben; ein Termin wird nicht erfunden'
            : `Beginn „${cellText(startRaw)}" ist kein lesbares Datum`,
      });
      return;
    }
    const endRaw = cell(z, 'ende');
    const end = readDate(endRaw);
    if (!end) {
      hints.push({
        zeile: no,
        feld: 'ende',
        grund:
          cellText(endRaw) === ''
            ? 'Kein Ende angegeben'
            : `Ende „${cellText(endRaw)}" nicht lesbar`,
      });
    } else if (end < startDate) {
      hints.push({ zeile: no, feld: 'ende', grund: 'Ende liegt vor dem Beginn' });
    }
    const costsRaw = cell(z, 'kosten');
    const costs = readAmount(costsRaw);
    if (costs === null) {
      hints.push({
        zeile: no,
        feld: 'kosten',
        grund:
          cellText(costsRaw) === ''
            ? 'Keine Kostenschätzung; der Wert bleibt leer'
            : `Kosten „${cellText(costsRaw)}" nicht lesbar; der Wert bleibt leer`,
      });
    }
    const trade = tradeIdRaw !== '' ? tradeIdRaw : slug(name);
    let id = cellText(cell(z, 'id')) || `${trade}-${no}`;
    if (ids.has(id)) {
      hints.push({
        zeile: no,
        feld: 'id',
        grund: `Vorgangs-Nr. „${id}" doppelt; Zeilennummer angehängt`,
      });
      id = `${id}-${no}`;
    }
    ids.add(id);
    const v: ScheduleProcess = { id, gewerk: trade, beginn: startDate, ende: end, kostenschaetzung: costs };
    if (name !== '') v.gewerkName = name;
    const lotValue = cellText(cell(z, 'losNr'));
    if (lotValue !== '') v.losNr = lotValue;
    processes.push(v);
  });

  return { vorgaenge: processes, ausgelassen: omitted, hinweise: hints, zuordnung: assignment, spaltenWahl: columnsChoice };
}

/** A Los: the Vorgänge of one Gewerk (and Los-Nr.), with their earliest start. */
export interface ScheduleLot {
  id: string;
  gewerk: string;
  gewerkName: string;
  losNr?: string;
  vorgaenge: string[];
  ausfuehrungsbeginn: IsoDate;
  ausfuehrungsende: IsoDate | null;
  /** Sum of the known estimates; `null` if no Vorgang has one. */
  kostenschaetzung: number | null;
  /** Vorgänge of this Los without an estimate (named, not counted as 0). */
  ohneKosten: string[];
}

export function lotId(v: Pick<ScheduleProcess, 'gewerk' | 'losNr'>): string {
  return v.losNr ? `${v.gewerk}#${v.losNr}` : v.gewerk;
}

/** Groups Vorgänge into Lose by Gewerk and Los-Nr. Order: first appearance. */
export function buildLots(processes: ScheduleProcess[]): ScheduleLot[] {
  const map = new Map<string, ScheduleLot>();
  for (const v of processes) {
    const id = lotId(v);
    let l = map.get(id);
    if (!l) {
      l = {
        id,
        gewerk: v.gewerk,
        gewerkName: v.gewerkName ?? v.gewerk,
        vorgaenge: [],
        ausfuehrungsbeginn: v.beginn,
        ausfuehrungsende: v.ende,
        kostenschaetzung: null,
        ohneKosten: [],
      };
      if (v.losNr) l.losNr = v.losNr;
      map.set(id, l);
    }
    l.vorgaenge.push(v.id);
    if (v.beginn < l.ausfuehrungsbeginn) l.ausfuehrungsbeginn = v.beginn;
    if (v.ende && (!l.ausfuehrungsende || v.ende > l.ausfuehrungsende)) l.ausfuehrungsende = v.ende;
    if (v.kostenschaetzung === null) l.ohneKosten.push(v.id);
    else l.kostenschaetzung = (l.kostenschaetzung ?? 0) + v.kostenschaetzung;
  }
  return [...map.values()];
}
