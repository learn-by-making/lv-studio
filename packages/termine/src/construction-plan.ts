import { readDate, type TableInput } from './construction-schedule.js';
import type { GanttModel } from './output.js';
import type { FederalState, ScheduleCalendar } from './calendar.js';

/**
 * The schedule of Bauablauf-Studio (bauablauf-4d, `bauablauf-plan/1`) as LV-Studio's Bauzeitenplan
 * (0057, 0061). Exchanged as a file with its version, never through the other project's code.
 *
 * Read as untrusted input. Taken: `format`, `start`, `ende`, `statusdatum`, `basisplan`,
 * `basisEnde`, `kalender`, and per Vorgang `id`, `gewerk`, `name`, `start`, `ende`, `abschnitt`,
 * `lose`, `basisStart`, `basisEnde`, `istAnfang`, `istEnde`, `fortschritt`, `nichtVor`,
 * `nichtVorLv`. A Vorgang without Gewerk or with an unreadable date is left out and named.
 *
 * - **Lose:** a Vorgang counts for every Los it names (one row per Los in the table). A Los is
 *   the first OZ part as text, compared without leading zeros („01" = „1", `losGleich`). A Vorgang
 *   with `lose: []`, and every Vorgang of an older plan without `lose`, goes the Gewerk way.
 * - **Soll:** only with a baseline (`basisplan` named); without it there is no Soll, nothing is
 *   invented.
 * - **Kalender:** reported against LV-Studio's own calendar (`kalenderAbweichungen`), never taken
 *   over — each side computes with its own calendar.
 */

export const CONSTRUCTION_PLAN_FORMAT = 'bauablauf-plan/1';

export interface ConstructionPlanProcess {
  /** The plan's id of the Vorgang, or its position in the file. */
  id: string;
  gewerk: string;
  name: string;
  abschnitt: string | null;
  /** Current dates. */
  beginn: string;
  ende: string;
  /** The Lose of the positions of its components (first OZ part); `[]` = none (Gewerk way). */
  lose: string[];
  /** Soll from the baseline; `null` without a baseline or without a value. */
  basisBeginn: string | null;
  basisEnde: string | null;
  /** Ist as of the status date; `null` = not started / not finished / unknown. */
  istBeginn: string | null;
  istEnde: string | null;
  /** 0–100 as reported; `null` = unknown (never 0). */
  fortschritt: number | null;
  /** „Anfang nicht früher als" of the plan, and the date of LV-Studio's entry when that applies. */
  nichtVor: string | null;
  nichtVorLv: string | null;
}

export interface ConstructionPlanCalendar {
  bundesland: string | null;
  schliesszeiten: { von: string; bis: string; grund: string }[];
}

export type ConstructionPlanResult =
  | {
      ok: true;
      start: string | null;
      ende: string | null;
      statusdatum: string | null;
      /** Name of the baseline; `null` = the plan has none, so there is no Soll. */
      basisplan: string | null;
      basisEnde: string | null;
      kalender: ConstructionPlanCalendar | null;
      /** `false` for an older plan without `lose`: read the Gewerk way only. */
      mitLosen: boolean;
      vorgaenge: ConstructionPlanProcess[];
      /** The schedule as a table `leseBauzeitenplan` reads (one row per Vorgang and Los). */
      tabelle: TableInput;
      meldungen: string[];
      /** `bauablauf-kosten/1` when the plan carries it (`kosten`), unread; see `leseBauablaufKosten`. */
      kosten: unknown | null;
    }
  | { ok: false; grund: string };

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const date = (v: unknown): string | null => readDate(text(v));

/** A Los as LV-Studio compares it: the first OZ part, without leading zeros („01.02" → „1"). */
export function lotKey(lotValue: string | number | null | undefined): string | null {
  const t = String(lotValue ?? '').trim();
  if (!t) return null;
  const firstOne = t.split('.')[0]?.trim() ?? '';
  if (!firstOne) return null;
  return /^\d+$/.test(firstOne) ? String(Number.parseInt(firstOne, 10)) : firstOne;
}

