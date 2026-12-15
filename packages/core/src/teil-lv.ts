/**
 * Teil-LVs joined in an LV block (NE10, ND2; 9 Dec 2026).
 *
 * Every LV block is a Hauptbaustein with its own manual layer. When an LV block takes the LVs of
 * several other LV blocks (Teil-LVs), it orders them into its Gliederung: **each Teil-LV under a
 * Gliederungspunkt of its own on the top level**, named after it, with its own outline below. An LV
 * has at most four levels (decision 0070), so a Teil-LV may have three: one with four is reported
 * with a German sentence and not joined, never cut.
 *
 * What the planner changed by hand in a Teil-LV reaches the joined LV as its **source value**
 * (`teilLvAsSource`): the joined LV's own manual layer (`carryManual`) then keeps its values, and where
 * it holds its own manual value of the same field, a moved source value is a `Conflict` the planner
 * decides per position — as for any source. Positions keep their keys, so Stände, checks and
 * references keep following them; only their OZ gains the new top-level part.
 *
 * Pure: no store, no DOM.
 */
import {
  MAX_OUTLINE_DEPTH,
  outlineDepth,
  type Position,
  parentTitleKey,
  type Title,
  titleKeyDepth,
  value,
} from '@lv-studio/lv-model';

/** Which LV block an LV on a wire comes from: its report id and its name (NE10). */
export interface TeilLvStamp {
  block: string;
  name: string;
}

/** An LV that arrived from another LV block. */
export interface TeilLvIn {
  from: TeilLvStamp;
  titles: readonly Title[];
  positions: readonly Position[];
  /** Texts beside its Gliederungspunkte: they do not go into the joined LV (said, `textsLeftOut`). */
  outlineTexts?: readonly unknown[];
}

/** A Teil-LV as it stands in the joined LV: its top-level Gliederungspunkt and its positions by key. */
export interface JoinedTeilLv {
  block: string;
  name: string;
  /** The key of its Gliederungspunkt on the top level. */
  key: string;
  /** The keys of its positions. */
  positions: string[];
}

/** A Teil-LV that was not joined, with the German reason. */
export interface RefusedTeilLv {
  block: string;
  name: string;
  reason: string;
}

/**
 * A position of a Teil-LV as the joined LV takes it: what the planner set there by hand (Kurztext,
 * Langtext, Menge, Positionsart, EP) is its source value now, and the Teil-LV's own manual layer
 * (overrides, conflicts, marks, the deletion, the OZ set by hand) stays in the Teil-LV. A position
 * written by hand in the Teil-LV is a source position of the joined LV.
 */
export function teilLvAsSource(position: Position): Position {
  const {
    manualPrice: _price,
    priceConflict: _priceConflict,
    deleted: _deleted,
    ozSet: _ozSet,
    marks: _marks,
    kindConflict: _kindConflict,
    manual: _manual,
    quantityMissing: _missing,
    kindSource: _kindSource,
    ...rest
  } = position;
  const missing = position.quantityMissing === true && position.overrides.quantity === undefined;
  return {
    ...rest,
    source: {
      shortText: value(position, 'shortText'),
      longText: value(position, 'longText'),
      quantity: value(position, 'quantity'),
    },
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    ...(missing ? { quantityMissing: true } : {}),
    kindSource: {
      kind: position.kind ?? 'normal',
      ...(position.alternativeGroup !== undefined
        ? { alternativeGroup: position.alternativeGroup }
        : {}),
      ...(position.alternativeRole !== undefined
        ? { alternativeRole: position.alternativeRole }
        : {}),
      ...(position.withTotal !== undefined ? { withTotal: position.withTotal } : {}),
    },
  };
}

/** How deep a Teil-LV goes: its deepest Gliederungspunkt, or the deepest one a position names. */
export function teilLvDepth(lv: Pick<TeilLvIn, 'titles' | 'positions'>): number {
  return Math.max(outlineDepth(lv), ...lv.positions.map((p) => titleKeyDepth(p.title)));
}

