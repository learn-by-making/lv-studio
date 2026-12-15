/**
 * Comparing two LVs position by position.
 *
 * Pairing is in two passes. First by OZ — the identity an AVA system matches
 * on — but only where the texts are not plainly about different work: two
 * unrelated LVs share „1.01.0010" by coincidence, and pairing „Untergrund
 * prüfen" with „Untergrund anschleifen" would report a text change that is
 * really two different positions. Then, for what is left, by short-text
 * similarity, so a renumbered position is still found.
 *
 * Both thresholds are plausibility values this package ships (`vorbelegt`,
 * unconfirmed), not a norm; `value: null` switches a pass off, and the result
 * says so. Comparing reports — it never changes either LV.
 */

import {
  longTextOf,
  plainText,
  type Position,
  quantityOf,
  shortTextOf,
  type Title,
} from '@lv-studio/lv-model';
import { ozKey } from './oz-mask.js';
import { similarity, textNormal, type WordDiff, wordDiff } from './text.js';

/** One LV as it is compared: what `importGaeb` returns, plus a name. */
export interface ComparedLv {
  name: string;
  titles: readonly Title[];
  positions: readonly Position[];
  /**
   * Keys whose quantity the file did not have (`ImportedLv.missingQuantity`).
   * Their 0 is the data model's placeholder and is read as „keine Menge".
   */
  missingQuantity?: readonly string[];
}

/** A threshold with its origin — the shape of `ConfirmableValue` in module-api. */
export interface Threshold {
  label: string;
  value: number | null;
  unit: string;
  source: 'vorbelegt' | 'eigene' | 'planer';
  confirmed: boolean;
}

export interface ComparisonThresholds {
  /** Short-text similarity from which positions with different OZ are paired. */
  textSimilarity: Threshold;
  /** Similarity (short + long text) below which equal OZ are not paired. */
  ozTextMinimum: Threshold;
}

export function standardThresholds(): ComparisonThresholds {
  return {
    textSimilarity: {
      label: 'Kurztext-Ähnlichkeit für Zuordnung ohne gleiche OZ',
      value: 0.6,
      unit: 'Dice 0…1',
      source: 'vorbelegt',
      confirmed: false,
    },
    ozTextMinimum: {
      label: 'Mindest-Ähnlichkeit bei gleicher OZ',
      value: 0.2,
      unit: 'Dice 0…1',
      source: 'vorbelegt',
      confirmed: false,
    },
  };
}

export interface PositionBrief {
  key: string;
  /** Only with `ComparisonOptions.prices`: the unit price, `null` when there is none. */
  unitPrice?: number | null;
  oz: string;
  title: string;
  titleName: string;
  shortText: string;
  longText: string;
  unit: string;
  /** `null` when the file had none — never 0. */
  quantity: number | null;
}

export type PairStatus = 'gleich' | 'geaendert' | 'nurLinks' | 'nurRechts';
/** `oz`: paired over the text, the numbers differ (renumbered). `ep`: only with `ComparisonOptions.prices`. */
export type Difference = 'kurztext' | 'langtext' | 'menge' | 'einheit' | 'oz' | 'ep';

/**
 * How two LVs are compared beyond the default. Both off by default, so a returned or a foreign LV
 * is compared as before.
 */
export interface ComparisonOptions {
  /**
   * Pair by the position's key only: two LVs of LV-Studio, such as a Stand and the LV of today
   * (decision 0071). A position keeps its key through every move and renumbering, so the key is its
   * identity; the OZ and text passes do not run (a position made anew by hand is new, not changed).
   */
  byKey?: boolean;
  /** Also compare the unit price (difference `ep`). */
  prices?: boolean;
}

export interface Pair {
  status: PairStatus;
  left: PositionBrief | null;
  right: PositionBrief | null;
  /** How the two were paired; `null` for an unpaired position. `key` only with `ComparisonOptions.byKey`. */
  assignment: 'key' | 'oz' | 'text' | null;
  /** Similarity of the pair (short + long text), 0…1. */
  similarity: number | null;
  differences: Difference[];
  shortTextDiff: WordDiff[] | null;
  longTextDiff: WordDiff[] | null;
  /** A sentence about the pairing where it is not obvious. */
  hint: string | null;
}

export interface TitleDifference {
  kind: 'nurLinks' | 'nurRechts' | 'umbenannt' | 'umnummeriert';
  left: Title | null;
  right: Title | null;
}

export interface LvComparison {
  left: string;
  right: string;
  pairs: Pair[];
  titles: TitleDifference[];
  counts: Record<PairStatus, number> & { textChanged: number; quantityDifferent: number };
  thresholds: ComparisonThresholds;
  /** Passes that did not run because their threshold is empty. */
  notApplied: string[];
}