/**
 * The Los as the file names it to the other side: the first OZ part **as written** („01.02" → „01").
 * bauablauf-4d matches `los` as text against the first OZ part of its own positions, so leading
 * zeros are kept; only LV-Studio's own comparison (`losGleich`) ignores them.
 */
export function lotText(lotValue: string | number | null | undefined): string | null {
  const firstOne = String(lotValue ?? '').trim().split('.')[0]?.trim() ?? '';
  return firstOne === '' ? null : firstOne;
}

/** „01" and „1" are the same Los; „1" and „1a" are not. */
export function sameLot(a: string | number | null | undefined, b: string | number | null | undefined): boolean {
  const x = lotKey(a);
  return x !== null && x === lotKey(b);
}

export function readConstructionPlanPlan(json: string): ConstructionPlanResult {
  let d: unknown;
  try {
    d = JSON.parse(json);
  } catch {
    return { ok: false, grund: 'Keine JSON-Datei.' };
  }
  const o = d as Record<string, unknown> | null;
  if (o?.format !== CONSTRUCTION_PLAN_FORMAT) {
    return { ok: false, grund: `Kein Plan aus Bauablauf-Studio (erwartet ${CONSTRUCTION_PLAN_FORMAT}, gefunden ${String(o?.format ?? '—')}).` };
  }
  if (!Array.isArray(o.vorgaenge)) return { ok: false, grund: 'Angabe „vorgaenge" fehlt.' };
  const messages: string[] = [];
  const processes: ConstructionPlanProcess[] = [];
  const withLots = o.vorgaenge.some((v) => v && typeof v === 'object' && Array.isArray((v as Record<string, unknown>).lose));
  const basePlan = text(o.basisplan) || null;
  o.vorgaenge.forEach((raw: unknown, i) => {
    const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const no = i + 1;
    const trade = text(v.gewerk);
    const startDate = date(v.start);
    const end = date(v.ende);
    if (!trade) {
      messages.push(`Vorgang ${no}: ohne Gewerk — nicht übernommen`);
      return;
    }
    if (!startDate || !end) {
      messages.push(`Vorgang ${no} (${trade}): Beginn oder Ende nicht lesbar — nicht übernommen`);
      return;
    }
    if (end < startDate) {
      messages.push(`Vorgang ${no} (${trade}): Ende vor Beginn — nicht übernommen`);
      return;
    }
    const lots: string[] = [];
    if (Array.isArray(v.lose)) {
      for (const l of v.lose) {
        const k = lotKey(text(l));
        if (k === null) messages.push(`Vorgang ${no} (${trade}): ein Los ohne Wert — ausgelassen`);
        else if (!lots.includes(k)) lots.push(k);
      }
    }
    const f = typeof v.fortschritt === 'number' && Number.isFinite(v.fortschritt) ? v.fortschritt : null;
    if (f !== null && (f < 0 || f > 100)) messages.push(`Vorgang ${no} (${trade}): Fortschritt ${f} außerhalb 0–100 — nicht übernommen`);
    processes.push({
      id: text(v.id) || String(no),
      gewerk: trade,
      name: text(v.name) || trade,
      abschnitt: text(v.abschnitt) || null,
      beginn: startDate,
      ende: end,
      lose: lots,
      basisBeginn: basePlan ? date(v.basisStart) : null,
      basisEnde: basePlan ? date(v.basisEnde) : null,
      istBeginn: date(v.istAnfang),
      istEnde: date(v.istEnde),
      fortschritt: f !== null && f >= 0 && f <= 100 ? f : null,
      nichtVor: date(v.nichtVor),
      // bauablauf-4d writes LV-Studio's whole entry here ({ gewerk, los, zuschlag, vorlaufTage, nichtVor }).
      nichtVorLv: date(v.nichtVorLv) ?? (v.nichtVorLv && typeof v.nichtVorLv === 'object' ? date((v.nichtVorLv as Record<string, unknown>).nichtVor) : null),
    });
  });
  const withoutLot = processes.filter((v) => v.lose.length === 0);
  if (withLots && withoutLot.length > 0) {
    messages.push(`${withoutLot.length} Vorgang/Vorgänge ohne Los (keine Position an ihren Bauteilen) — über das Gewerk zugeordnet`);
  }
  const lines: (string | null)[][] = [];
  for (const v of processes) {
    if (v.lose.length === 0) lines.push([v.gewerk, null, v.name, v.beginn, v.ende]);
    else for (const l of v.lose) lines.push([v.gewerk, l, v.name, v.beginn, v.ende]);
  }
  return {
    ok: true,
    start: date(o.start),
    ende: date(o.ende),
    statusdatum: date(o.statusdatum),
    basisplan: basePlan,
    basisEnde: basePlan ? date(o.basisEnde) : null,
    kalender: readCalendar(o.kalender),
    mitLosen: withLots,
    vorgaenge: processes,
    tabelle: { spalten: ['Gewerk', 'Los', 'Bezeichnung', 'Beginn', 'Ende'], zeilen: lines },
    meldungen: messages,
    kosten: o.kosten && typeof o.kosten === 'object' ? o.kosten : null,
  };
}

