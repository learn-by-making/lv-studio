import {
  shareInSum,
  kindOf,
  hasQuantityAndPrice,
  DEFAULT_SUM_RULE,
  type SumShare,
  type SumRule,
  sumShareOf,
} from './kind-basis.js';
import { eur, round2 } from './num.js';
import { quantityMissing, netTotal, arithmeticAmount, totalOf } from './position.js';
import { type Position, type PositionKind, positionKinds } from './schema.js';

/**
 * Reading the Positionsart of a position (gbn/7, widened in gbn/11 — 0047).
 *
 * The word is what a printed LV says about the position. Which kinds count
 * towards the total is the sum rule's (`SumRule`, `kind-basis.ts`); how
 * GAEB marks them is a question this code does not answer
 * (docs/open-questions-gaeb.md), and every GAEB export lists the positions
 * whose kind it does not write (`specialKindsByKind`).
 */

/**
 * Did the planner set this position's Positionsart (gbn/10)? Yes where it
 * differs from what the generator proposed (`artQuelle`) — kind, Wahlgruppe,
 * Wahl role or „mit GP" — and wherever it is set without a generator
 * proposal behind it.
 */
export function kindSetByPlanner(position: Position): boolean {
  const source = position.kindSource;
  if (!source) return position.kind !== undefined;
  return (
    kindOf(position) !== source.kind ||
    (position.alternativeGroup ?? '') !== (source.alternativeGroup ?? '') ||
    (position.alternativeRole ?? '') !== (source.alternativeRole ?? '') ||
    (position.withTotal ?? null) !== (source.withTotal ?? null)
  );
}

/** Short names for a column or a menu. */
export const POSITION_KIND_LABEL: Readonly<Record<PositionKind, string>> = {
  normal: 'Normal',
  bedarf: 'Bedarf',
  wahl: 'Wahl',
  zulage: 'Zulage',
  ausfuehrungsbeschreibung: 'Ausführungsbeschreibung',
  text: 'Text',
  dokument: 'Dokument',
};

/** The word a printed LV puts on the position. Empty for a Grundposition. */
export const POSITION_KIND_WORD: Readonly<Record<PositionKind, string>> = {
  normal: '',
  bedarf: 'Bedarfsposition',
  wahl: 'Wahlposition',
  zulage: 'Zulageposition',
  ausfuehrungsbeschreibung: 'Ausführungsbeschreibung',
  text: 'Hinweistext',
  dokument: 'Dokument (Vortext)',
};

/** Every kind in menu order, with its short name — for a layout's menu. */
export const POSITION_KIND_MENU: readonly { kind: PositionKind; label: string }[] =
  positionKinds.map((kind) => ({ kind, label: POSITION_KIND_LABEL[kind] }));

/**
 * „Bedarfsposition ohne GP", „Wahl-Grundposition, Gruppe A",
 * „Alternativposition, Gruppe A", „Wahlposition, Gruppe A" (no role set),
 * „Zulageposition", or `''` for a Grundposition.
 */
export function positionKindWord(position: Position): string {
  const kind = kindOf(position);
  if (kind === 'bedarf') {
    if (position.withTotal === false) return 'Bedarfsposition ohne GP';
    if (position.withTotal === true) return 'Bedarfsposition mit GP';
    return POSITION_KIND_WORD.bedarf;
  }
  if (kind === 'wahl') {
    const word =
      position.alternativeRole === 'grund'
        ? 'Wahl-Grundposition'
        : position.alternativeRole === 'alternativ'
          ? 'Alternativposition'
          : POSITION_KIND_WORD.wahl;
    const group = position.alternativeGroup?.trim() ?? '';
    return group !== '' ? `${word}, Gruppe ${group}` : word;
  }
  return POSITION_KIND_WORD[kind];
}

/** A Hinweistext carries words only: no quantity, no price. */
export function isHintText(position: Position): boolean {
  return kindOf(position) === 'text';
}

/* ---------- references: Zulage → base, „Ausführung wie AB" ---------- */

function liveByKey(positions: readonly Position[], key: string): Position | undefined {
  return positions.find((p) => p.key === key && !p.flags.isRemoved);
}

/** The live base position of a Zulage, or `undefined` (none set, or it points nowhere). */
export function addOnBase(
  position: Position,
  positions: readonly Position[],
): Position | undefined {
  if (kindOf(position) !== 'zulage' || !position.addOnTo) return undefined;
  const base = liveByKey(positions, position.addOnTo);
  return base && hasQuantityAndPrice(base) ? base : undefined;
}

/** The live Ausführungsbeschreibung a position refers to, or `undefined`. */
export function executionDescriptionOf(
  position: Position,
  positions: readonly Position[],
): Position | undefined {
  if (!position.executionAs) return undefined;
  const executionDescription = liveByKey(positions, position.executionAs);
  return executionDescription && kindOf(executionDescription) === 'ausfuehrungsbeschreibung' ? executionDescription : undefined;
}

