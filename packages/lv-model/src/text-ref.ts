/**
 * The reference in a position's text (NE11.1, Bezugsposition): „Ausführung wie Pos. 1.01.0010, jedoch …“.
 *
 * The text stores a link to the other position **by its key, never its OZ**: a token
 * `{{Pos:<key>}}` inside the long text (the key URI-encoded, so no character of a key ends the
 * token). The OZ is a placeholder that is never stored: whoever shows or writes the text resolves the
 * token to the target's OZ at that moment (`resolveTextRefs`, `withResolvedTextRefs`). A move, a
 * renumbering, a change of the OZ mask or a Teil-LV joined under a new Gliederungspunkt keeps the key, so
 * the reference keeps pointing to the same position with its then current OZ.
 *
 * A target that is gone (deleted by the planner, or no longer in the LV) is never dropped in silence: the
 * resolved text says so in words (`TEXT_REF_MISSING`), and `missingTextRefs` lists it for the check.
 *
 * The token lives in the long text, so it travels with everything that carries the text: the source
 * value, a manual value (`overrides.longText`), a conflict, undo, `carryManual()`. Nothing outside this
 * file reads the token's shape.
 */
import { value } from './position.js';
import type { Position } from './schema.js';

const TOKEN = /\{\{Pos:([^}]*)\}\}/g;

/** What a reference to a position that is gone reads as, in the text that is shown or written. */
export const TEXT_REF_MISSING = 'Bezugsposition nicht mehr im LV';

/** The stored form of a reference to the position with `key`. */
export function textRefToken(key: string): string {
  return `{{Pos:${encodeURIComponent(key)}}}`;
}

function keyOf(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

/** The keys a text refers to, in order (once per reference). */
export function textRefKeys(text: string): string[] {
  return [...text.matchAll(TOKEN)].map((m) => keyOf(m[1] ?? ''));
}

/** Whether a text holds at least one reference. */
export function hasTextRefs(text: string): boolean {
  return text.includes('{{Pos:') && textRefKeys(text).length > 0;
}

/** The position a reference points to, if it is in the LV and not deleted; `null` when it is gone. */
export function textRefTarget(key: string, positions: readonly Position[]): Position | null {
  const target = positions.find((p) => p.key === key);
  if (!target || target.flags.isRemoved || target.deleted) return null;
  return target;
}

/** A text in parts: plain text, or a reference with its target's OZ now (`null`: the target is gone). */
export type TextRefPart = { text: string } | { ref: string; oz: string | null };

/** The parts of a text, for a view that shows a reference as what it is (the next part's text editor). */
export function textRefParts(text: string, positions: readonly Position[]): TextRefPart[] {
  const out: TextRefPart[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    const start = m.index ?? 0;
    if (start > at) out.push({ text: text.slice(at, start) });
    const key = keyOf(m[1] ?? '');
    out.push({ ref: key, oz: textRefTarget(key, positions)?.oz ?? null });
    at = start + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** The text as it is shown and written: every reference as its target's OZ now, a gone one in words. */
export function resolveTextRefs(text: string, positions: readonly Position[]): string {
  if (!text.includes('{{Pos:')) return text;
  return text.replace(TOKEN, (_, encoded: string) => textRefTarget(keyOf(encoded), positions)?.oz ?? `[${TEXT_REF_MISSING}]`);
}

/**
 * The positions with every reference in their long text resolved (source, manual value, conflict), for a
 * writer that reads `longTextOf()`: the PDF, GAEB, the tables, a Stand. Positions without a reference are
 * passed on as they are. The OZ is read from `positions` itself, so pass the whole LV.
 */
export function withResolvedTextRefs(positions: readonly Position[]): Position[] {
  const resolve = (v: string | number) => (typeof v === 'string' ? resolveTextRefs(v, positions) : v);
  return positions.map((p) => {
    const override = p.overrides.longText;
    const conflict = p.conflicts.longText;
    if (!hasTextRefs(p.source.longText) && !(override && hasTextRefs(String(override.value))) && !conflict) return p;
    return {
      ...p,
      source: { ...p.source, longText: resolveTextRefs(p.source.longText, positions) },
      overrides: override
        ? { ...p.overrides, longText: { ...override, value: resolve(override.value), original: resolve(override.original) } }
        : p.overrides,
      conflicts: conflict
        ? { ...p.conflicts, longText: { source: resolve(conflict.source), manual: resolve(conflict.manual) } }
        : p.conflicts,
    };
  });
}

/** A live position whose long text refers to a position that is gone. */
export interface MissingTextRef {
  position: Position;
  /** The key the text points to. */
  key: string;
  /** The OZ the target had when it was deleted, if it is still in the LV as deleted. */
  ozBefore: string | null;
}

/** Every reference in a live position's long text whose target is gone, in LV order: what a check lists. */
export function missingTextRefs(positions: readonly Position[]): MissingTextRef[] {
  const out: MissingTextRef[] = [];
  for (const p of positions) {
    if (p.flags.isRemoved || p.deleted) continue;
    for (const key of textRefKeys(String(value(p, 'longText')))) {
      if (textRefTarget(key, positions)) continue;
      const before = positions.find((q) => q.key === key);
      out.push({ position: p, key, ozBefore: before?.oz ?? null });
    }
  }
  return out;
}

/* ---------- editing a text that holds references ---------- */

const MARK_OPEN = '⟦';
const MARK_CLOSE = '⟧';

function markOf(key: string, positions: readonly Position[]): string {
  return `${MARK_OPEN}${textRefTarget(key, positions)?.oz ?? TEXT_REF_MISSING}${MARK_CLOSE}`;
}

/**
 * The text as a plain editor shows it: every reference as a mark with its OZ now (`⟦1.01.0010⟧`). What the
 * editor gives back goes through `textFromEditing`, which turns the marks back into the stored links.
 */
export function textForEditing(text: string, positions: readonly Position[]): string {
  if (!text.includes('{{Pos:')) return text;
  return text.replace(TOKEN, (_, encoded: string) => markOf(keyOf(encoded), positions));
}

/**
 * The stored text of what a plain editor gave back. Each mark that still reads as one of the references of
 * the text before (in order, each used once) becomes that link again; a mark the planner typed or changed is
 * plain text. Deleting a mark deletes the reference.
 */
export function textFromEditing(edited: string, before: string, positions: readonly Position[]): string {
  const refs = textRefKeys(before).map((key) => ({ key, mark: markOf(key, positions), used: false }));
  if (refs.length === 0) return edited;
  const marks = new RegExp(`${MARK_OPEN}[^${MARK_CLOSE}]*${MARK_CLOSE}`, 'g');
  return edited.replace(marks, (mark) => {
    const ref = refs.find((r) => !r.used && r.mark === mark);
    if (!ref) return mark;
    ref.used = true;
    return textRefToken(ref.key);
  });
}