/** Why a Teil-LV cannot be joined under a Gliederungspunkt of its own (four levels), or null. */
export function teilLvRefusal(lv: TeilLvIn, into: string): string | null {
  const depth = teilLvDepth(lv);
  if (depth < MAX_OUTLINE_DEPTH) return null;
  return `„${lv.from.name}“ ist nicht in „${into}“ übernommen: es hat ${depth} Gliederungsebenen, und im LV „${into}“ steht jedes Teil-LV unter einem eigenen Gliederungspunkt — ein LV hat höchstens ${MAX_OUTLINE_DEPTH} Ebenen. Im Teil-LV höchstens ${MAX_OUTLINE_DEPTH - 1} Ebenen anlegen; nichts wurde abgeschnitten.`;
}

/**
 * A Teil-LV under the Gliederungspunkt `key` on the top level, named `name`: every Gliederungspunkt's
 * key and every position's OZ gain `key` in front, the positions keep their keys and are taken as
 * source values (`teilLvAsSource`). Positions the planner removed in the Teil-LV stay there.
 */
export function nestTeilLv(lv: TeilLvIn, key: string): { titles: Title[]; positions: Position[] } {
  const titles: Title[] = [
    { key, name: lv.from.name },
    ...lv.titles.map((t) => ({ key: `${key}.${t.key}`, name: t.name })),
  ];
  const positions = lv.positions
    .filter((p) => p.flags.isRemoved !== true)
    .map((p) => ({ ...teilLvAsSource(p), title: `${key}.${p.title}`, oz: `${key}.${p.oz}` }));
  return { titles, positions };
}

/**
 * The Teil-LVs of an LV block, each under a Gliederungspunkt of its own on the top level, after the
 * top-level Gliederungspunkte the block already has (`taken`), in the order they arrived. One with four
 * levels is refused with its reason (`teilLvRefusal`); one with texts beside its Gliederungspunkte is
 * joined without them, and that is said (`textsLeftOut`). `into` is the joining LV block's name.
 */
export function joinTeilLvs(
  taken: readonly Pick<Title, 'key'>[],
  parts: readonly TeilLvIn[],
  into: string,
): {
  nested: { titles: Title[]; positions: Position[] }[];
  joined: JoinedTeilLv[];
  refused: RefusedTeilLv[];
  textsLeftOut: string[];
} {
  const tops = taken.map((t) => t.key).filter((k) => parentTitleKey(k) === null);
  const width = Math.max(1, ...tops.map((k) => k.length));
  const used = new Set(tops.map((k) => Number(k)).filter(Number.isFinite));
  let next = Math.max(0, ...used) + 1;
  const nested: { titles: Title[]; positions: Position[] }[] = [];
  const joined: JoinedTeilLv[] = [];
  const refused: RefusedTeilLv[] = [];
  const textsLeftOut: string[] = [];
  for (const part of parts) {
    const reason = teilLvRefusal(part, into);
    if (reason) {
      refused.push({ block: part.from.block, name: part.from.name, reason });
      continue;
    }
    while (used.has(next)) next += 1;
    used.add(next);
    const key = String(next).padStart(width, '0');
    const lv = nestTeilLv(part, key);
    nested.push(lv);
    joined.push({
      block: part.from.block,
      name: part.from.name,
      key,
      positions: lv.positions.map((p) => p.key),
    });
    if ((part.outlineTexts?.length ?? 0) > 0) textsLeftOut.push(part.from.name);
  }
  return { nested, joined, refused, textsLeftOut };
}

/** The Teil-LV a position of a joined LV came from, by its key; null for one of the LV's own. */
export function teilLvOfPosition(
  joined: readonly JoinedTeilLv[] | undefined,
  key: string,
): JoinedTeilLv | null {
  return joined?.find((j) => j.positions.includes(key)) ?? null;
}
