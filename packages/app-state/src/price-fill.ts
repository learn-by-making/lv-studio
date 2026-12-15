import type { GenerationResult, JoinedTeilLv, TeilLvStamp } from '@lv-studio/core';
import { compareDotted, hasQuantityAndPrice, type OutlineText, parentTitleKey, type Position, shortTextOf, type Title } from '@lv-studio/lv-model';
import { type Bundle, valuesOf } from '@lv-studio/workflow';

/**
 * Prices into empty places of an LV: an LV part can be
 * priced on the way, with gaps, and the gaps are filled later — by going back, or by another
 * Schätzpreis run behind it.
 *
 * Only an empty price is filled: a price that is there, and above all a price set by hand, wins.
 * Two sources that propose different prices for one position fill nothing; the position stays empty
 * and it is said. Every price filled is listed (`priceFills`), with where it came from.
 */

/** One price a block proposes or read, for one position. */
export interface PriceOffer {
  /** The position it is for, when the source knows it (Schätzpreise). */
  positionKey?: string;
  /** Else the OZ it is for (an offer, a price database). */
  oz?: string;
  /** Else, for a price list without OZ, the Kurztext it is for: the same text, not a similar one. */
  shortText?: string;
  /** Its unit; another unit never matches. Null: not said. */
  unit?: string | null;
  unitPrice: number | null;
  /** Where it came from, in words: „Schätzpreis“, „Angebot.X84, Bieter A“. */
  source: string;
  /** A Schätzpreis: the plain id of the Schätzpreise block that proposed it. */
  estimate?: string;
}

export interface PriceFill {
  positionKey: string;
  oz: string;
  unitPrice: number;
  source: string;
  /**
   * Only Schätzpreise filled it: the plain id of the Schätzpreise block. The LV shows
   * such a price as „geschätzt, unbestätigt“ until the planner confirms it in that block.
   */
  estimate?: string;
}

export interface LvWarning {
  kind: string;
  text: string;
  hint: string;
}

/** An LV on the wire with what was filled into it and what was said on the way. */
export interface LvWithFills extends GenerationResult {
  /** The main LV's texts beside Gliederungspunkte (GL.5), so an Ausgabe prints them where they stand. */
  outlineTexts?: OutlineText[];
  priceFills?: PriceFill[];
  warnings?: LvWarning[];
  /** The LV block this LV comes from (NE10): a block between that only fills prices keeps it. */
  teilLv?: TeilLvStamp;
  /** In a joined LV: each Teil-LV under its Gliederungspunkt, with the keys of its positions (NE10). */
  teilLvs?: JoinedTeilLv[];
}

/** The LV block all of these LVs come from, when they share one (NE10); else none. */
export function sharedTeilLv(lvs: readonly Pick<LvWithFills, 'teilLv'>[]): TeilLvStamp | undefined {
  const first = lvs[0]?.teilLv;
  return first && lvs.every((lv) => lv.teilLv?.block === first.block) ? first : undefined;
}

const sameUnit = (a: string | null | undefined, b: string) => a == null || a.trim().toLowerCase() === b.trim().toLowerCase();

/** Is the price of this position empty, and nobody's choice? */
function emptyPrice(p: Position): boolean {
  return (
    !p.flags.isRemoved &&
    hasQuantityAndPrice(p) &&
    p.unitPrice === null &&
    p.manualPrice === undefined
  );
}

/** The offers on a `prices` wire: Schätzpreise by position, read prices by OZ. Anything else is left out. */
export function offersFrom(values: readonly unknown[]): PriceOffer[] {
  const out: PriceOffer[] = [];
  for (const v of values) {
    const tagged = v as { kind?: unknown };
    if (tagged?.kind === 'schaetzpreise') {
      const est = v as { block?: string; vorschlaege: { positionKey: string; oz: string; einheit: string | null; vorschlag: number | null }[] };
      for (const s of est.vorschlaege ?? []) {
        out.push({
          positionKey: s.positionKey,
          oz: s.oz,
          unit: s.einheit,
          unitPrice: s.vorschlag,
          source: 'Schätzpreis',
          ...(est.block ? { estimate: est.block } : {}),
        });
      }
    } else if (tagged?.kind === 'preise-gelesen') {
      const read = v as { datei: string; preise: { oz: string; kurztext?: string; einheit: string | null; ep: number | null; bieter: string | null }[] };
      for (const r of read.preise ?? []) {
        const source = r.bieter ? `${read.datei}, ${r.bieter}` : read.datei;
        if (r.oz.trim() === '' && r.kurztext) out.push({ shortText: r.kurztext, unit: r.einheit, unitPrice: r.ep, source });
        else out.push({ oz: r.oz, unit: r.einheit, unitPrice: r.ep, source });
      }
    }
  }
  return out;
}

