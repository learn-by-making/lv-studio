import { compareOz, type Position } from '@lv-studio/lv-model';
import {
  markerRow,
  type ConvertedTable,
  tableToXlsx,
  type ConverterResult,
  type XlsxFile,
  type CellValue,
} from '@lv-studio/wandler';
import { positionTo } from './oz.js';
import { standardHeading } from './table.js';
import type { ReadComment, Meldung } from './types.js';

/**
 * The Hinweistabelle: the comments of a Lese-LV round as numbered points,
 * sent to the office, answered and read back.
 *
 * Numbering: rows already in the table keep their Nr. New ones are numbered
 * after the highest Nr, **in OZ order, comments without OZ last** (by page,
 * then as read) — so the same comments numbered from the PDF or from the
 * exported list get the same numbers.
 *
 * The exported sheet carries the marker `# lv-studio-Vorlage wandler/1 ·
 * hinweise · <Name>` (docs/invariants.md: a file this app wrote is read back without
 * guessing). Answers come back by **Nr, then OZ** — by OZ only when exactly
 * one row has it. A row whose text, OZ or earlier answer contradicts ours is
 * reported and not applied: two documents that disagree are not merged.
 */

export type HintStatus = 'offen' | 'erledigt' | 'abgelehnt';

export interface HintRow {
  nr: number;
  /** The LV's OZ where the comment was matched, else the OZ as found, else `null`. */
  oz: string | null;
  seite: number | null;
  hinweis: string;
  verfasser: string | null;
  datum: string | null;
  antwort: string;
  status: HintStatus;
  /** Spur the round belongs to (`packages/stapel` id), or `null`. */
  spur: string | null;
  /** „Einarbeiten": the LV position the comment is about, where known. */
  positionKey: string | null;
  /** Where the OZ came from, and anything to check about it. */
  ozHinweis: string;
  /** Id of the comment (`LeseKommentar.id`). */
  quelle: string;
}

export const HINT_TEMPLATE_KIND = 'hinweise';

export interface HintOptions {
  spur?: string | null;
  /** The LV, to turn a printed OZ into the LV's OZ and a position key. */
  positionen?: readonly Position[];
  /** The table so far; its rows keep their Nr, answer and status. */
  bestehend?: readonly HintRow[];
}

