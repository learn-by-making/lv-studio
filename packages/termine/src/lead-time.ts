/**
 * Vorlauf je Gewerk (0062): how long a contractor needs between the award (Zuschlag) and the
 * earliest assembly on site — own settings, one row per Gewerk, because they repeat
 * from project to project (windows and doors long, painters short). LV-Studio ships **no** value
 * (none); a Gewerk without one stays empty.
 *
 * A row may be broken down, optionally, into the steps the planner names himself — kickoff,
 * Werkplanung, Freigabeläufe, Bemusterung, Materialbestellung … Each step starts a number of days
 * after the award, or after another step, and lasts a number of days. Steps may overlap; the
 * Vorlauf is the **latest end** of all steps, so an overlap is not counted twice. Calendar days
 * throughout, like `lvstudio-fruehester-beginn/1` (`zuschlag + vorlaufTage`).
 *
 * Missing input is never zero: a step without a duration, or without a start, is left out and named.
 */

export const LEAD_TIME_FORMAT = 'lvstudio-vorlauf/1';

export interface LeadTimeStep {
  id: string;
  /** What the step is, in the planner's words. */
  vorgang: string;
  /** After which step it starts; `null` = counted from the award. */
  nach: string | null;
  /** Days after the award (or after the end of `nach`); `null` = not set. */
  beginn: number | null;
  /** Calendar days; `null` = not set. */
  dauer: number | null;
}

export interface LeadTimeTrade {
  id: string;
  /** The Gewerk as the projects name it; matched by name (`findeVorlauf`). */
  gewerk: string;
  /** The planner's total in days; with a breakdown, the breakdown counts. `null` = not set. */
  tage: number | null;
  schritte: LeadTimeStep[];
}

export interface LeadTimeTable {
  gewerke: LeadTimeTrade[];
  /** When the own settings changed it last (ISO), so a project can say which state it took over. */
  geaendert: string | null;
}

export interface StepLayer {
  id: string;
  vorgang: string;
  /** Days after the award. */
  beginn: number;
  ende: number;
}

export interface LeadTimeResult {
  /** The lead time in calendar days; `null` = nobody said. */
  tage: number | null;
  quelle: 'aufschluesselung' | 'gesamt' | null;
  /** The steps that could be placed, in their order. */
  lagen: StepLayer[];
  meldungen: string[];
}

export function emptyLeadTimeTable(): LeadTimeTable {
  return { gewerke: [], geaendert: null };
}

/**
 * Days from what the planner typed: „42", „6 W", „6 Wochen", „1,5 W". Weeks are seven days; a
 * fraction of a day is rounded up (a lead time is not shortened by rounding). Empty or unreadable
 * gives `null`, never 0.
 */
export function daysFromInput(text: string): number | null {
  const t = text.trim().toLowerCase().replace(',', '.');
  const m = /^(\d+(?:\.\d+)?)\s*(w|wo|woche|wochen|t|tag|tage|d)?\.?$/.exec(t);
  if (!m) return null;
  const n = Number.parseFloat(m[1] as string);
  if (!Number.isFinite(n) || n < 0) return null;
  const week = m[2]?.startsWith('w') ?? false;
  return Math.ceil(week ? n * 7 : n);
}

/** „42 Tage (6 W)" — the weeks only where they are whole. */
export function daysText(days: number | null): string {
  if (days === null) return '—';
  const w = days % 7 === 0 && days > 0 ? ` (${days / 7} W)` : '';
  return `${days} ${days === 1 ? 'Tag' : 'Tage'}${w}`;
}

/** Where every step lies, the latest end, and what could not be placed. */
export function leadTimeOf(g: LeadTimeTrade): LeadTimeResult {
  const messages: string[] = [];
  const name = (s: LeadTimeStep, i: number) => s.vorgang.trim() || `Zeile ${i + 1}`;
  const layers = new Map<string, StepLayer>();
  const isOpen = new Set(g.schritte.map((s) => s.id));
  const notCalculated = new Set<string>();
  g.schritte.forEach((s, i) => {
    if (s.dauer === null) {
      messages.push(`${g.gewerk}: „${name(s, i)}“ ohne Dauer — nicht gerechnet`);
      notCalculated.add(s.id);
    } else if (s.nach === null && s.beginn === null) {
      messages.push(`${g.gewerk}: „${name(s, i)}“ ohne Beginn — nicht gerechnet`);
      notCalculated.add(s.id);
    } else if (s.nach !== null && !g.schritte.some((x) => x.id === s.nach)) {
      messages.push(`${g.gewerk}: „${name(s, i)}“ soll nach einer Zeile beginnen, die es nicht gibt — nicht gerechnet`);
      notCalculated.add(s.id);
    }
  });
  // Place in rounds: a step after another waits until that one is placed.
  let onward = true;
  while (onward) {
    onward = false;
    for (const s of g.schritte) {
      if (!isOpen.has(s.id) || notCalculated.has(s.id)) continue;
      let start: number | null = null;
      if (s.nach === null) start = s.beginn ?? 0;
      else {
        const beforeValue = layers.get(s.nach);
        if (!beforeValue) {
          if (notCalculated.has(s.nach)) {
            notCalculated.add(s.id);
            messages.push(`${g.gewerk}: „${s.vorgang.trim() || s.id}“ hängt an einer Zeile, die nicht gerechnet wurde — nicht gerechnet`);
          }
          continue;
        }
        // After another step: directly after it unless an offset is given.
        start = beforeValue.ende + (s.beginn ?? 0);
      }
      layers.set(s.id, { id: s.id, vorgang: s.vorgang.trim(), beginn: start, ende: start + (s.dauer as number) });
      isOpen.delete(s.id);
      onward = true;
    }
  }
  const inCycle = g.schritte.filter((s) => isOpen.has(s.id) && !notCalculated.has(s.id));
  if (inCycle.length > 0) {
    messages.push(`${g.gewerk}: ${inCycle.map((s, i) => `„${name(s, i)}“`).join(', ')} hängen im Kreis aneinander — nicht gerechnet`);
  }
  const ordered = g.schritte.map((s) => layers.get(s.id)).filter((l): l is StepLayer => l !== undefined);
  if (ordered.length > 0) {
    const days = Math.max(...ordered.map((l) => l.ende));
    if (g.tage !== null && g.tage !== days) {
      messages.push(`${g.gewerk}: Gesamt ${daysText(g.tage)} weicht von der Aufschlüsselung (${daysText(days)}) ab — die Aufschlüsselung gilt`);
    }
    return { tage: days, quelle: 'aufschluesselung', lagen: ordered, meldungen: messages };
  }
  return { tage: g.tage, quelle: g.tage === null ? null : 'gesamt', lagen: [], meldungen: messages };
}

