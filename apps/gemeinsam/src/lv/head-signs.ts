/**
 * NF5i (14 Dec 2026): in a narrow middle the four word toggles of the LV head („Langtext“,
 * „Langtexte auf“, „Eingabemodus“, „Prüfmarken“) stand as signs, all four together, never a mix of words and
 * signs and never a word cut to „La…“. The bar carries `data-lv-grid-signs` while they do; the layout's
 * stylesheet draws a toggle by its sign or by its word.
 *
 * Decided by what the head measures, with a margin so that it never flickers at the threshold:
 *
 * - As words they give way to nothing: the search keeps a usable width (`--lvg-search-usable`), „seit
 *   Stand: …“ its least. When the head's content then stands out of its slot, the toggles become signs.
 * - As signs they become words again only when the head has room for the words and the margin
 *   (`SIGNS_MARGIN`) beside the usable search: what the search and „seit Stand“ have above their least, and
 *   the space left over, is at least what the words take more than the signs.
 *
 * `headSigns` is the pure decision; `measureHead` reads the head's room from the screen; `useHeadSigns`
 * watches the head and its slot and answers whether the signs stand.
 */
import { type RefObject, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

/** What the head measures, in px. */
export interface HeadRoom {
  /** How far the head's content stands out of its slot (0 when it fits). */
  overflow: number;
  /**
   * What the head could still give before the search goes below its usable width and „seit Stand“ below its
   * least, and the space left over (less when the content stands out: then it is negative).
   */
  slack: number;
  /** How much wider the toggles are as words than as signs. */
  wordsExtra: number;
}

/**
 * The room that must be left beyond the words before the signs become words again. It also covers the
 * toggles' wider spacing as words (Langtext and Langtexte auf 4 px apart and 4 px before the next, as signs
 * 2 and 0: 6 px at most), which a measure taken while the signs stand does not see.
 */
export const SIGNS_MARGIN = 16;

/** Whether the toggles stand as signs, given whether they do now and what the head measures. */
export function headSigns(signs: boolean, room: HeadRoom, margin: number = SIGNS_MARGIN): boolean {
  if (!signs) return room.overflow > 0.5;
  return room.slack < room.wordsExtra + margin;
}

/** The four toggles that switch together; „n entfallene entfernen“ is a question, not a toggle, and keeps its word. */
export const HEAD_TOGGLES =
  '[data-lv-grid-long-column], [data-lv-grid-all-long], [data-lv-grid-typing-button], [data-lv-grid-marks-button]';

const px = (value: string): number => Number.parseFloat(value) || 0;
const widthOf = (el: Element): number => el.getBoundingClientRect().width;

/**
 * The head's room on the screen. `bar` is the grid's bar in the head, `slot` the box it stands in (it scrolls
 * what does not fit). A toggle holds its sign and its word (`span`); as a sign its word is laid out but not
 * shown, so its width is still read.
 */
export function measureHead(bar: HTMLElement, slot: HTMLElement): HeadRoom {
  const overflow = Math.max(0, slot.scrollWidth - slot.clientWidth);
  const usable = px(getComputedStyle(bar).getPropertyValue('--lvg-search-usable'));
  let slack = 0;
  const input = bar.querySelector<HTMLElement>('[data-lv-grid-search] input');
  if (input) slack += widthOf(input) - usable;
  const against = bar.querySelector<HTMLElement>('[data-lv-stands-against]');
  if (against) slack += Math.max(0, widthOf(against) - px(getComputedStyle(against).minWidth));
  const space = bar.querySelector<HTMLElement>(':scope > [data-lv-grid-bar-space]');
  if (space) slack += widthOf(space);
  const last = bar.lastElementChild;
  if (last) slack += bar.getBoundingClientRect().right - last.getBoundingClientRect().right;
  let wordsExtra = 0;
  for (const toggle of bar.querySelectorAll<HTMLElement>(HEAD_TOGGLES)) {
    const word = toggle.querySelector<HTMLElement>(':scope > span');
    if (!word) continue;
    const style = getComputedStyle(toggle);
    wordsExtra += widthOf(word) + px(style.borderLeftWidth) + px(style.borderRightWidth) - widthOf(toggle);
  }
  return { overflow, slack, wordsExtra };
}

/**
 * Whether the toggles of the bar in `slot` stand as signs. Only in a slot (the head of the frame's middle);
 * without one, or where nothing can be measured (a test), they stay words. A change is drawn at once
 * (`flushSync`), so that what watches the same head after it (the middle's title) sees the head as it is now.
 */
export function useHeadSigns(bar: RefObject<HTMLElement | null>, slot: HTMLElement | null | undefined): boolean {
  const [signs, setSigns] = useState(false);
  const now = useRef(false);
  useEffect(() => {
    const el = bar.current;
    if (!el || !slot || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const decide = () => {
      frame = 0;
      const next = headSigns(now.current, measureHead(el, slot));
      if (next === now.current) return;
      now.current = next;
      flushSync(() => setSigns(next));
    };
    const soon = () => {
      if (frame === 0) frame = requestAnimationFrame(decide);
    };
    const sizes = new ResizeObserver(soon);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(slot);
      for (const child of el.children) sizes.observe(child);
    };
    watch();
    // a Stand saved, „n entfallene entfernen“, „Langtexte auf“ that reads „zu“: the content changed, not a size
    const content = new MutationObserver(() => {
      watch();
      soon();
    });
    content.observe(el, { childList: true, subtree: true, characterData: true });
    soon();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      sizes.disconnect();
      content.disconnect();
    };
  }, [bar, slot]);
  return signs;
}