function standard(text: string): string {
  return text
    .replace(/[„“”«»]/g, '"')
    .replace(/[‘’‚]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function ozParts(oz: string): number[] | null {
  const t = oz.trim();
  return /^\d+(\.\d+)*$/.test(t) ? t.split('.').map(Number) : null;
}

/** Same OZ, or the shorter one (≥ 2 parts) is the tail of the longer (`01.0010` ~ `1.01.0010`). */
export function ozFits(a: string, b: string): boolean {
  const ta = ozParts(a);
  const tb = ozParts(b);
  if (!ta || !tb) return a.trim() === b.trim();
  const [k, l] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (k.length < 2 && k.length !== l.length) return false;
  return k.every((v, i) => v === l[l.length - k.length + i]);
}

/** OZ order; an OZ without lot (`05.0010`) is compared to a full one by title and position. */
function compareOzLocal(a: string, b: string): number {
  const ta = ozParts(a);
  const tb = ozParts(b);
  if (!ta || !tb) return a.localeCompare(b, 'de-DE');
  if (ta.length === tb.length) return compareOz(a, b) || ta.join('.').localeCompare(tb.join('.'));
  const n = Math.min(ta.length, tb.length);
  for (let i = n; i > 0; i -= 1) {
    const d = (ta[ta.length - i] as number) - (tb[tb.length - i] as number);
    if (d !== 0) return d;
  }
  return ta.length - tb.length;
}

function sortKey(
  a: HintRow,
  b: HintRow,
  order: Map<string, number>,
): number {
  if (a.oz && b.oz)
    return compareOzLocal(a.oz, b.oz) || order.get(a.quelle)! - order.get(b.quelle)!;
  if (a.oz) return -1;
  if (b.oz) return 1;
  return (
    (a.seite ?? 1e9) - (b.seite ?? 1e9) || order.get(a.quelle)! - order.get(b.quelle)!
  );
}

/** Comments → rows of the Hinweistabelle. */
export function hintTable(
  comments: readonly ReadComment[],
  options: HintOptions = {},
): { zeilen: HintRow[]; bericht: Meldung[] } {
  const report: Meldung[] = [];
  const existing = [...(options.bestehend ?? [])];
  const bySource = new Map(existing.map((z) => [z.quelle, z]));
  const alreadyThere = (oz: string | null, text: string) =>
    existing.find(
      (z) =>
        standard(z.hinweis) === standard(text) &&
        ((z.oz === null && oz === null) || (z.oz !== null && oz !== null && ozFits(z.oz, oz))),
    );
  const order = new Map(comments.map((k, i) => [k.id, i]));
  const fresh: HintRow[] = [];

  for (const k of comments) {
    if (bySource.has(k.id)) continue;
    let oz = k.oz;
    let positionKey: string | null = null;
    let ozHint = k.ozHinweis;
    if (k.oz && options.positionen) {
      const t = positionTo(k.oz, options.positionen);
      if (t.position) {
        oz = t.position.oz;
        positionKey = t.position.key;
        if (t.wie === 'titelPosition') ozHint = `${ozHint}; ${t.grund}`.replace(/^; /, '');
      } else {
        ozHint = `${ozHint}; ${t.grund}`.replace(/^; /, '');
        report.push({ art: 'unklar', text: `${k.id}: ${t.grund}` });
      }
    }
    const text =
      k.text !== '' ? k.text : k.markierterText ? `Markierung: „${k.markierterText}“` : '';
    const duplicate =
      alreadyThere(oz, text) ??
      fresh.find((z) => standard(z.hinweis) === standard(text) && (z.oz ?? '') === (oz ?? ''));
    if (duplicate) {
      report.push({
        art: 'info',
        text: `${k.id}: gleicher Hinweis wie Nr. ${duplicate.nr || '(neu)'} (${duplicate.quelle}) — nicht doppelt aufgenommen.`,
      });
      continue;
    }
    fresh.push({
      nr: 0,
      oz,
      seite: k.seite,
      hinweis: text,
      verfasser: k.verfasser,
      datum: k.datum ?? k.datumRoh,
      antwort: '',
      status: 'offen',
      spur: options.spur ?? null,
      positionKey,
      ozHinweis: ozHint,
      quelle: k.id,
    });
  }
  fresh.sort((a, b) => sortKey(a, b, order));
  let no = existing.reduce((m, z) => Math.max(m, z.nr), 0);
  for (const z of fresh) z.nr = ++no;
  const withoutOz = fresh.filter((z) => z.oz === null).length;
  if (withoutOz > 0)
    report.push({ art: 'unklar', text: `${withoutOz} Hinweis(e) ohne OZ — am Ende der Liste.` });
  const toCheck = fresh.filter((z) => z.ozHinweis.includes('zu prüfen')).length;
  if (toCheck > 0)
    report.push({
      art: 'unklar',
      text: `${toCheck} OZ aus dem Seitentext gelesen — zu prüfen.`,
    });
  return { zeilen: [...existing, ...fresh].sort((a, b) => a.nr - b.nr), bericht: report };
}

function germanDate(iso: string | null): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(iso);
  if (!m) return iso;
  const day = `${m[3]}.${m[2]}.${m[1]}`;
  return m[4] && !(m[4] === '00' && m[5] === '00') ? `${day} ${m[4]}:${m[5]}` : day;
}

export const HINT_COLUMNS: ConvertedTable['spalten'] = [
  { key: 'nr', label: 'Nr' },
  { key: 'oz', label: 'OZ' },
  { key: 'seite', label: 'Seite' },
  { key: 'hinweis', label: 'Hinweis' },
  { key: 'verfasser', label: 'Verfasser' },
  { key: 'datum', label: 'Datum' },
  { key: 'antwort', label: 'Antwort' },
  { key: 'status', label: 'Status' },
  { key: 'spur', label: 'Workflow' },
];

/** Rows → `Tabelle` with our marker, for `tabelleZuXlsx` / `tabelleZuCsv`. */
export function hintTableAsTable(
  lines: readonly HintRow[],
  name = 'Hinweise',
): ConvertedTable {
  return {
    name,
    spalten: HINT_COLUMNS,
    zeilen: lines.map((z) => ({
      nr: z.nr,
      oz: z.oz,
      seite: z.seite,
      hinweis: z.hinweis,
      verfasser: z.verfasser,
      datum: germanDate(z.datum),
      antwort: z.antwort === '' ? null : z.antwort,
      status: z.status,
      spur: z.spur,
    })),
    hinweise: [
      'Antworten in die Spalte „Antwort“, Status: offen, erledigt oder abgelehnt. Nr nicht ändern.',
    ],
    vorlage: {
      version: 'wandler/1',
      art: HINT_TEMPLATE_KIND,
      zeile: markerRow(HINT_TEMPLATE_KIND, name),
    },
  };
}

/** The Hinweistabelle as `.xlsx` (written by `@lv-studio/datei` through `wandler`). */
export function hintTableXlsx(
  lines: readonly HintRow[],
  name = 'Hinweise',
): ConverterResult<XlsxFile> {
  return tableToXlsx(hintTableAsTable(lines, name));
}

const ANSWER_SYNONYMS = {
  nr: ['nr', 'lfdnr', 'nummer', 'no', 'punkt'],
  oz: ['oz', 'pos', 'position', 'ordnungszahl'],
  antwort: ['antwort', 'antworten', 'stellungnahme', 'erledigung', 'reaktion', 'antwortbuero'],
  status: ['status', 'stand'],
  hinweis: ['hinweis', 'kommentar', 'anmerkung', 'inhalt', 'comment'],
} as const;

type AnswerField = keyof typeof ANSWER_SYNONYMS;

/** A status word → status. `null` for empty; `undefined` for a word not understood. */
export function readStatus(
  raw: string,
): { status: HintStatus | null; gelesenAls?: string } | undefined {
  const t = standardHeading(raw);
  if (t === '') return { status: null };
  if (['offen', 'open', 'neu', 'inbearbeitung'].includes(t)) return { status: 'offen' };
  if (['erledigt', 'done', 'geklaert', 'eingearbeitet', 'ok', 'abgeschlossen'].includes(t))
    return { status: 'erledigt' };
  if (['beantwortet', 'answered'].includes(t))
    return { status: 'erledigt', gelesenAls: raw.trim() };
  if (['abgelehnt', 'rejected', 'nichtuebernommen', 'entfaellt'].includes(t))
    return { status: 'abgelehnt' };
  return undefined;
}

function cell(w: CellValue | undefined): string {
  return w === null || w === undefined ? '' : String(w).trim();
}

export interface AnswerResult {
  zeilen: HintRow[];
  /** Nr of the rows that took an answer or a status. */
  uebernommen: number[];
  bericht: Meldung[];
}

/** Answers from a returned table (our export or the office's own sheet) → rows. */
export function readAnswers(
  lines: readonly HintRow[],
  table: ConvertedTable,
): AnswerResult {
  const report: Meldung[] = [];
  const s: Partial<Record<AnswerField, string>> = {};
  for (const f of Object.keys(ANSWER_SYNONYMS) as AnswerField[]) {
    const syn: readonly string[] = ANSWER_SYNONYMS[f];
    const columnIndex = table.spalten.find((x) => syn.includes(standardHeading(x.label)));
    if (columnIndex) s[f] = columnIndex.key;
  }
  const out = lines.map((z) => ({ ...z }));
  if (!s.antwort && !s.status) {
    report.push({
      art: 'verworfen',
      text: `„${table.name}“: weder Spalte „Antwort“ noch „Status“ — nichts übernommen.`,
    });
    return { zeilen: out, uebernommen: [], bericht: report };
  }
  if (!s.nr && !s.oz) {
    report.push({
      art: 'verworfen',
      text: `„${table.name}“: weder Spalte „Nr“ noch „OZ“ — Zuordnung nicht möglich.`,
    });
    return { zeilen: out, uebernommen: [], bericht: report };
  }
  const adopted: number[] = [];
  const reinterpreted: string[] = [];
  let withoutAnswer = 0;

  table.zeilen.forEach((row, i) => {
    const line = table.zeilennummern?.[i] ?? i + 2;
    const noRaw = s.nr ? cell(row[s.nr]) : '';
    const ozRaw = s.oz ? cell(row[s.oz]) : '';
    const answer = s.antwort ? cell(row[s.antwort]) : '';
    const statusRaw = s.status ? cell(row[s.status]) : '';
    const hintRaw = s.hinweis ? cell(row[s.hinweis]) : '';
    if (noRaw === '' && ozRaw === '' && answer === '' && statusRaw === '') return;

    let target: HintRow | undefined;
    if (noRaw !== '') {
      const no = Number(noRaw.replace(/\.$/, ''));
      target = Number.isInteger(no) ? out.find((z) => z.nr === no) : undefined;
      if (!target) {
        report.push({
          art: 'verworfen',
          text: `Zeile ${line}: Nr. ${noRaw} nicht in der Hinweistabelle.`,
          zeile: line,
        });
        return;
      }
      if (ozRaw !== '' && (target.oz === null || !ozFits(target.oz, ozRaw))) {
        report.push({
          art: 'verworfen',
          text: `Zeile ${line}: Nr. ${target.nr} hat OZ ${target.oz ?? '—'}, die Datei sagt ${ozRaw} — widerspricht sich, nicht übernommen.`,
          zeile: line,
        });
        return;
      }
    } else {
      const candidates = out.filter((z) => z.oz !== null && ozFits(z.oz, ozRaw));
      if (candidates.length !== 1) {
        report.push({
          art: candidates.length === 0 ? 'verworfen' : 'unklar',
          text:
            candidates.length === 0
              ? `Zeile ${line}: OZ ${ozRaw} ohne Hinweis in der Tabelle — nicht übernommen.`
              : `Zeile ${line}: OZ ${ozRaw} passt zu Nr. ${candidates.map((z) => z.nr).join(', ')} — mehrdeutig, nicht übernommen.`,
          zeile: line,
        });
        return;
      }
      target = candidates[0]!;
    }
    if (hintRaw !== '' && standard(hintRaw) !== standard(target.hinweis)) {
      report.push({
        art: 'verworfen',
        text: `Zeile ${line}: Text zu Nr. ${target.nr} weicht ab („${hintRaw.slice(0, 60)}“ statt „${target.hinweis.slice(0, 60)}“) — nicht übernommen.`,
        zeile: line,
      });
      return;
    }
    const st = readStatus(statusRaw);
    if (st === undefined) {
      report.push({
        art: 'unklar',
        text: `Zeile ${line}: Status „${statusRaw}“ nicht verstanden — Status von Nr. ${target.nr} bleibt.`,
        zeile: line,
      });
    } else if (st.gelesenAls) {
      reinterpreted.push(String(target.nr));
    }
    let changed = false;
    if (answer !== '') {
      if (target.antwort !== '' && standard(target.antwort) !== standard(answer)) {
        report.push({
          art: 'verworfen',
          text: `Zeile ${line}: Nr. ${target.nr} hat schon die Antwort „${target.antwort.slice(0, 60)}“ — abweichende Antwort nicht übernommen.`,
          zeile: line,
        });
        return;
      }
      if (target.antwort !== answer) {
        target.antwort = answer;
        changed = true;
      }
    } else withoutAnswer += 1;
    if (st?.status && st.status !== target.status) {
      target.status = st.status;
      changed = true;
    }
    if (changed) adopted.push(target.nr);
  });

  if (reinterpreted.length > 0) {
    report.push({
      art: 'info',
      text: `Status „beantwortet“ als „erledigt“ gelesen (Nr. ${reinterpreted.join(', ')}).`,
    });
  }
  if (withoutAnswer > 0) report.push({ art: 'info', text: `${withoutAnswer} Zeile(n) ohne Antwort.` });
  report.push({ art: 'info', text: `${adopted.length} Hinweis(e) aktualisiert.` });
  return { zeilen: out, uebernommen: adopted, bericht: report };
}

/* ------------------------------------------------------------------ *
 * Offene Punkte (structural copy of packages/stapel/src/types.ts)
 * ------------------------------------------------------------------ */

/** Structural copy of `OpenItem` in `packages/stapel/src/types.ts` (no dependency). */
export interface ProofOpenItem {
  id: string;
  art: 'frage' | 'notiz' | 'konflikt' | 'hinweis' | 'kommentar';
  thema: string;
  spur: string | null;
  oz?: string;
  von: string;
  am: string;
  antwort?: string;
  erledigt: boolean;
  nr?: number;
  quelle?: string;
}

/**
 * Rows → open points (`art: 'kommentar'`). `erledigt` for erledigt and
 * abgelehnt; a rejection is said in the answer („Abgelehnt: …"), because the
 * open-point shape has no third state.
 */
export function asOpenItems(
  lines: readonly HintRow[],
  options: { spur?: string | null } = {},
): ProofOpenItem[] {
  return lines.map((z) => {
    const p: ProofOpenItem = {
      id: `leselv:${z.quelle}`,
      art: 'kommentar',
      thema: z.hinweis,
      spur: options.spur !== undefined ? options.spur : z.spur,
      von: z.verfasser ?? '',
      am: z.datum ?? '',
      erledigt: z.status !== 'offen',
      nr: z.nr,
      quelle: `leselv:${z.quelle}`,
    };
    if (z.oz) p.oz = z.oz;
    const answer =
      z.status === 'abgelehnt' && !/^abgelehnt/i.test(z.antwort)
        ? `Abgelehnt${z.antwort ? `: ${z.antwort}` : ''}`
        : z.antwort;
    if (answer !== '') p.antwort = answer;
    return p;
  });
}

/* ------------------------------------------------------------------ *
 * Einarbeiten
 * ------------------------------------------------------------------ */

export interface IncorporateTarget {
  nr: number;
  oz: string | null;
  positionKey: string | null;
  hinweis: string;
  /** Why there is no target, or what to check. */
  grund: string;
}

/** Per open row the position it is to be worked into. */
export function incorporateTargets(lines: readonly HintRow[]): IncorporateTarget[] {
  return lines
    .filter((z) => z.status === 'offen')
    .map((z) => ({
      nr: z.nr,
      oz: z.oz,
      positionKey: z.positionKey,
      hinweis: z.hinweis,
      grund:
        z.positionKey !== null
          ? z.ozHinweis.includes('zu prüfen')
            ? 'Position aus Seitentext — zu prüfen'
            : ''
          : z.oz
            ? 'OZ nicht im LV — Ziel von Hand wählen'
            : 'ohne OZ — kein Positionsbezug',
    }));
}

/** Set the target position of a row by hand. */
export function setTarget(
  lines: readonly HintRow[],
  no: number,
  position: Pick<Position, 'key' | 'oz'>,
): HintRow[] {
  return lines.map((z) =>
    z.nr === no
      ? { ...z, positionKey: position.key, oz: position.oz, ozHinweis: 'von Hand zugeordnet' }
      : z,
  );
}

/**
 * Mark a row as worked in. Returns the new rows and the log line; writing
 * the log is the app's job (the log is append-only and lives in the project).
 */
export function asIncorporated(
  lines: readonly HintRow[],
  no: number,
  details: { antwort?: string; status?: Exclude<HintStatus, 'offen'> } = {},
): { ok: true; zeilen: HintRow[]; logText: string } | { ok: false; fehler: string } {
  const target = lines.find((z) => z.nr === no);
  if (!target) return { ok: false, fehler: `Hinweis Nr. ${no} gibt es nicht.` };
  const status = details.status ?? 'erledigt';
  const answer = details.antwort ?? target.antwort;
  const fresh = lines.map((z) => (z.nr === no ? { ...z, status, antwort: answer } : z));
  const where = target.oz ? ` (${target.oz})` : '';
  const verb = status === 'abgelehnt' ? 'abgelehnt' : 'eingearbeitet';
  return {
    ok: true,
    zeilen: fresh,
    logText: `Lese-LV-Hinweis Nr. ${no}${where} ${verb}: „${target.hinweis}“${answer ? ` — ${answer}` : ''}`,
  };
}
