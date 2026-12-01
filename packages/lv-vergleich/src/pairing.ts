import { ozKey } from './oz-mask.js';
import { similarity } from './text.js';

/**
 * Pairing two lists of positions (0048 Nr. 5, shared since 0064): the three-way comparison of a
 * returned LV and the Rückimport of offers and orders ask the same question — which position of
 * the file is which of ours — and must not answer it two ways.
 */

/** How a pair was found; `ozSchwach` is a proposal the planner confirms. */
export type AssignmentKind = 'key' | 'oz' | 'text' | 'ozSchwach';

/** Share of short-text similarity (Dice over words) for matching without the OZ. A placeholder. */
export const SIMILAR_MIN = 0.8;
/** Below this, two items with the same OZ are matched only after the text matching found nothing better. */
export const OZ_SIMILAR_MIN = 0.5;

/** What the pairing reads of a position; `undefined` = this side does not know the field. */
export interface PairSide {
  oz: string;
  key?: string;
  kurztext?: string;
  einheit?: string;
  langtextHash?: string;
}

export interface PositionPair {
  a: number;
  b: number;
  how: AssignmentKind;
  reason: string;
}

function sameUnit(a: PairSide, b: PairSide): boolean {
  return (a.einheit ?? '').trim() === (b.einheit ?? '').trim();
}

function sim(a: PairSide, b: PairSide): number {
  return similarity(a.kurztext ?? '', b.kurztext ?? '');
}

/** A side without a short text has said nothing about it — not „a different text“ (0048 Nr. 6). */
function withoutText(a: PairSide): boolean {
  return (a.kurztext ?? '').trim() === '';
}

function percent(x: number): string {
  return `${Math.round(x * 100)} %`;
}

/**
 * Pair two lists of positions: by key (when both carry one), by OZ when the
 * short texts are still alike, by short text and unit, and last by OZ alone.
 * What remains on either side is unmatched — never guessed.
 */
export function pairPositions<T extends PairSide>(
  as: readonly T[],
  bs: readonly T[],
  withKey: boolean,
): { paare: PositionPair[]; restA: number[]; restB: number[]; mehrdeutig: string[] } {
  const freeA = new Set(as.map((_, i) => i));
  const freeB = new Set(bs.map((_, i) => i));
  const pairs: PositionPair[] = [];
  const ambiguous: string[] = [];
  const take = (a: number, b: number, how: AssignmentKind, reason: string) => {
    pairs.push({ a, b, how, reason });
    freeA.delete(a);
    freeB.delete(b);
  };
  if (withKey) {
    const byKey = new Map<string, number>();
    bs.forEach((b, i) => {
      if (b.key) byKey.set(b.key, i);
    });
    as.forEach((a, i) => {
      const b = a.key ? byKey.get(a.key) : undefined;
      if (b !== undefined && freeB.has(b)) take(i, b, 'key', 'dieselbe Position in LV-Studio');
    });
  }
  const byOz = (free: Set<number>, list: readonly PairSide[]) => {
    const m = new Map<string, number[]>();
    for (const i of free) {
      const k = ozKey((list[i] as PairSide).oz);
      m.set(k, [...(m.get(k) ?? []), i]);
    }
    return m;
  };
  // 1. Same OZ and still alike.
  const ozB = byOz(freeB, bs);
  for (const a of [...freeA]) {
    const candidate = (ozB.get(ozKey((as[a] as PairSide).oz)) ?? []).filter((b) => freeB.has(b));
    if (candidate.length !== 1) continue;
    const b = candidate[0] as number;
    const x = as[a] as PairSide;
    const y = bs[b] as PairSide;
    if (withoutText(x) || withoutText(y)) {
      take(a, b, 'oz', 'gleiche OZ (eine Seite ohne Kurztext)');
      continue;
    }
    const s = sim(x, y);
    const sameLongText =
      x.langtextHash !== undefined && x.langtextHash === y.langtextHash && sameUnit(x, y);
    if (s >= OZ_SIMILAR_MIN || sameLongText) {
      take(a, b, 'oz', s >= 0.999 ? 'gleiche OZ' : `gleiche OZ, Kurztext zu ${percent(s)} gleich`);
    }
  }
  // 2. Short text and unit, the best pairs first.
  const candidates: { a: number; b: number; s: number; lang: boolean }[] = [];
  for (const a of freeA) {
    for (const b of freeB) {
      const x = as[a] as PairSide;
      const y = bs[b] as PairSide;
      if (!sameUnit(x, y) || withoutText(x) || withoutText(y)) continue;
      const s = sim(x, y);
      if (s < SIMILAR_MIN) continue;
      candidates.push({
        a,
        b,
        s,
        lang: x.langtextHash !== undefined && x.langtextHash === y.langtextHash,
      });
    }
  }
  candidates.sort((p, q) => q.s - p.s || Number(q.lang) - Number(p.lang));
  for (const k of candidates) {
    if (!freeA.has(k.a) || !freeB.has(k.b)) continue;
    const equallyGood = candidates.filter(
      (o) =>
        o !== k &&
        o.s === k.s &&
        o.lang === k.lang &&
        ((o.a === k.a && freeB.has(o.b)) || (o.b === k.b && freeA.has(o.a))),
    );
    if (equallyGood.length > 0) {
      ambiguous.push(
        `${(as[k.a] as PairSide).oz} / ${(bs[k.b] as PairSide).oz}: mehrere gleich ähnliche Kandidaten — nicht zugeordnet.`,
      );
      freeA.delete(k.a);
      continue;
    }
    const x = as[k.a] as PairSide;
    take(
      k.a,
      k.b,
      'text',
      `Kurztext zu ${percent(k.s)} gleich, Einheit ${(x.einheit ?? '').trim() || '(leer)'} gleich${k.lang ? ', Langtext gleich' : ''}`,
    );
  }
  // Ambiguous ones taken out of matching above stay unmatched on both sides.
  for (const k of candidates) if (!pairs.some((p) => p.a === k.a)) freeA.add(k.a);
  // 3. Same OZ, texts far apart: the same place, rewritten.
  const ozB2 = byOz(freeB, bs);
  for (const a of [...freeA]) {
    const candidate = (ozB2.get(ozKey((as[a] as PairSide).oz)) ?? []).filter((b) => freeB.has(b));
    if (candidate.length !== 1) continue;
    const b = candidate[0] as number;
    take(
      a,
      b,
      'ozSchwach',
      `gleiche OZ, Kurztext nur zu ${percent(sim(as[a] as PairSide, bs[b] as PairSide))} gleich — bitte prüfen`,
    );
  }
  return {
    paare: pairs,
    restA: as.map((_, i) => i).filter((i) => freeA.has(i)),
    restB: bs.map((_, i) => i).filter((i) => freeB.has(i)),
    mehrdeutig: ambiguous,
  };
}
