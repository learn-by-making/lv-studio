/**
 * Begründete Annahmen (brainstorming of 02.11.2026, tools 1–3; internal only).
 *
 * A quantity nobody can deliver yet — the TGA planning is missing, the number of floor box lids is
 * open — is estimated from a ratio the office has seen before: „0,012 St/m² (Median aus 4
 * Büro-Projekten) × 850 m² NGF = 10,2 → 11 St". It goes into the LV as an ordinary **manual value**
 * whose reason carries the whole calculation and who has to deliver the real number. So the
 * existing paths do the rest: the original stays, the log has it, a regeneration keeps it, and a
 * real number from the source arrives as a **conflict**, never a silent overwrite (tool 3).
 *
 * The register (tool 2) is read back from the manual history; nothing new is stored, and the
 * project format does not change. The reason stays inside LV-Studio — it is not written into the
 * GAEB file or the bidder's PDF; whether a tender must mark an estimate is an open VOB/A
 * question (docs/open-questions-gaeb.md).
 */
import type { Position, Project } from '@lv-studio/lv-model';
import { unitsEqual, quantityOf } from '@lv-studio/lv-model';
import { useStore } from './store.js';

export const ASSUMPTION_PREFIX = 'Annahme:';

export interface AssumptionInput {
  /** The ratio, e.g. 0,012. */
  verhaeltnis: number;
  /** Its unit, e.g. „St/m²". */
  verhaeltnisEinheit: string;
  /** Where the ratio comes from, e.g. „Median aus 4 Büro-Projekten, Spanne 0,009–0,016". */
  herkunft: string;
  /** The project's own reference quantity, e.g. 850. */
  bezug: number;
  /** What it is, e.g. „m² NGF". */
  bezugText: string;
  /** Round up to whole units (St). */
  aufrunden: boolean;
  /** Who delivers the real number (TGA, Statik …); empty: nobody named. */
  liefert: string;
  /** By when (free text or a date); empty: no date. */
  bis: string;
}

const count = (n: number, set = 3) =>
  new Intl.NumberFormat('de-DE', { maximumFractionDigits: set }).format(n);

/** The quantity and the reason the manual value carries. `null` when an input is missing — never 0. */
export function assumptionCalculate(e: AssumptionInput, unit: string): { menge: number; grund: string } | null {
  if (!(e.verhaeltnis > 0) || !(e.bezug > 0) || !Number.isFinite(e.verhaeltnis) || !Number.isFinite(e.bezug)) return null;
  const raw = e.verhaeltnis * e.bezug;
  const quantity = e.aufrunden ? Math.ceil(raw - 1e-9) : Math.round(raw * 1000) / 1000;
  const invoice = `${count(e.verhaeltnis, 4)} ${e.verhaeltnisEinheit}${e.herkunft ? ` (${e.herkunft})` : ''} × ${count(e.bezug)} ${e.bezugText} = ${count(raw)}${e.aufrunden && quantity !== raw ? ` → ${count(quantity)}` : ''} ${unit}`.trim();
  const extra = [e.liefert ? `liefert: ${e.liefert}` : '', e.bis ? `bis: ${e.bis}` : ''].filter(Boolean).join(' · ');
  return { menge: quantity, grund: `${ASSUMPTION_PREFIX} ${invoice}${extra ? ` · ${extra}` : ''}` };
}

/**
 * The unit the ratio yields (the part before the slash: „St“ of „St/m²“) against the position's
 * unit. Different units are a warning, not a block — the planner may know better — but never silent.
 */
export function assumptionUnitWarning(e: AssumptionInput, unit: string): string | null {
  const counter = e.verhaeltnisEinheit.split('/')[0]?.trim() ?? '';
  if (!counter || !unit.trim() || unitsEqual(counter, unit)) return null;
  return `Das Verhältnis ergibt ${counter}, die Position rechnet in ${unit.trim()}.`;
}

/** Set the assumption on a position, through the engine's manual value (with its reason). */
export function assumptionSet(p: Position, e: AssumptionInput): { ok: true; menge: number } | { ok: false; grund: string } {
  const r = assumptionCalculate(e, p.unit);
  if (!r) return { ok: false, grund: 'Verhältnis und Bezugsmenge müssen Zahlen größer 0 sein.' };
  const st = useStore.getState();
  st.requestUnlock({ positionKey: p.key, field: 'quantity' });
  st.applyManualValue(r.menge, r.grund);
  return { ok: true, menge: r.menge };
}

export type AssumptionState = 'offen' | 'abgelöst' | 'Konflikt';

export interface AssumptionRow {
  positionKey: string;
  oz: string;
  kurztext: string;
  /** The assumed quantity. */
  menge: number | string;
  einheit: string;
  rechnung: string;
  liefert: string;
  bis: string;
  ts: string;
  /**
   * `offen` while it stands; `Konflikt` when the source now brings a number of its own (the planner
   * decides); `abgelöst` when it was replaced or reset — the line stays, the history is append-only.
   */
  stand: AssumptionState;
}

/** Every assumption of the project, newest per position first, read from the manual history. */
export function assumptionsRegister(project: Project | null): AssumptionRow[] {
  if (!project) return [];
  const rows: AssumptionRow[] = [];
  const seen = new Set<string>();
  for (const h of [...project.manualHistory].reverse()) {
    if (h.field !== 'quantity' || !h.reason.startsWith(ASSUMPTION_PREFIX) || seen.has(h.positionKey)) continue;
    seen.add(h.positionKey);
    const p = project.positions.find((x) => x.key === h.positionKey);
    const parts = h.reason.slice(ASSUMPTION_PREFIX.length).split(' · ').map((x) => x.trim());
    const delivers = parts.find((x) => x.startsWith('liefert:'))?.slice(8).trim() ?? '';
    const until = parts.find((x) => x.startsWith('bis:'))?.slice(4).trim() ?? '';
    const conflict = !!p && p.conflicts.quantity !== undefined;
    const stands = h.status === 'active' && !!p && quantityOf(p) === h.to;
    rows.push({
      positionKey: h.positionKey,
      oz: p?.oz ?? h.oz,
      kurztext: p ? (p.overrides.shortText?.value as string | undefined) ?? p.source.shortText : '',
      menge: h.to,
      einheit: p?.unit ?? '',
      rechnung: parts[0] ?? '',
      liefert: delivers,
      bis: until,
      ts: h.ts,
      stand: conflict ? 'Konflikt' : stands ? 'offen' : 'abgelöst',
    });
  }
  return rows;
}
