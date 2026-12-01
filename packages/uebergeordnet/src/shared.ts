import { type Contribution, round2 } from '@lv-studio/lv-model';
import type { PositionProposal, ProposalResult, Warning } from '@lv-studio/module-api';

/**
 * Shared pieces of the Übergeordnete Positionen (Spur 06, decision 0034).
 *
 * Übergeordnete Positionen are a title inside each Gewerk's LV (0014), not a
 * Gewerk of their own. Every generator here returns proposals for that title;
 * core merges them. Nothing in this package writes an LV.
 *
 * The texts are neutral placeholders marked „Text vom Büro": the wording of a
 * Baustelleneinrichtung or Gerüst position is a professional text somebody is
 * liable for, and this package ships none.
 */

export interface OverarchingTitle {
  key: string;
  name: string;
}

/** The default title; configurable per call. */
export const STANDARD_TITLE: OverarchingTitle = { key: '00', name: 'Übergeordnete Positionen' };

/** Marker for every long text this package writes: the office's text goes here. */
export const TEXT_FROM_OFFICE = 'Text vom Büro';

/** A value the planner did not give — reported, never filled in. */
export interface MissingDetail {
  /** Position key the value was needed for. */
  position: string;
  /** The input field, e.g. `bauzaunLaenge`. */
  feld: string;
  grund: string;
}

/** Proposals for one Gewerk's title „Übergeordnete Positionen". */
export interface OverarchingResult extends ProposalResult {
  gewerk: string;
  proposals: PositionProposal[];
  warnings: Warning[];
  fehlend: MissingDetail[];
}

/** `Rohbau / Gründung` → `rohbau-gruendung`, for stable position keys. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Gewerk names are compared after trimming, case and whitespace — never by similarity. */
export function sameName(a: string, b: string): boolean {
  const n = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return n(a) === n(b);
}

const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 });

/** de-DE number for formulas: `5,39`, `1.234`. */
export function count(n: number): string {
  return NUMBER.format(n);
}

export { round2 };

/** `0010`, `0020`, … */
export function positionNumber(running: number): string {
  return String(running * 10).padStart(4, '0');
}

/** The long text: the office marker, then lines of planner values that were set. */
export function longText(rows: readonly string[] = []): string {
  return [`[${TEXT_FROM_OFFICE}]`, ...rows].join('\n');
}

export interface PositionDraft {
  key: string;
  shortText: string;
  unit: string;
  /** `null` = the input is missing: the proposal says „Menge fehlt". */
  quantity: number | null;
  unitPrice?: number | null;
  formula: string;
  skipped?: string[];
  langtextZeilen?: string[];
  /** Breakdown rows (e.g. one per façade, `subjectKind: 'bauteil'`); default none. */
  contributions?: Contribution[];
}

/** Draft → proposal in the given title. A missing quantity becomes `mengeFehlt`, never 0. */
export function proposal(
  draft: PositionDraft,
  title: OverarchingTitle,
  running: number,
): PositionProposal {
  const p: PositionProposal = {
    key: draft.key,
    titleKey: title.key,
    titleName: title.name,
    positionNumber: positionNumber(running),
    unit: draft.unit,
    shortText: draft.shortText,
    longText: longText(draft.langtextZeilen),
    quantity: draft.quantity === null ? 0 : round2(draft.quantity),
    unitPrice: draft.unitPrice ?? null,
    contributions: draft.contributions ?? [],
    skipped: draft.skipped ?? [],
    formula: draft.formula,
  };
  if (draft.quantity === null) p.mengeFehlt = true;
  return p;
}

/** One result per Gewerk from drafts. */
export function result(
  trade: string,
  title: OverarchingTitle,
  drafts: readonly PositionDraft[],
  warnings: Warning[],
  missing: MissingDetail[],
): OverarchingResult {
  return {
    gewerk: trade,
    titles: [{ key: title.key, name: title.name }],
    proposals: drafts.map((e, i) => proposal(e, title, i + 1)),
    warnings,
    fehlend: missing,
  };
}

/**
 * Several generators' results for one Gewerk → one title. Positions are
 * renumbered in the order given (BE, Gerüst, Stundenlohn …); core may re-seat
 * them. Results for another Gewerk are refused rather than mixed in.
 */
export function merge(
  trade: string,
  parts: readonly OverarchingResult[],
  title: OverarchingTitle = STANDARD_TITLE,
): OverarchingResult {
  const foreign = parts.filter((t) => !sameName(t.gewerk, trade));
  if (foreign.length > 0) {
    throw new Error(
      `Ergebnisse anderer Gewerke nicht zusammenführbar: ${foreign.map((t) => t.gewerk).join(', ')}.`,
    );
  }
  const proposals = parts
    .flatMap((t) => t.proposals)
    .map((p, i) => ({
      ...p,
      titleKey: title.key,
      titleName: title.name,
      positionNumber: positionNumber(i + 1),
    }));
  const keys = new Set<string>();
  for (const p of proposals) {
    if (keys.has(p.key)) throw new Error(`Positionsschlüssel doppelt: ${p.key}`);
    keys.add(p.key);
  }
  return {
    gewerk: trade,
    titles: [{ key: title.key, name: title.name }],
    proposals,
    warnings: parts.flatMap((t) => t.warnings),
    fehlend: parts.flatMap((t) => t.fehlend),
  };
}

/** `fehlend` entries → warnings, so the planner sees them where warnings are shown. */
export function missingAsWarning(f: MissingDetail, hint: string): Warning {
  return { kind: 'uebergeordnet-angabe-fehlt', text: f.grund, hint };
}