/** An OZ moved to another title: the segment before the position number, when it is the old title's. */
/** The OZ under another Gliederungspunkt: its key (`from`, the OZ's leading parts) replaced by `to`. */
function ozInTitle(oz: string, from: string, to: string): string {
  return oz.startsWith(`${from}.`) ? `${to}${oz.slice(from.length)}` : oz;
}

const euro = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Does an offer name this position: by its key, else its OZ, else (a price list) its very Kurztext? */
function offerFor(o: PriceOffer, p: Position): boolean {
  if (o.positionKey !== undefined) return o.positionKey === p.key;
  if (o.oz !== undefined) return o.oz === p.oz;
  return o.shortText !== undefined && sameText(o.shortText, shortTextOf(p));
}

/** `lv` with every empty price filled where exactly one price is offered for it. */
export function fillNullPrices(
  lv: { titles: readonly Title[]; positions: readonly Position[] },
  offers: readonly PriceOffer[],
): { lv: GenerationResult; fills: PriceFill[]; warnings: LvWarning[] } {
  const fills: PriceFill[] = [];
  const warnings: LvWarning[] = [];
  const positions = lv.positions.map((p) => {
    if (!emptyPrice(p)) return p;
    const fitting = offers.filter(
      (o) => o.unitPrice !== null && offerFor(o, p) && sameUnit(o.unit, p.unit),
    );
    const prices = [...new Set(fitting.map((o) => o.unitPrice as number))];
    if (prices.length === 0) return p;
    if (prices.length > 1) {
      warnings.push({
        kind: 'preise-verschieden',
        text: `${p.oz} ${p.source.shortText}: verschiedene Preise (${fitting.map((o) => `${euro(o.unitPrice as number)} aus ${o.source}`).join(', ')}) — bleibt leer.`,
        hint: 'Eine Quelle wählen oder den Preis von Hand setzen.',
      });
      return p;
    }
    const unitPrice = prices[0] as number;
    // A Schätzpreis only while no read price backs it: the same price from an offer is no estimate.
    const estimate = fitting.every((o) => o.estimate !== undefined) ? fitting[0]?.estimate : undefined;
    fills.push({
      positionKey: p.key,
      oz: p.oz,
      unitPrice,
      source: [...new Set(fitting.map((o) => o.source))].join(', '),
      ...(estimate ? { estimate } : {}),
    });
    return { ...p, unitPrice };
  });
  return { lv: { titles: [...lv.titles], positions }, fills, warnings };
}

/**
 * LV parts into one LV: titles by key (the first name wins), positions in order; a position key
 * that arrives twice keeps the first and is said. A title of a later part whose key an earlier part
 * uses for another name (two generators both start at „01“) gets the next free key, its positions
 * with it: two parts must not end up under one heading. The prices filled on the way
 * (`priceFills`) come along for the positions that are kept, so a Schätzpreis stays one.
 */