function readCalendar(v: unknown): ConstructionPlanCalendar | null {
  if (!v || typeof v !== 'object') return null;
  const k = v as Record<string, unknown>;
  const closingTimes = Array.isArray(k.schliesszeiten)
    ? k.schliesszeiten
        .map((s) => (s && typeof s === 'object' ? (s as Record<string, unknown>) : {}))
        .map((s) => ({ von: date(s.von), bis: date(s.bis), grund: text(s.grund) }))
        .filter((s): s is { von: string; bis: string; grund: string } => s.von !== null && s.bis !== null)
    : [];
  return { bundesland: text(k.bundesland) || null, schliesszeiten: closingTimes };
}

/**
 * Where the plan's calendar differs from LV-Studio's: reported, never taken over (0054, 0061).
 * Empty when they agree or when the plan names no calendar.
 */
export function calendarDeviations(plan: ConstructionPlanCalendar | null, ownOne: ScheduleCalendar): string[] {
  if (!plan) return [];
  const out: string[] = [];
  const stateCode = (l: FederalState | string | null) => l ?? 'nur bundesweite Feiertage';
  if ((plan.bundesland ?? null) !== (ownOne.land ?? null)) {
    out.push(`Kalender: Bauablauf-Studio rechnet mit ${stateCode(plan.bundesland)}, LV-Studio mit ${stateCode(ownOne.land)} — Feiertage können abweichen.`);
  }
  const keyText = (s: { von: string; bis: string }) => `${s.von}–${s.bis}`;
  const ownOnes = new Set(ownOne.schliesszeiten.map(keyText));
  const foreignOnes = new Set(plan.schliesszeiten.map(keyText));
  for (const s of plan.schliesszeiten) {
    if (!ownOnes.has(keyText(s))) out.push(`Kalender: Schließzeit ${s.von} bis ${s.bis}${s.grund ? ` (${s.grund})` : ''} nur im Plan von Bauablauf-Studio.`);
  }
  for (const s of ownOne.schliesszeiten) {
    if (!foreignOnes.has(keyText(s))) out.push(`Kalender: Schließzeit ${s.von} bis ${s.bis}${s.grund ? ` (${s.grund})` : ''} nur in LV-Studio.`);
  }
  return out;
}

/**
 * The Vorgänge of a plan with Lose onto the project's Gewerke (0061): a Los decides the Gewerk
 * (`losGleich`), so all Vorgänge of one Los form one Los of the Vergabeterminplan whatever the
 * plan calls their Gewerk. A Los without a Gewerk in the project keeps its own („Los 7") and is
 * named; so is a Gewerk with a Los that no Vorgang has. Vorgänge without a Los are left as they are.
 */