const keyText = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** The own-settings row of a Gewerk, by its name (case and spaces do not matter); `null` without one. */
export function findLeadTime(table: LeadTimeTable, trade: string): LeadTimeTrade | null {
  const k = keyText(trade);
  return table.gewerke.find((g) => k !== '' && keyText(g.gewerk) === k) ?? null;
}

/** The steps as dates for one Los: the award plus the offsets, and the earliest assembly. */
export function leadTimeData(
  surcharge: string,
  e: Pick<LeadTimeResult, 'tage' | 'lagen'>,
): { schritte: { vorgang: string; beginn: string; ende: string }[]; montage: string | null } {
  const plus = (n: number) => {
    const t = new Date(`${surcharge}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };
  return {
    schritte: e.lagen.map((l) => ({ vorgang: l.vorgang, beginn: plus(l.beginn), ende: plus(l.ende) })),
    montage: e.tage === null ? null : plus(e.tage),
  };
}

/** A step as a bar of characters, for a table cell in any layout (no colour, no CSS). */
export function barText(l: StepLayer, total: number, width = 24): string {
  if (total <= 0) return '';
  const a = Math.round((l.beginn / total) * width);
  const b = Math.max(a + 1, Math.round((l.ende / total) * width));
  return `${'·'.repeat(a)}${'█'.repeat(b - a)}${'·'.repeat(Math.max(0, width - b))}`;
}

/* ---------------- the own-settings file ---------------- */

export function writeLeadTime(t: LeadTimeTable): string {
  return `${JSON.stringify({ format: LEAD_TIME_FORMAT, geaendert: t.geaendert, gewerke: t.gewerke }, null, 2)}\n`;
}

const number = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.ceil(v) : null;
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Read an own-settings file as untrusted input: what does not fit is left out and named. */
export function readLeadTime(json: string): { ok: true; tabelle: LeadTimeTable; meldungen: string[] } | { ok: false; grund: string } {
  let d: unknown;
  try {
    d = JSON.parse(json);
  } catch {
    return { ok: false, grund: 'Keine JSON-Datei.' };
  }
  const o = d as Record<string, unknown> | null;
  if (o?.format !== LEAD_TIME_FORMAT) {
    return { ok: false, grund: `Keine Vorlauf-Tabelle (erwartet ${LEAD_TIME_FORMAT}, gefunden ${String(o?.format ?? '—')}).` };
  }
  if (!Array.isArray(o.gewerke)) return { ok: false, grund: 'Angabe „gewerke“ fehlt.' };
  const messages: string[] = [];
  const trades: LeadTimeTrade[] = [];
  o.gewerke.forEach((raw: unknown, i) => {
    const g = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const trade = text(g.gewerk);
    if (!trade) {
      messages.push(`Zeile ${i + 1}: ohne Gewerk — nicht übernommen`);
      return;
    }
    if (trades.some((x) => keyText(x.gewerk) === keyText(trade))) {
      messages.push(`${trade}: zweimal in der Datei — nur die erste Zeile übernommen`);
      return;
    }
    const steps: LeadTimeStep[] = (Array.isArray(g.schritte) ? g.schritte : []).map((sr: unknown, j) => {
      const s = (sr && typeof sr === 'object' ? sr : {}) as Record<string, unknown>;
      return {
        id: text(s.id) || `s${j + 1}`,
        vorgang: text(s.vorgang),
        nach: text(s.nach) || null,
        beginn: number(s.beginn),
        dauer: number(s.dauer),
      };
    });
    trades.push({ id: text(g.id) || `g${i + 1}`, gewerk: trade, tage: number(g.tage), schritte: steps });
  });
  const changed = text(o.geaendert) || null;
  return { ok: true, tabelle: { gewerke: trades, geaendert: changed }, meldungen: messages };
}