function short(lv: ComparedLv, p: Position, prices: boolean): PositionBrief {
  const missing =
    (lv.missingQuantity ?? []).includes(p.key) ||
    p.skipped.some((s) => s.startsWith('Menge fehlt in der GAEB-Datei'));
  return {
    ...(prices ? { unitPrice: p.unitPrice } : {}),
    key: p.key,
    oz: p.oz,
    title: p.title,
    titleName: lv.titles.find((t) => t.key === p.title)?.name ?? '',
    shortText: shortTextOf(p),
    // In plain words (NE12): a reference with its OZ now, bold and list marks left out.
    longText: plainText(longTextOf(p), { positions: lv.positions }),
    unit: p.unit,
    quantity: missing ? null : quantityOf(p),
  };
}

const total = (p: PositionBrief) => `${p.shortText}\n${p.longText}`;

function buildPair(l: PositionBrief, r: PositionBrief, assignment: 'key' | 'oz' | 'text'): Pair {
  const differences: Difference[] = [];
  if (textNormal(l.shortText) !== textNormal(r.shortText)) differences.push('kurztext');
  if (textNormal(l.longText) !== textNormal(r.longText)) differences.push('langtext');
  const sameQuantity =
    l.quantity === null || r.quantity === null ? l.quantity === r.quantity : Math.abs(l.quantity - r.quantity) < 1e-9;
  if (!sameQuantity) differences.push('menge');
  if (l.unit.trim() !== r.unit.trim()) differences.push('einheit');
  if (ozKey(l.oz) !== ozKey(r.oz)) differences.push('oz');
  if (l.unitPrice !== undefined && r.unitPrice !== undefined) {
    const samePrice =
      l.unitPrice === null || r.unitPrice === null ? l.unitPrice === r.unitPrice : Math.abs(l.unitPrice - r.unitPrice) < 1e-9;
    if (!samePrice) differences.push('ep');
  }
  return {
    status: differences.length === 0 ? 'gleich' : 'geaendert',
    left: l,
    right: r,
    assignment,
    similarity: similarity(total(l), total(r)),
    differences,
    shortTextDiff: differences.includes('kurztext') ? wordDiff(l.shortText, r.shortText) : null,
    longTextDiff: differences.includes('langtext') ? wordDiff(l.longText, r.longText) : null,
    hint:
      assignment === 'text'
        ? `OZ links ${l.oz}, rechts ${r.oz} — über den Kurztext zugeordnet`
        : null,
  };
}

/** The label the planner reads for a pair. */
export function pairKind(pair: Pair): string {
  if (pair.status === 'nurLinks') return 'nur links';
  if (pair.status === 'nurRechts') return 'nur rechts';
  if (pair.status === 'gleich') return 'gleich';
  const parts: string[] = [];
  if (pair.differences.includes('kurztext') || pair.differences.includes('langtext')) {
    parts.push('Text geändert');
  }
  if (pair.differences.includes('menge') || pair.differences.includes('einheit')) {
    parts.push('Menge/Einheit anders');
  }
  if (pair.differences.includes('oz')) parts.push('OZ anders');
  if (pair.differences.includes('ep')) parts.push('EP anders');
  return parts.join(' · ');
}

function compareTitles(left: readonly Title[], right: readonly Title[]): TitleDifference[] {
  const name = (t: Title) => textNormal(t.name).toLowerCase();
  const out: TitleDifference[] = [];
  const rightUsed = new Set<string>();
  for (const l of left) {
    const r = right.find((t) => ozKey(t.key) === ozKey(l.key));
    if (r) {
      rightUsed.add(r.key);
      if (name(l) !== name(r)) out.push({ kind: 'umbenannt', left: l, right: r });
      continue;
    }
    const sameName = right.find(
      (t) => name(t) === name(l) && !left.some((x) => x.key === t.key),
    );
    if (sameName) {
      rightUsed.add(sameName.key);
      out.push({ kind: 'umnummeriert', left: l, right: sameName });
    } else {
      out.push({ kind: 'nurLinks', left: l, right: null });
    }
  }
  for (const r of right) {
    if (!rightUsed.has(r.key)) out.push({ kind: 'nurRechts', left: null, right: r });
  }
  return out;
}