export function processesToLot<V extends { gewerk: string; gewerkName?: string; losNr?: string }>(
  processes: readonly V[],
  trades: readonly { id: string; name: string; losNr?: string }[],
): { vorgaenge: V[]; losOhneLv: string[]; lvOhneVorgang: string[] } {
  const lotWithoutLv = new Set<string>();
  const hit = new Set<string>();
  const out = processes.map((v) => {
    const k = lotKey(v.losNr);
    if (k === null) return v;
    const g = trades.find((x) => sameLot(x.losNr, k));
    if (!g) {
      lotWithoutLv.add(k);
      return { ...v, gewerk: `los-${k}`, gewerkName: `Los ${k}`, losNr: k };
    }
    hit.add(g.id);
    return { ...v, gewerk: g.id, gewerkName: g.name, losNr: g.losNr ?? k };
  });
  const lvWithoutProcess = trades.filter((g) => lotKey(g.losNr) !== null && !hit.has(g.id)).map((g) => `${g.name} (Los ${lotKey(g.losNr)})`);
  return { vorgaenge: out, losOhneLv: [...lotWithoutLv], lvOhneVorgang: lvWithoutProcess };
}

/** Soll, aktuell and Ist of one Vorgang, as of the status date. Soll only with a baseline. */
export interface ConstructionPlanTargetActual {
  name: string;
  gewerk: string;
  lose: string[];
  soll: { beginn: string; ende: string } | null;
  aktuell: { beginn: string; ende: string };
  ist: { beginn: string | null; ende: string | null; fortschritt: number | null };
  /** Days the current end lies after the Soll end; `null` without Soll. */
  verzugTage: number | null;
}

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function constructionPlanTargetActual(plan: Extract<ConstructionPlanResult, { ok: true }>): ConstructionPlanTargetActual[] {
  return plan.vorgaenge.map((v) => {
    const target = plan.basisplan && v.basisBeginn && v.basisEnde ? { beginn: v.basisBeginn, ende: v.basisEnde } : null;
    return {
      name: v.name,
      gewerk: v.gewerk,
      lose: v.lose,
      soll: target,
      aktuell: { beginn: v.beginn, ende: v.ende },
      ist: { beginn: v.istBeginn, ende: v.istEnde, fortschritt: v.fortschritt },
      verzugTage: target ? days(target.ende, v.ende) : null,
    };
  });
}

const MONTH = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/**
 * The Balkenplan of a plan from Bauablauf-Studio (free, 0061): one row per Vorgang, the current
 * bar, the Soll bar as a ghost behind it (only with a baseline), the status date as „heute".
 * Same shape as `ganttModell`, so the same viewer draws it.
 */
export function constructionPlanGantt(si: readonly ConstructionPlanTargetActual[], statusDate: string | null): GanttModel {
  const data = si.flatMap((v) => [v.aktuell.beginn, v.aktuell.ende, ...(v.soll ? [v.soll.beginn, v.soll.ende] : [])]);
  const start = [...data].sort()[0] ?? statusDate ?? '2000-01-01';
  const end = [...data].sort().at(-1) ?? start;
  const x = (d: string) => days(start, d);
  const months: { x: number; label: string }[] = [];
  const m = new Date(`${start.slice(0, 7)}-01T00:00:00Z`);
  while (m.toISOString().slice(0, 10) <= end) {
    const iso = m.toISOString().slice(0, 10);
    if (iso >= start) months.push({ x: x(iso), label: `${MONTH[m.getUTCMonth()]} ${String(m.getUTCFullYear()).slice(2)}` });
    m.setUTCMonth(m.getUTCMonth() + 1);
  }
  return {
    start,
    ende: end,
    tage: x(end) + 1,
    heuteX: statusDate && statusDate >= start && statusDate <= end ? x(statusDate) : null,
    monate: months,
    zeilen: si.map((v, i) => ({
      losId: `${v.gewerk}-${i}`,
      label: v.name,
      y: i,
      berechnet: true,
      pufferAT: null,
      meilensteine: [],
      balken: [
        {
          schrittId: `v${i}`,
          label: `${v.name}${v.lose.length ? ` · Los ${v.lose.join(', ')}` : ''}`,
          art: 'sonstig' as const,
          verantwortlich: v.gewerk,
          x: x(v.aktuell.beginn),
          breite: x(v.aktuell.ende) - x(v.aktuell.beginn) + 1,
          status: v.ist.ende ? 'erledigt' : v.ist.beginn ? 'laufend' : v.verzugTage !== null && v.verzugTage > 0 ? 'verschoben' : 'geplant',
          fruehX: v.soll ? x(v.soll.beginn) : null,
          fruehBreite: v.soll ? x(v.soll.ende) - x(v.soll.beginn) + 1 : null,
        },
      ],
    })),
  };
}

