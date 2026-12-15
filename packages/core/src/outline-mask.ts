import {
  compareOz,
  joinOz,
  MAX_OUTLINE_DEPTH,
  OZ_HEADING_DIGITS_MAX,
  OZ_MAX_PLACES,
  OZ_POSITION_DIGITS_MAX,
  type OzMask,
  ozHeadingDigits,
  ozHeadingStep,
  ozPlaces,
  outlineDepth,
  outlineTextsAfterRekey,
  parentTitleKey,
  type Position,
  positionNumber,
  type Title,
  titleKeyDepth,
} from '@lv-studio/lv-model';
import type { Lv } from './lvedit.js';

/**
 * The settings „Gliederung“ of the table (GL.3): the digits and the step of each level the LV has,
 * and of the position counter, planned on a copy before anything is written.
 *
 * The mask follows the outline: a change here never creates or removes a level. Digits keep every
 * number and pad it anew; a step renumbers its level (the Gliederungspunkte of each parent, or the
 * positions of each Gliederungspunkt) in that step. What would not fit is refused with the
 * Gliederungspunkt it is about, and so is an OZ longer than GAEB allows.
 */

export type MaskPlan =
  | {
      ok: true;
      /** The LV with the new numbers. */
      lv: Lv;
      /** The mask as it will be stored. */
      mask: OzMask;
      /** One sentence for the log. */
      text: string;
      /** The positions whose OZ changes. */
      keys: string[];
    }
  | { ok: false; grund: string };

const no = (grund: string): MaskPlan => ({ ok: false, grund });

const places = (n: number) => `${n} ${n === 1 ? 'Stelle' : 'Stellen'}`;

/** What is wrong with the digits and steps of a mask on their own, or `null`. */
export function maskRefusal(mask: OzMask): string | null {
  for (const [i, d] of mask.headings.entries()) {
    if (!Number.isInteger(d) || d < 1 || d > OZ_HEADING_DIGITS_MAX) return `Ebene ${i + 1}: eine Ebene hat 1 bis ${OZ_HEADING_DIGITS_MAX} Stellen.`;
    const step = ozHeadingStep(mask, i + 1);
    if (step !== 1 && step !== 10) return `Ebene ${i + 1}: der Schritt ist 1 oder 10.`;
    if (step === 10 && d < 2) return `Ebene ${i + 1} hat 1 Stelle; in Zehnerschritten zu zählen braucht sie 2.`;
  }
  if (!Number.isInteger(mask.position) || mask.position < 1 || mask.position > OZ_POSITION_DIGITS_MAX) {
    return `Die Position hat 1 bis ${OZ_POSITION_DIGITS_MAX} Stellen.`;
  }
  if (mask.step !== 1 && mask.step !== 10) return 'Der Schritt der Positionen ist 1 oder 10.';
  if (mask.step === 10 && mask.position < 2) return 'Die Position hat 1 Stelle; in Zehnerschritten zu zählen braucht sie 2.';
  const total = ozPlaces(mask);
  if (total > OZ_MAX_PLACES) return `Die OZ hätte ${total} Stellen; GAEB erlaubt höchstens ${OZ_MAX_PLACES}.`;
  return null;
}

/** The changes from `mask` to `next` in words, for the log (`Ebene 2: 3 Stellen; Positionen: Schritt 1`). */
function changeWords(mask: OzMask, next: OzMask): string {
  const out: string[] = [];
  next.headings.forEach((d, i) => {
    const parts: string[] = [];
    if (d !== ozHeadingDigits(mask, i + 1)) parts.push(places(d));
    if (ozHeadingStep(next, i + 1) !== ozHeadingStep(mask, i + 1)) parts.push(`Schritt ${ozHeadingStep(next, i + 1)}`);
    if (parts.length > 0) out.push(`Ebene ${i + 1}: ${parts.join(', ')}`);
  });
  const parts: string[] = [];
  if (next.position !== mask.position) parts.push(places(next.position));
  if (next.step !== mask.step) parts.push(`Schritt ${next.step}`);
  if (parts.length > 0) out.push(`Positionen: ${parts.join(', ')}`);
  return out.join('; ');
}

/**
 * Plan the change of the mask from `mask` to `next` on `lv`: the new keys of the Gliederungspunkte and
 * the new OZ, or the German reason why not. `next` must have as many levels as `mask` (the settings
 * never add or take one) and at least as many as the LV uses.
 */
