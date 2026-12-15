/**
 * NF5i (14 Dec 2026): in a narrow middle the title in its head shortens. The title is the name of the
 * open Workflow and what the middle shows („LV zusammenstellen“ „LV-Ansicht“); when the head would otherwise
 * not fit, the second part gives way whole (`data-window-short` on `[data-window-title]`, frame.css), on every
 * page alike. The whole title stays its tooltip. A title of one part never shortens.
 *
 * It shortens when the slot beside it (the view's tools) stands out, after the view's own tools have given way
 * (the LV head's signs decide one frame earlier, `head-signs.ts`); it is whole again only when the head has
 * grown by the second part and a margin since it shortened, so that it never flickers at the threshold.
 */
import { useEffect } from 'react';

/** What the middle's head measures, in px. */
export interface TitleRoom {
  /** How far the slot's content stands out of it (0 when it fits). */
  overflow: number;
  /** The head's width now. */
  width: number;
  /** The head's width when the title shortened. */
  shortAt: number;
  /** The width the second part takes when it stands. */
  part: number;
}

/** The room that must be left beyond the second part before it stands again. */
export const TITLE_MARGIN = 16;

/** Whether the title stands short, given whether it does now and what the head measures. */
export function titleShort(short: boolean, room: TitleRoom, margin: number = TITLE_MARGIN): boolean {
  if (!short) return room.overflow > 0.5;
  return room.width < room.shortAt + room.part + margin;
}

/**
 * Watch the head around `slot` and shorten its title when it does not fit. `whole` is the title in words (its
 * tooltip); a new title starts whole.
 */
export function useShortTitle(slot: HTMLElement | null, whole: string): void {
  useEffect(() => {
    const head = slot?.parentElement;
    const title = head?.querySelector<HTMLElement>(':scope > [data-window-title]');
    if (!slot || !head || !title) return;
    title.title = whole;
    title.removeAttribute('data-window-short');
    const twoParts = () => title.querySelector('[data-window-name]') !== null && title.querySelector('[data-window-subject]') !== null;
    if (typeof ResizeObserver === 'undefined') return;
    let short = false;
    let shortAt = 0;
    let part = 0;
    let frame = 0;
    const decide = () => {
      frame = 0;
      if (!twoParts()) return;
      const width = head.getBoundingClientRect().width;
      const subject = title.querySelector<HTMLElement>('[data-window-subject]');
      const overflow = Math.max(0, slot.scrollWidth - slot.clientWidth);
      const next = titleShort(short, { overflow, width, shortAt, part });
      if (next === short) return;
      if (next && subject) {
        shortAt = width;
        part = subject.getBoundingClientRect().width + Number.parseFloat(getComputedStyle(subject).marginLeft || '0');
      }
      short = next;
      title.toggleAttribute('data-window-short', next);
    };
    // two frames: a view's own tools in the slot give way first (they decide in the next frame)
    const soon = () => {
      if (frame === 0) frame = requestAnimationFrame(() => (frame = requestAnimationFrame(decide)));
    };
    const sizes = new ResizeObserver(soon);
    sizes.observe(head);
    sizes.observe(slot);
    const content = new MutationObserver(soon);
    content.observe(slot, { childList: true, subtree: true, characterData: true, attributes: true });
    soon();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      sizes.disconnect();
      content.disconnect();
      title.removeAttribute('data-window-short');
    };
  }, [slot, whole]);
}