/**
 * The other way (0057, 0061): per Los the earliest start of the work the Vergabeterminplan allows —
 * „Anfang nicht früher als" for Bauablauf-Studio. Only what is stated: a Los without an award
 * date or without a lead time (the planner's value, open question 15) has no entry.
 */
export const EARLIEST_START_FORMAT = 'lvstudio-fruehester-beginn/1';

export interface EarliestStart {
  /** The Gewerk as named in the Vergabeterminplan. */
  gewerk: string;
  /** First OZ part as written in the project (`losText`, „01" stays „01"); `null` when the Los has none. */
  los: string | null;
  /** The award date (Zuschlag) of the Vergabeterminplan. */
  zuschlag: string;
  /** Lead time the planner set between award and start, calendar days. */
  vorlaufTage: number;
  /** zuschlag + vorlauf: the start must not be earlier. */
  nichtVor: string;
}

export interface EarliestStartLot {
  gewerk: string;
  los?: string | null;
  zuschlag: string | null;
  /** The planner's lead time; `null` = not set, so no entry. */
  vorlaufTage: number | null;
}

export function earliestStartEntries(lots: readonly EarliestStartLot[]): EarliestStart[] {
  const plus = (iso: string, n: number) => {
    const t = new Date(`${iso}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };
  return lots
    .filter(
      (l): l is EarliestStartLot & { zuschlag: string; vorlaufTage: number } =>
        typeof l.zuschlag === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(l.zuschlag) &&
        typeof l.vorlaufTage === 'number' &&
        Number.isInteger(l.vorlaufTage) &&
        l.vorlaufTage >= 0,
    )
    .map((l) => ({ gewerk: l.gewerk, los: lotText(l.los), zuschlag: l.zuschlag, vorlaufTage: l.vorlaufTage, nichtVor: plus(l.zuschlag, l.vorlaufTage) }));
}

export function earliestStartFile(lots: readonly EarliestStartLot[], generated: string): string {
  return `${JSON.stringify({ format: EARLIEST_START_FORMAT, erzeugt: generated, werkzeug: 'LV-Studio', lose: earliestStartEntries(lots) }, null, 2)}\n`;
}

/** JSON Schema of `lvstudio-fruehester-beginn/1`, for the other side. */
export const EARLIEST_START_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'LV-Studio: frühester Ausführungsbeginn je Los',
  type: 'object',
  required: ['format', 'erzeugt', 'werkzeug', 'lose'],
  properties: {
    format: { const: EARLIEST_START_FORMAT },
    erzeugt: { type: 'string' },
    werkzeug: { type: 'string' },
    lose: {
      type: 'array',
      items: {
        type: 'object',
        required: ['gewerk', 'los', 'zuschlag', 'vorlaufTage', 'nichtVor'],
        properties: {
          gewerk: { type: 'string' },
          los: { type: ['string', 'null'] },
          zuschlag: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          vorlaufTage: { type: 'integer', minimum: 0 },
          nichtVor: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        },
      },
    },
  },
} as const;