export function planOutlineMask(lv: Lv, mask: OzMask, next: OzMask): MaskPlan {
  if (next.headings.length !== mask.headings.length || next.headings.length > MAX_OUTLINE_DEPTH) {
    return no('Die Einstellung „Gliederung“ legt keine Ebene an und nimmt keine weg; Ebenen entstehen und gehen in der Tabelle.');
  }
  if (outlineDepth(lv) > next.headings.length) {
    return no(`Das LV hat ${outlineDepth(lv)} Ebenen, die Maske nur ${next.headings.length}.`);
  }
  const why = maskRefusal(next);
  if (why) return no(why);
  const words = changeWords(mask, next);
  if (words === '') return no('Die Gliederung ist schon so eingestellt.');

  // The Gliederungspunkte, in LV order (a parent before its children): a level whose step changed is
  // counted anew under each parent, every other number stays; each part padded to its digits.
  const renamed = new Map<string, string>();
  const counters = new Map<string, number>();
  for (const t of lv.titles) {
    const depth = titleKeyDepth(t.key);
    const parent = parentTitleKey(t.key);
    const parentNow = parent === null ? null : (renamed.get(parent) ?? parent);
    const step = ozHeadingStep(next, depth);
    const own = Number(t.key.split('.').at(-1));
    let n = own;
    if (step !== ozHeadingStep(mask, depth)) {
      const at = parentNow ?? '';
      n = (counters.get(at) ?? 0) + step;
      counters.set(at, n);
    }
    const digits = ozHeadingDigits(next, depth);
    if (!Number.isFinite(n) || String(n).length > digits) {
      return no(`Gliederungspunkt ${t.key} „${t.name}“ hat die Nummer ${n}; Ebene ${depth} hätte nur ${places(digits)}.`);
    }
    const part = String(n).padStart(digits, '0');
    renamed.set(t.key, parentNow === null ? part : `${parentNow}.${part}`);
  }
  const titles: Title[] = lv.titles.map((t) => {
    const key = renamed.get(t.key) ?? t.key;
    return key === t.key ? t : { ...t, key, ...(t.manual ? {} : { origin: t.origin ?? t.key }) };
  });

  // The positions: their Gliederungspunkt's new key; renumbered in the new step when the step changed
  // (live ones first, so a deleted one takes no number the printed LV shows), else their number kept.
  const numbers = new Map<string, number>();
  const renumber = next.step !== mask.step;
  const byTitle = new Map<string, Position[]>();
  for (const p of lv.positions) byTitle.set(p.title, [...(byTitle.get(p.title) ?? []), p]);
  for (const [title, held] of byTitle) {
    const ordered = [...held].sort((a, b) => compareOz(a.oz, b.oz));
    const sequence = renumber ? [...ordered.filter((p) => p.flags.isRemoved !== true), ...ordered.filter((p) => p.flags.isRemoved === true)] : ordered;
    let before = 0;
    for (const p of sequence) {
      const n = renumber ? Math.floor(before / next.step) * next.step + next.step : positionNumber(p.oz);
      if (!Number.isFinite(n) || String(n).length > next.position) {
        return no(`Gliederungspunkt ${title}: die Position ${p.oz} ${renumber ? 'bekäme' : 'hat'} die Nummer ${n}; eine Position hätte nur ${places(next.position)}.`);
      }
      numbers.set(p.key, n);
      before = n;
    }
  }
  const keys: string[] = [];
  const positions = lv.positions
    .map((p) => {
      const title = renamed.get(p.title) ?? p.title;
      const oz = joinOz({ title, position: numbers.get(p.key) ?? positionNumber(p.oz) }, next);
      if (oz === p.oz && title === p.title) return p;
      keys.push(p.key);
      return { ...p, oz, title, ...(p.manual ? {} : { ozSet: true }) };
    })
    .sort((a, b) => compareOz(a.oz, b.oz));
  const outlineTexts = outlineTextsAfterRekey(lv.outlineTexts, renamed, titles);
  const headingsChanged = titles.filter((t, i) => t.key !== lv.titles[i]?.key).length;
  return {
    ok: true,
    lv: { titles, positions, ...(outlineTexts ? { outlineTexts } : {}) },
    mask: next,
    text: `Gliederung eingestellt (${words}): ${keys.length} OZ und ${headingsChanged} Gliederungspunkt(e) geändert`,
    keys,
  };
}