export function compareLv(
  leftLv: ComparedLv,
  rightLv: ComparedLv,
  thresholds: ComparisonThresholds = standardThresholds(),
  options: ComparisonOptions = {},
): LvComparison {
  const prices = options.prices === true;
  const left = leftLv.positions.filter((p) => !p.flags.isRemoved).map((p) => short(leftLv, p, prices));
  const right = rightLv.positions.filter((p) => !p.flags.isRemoved).map((p) => short(rightLv, p, prices));
  const partner = new Map<number, { j: number; paar: Pair }>();
  const rightFree = new Set(right.map((_, j) => j));

  // Pass 0 (`byKey`): the same key on both sides is the same position, wherever it stands now.
  if (options.byKey) {
    const byKey = new Map<string, number>();
    right.forEach((r, j) => {
      if (r.key && !byKey.has(r.key)) byKey.set(r.key, j);
    });
    for (const [i, l] of left.entries()) {
      const j = l.key ? byKey.get(l.key) : undefined;
      if (j === undefined || !rightFree.has(j)) continue;
      rightFree.delete(j);
      partner.set(i, { j, paar: buildPair(l, right[j] as PositionBrief, 'key') });
    }
  }
  const hints = new Map<number, string>();
  const ozMin = thresholds.ozTextMinimum.value;
  const textMin = thresholds.textSimilarity.value;
  const notApplied: string[] = [];
  if (ozMin === null && !options.byKey)
    notApplied.push(
      `${thresholds.ozTextMinimum.label}: leer — gleiche OZ werden immer gepaart.`,
    );
  if (textMin === null && !options.byKey) {
    notApplied.push(
      `${thresholds.textSimilarity.label}: leer — keine Zuordnung über den Text.`,
    );
  }

  // Pass 1: equal OZ, best text among the candidates (a duplicate OZ has several).
  for (const [i, l] of left.entries()) {
    if (options.byKey) break;
    const candidates = [...rightFree].filter(
      (j) => ozKey(right[j]?.oz ?? '') === ozKey(l.oz),
    );
    if (candidates.length === 0) continue;
    const rated = candidates
      .map((j) => ({ j, wert: similarity(total(l), total(right[j] as PositionBrief)) }))
      .sort((a, b) => b.wert - a.wert || a.j - b.j);
    const best = rated[0] as { j: number; wert: number };
    if (ozMin !== null && best.wert < ozMin) {
      hints.set(
        i,
        `gleiche OZ ${l.oz} rechts, aber anderer Inhalt (Ähnlichkeit ${best.wert.toFixed(2)})`,
      );
      continue;
    }
    rightFree.delete(best.j);
    partner.set(i, { j: best.j, paar: buildPair(l, right[best.j] as PositionBrief, 'oz') });
  }

  // Pass 2: short-text similarity for what is left, best pairs first.
  if (textMin !== null && !options.byKey) {
    const candidates: { i: number; j: number; wert: number; lang: number }[] = [];
    for (const [i, l] of left.entries()) {
      if (partner.has(i)) continue;
      for (const j of rightFree) {
        const r = right[j] as PositionBrief;
        const value = similarity(l.shortText, r.shortText);
        if (value >= textMin)
          candidates.push({ i, j, wert: value, lang: similarity(l.longText, r.longText) });
      }
    }
    candidates.sort((a, b) => b.wert - a.wert || b.lang - a.lang || a.i - b.i || a.j - b.j);
    for (const k of candidates) {
      if (partner.has(k.i) || !rightFree.has(k.j)) continue;
      rightFree.delete(k.j);
      partner.set(k.i, {
        j: k.j,
        paar: buildPair(left[k.i] as PositionBrief, right[k.j] as PositionBrief, 'text'),
      });
    }
  }

  // Order: left order; a right-only position after the pair holding its right predecessor.
  const sorted: { schluessel: number; paar: Pair }[] = [];
  const rightToLeft = new Map<number, number>();
  for (const [i, { j }] of partner) rightToLeft.set(j, i);
  for (const [i, l] of left.entries()) {
    const p = partner.get(i);
    sorted.push({
      schluessel: i,
      paar: p?.paar ?? {
        status: 'nurLinks',
        left: l,
        right: null,
        assignment: null,
        similarity: null,
        differences: [],
        shortTextDiff: null,
        longTextDiff: null,
        hint: hints.get(i) ?? null,
      },
    });
  }
  for (const j of [...rightFree].sort((a, b) => a - b)) {
    // After the pair holding the previous right position; failing that, before
    // the pair holding the next one; failing that (nothing paired), at the end.
    let before: number | null = null;
    for (let k = j - 1; k >= 0 && before === null; k -= 1) before = rightToLeft.get(k) ?? null;
    if (before === null) {
      for (let k = j + 1; k < right.length && before === null; k += 1) {
        const i = rightToLeft.get(k);
        if (i !== undefined) before = i - 1;
      }
    }
    if (before === null) before = left.length;
    const r = right[j] as PositionBrief;
    const sameOz = left.find((l) => ozKey(l.oz) === ozKey(r.oz));
    sorted.push({
      schluessel: before + 0.5 + j / (right.length + 1) / 2,
      paar: {
        status: 'nurRechts',
        left: null,
        right: r,
        assignment: null,
        similarity: null,
        differences: [],
        shortTextDiff: null,
        longTextDiff: null,
        hint: sameOz ? `gleiche OZ ${r.oz} links, aber anderer Inhalt` : null,
      },
    });
  }
  sorted.sort((a, b) => a.schluessel - b.schluessel);
  const pairs = sorted.map((s) => s.paar);

  const counter = {
    gleich: 0,
    geaendert: 0,
    nurLinks: 0,
    nurRechts: 0,
    textChanged: 0,
    quantityDifferent: 0,
  };
  for (const p of pairs) {
    counter[p.status] += 1;
    if (p.differences.includes('kurztext') || p.differences.includes('langtext'))
      counter.textChanged += 1;
    if (p.differences.includes('menge') || p.differences.includes('einheit'))
      counter.quantityDifferent += 1;
  }

  return {
    left: leftLv.name,
    right: rightLv.name,
    pairs,
    titles: compareTitles(leftLv.titles, rightLv.titles),
    counts: counter,
    thresholds,
    notApplied,
  };
}
