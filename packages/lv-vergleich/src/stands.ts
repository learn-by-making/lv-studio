/**
 * The Stände of an LV (gbn/24, decision 0071): the LV of one LV block as it was at a moment, kept in
 * the project and never changed afterwards. A Stand arises at every „LV ausgeben“ and by hand
 * („Stand sichern“, with a name); the planner looks at one and compares two, nothing more.
 *
 * Pure: taking a Stand returns a new list, never changes the old one; comparing goes through the one
 * comparison of two LVs (`compareLv`, by the position's key and with the unit price), so there is no
 * second diff. Every Stand belongs to an LV block by its report id (`wf-x/id`): a project may hold
 * several LVs, each with its own Stände.
 */
import {
  hasQuantityAndPrice,
  type LvStand,
  type LvStandOrigin,
  longTextOf,
  type OutlineText,
  plainText,
  type Position,
  quantityMissing,
  quantityOf,
  type StandPosition,
  shortTextOf,
  type TextFields,
  type Title,
} from '@lv-studio/lv-model';
import {
  compareLv,
  type Difference,
  type LvComparison,
  type PositionBrief,
  standardThresholds,
} from './comparison.js';

/** An LV as a Stand is taken from it: the LV block's titles, positions and texts now. */
export interface StandSource {
  titles: readonly Title[];
  positions: readonly Position[];
  outlineTexts?: readonly OutlineText[];
  /**
   * The project's fields now (NE12), so a field in a text is held with the value it had at that moment;
   * without them a field is held by its name.
   */
  fields?: TextFields;
}

/** What a Stand holds of an LV, without its name and moment. */
export type StandContent = Pick<LvStand, 'titles' | 'positions' | 'outlineTexts'>;

/**
 * A position as a Stand keeps it: the values that leave the house, read through the planner's layer.
 * A missing quantity, and a kind without one (a text), stays `null`, never 0.
 */
export function standPositionOf(p: Position): StandPosition {
  const quantity = hasQuantityAndPrice(p) && !quantityMissing(p) ? quantityOf(p) : null;
  return {
    key: p.key,
    oz: p.oz,
    title: p.title,
    ...(p.kind !== undefined ? { kind: p.kind } : {}),
    shortText: shortTextOf(p),
    longText: longTextOf(p),
    unit: p.unit,
    quantity,
    unitPrice: p.unitPrice,
    ...(p.addOnTo !== undefined ? { addOnTo: p.addOnTo } : {}),
    ...(p.executionAs !== undefined ? { executionAs: p.executionAs } : {}),
    ...(p.withTotal !== undefined ? { withTotal: p.withTotal } : {}),
    ...(p.alternativeGroup !== undefined ? { alternativeGroup: p.alternativeGroup } : {}),
    ...(p.alternativeRole !== undefined ? { alternativeRole: p.alternativeRole } : {}),
  };
}

/** The content of a Stand of `lv`: the live positions (not the removed ones), the titles, the texts. Copies. */
export function standContentOf(lv: StandSource): StandContent {
  // A text is held as it read at that moment, in plain words (NE12): a reference with the OZ its target had
  // then (NE11.1), a field with its value then; formatting is not part of a Stand.
  const ctx = { positions: lv.positions, ...(lv.fields ? { fields: lv.fields } : {}) };
  const positions = lv.positions
    .filter((p) => !p.flags.isRemoved)
    .map((p) => {
      const held = standPositionOf(p);
      return { ...held, shortText: plainText(held.shortText, ctx), longText: plainText(held.longText, ctx) };
    });
  const texts =
    lv.outlineTexts && lv.outlineTexts.length > 0
      ? lv.outlineTexts.map((t) => ({ ...t, text: plainText(t.text, ctx) }))
      : undefined;
  return {
    titles: lv.titles.map((t) => ({ ...t })),
    ...(texts ? { outlineTexts: texts } : {}),
    positions,
  };
}