/**
 * „Zulage zu 01.0010" — the base's **current** OZ, read through the key, so
 * renumbering and moves never break it. A reference that points nowhere says
 * so instead of an OZ. `''` when there is nothing to say.
 */
export function addOnTargetText(position: Position, positions: readonly Position[]): string {
  if (kindOf(position) !== 'zulage') return '';
  if (!position.addOnTo) return 'Zulage zu — Grundposition nicht angegeben';
  const base = addOnBase(position, positions);
  return base ? `Zulage zu ${base.oz}` : 'Zulage zu — Grundposition nicht mehr im LV';
}

/* ---------- the unit of a Zulage against its base ---------- */

/** Spellings of one unit; anything not listed is compared as written (trimmed, case-insensitive). */
const UNIT_SPELLINGS: Readonly<Record<string, string>> = {
  m2: 'm²',
  qm: 'm²',
  m3: 'm³',
  cbm: 'm³',
  st: 'Stk',
  stk: 'Stk',
  stck: 'Stk',
  stück: 'Stk',
  psch: 'psch',
  pausch: 'psch',
  pauschal: 'psch',
};

/** One spelling per unit: „m2" and „m²", „St" and „Stück" are the same unit. Nothing more is guessed. */
export function normalisedUnit(unit: string): string {
  const e = unit.replace(/\s+/g, '').replace(/\.$/, '').toLowerCase();
  return UNIT_SPELLINGS[e] ?? e;
}

/** Same unit after spelling (`normalisedUnit`)? An empty unit is never equal to anything. */
export function unitsEqual(a: string, b: string): boolean {
  const x = normalisedUnit(a);
  return x !== '' && x === normalisedUnit(b);
}

/**
 * What is wrong between a Zulage and its base, or `null`. A Zulage is priced
 * per unit of its base, so the two need the same unit — and a lump-sum base
 * has no quantity a Zulage could be priced on. A warning, never a refusal:
 * the planner may know better, and the quality check keeps reporting it.
 */
export function addOnUnitProblem(addOn: Position, base: Position): string | null {
  if (normalisedUnit(base.unit) === 'psch') {
    return `${base.oz} ist pauschal (psch) — auf eine pauschale Grundposition lässt sich keine Zulage rechnen.`;
  }
  const z = addOn.unit.trim();
  const b = base.unit.trim();
  if (z === '' || b === '') return null;
  if (unitsEqual(z, b)) return null;
  return `Die Zulage ${addOn.oz} ist in ${z}, die Grundposition ${base.oz} in ${b} — eine Zulage braucht die Einheit ihrer Grundposition.`;
}

/** The problem of a Zulage with its current base, or `null` (no Zulage, no base, or the units agree). */
export function addOnUnitWarning(
  position: Position,
  positions: readonly Position[],
): string | null {
  const base = addOnBase(position, positions);
  return base ? addOnUnitProblem(position, base) : null;
}

/** „Ausführung wie AB 01.0010", or what is wrong with the reference; `''` without one. */
export function executionLikeText(position: Position, positions: readonly Position[]): string {
  if (!position.executionAs) return '';
  const executionDescription = executionDescriptionOf(position, positions);
  return executionDescription
    ? `Ausführung wie AB ${executionDescription.oz}`
    : 'Ausführung wie AB — Ausführungsbeschreibung nicht mehr im LV';
}

/** The reference lines a row and the PDF show under the kind word, in this order. */
export function referenceLines(position: Position, positions: readonly Position[]): string[] {
  return [addOnTargetText(position, positions), executionLikeText(position, positions)].filter(
    (z) => z !== '',
  );
}

/** Live positions that refer to this Ausführungsbeschreibung, in LV order. */
export function referencesTo(executionDescription: Position, positions: readonly Position[]): Position[] {
  return positions.filter((p) => !p.flags.isRemoved && p.executionAs === executionDescription.key);
}

/* ---------- sums ---------- */

/** Line totals per Positionsart, for live positions. Positions without a GP add nothing. */
export function sumsByKind(positions: readonly Position[]): Record<PositionKind, number> {
  const out = Object.fromEntries(positionKinds.map((a) => [a, 0])) as Record<PositionKind, number>;
  for (const p of positions) {
    if (p.flags.isRemoved) continue;
    const kind = kindOf(p);
    out[kind] = round2(out[kind] + (totalOf(p) ?? 0));
  }
  return out;
}

/** The footer's words for each share. */
export const SUM_SHARE_WORD: Readonly<Record<SumShare, string>> = {
  grund: 'Grundpositionen',
  bedarfMitGp: 'Bedarf mit GP',
  bedarfOhneGp: 'Bedarf ohne GP (rechnerisch)',
  wahlGrund: 'Wahl Grund',
  wahlAlternativ: 'Wahl alternativ',
  wahlOffen: 'Wahl ohne Rolle',
  zulage: 'Zulagen',
  ohneMengeUndPreis: 'ohne Menge und Preis',
};

