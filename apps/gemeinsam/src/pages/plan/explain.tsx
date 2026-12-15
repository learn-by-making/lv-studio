/**
 * An explanation as a tip (PF, 13 Dec 2026: no long texts on the surface): a small sign „i“ in a circle beside what
 * it explains, its sentence in a tooltip. A state stays a word in place („fehlt“, „in Vorbereitung“); only the
 * sentence that says how or why moves here. A notice or a warning goes to the layout's message instead (`useWarn`).
 *
 * The tooltip (the maintainer, 14 Dec 2026: the browser's `title` came late and only after moving the mouse to and
 * fro, on a sign of 12 px) is the part's own: it shows at once when the pointer comes onto the sign or the keyboard's
 * focus does, stays while the pointer is on the sign or on the box (a short grace between the two), and closes on
 * Escape, on leaving, on blur and on a press elsewhere. A tap on the sign (touch) opens it; Enter or Space on the focused
 * sign opens and closes it. The box stands
 * beside the sign by the geometry of the floating hint (`controls/anchor-place.ts`), kept on screen, drawn into the
 * sign's document body (so no window and no list that rolls clips it). It is tied to no switch: the standalone tool
 * has no „Hinweise“, and an explanation is always reachable. The sentence is the sign's accessible description: the
 * open box by `aria-describedby` (`role="tooltip"`), while it is closed `aria-description` (so the text around the sign
 * reads as before, without the sentence in it); its name is the word `texts.planviewer.explainSign`.
 *
 * A shared part: no class, no colour, no word of its own (`data-plan-explain` on the sign, the box
 * `data-plan-explain-box` with `data-plan-explain-side` once placed; the sentence from the caller).
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type AnchorSide, anchorPlace } from '../../controls/anchor-place.js';
import type { Data } from '../../controls/design.js';
import { useDesign } from '../../controls/design-core.js';

/** The sign: a circle with an „i“, in the colour of the text around it. */
function InfoSign() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <circle cx="8" cy="8" r="6.2" />
      <path d="M8 7.2v4.2" />
      <circle cx="8" cy="4.9" r="0.35" fill="currentColor" />
    </svg>
  );
}

/** How long the box waits after the pointer left the sign or the box, so the way between the two keeps it open. */
export const EXPLAIN_GRACE_MS = 150;

/** The sentence `text` as a tip beside what it explains. */
export function Explain({ text, data }: { text: string; data?: Data }) {
  const { texts } = useDesign();
  const id = useId();
  const sign = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ side: AnchorSide; x: number; y: number } | null>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stay = () => {
    if (leave.current !== null) clearTimeout(leave.current);
    leave.current = null;
  };
  const show = () => {
    stay();
    setOpen(true);
  };
  const hide = () => {
    stay();
    setOpen(false);
  };
  const hideSoon = () => {
    stay();
    leave.current = setTimeout(hide, EXPLAIN_GRACE_MS);
  };
  useEffect(
    () => () => {
      if (leave.current !== null) clearTimeout(leave.current);
    },
    [],
  );

  // Escape closes (and nothing else hears it); a press outside the sign and the box closes
  useEffect(() => {
    if (!open) return;
    const doc = sign.current?.ownerDocument ?? document;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      hide();
    };
    const press = (e: Event) => {
      const at = e.target as Node | null;
      if (sign.current?.contains(at) || box.current?.contains(at)) return;
      hide();
    };
    doc.addEventListener('keydown', key, true);
    doc.addEventListener('pointerdown', press, true);
    return () => {
      doc.removeEventListener('keydown', key, true);
      doc.removeEventListener('pointerdown', press, true);
    };
  });

  // placed beside the sign once its size is known, on screen; it follows a resize or a scroll while open
  // biome-ignore lint/correctness/useExhaustiveDependencies: another sentence has another size, so it is placed again
  useLayoutEffect(() => {
    if (!open) {
      setPlace(null);
      return;
    }
    const view = sign.current?.ownerDocument.defaultView ?? globalThis;
    const measure = () => {
      const s = sign.current?.getBoundingClientRect();
      const b = box.current;
      if (!s || !b) return;
      const p = anchorPlace({ x: s.left, y: s.top, w: s.width, h: s.height }, b.offsetWidth, b.offsetHeight, view.innerWidth || 1280, view.innerHeight || 800);
      setPlace((now) => (now && now.side === p.side && now.x === p.x && now.y === p.y ? now : { side: p.side, x: p.x, y: p.y }));
    };
    measure();
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure, true);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure, true);
    };
  }, [open, text]);

  const body = sign.current?.ownerDocument.body ?? (typeof document === 'undefined' ? null : document.body);
  return (
    <>
      <span
        ref={sign}
        data-plan-explain=""
        role="button"
        tabIndex={0}
        aria-label={texts.planviewer.explainSign}
        aria-description={open ? undefined : text}
        aria-describedby={open ? id : undefined}
        onPointerEnter={show}
        onPointerLeave={hideSoon}
        onMouseEnter={show}
        onMouseLeave={hideSoon}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => {
          // a tap (touch) opens it, a press elsewhere closes it; the row or the label around it does not take the click
          e.stopPropagation();
          e.preventDefault();
          show();
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          e.stopPropagation();
          if (open) hide();
          else show();
        }}
        {...data}
      >
        <InfoSign />
      </span>
      {open && body
        ? createPortal(
            <span
              ref={box}
              id={id}
              role="tooltip"
              data-plan-explain-box=""
              data-plan-explain-side={place?.side}
              style={place ? { left: place.x, top: place.y } : undefined}
              onPointerEnter={stay}
              onPointerLeave={hideSoon}
              onMouseEnter={stay}
              onMouseLeave={hideSoon}
            >
              {text}
            </span>,
            body,
          )
        : null}
    </>
  );
}

/**
 * A notice or a warning in the layout's own window that pops up (the frame's message at the foot, with ×); a layout
 * without one says it in its status line.
 */
export function useWarn(): (text: string) => void {
  const { services } = useDesign();
  return services.reportWarning ?? services.reportMessage;
}