/** The Stände of one LV block, oldest first. */
export function standsOfBlock(stands: readonly LvStand[] | undefined, block: string): LvStand[] {
  return (stands ?? []).filter((s) => s.block === block);
}

/** The last Stand of one LV block, or `undefined` when it has none. */
export function lastStandOf(
  stands: readonly LvStand[] | undefined,
  block: string,
): LvStand | undefined {
  return standsOfBlock(stands, block).at(-1);
}

/** Two contents are the same Stand: the same titles, texts and positions in the same order. */
export function sameStandContent(a: StandContent, b: StandContent): boolean {
  return (
    JSON.stringify([a.titles, a.outlineTexts ?? [], a.positions]) ===
    JSON.stringify([b.titles, b.outlineTexts ?? [], b.positions])
  );
}

function nextStandId(stands: readonly LvStand[]): string {
  let n = 0;
  for (const s of stands) {
    const m = /^s(\d+)$/.exec(s.id);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `s${n + 1}`;
}

export interface TakeStandInput {
  /** The report id of the LV block. */
  block: string;
  name: string;
  origin: LvStandOrigin;
  /** ISO timestamp. */
  at: string;
  /** At „LV ausgeben“: the file written. */
  file?: string;
  lv: StandSource;
  /**
   * Take no Stand when the block's last one holds the same LV (at „LV ausgeben“, several formats of
   * one LV are one Stand). By hand a Stand is always taken: the planner asked for it by name.
   */
  skipWhenSame?: boolean;
}

export type TakeStandResult =
  | { ok: true; stands: LvStand[]; stand: LvStand }
  | { ok: true; stands: readonly LvStand[]; stand: null; same: LvStand }
  | { ok: false; reason: string };

/**
 * Take a Stand of an LV block's LV: a new list with the Stand at its end; the Stände before are the
 * same objects, untouched. Refused with its reason: no name, no block, an LV without positions.
 */
export function takeStand(
  stands: readonly LvStand[] | undefined,
  input: TakeStandInput,
): TakeStandResult {
  const list = stands ?? [];
  const name = input.name.trim();
  if (name === '') return { ok: false, reason: 'Ein Stand braucht einen Namen.' };
  if (input.block === '')
    return { ok: false, reason: 'Kein LV-Baustein: ein Stand gehört zu einem LV.' };
  const content = standContentOf(input.lv);
  if (content.positions.length === 0)
    return { ok: false, reason: 'Das LV hat keine Positionen: kein Stand gesichert.' };
  const last = lastStandOf(list, input.block);
  if (input.skipWhenSame && last && sameStandContent(last, content))
    return { ok: true, stands: list, stand: null, same: last };
  const stand: LvStand = {
    id: nextStandId(list),
    block: input.block,
    name,
    at: input.at,
    origin: input.origin,
    ...(input.file ? { file: input.file } : {}),
    ...content,
  };
  return { ok: true, stands: [...list, stand], stand };
}

/**
 * A Stand's position as a position of the data model, for the readers that take one (the comparison,
 * the preview): no breakdown, no manual layer; a missing quantity is `quantityMissing`, never a 0.
 */
export function positionOfStand(p: StandPosition): Position {
  return {
    key: p.key,
    oz: p.oz,
    title: p.title,
    unit: p.unit,
    source: { shortText: p.shortText, longText: p.longText, quantity: p.quantity ?? 0 },
    unitPrice: p.unitPrice,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    ...(p.kind !== undefined ? { kind: p.kind } : {}),
    ...(p.quantity === null ? { quantityMissing: true } : {}),
    ...(p.addOnTo !== undefined ? { addOnTo: p.addOnTo } : {}),
    ...(p.executionAs !== undefined ? { executionAs: p.executionAs } : {}),
    ...(p.withTotal !== undefined ? { withTotal: p.withTotal } : {}),
    ...(p.alternativeGroup !== undefined ? { alternativeGroup: p.alternativeGroup } : {}),
    ...(p.alternativeRole !== undefined ? { alternativeRole: p.alternativeRole } : {}),
  };
}

/** A content as the comparison reads it: its quantities `null` where the Stand had none. */
function compared(name: string, c: StandContent) {
  return {
    name,
    titles: c.titles,
    positions: c.positions.map(positionOfStand),
    missingQuantity: c.positions.filter((p) => p.quantity === null).map((p) => p.key),
  };
}

/** The German moment of a Stand, „10.12.2026, 14:03“. */
export function standMoment(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Compare two Stände (left the older one, as the planner chose): by the position's key, with the EP. */
export function compareStands(left: LvStand, right: LvStand): LvComparison {
  return compareLv(compared(left.name, left), compared(right.name, right), standardThresholds(), {
    byKey: true,
    prices: true,
  });
}

/** Compare a Stand (left) with the LV of today (right), by the position's key, with the EP. */
export function compareWithStand(stand: LvStand, lv: StandSource, name = 'heute'): LvComparison {
  return compareLv(
    compared(stand.name, stand),
    compared(name, standContentOf(lv)),
    standardThresholds(),
    { byKey: true, prices: true },
  );
}

/** How a position of today stands against the last Stand. */
export interface StandChange {
  /** `neu`: not in the Stand („nicht im Stand“); `geaendert`: in it, with other values. */
  status: 'neu' | 'geaendert';
  /** For `geaendert`: which values differ. */
  differences: Difference[];
  /** The position as it was in the Stand; `null` for `neu`. */
  before: PositionBrief | null;
}

/** What changed in an LV against its last Stand. */
export interface ChangesSinceStand {
  stand: Pick<LvStand, 'id' | 'name' | 'at' | 'origin'>;
  /** By position key, only the positions that changed or are new. */
  byKey: Map<string, StandChange>;
  /** Positions of the Stand that the LV no longer has. */
  gone: PositionBrief[];
  counts: { neu: number; geaendert: number; weg: number; gleich: number };
}

/**
 * What changed in the LV of an LV block against its last Stand, per position by its key: new, changed
 * with which values, gone. `null` while the block has no Stand. Read from `compareWithStand`.
 */
export function changesSinceStand(
  stands: readonly LvStand[] | undefined,
  block: string,
  lv: StandSource,
): ChangesSinceStand | null {
  const stand = lastStandOf(stands, block);
  if (!stand) return null;
  const c = compareWithStand(stand, lv);
  const byKey = new Map<string, StandChange>();
  const gone: PositionBrief[] = [];
  for (const pair of c.pairs) {
    if (pair.status === 'nurRechts' && pair.right)
      byKey.set(pair.right.key, { status: 'neu', differences: [], before: null });
    else if (pair.status === 'geaendert' && pair.right)
      byKey.set(pair.right.key, {
        status: 'geaendert',
        differences: pair.differences,
        before: pair.left,
      });
    else if (pair.status === 'nurLinks' && pair.left) gone.push(pair.left);
  }
  return {
    stand: { id: stand.id, name: stand.name, at: stand.at, origin: stand.origin },
    byKey,
    gone,
    counts: {
      neu: c.counts.nurRechts,
      geaendert: c.counts.geaendert,
      weg: c.counts.nurLinks,
      gleich: c.counts.gleich,
    },
  };
}

/** The values of a difference in the planner's words, in a fixed order. */
export const DIFFERENCE_WORDS: Record<Difference, string> = {
  oz: 'OZ',
  kurztext: 'Kurztext',
  langtext: 'Langtext',
  menge: 'Menge',
  einheit: 'Einheit',
  ep: 'EP',
};

/** „Menge, EP“: the values a change names. */
export function differenceWords(differences: readonly Difference[]): string {
  return (Object.keys(DIFFERENCE_WORDS) as Difference[])
    .filter((d) => differences.includes(d))
    .map((d) => DIFFERENCE_WORDS[d])
    .join(', ');
}