const SHARE_ORDER: readonly SumShare[] = [
  'grund',
  'wahlGrund',
  'wahlOffen',
  'bedarfMitGp',
  'zulage',
  'bedarfOhneGp',
  'wahlAlternativ',
];

export interface SumRow {
  share: SumShare;
  word: string;
  /** Sum of quantity × EP of the share's priced positions (for Bedarf ohne GP: arithmetic only). */
  amount: number;
  count: number;
  /** Positions of the share without a unit price or without quantity — not priced as 0. */
  noPriceOrQuantity: number;
  inSum: boolean;
}

export interface SumBreakdown {
  /** The net total under the rule (`netTotal`). */
  net: number;
  /** One line per share that has positions, in footer order. */
  rows: SumRow[];
  /** „davon Bedarf mit GP 1.200,00 €, Zulagen 300,00 €" — `''` when only Grundpositionen. */
  ofWhich: string;
  /** „nicht in der Summe: Bedarf ohne GP 500,00 € (rechnerisch), Wahl alternativ 800,00 €" — or `''`. */
  notInSum: string;
  rule: SumRule;
}

/**
 * What the footer (and a title subtotal) shows: the net total, and each
 * kind's share separately — the ones inside it („davon …") and the ones kept
 * out („nicht in der Summe …"). Pass a title's positions for its subtotal.
 */
export function sumBreakdown(
  positions: readonly Position[],
  rule: SumRule = DEFAULT_SUM_RULE,
): SumBreakdown {
  const byShare = new Map<SumShare, SumRow>();
  for (const p of positions) {
    if (p.flags.isRemoved || !hasQuantityAndPrice(p)) continue;
    const share = sumShareOf(p);
    const row = byShare.get(share) ?? {
      share: share,
      word: SUM_SHARE_WORD[share],
      amount: 0,
      count: 0,
      noPriceOrQuantity: 0,
      inSum: shareInSum(share, rule),
    };
    const amount = arithmeticAmount(p);
    row.count += 1;
    if (amount === null || quantityMissing(p)) row.noPriceOrQuantity += 1;
    row.amount = round2(row.amount + (amount ?? 0));
    byShare.set(share, row);
  }
  const rows = SHARE_ORDER.map((a) => byShare.get(a)).filter((z): z is SumRow => !!z);
  // A share none of whose positions has an amount has no amount either: no 0,00 €.
  const part = (z: SumRow) =>
    z.noPriceOrQuantity === z.count
      ? `${z.word} (${z.noPriceOrQuantity} ohne Preis oder Menge)`
      : `${z.word} ${eur(z.amount)}${z.noPriceOrQuantity > 0 ? ` (${z.noPriceOrQuantity} ohne Preis oder Menge)` : ''}`;
  const ofWhich = rows.filter((z) => z.inSum && z.share !== 'grund');
  const outside = rows.filter((z) => !z.inSum);
  return {
    net: netTotal(positions, rule),
    rows: rows,
    ofWhich: ofWhich.length > 0 ? `davon ${ofWhich.map(part).join(', ')}` : '',
    notInSum: outside.length > 0 ? `nicht in der Summe: ${outside.map(part).join(', ')}` : '',
    rule: rule,
  };
}

/* ---------- what an export that ignores the kind must report ---------- */

/** How many live positions are not Grundpositionen — what an export that ignores the art must report. */
export function countSpecialKinds(positions: readonly Position[]): number {
  return positions.filter((p) => !p.flags.isRemoved && kindOf(p) !== 'normal').length;
}

export interface SpecialKindGroup {
  kind: PositionKind;
  word: string;
  oz: string[];
}

/**
 * Every live position whose kind an export does not write, grouped by kind
 * in the order of `positionKinds` — the GAEB report lists them (0047).
 */
export function specialKindsByKind(positions: readonly Position[]): SpecialKindGroup[] {
  const out: SpecialKindGroup[] = [];
  for (const kind of positionKinds) {
    if (kind === 'normal') continue;
    const oz = positions.filter((p) => !p.flags.isRemoved && kindOf(p) === kind).map((p) => p.oz);
    if (oz.length > 0) out.push({ kind, word: POSITION_KIND_WORD[kind], oz });
  }
  return out;
}

/** „Bedarfsposition: 01.0020, 01.0030 · Wahlposition: 02.0010" — `''` when none. */
export function specialKindsText(positions: readonly Position[]): string {
  return specialKindsByKind(positions)
    .map((g) => `${g.word}: ${g.oz.join(', ')}`)
    .join(' · ');
}
