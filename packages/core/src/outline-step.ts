import { childHeadings, outlineEntries, parentTitleKey, type Title } from '@lv-studio/lv-model';
import type { Lv } from './lvedit.js';
import type { OutlineDrag, OutlineDrop } from './outline-insert.js';
import { siblingEntries } from './outline-text.js';

/**
 * The keyboard's way through the outline (GL.4): one step of a Gliederungspunkt or of positions, said
 * as the drop a drag would make, so the keys and the mouse go through the same plan (`planOutlineMove`)
 * and the same store action (`moveInOutline`).
 *
 * - `up` / `down`: a Gliederungspunkt before the one above it or after the one below it, among its
 *   siblings. Positions one place up or down in their Gliederungspunkt; at its edge into the
 *   Gliederungspunkt before or after it that can hold positions (the end of the one before, the start
 *   of the one after).
 * - `out`: a Gliederungspunkt one level higher, right after the one it stood in.
 * - `in`: a Gliederungspunkt one level deeper, as the last one in the Gliederungspunkt above it.
 *
 * Positions have no level of their own (they stand in a Gliederungspunkt), so `out` and `in` are refused
 * for them with the reason. Nothing here plans or writes: where a step has no place it says why.
 */
export type OutlineStep = 'up' | 'down' | 'out' | 'in';

export const OUTLINE_STEPS: readonly OutlineStep[] = ['up', 'down', 'out', 'in'];

export type OutlineStepDrop = { ok: true; drop: OutlineDrop } | { ok: false; grund: string };

const no = (grund: string): OutlineStepDrop => ({ ok: false, grund });

const named = (t: Title) => `Gliederungspunkt ${t.key} ${t.name}`.trim();

/** The drop one step of `drag` makes, or why there is none. */
export function outlineStepDrop(lv: Lv, drag: OutlineDrag, step: OutlineStep): OutlineStepDrop {
  if (drag.kind === 'text') return textStep(lv, drag.id, step);
  return drag.kind === 'gliederungspunkt' ? headingStep(lv, drag.title, step) : positionStep(lv, drag.keys, step);
}

/**
 * A text beside Gliederungspunkte (GL.5): `up` / `down` past the entry before or after it among its
 * siblings (a text or a Gliederungspunkt with all below it); `out` right after the Gliederungspunkt it
 * stands in; `in` into the Gliederungspunkt before it, at its end (where that one holds positions, the
 * text becomes a text position there: the plan says so).
 */
function textStep(lv: Lv, id: string, step: OutlineStep): OutlineStepDrop {
  const text = (lv.outlineTexts ?? []).find((t) => t.id === id);
  if (!text) return no('Diesen Text gibt es in diesem LV nicht.');
  const parent = text.parent ?? null;
  const entries = siblingEntries(lv, parent);
  const at = entries.findIndex((e) => e.kind === 'text' && e.text.id === id);
  const before = entries[at - 1];
  const after = entries[at + 1];
  const dropAt = (kind: 'before' | 'after', e: (typeof entries)[number]): OutlineStepDrop => ({
    ok: true,
    drop: e.kind === 'text' ? { kind, text: e.text.id } : { kind, title: e.title.key },
  });
  switch (step) {
    case 'up':
      return before ? dropAt('before', before) : no('Der Text steht schon als erster auf seiner Ebene.');
    case 'down':
      return after ? dropAt('after', after) : no('Der Text steht schon als letzter auf seiner Ebene.');
    case 'out':
      return parent === null ? no('Der Text steht schon auf Ebene 1.') : { ok: true, drop: { kind: 'after', title: parent } };
    case 'in': {
      const heading = entries.slice(0, Math.max(0, at)).filter((e) => e.kind === 'gliederungspunkt').at(-1);
      return heading?.kind === 'gliederungspunkt'
        ? { ok: true, drop: { kind: 'into', title: heading.title.key } }
        : no('Vor dem Text steht kein Gliederungspunkt, in den er eine Ebene tiefer rücken könnte.');
    }
  }
}

function headingStep(lv: Lv, key: string, step: OutlineStep): OutlineStepDrop {
  const title = lv.titles.find((t) => t.key === key);
  if (!title) return no(`Gliederungspunkt ${key} gibt es in diesem LV nicht.`);
  const parent = parentTitleKey(key);
  const siblings = childHeadings(lv, parent);
  const at = siblings.findIndex((t) => t.key === key);
  const before = siblings[at - 1];
  const after = siblings[at + 1];
  switch (step) {
    case 'up':
      return before ? { ok: true, drop: { kind: 'before', title: before.key } } : no(`${named(title)} steht schon als erster auf seiner Ebene.`);
    case 'down':
      return after ? { ok: true, drop: { kind: 'after', title: after.key } } : no(`${named(title)} steht schon als letzter auf seiner Ebene.`);
    case 'out':
      return parent === null ? no(`${named(title)} steht schon auf Ebene 1.`) : { ok: true, drop: { kind: 'after', title: parent } };
    case 'in':
      return before
        ? { ok: true, drop: { kind: 'into', title: before.key } }
        : no(`Vor ${named(title)} steht kein Gliederungspunkt, in den er eine Ebene tiefer rücken könnte.`);
  }
}

/** The Gliederungspunkte that can take positions (they hold no Gliederungspunkte), in reading order. */
function positionHolders(lv: Lv): string[] {
  return outlineEntries(lv)
    .flatMap((e) => (e.kind === 'gliederungspunkt' ? [e.title.key] : []))
    .filter((key) => !lv.titles.some((t) => parentTitleKey(t.key) === key));
}

function positionStep(lv: Lv, keys: readonly string[], step: OutlineStep): OutlineStepDrop {
  if (step === 'out' || step === 'in') {
    return no('Positionen haben keine eigene Ebene: sie stehen in ihrem Gliederungspunkt. Nach oben oder unten wechseln sie in den Gliederungspunkt davor oder danach.');
  }
  const live = lv.positions.filter((p) => !p.flags.isRemoved);
  const chosen = live.filter((p) => keys.includes(p.key));
  const first = chosen[0];
  const last = chosen.at(-1);
  if (!first || !last) return no('Keine Position zum Verschieben markiert.');
  const holders = positionHolders(lv);
  if (step === 'up') {
    const inTitle = live.filter((p) => p.title === first.title);
    const neighbour = inTitle.slice(0, inTitle.indexOf(first)).filter((p) => !keys.includes(p.key)).at(-1);
    if (neighbour) return { ok: true, drop: { kind: 'before', position: neighbour.key } };
    const prev = holders[holders.indexOf(first.title) - 1];
    return prev === undefined || holders.indexOf(first.title) < 0
      ? no('Die Position steht schon ganz oben im LV.')
      : { ok: true, drop: { kind: 'into', title: prev } };
  }
  const inTitle = live.filter((p) => p.title === last.title);
  const neighbour = inTitle.slice(inTitle.indexOf(last) + 1).find((p) => !keys.includes(p.key));
  if (neighbour) return { ok: true, drop: { kind: 'after', position: neighbour.key } };
  const at = holders.indexOf(last.title);
  const next = at < 0 ? undefined : holders[at + 1];
  return next === undefined ? no('Die Position steht schon ganz unten im LV.') : { ok: true, drop: { kind: 'into', title: next, index: 0 } };
}