export function mergeLvParts(parts: readonly { titles: readonly Title[]; positions: readonly Position[]; priceFills?: readonly PriceFill[] }[]): {
  lv: GenerationResult;
  warnings: LvWarning[];
  fills: PriceFill[];
} {
  const titles = new Map<string, Title>();
  const positions: Position[] = [];
  const seen = new Set<string>();
  const twice: string[] = [];
  const fills: PriceFill[] = [];
  // The next free key beside `like` (among the Gliederungspunkte of its parent, gbn/23), as wide as its own part.
  const freeKey = (like: string): string => {
    const parent = parentTitleKey(like);
    const prefix = parent === null ? '' : `${parent}.`;
    const width = (like.split('.').at(-1) ?? '').length;
    const numbers = [...titles.keys()].filter((k) => parentTitleKey(k) === parent).map((k) => Number(k.split('.').at(-1))).filter((n) => Number.isFinite(n));
    let n = Math.max(0, ...numbers) + 1;
    while (titles.has(`${prefix}${String(n).padStart(width, '0')}`)) n += 1;
    return `${prefix}${String(n).padStart(width, '0')}`;
  };
  for (const part of parts) {
    const rekey = new Map<string, string>();
    // A key under a Gliederungspunkt that moved moves with it.
    const moved = (key: string): string => {
      let best: [string, string] | null = null;
      for (const [from, to] of rekey) {
        if ((key === from || key.startsWith(`${from}.`)) && (!best || from.length > best[0].length)) best = [from, to];
      }
      return best ? `${best[1]}${key.slice(best[0].length)}` : key;
    };
    for (const t of part.titles) {
      const k = moved(t.key);
      const there = titles.get(k);
      if (!there) {
        titles.set(k, { ...t, key: k });
        if (k !== t.key) rekey.set(t.key, k);
      } else if (there.name !== t.name) {
        const key = freeKey(k);
        rekey.set(t.key, key);
        titles.set(key, { ...t, key });
      } else if (k !== t.key) rekey.set(t.key, k);
    }
    for (const p of part.positions) {
      if (seen.has(p.key)) {
        twice.push(p.oz || p.key);
        continue;
      }
      seen.add(p.key);
      const target = moved(p.title);
      const title = target === p.title ? undefined : target;
      const kept = title ? { ...p, title, oz: ozInTitle(p.oz, p.title, title) } : p;
      positions.push(kept);
      const fill = part.priceFills?.find((f) => f.positionKey === p.key);
      if (fill) fills.push({ ...fill, oz: kept.oz });
    }
  }
  const warnings: LvWarning[] =
    twice.length > 0
      ? [{ kind: 'lv-teile-doppelt', text: `${twice.length} Position(en) kamen aus mehreren LV-Teilen: ${twice.join(', ')} — die erste gilt.`, hint: 'Die Teile überschneiden sich; im Teil, das nicht gelten soll, die Position entfernen.' }]
      : [];
  return { lv: { titles: [...titles.values()].sort((a, b) => compareDotted(a.key, b.key)), positions }, warnings, fills };
}

/**
 * The fills that still hold in `lv`: the position is there, not removed, without a price by hand,
 * and still has the price that was filled. A price changed later is no longer the one filled.
 */
export function fillsStillIn(fills: readonly PriceFill[], lv: { positions: readonly Position[] }): PriceFill[] {
  const byKey = new Map(lv.positions.map((p) => [p.key, p]));
  return fills.filter((f) => {
    const p = byKey.get(f.positionKey);
    return !!p && !p.flags.isRemoved && p.manualPrice === undefined && p.unitPrice === f.unitPrice;
  });
}

/**
 * What a price block hands on: its prices, and when an LV (part) arrived,
 * a copy of it with only the empty prices filled from them, tagged `preise-gefuellt` so it never
 * becomes the project's LV by itself.
 */
export function pricedLvOut(inputs: Bundle, prices: unknown): Bundle {
  const arrived = valuesOf<LvWithFills>(inputs, 'lv');
  if (arrived.length === 0) return { prices: [prices] };
  const merged = mergeLvParts(arrived);
  const r = fillNullPrices(merged.lv, offersFrom([prices]));
  // Filling prices does not make another LV: the LV block it comes from stays named (NE10).
  const from = sharedTeilLv(arrived);
  const lv: PricedLv = {
    kind: 'preise-gefuellt',
    ...r.lv,
    ...(from ? { teilLv: from } : {}),
    priceFills: [...fillsStillIn(merged.fills, r.lv), ...r.fills],
    ...(r.warnings.length > 0 ? { warnings: r.warnings } : {}),
  };
  return { prices: [prices], lv: [lv] };
}

/** An LV (part) a price block filled the empty prices of. */
export interface PricedLv extends LvWithFills {
  kind: 'preise-gefuellt';
}

