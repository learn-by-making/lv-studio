/**
 * The text comments on the page: a highlight, an underline or a strike-through over the quoted text, its
 * number as a small badge in the margin right of the sheet at the height of the passage's last line, tied to
 * the passage's end by a thin dotted leader under the line (so the badge covers no word of the page); a
 * note's pin, free text standing on the page — and, in the margin beside the sheet, after the badges, the note boxes („1 · JA“ and the comment's text) of the notes on the page
 * and of the chosen comment. A shared part: no class, no colour, no word of its own; `data-plan-comment`
 * with its kind and `data-plan-comment-status` for the layout's stylesheet, the marks drawn in
 * `currentColor`. The status is never carried by colour alone: a comment done shows a check in its badge
 * and draws its line dashed.
 */
import {
  apply,
  type Matrix,
  type PageRect,
  type Point,
  type TextComment,
  type TextSelection,
} from '@lv-studio/plaene';
import { useDesign } from '../../controls/design-core.js';

/** The badge's radius, the size of free text, the note box's width and its gap from the sheet, in screen pixels. */
const BADGE_R = 7.5;
const TEXT_PX = 12;
const NOTE_WIDTH = 160;
/** The badges' column right of the sheet: its gap from the sheet, and the room it keeps before the note boxes. */
const BADGE_GAP = 6;
const BADGE_COLUMN = 40;
const NOTE_GAP = BADGE_GAP + BADGE_COLUMN;
/** Roughly how many letters a line of the note box holds (to stack the boxes without measuring). */
const NOTE_LETTERS = 26;

/** A page point on screen. */
export const on = (m: Matrix, p: Point): Point => apply(m, p.x, p.y);

/** A page rectangle on screen (the view may turn the page): its left, top, width, height. */
export function screenRect(
  vm: Matrix,
  r: PageRect,
): { x: number; y: number; w: number; h: number } {
  const a = on(vm, { x: r.x0, y: r.y0 });
  const b = on(vm, { x: r.x1, y: r.y1 });
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

/** The badge's word: the number, a comment done with a check after it. */
const badgeWord = (c: TextComment, done: string): string =>
  c.status === 'erledigt' ? `${c.nummer} ${done}` : String(c.nummer);

/** The badge's width on screen: a disc for a short number, a pill for a longer word. */
const badgeWidth = (word: string): number => Math.max(BADGE_R * 2, word.length * 6 + 6);

/** The badge: the number in a disc, a comment done with a check after it in a longer pill. */
function Badge({ at, c, done }: { at: Point; c: TextComment; done: string }) {
  const word = badgeWord(c, done);
  const w = badgeWidth(word);
  return (
    <g data-plan-badge="">
      <rect
        x={at.x}
        y={at.y - BADGE_R}
        width={w}
        height={BADGE_R * 2}
        rx={BADGE_R}
        fill="currentColor"
      />
      <text
        x={at.x + w / 2}
        y={at.y}
        fontSize={9}
        fontWeight={700}
        textAnchor="middle"
        dominantBaseline="central"
        data-plan-badge-text=""
      >
        {word}
      </text>
    </g>
  );
}

/** One comment on the sheet, in screen pixels. */
function CommentMark({
  c,
  vm,
  selected,
  done,
  badgeX,
}: {
  c: TextComment;
  vm: Matrix;
  selected: boolean;
  done: string;
  /** Where the badge of a passage stands in the margin (its left), or none for a note and free text. */
  badgeX: number | undefined;
}) {
  const common = {
    'data-plan-comment': c.art,
    'data-plan-comment-status': c.status,
    'data-plan-selected': selected ? '' : undefined,
    'data-plan-comment-id': c.id,
  } as const;
  const dash = c.status === 'erledigt' ? '4 3' : undefined;
  if (c.art === 'notiz' || c.art === 'text') {
    const p = c.punkt ? on(vm, c.punkt) : null;
    if (!p) return null;
    if (c.art === 'notiz') {
      // a speech bubble pinned at the point, its number beside it
      const d = `M ${p.x} ${p.y} l 0 -16 l 16 0 l 0 11 l -9 0 l -5 5 z`;
      return (
        <g {...common}>
          <path
            d={d}
            data-plan-note-pin=""
            stroke="currentColor"
            strokeWidth={1.5}
            strokeDasharray={dash}
          />
          <Badge at={{ x: p.x + 19, y: p.y - 10 }} c={c} done={done} />
        </g>
      );
    }
    const line = (c.text || c.titel).replace(/\s+/g, ' ');
    const shown = line.length > 80 ? `${line.slice(0, 79)}…` : line;
    return (
      <g {...common}>
        <Badge at={{ x: p.x, y: p.y }} c={c} done={done} />
        <text
          x={p.x + BADGE_R * 2 + 5}
          y={p.y}
          fill="currentColor"
          fontSize={TEXT_PX}
          dominantBaseline="central"
          data-plan-free-text=""
        >
          {shown}
        </text>
      </g>
    );
  }
  const rects = c.rechtecke.map((r) => screenRect(vm, r));
  const last = rects[rects.length - 1];
  return (
    <g {...common}>
      {rects.map((r) =>
        c.art === 'hervorheben' ? (
          // the marker's colour lies in its own layer under the text (`CommentHighlights`); here its outline when chosen
          <rect key={`${r.x}-${r.y}`} x={r.x} y={r.y} width={r.w} height={r.h} data-plan-highlight-line="" fill="none" stroke={selected ? 'currentColor' : 'none'} strokeDasharray={dash} />
        ) : (
          <path
            key={`${r.x}-${r.y}`}
            // the underline at the foot of the line, the strike-through at the height of the small letters
            d={`M ${r.x.toFixed(1)} ${(c.art === 'unterstreichen' ? r.y + r.h * 0.86 : r.y + r.h * 0.6).toFixed(1)} h ${r.w.toFixed(1)}`}
            stroke="currentColor"
            strokeWidth={selected ? 2.5 : 1.6}
            strokeDasharray={dash}
            fill="none"
          />
        ),
      )}
      {/* the number in the margin at the height of the last line, a dotted leader under the line from the passage's end */}
      {last && badgeX !== undefined ? (
        <>
          <path
            d={`M ${(last.x + last.w).toFixed(1)} ${(last.y + last.h + 1).toFixed(1)} H ${(badgeX - 2).toFixed(1)}`}
            data-plan-badge-leader=""
            stroke="currentColor"
            fill="none"
          />
          <Badge at={{ x: badgeX, y: last.y + last.h / 2 }} c={c} done={done} />
        </>
      ) : null}
    </g>
  );
}

/**
 * The highlights' colour, in an SVG of its own that the layout lays over the page so it mixes with the
 * page (the text stays black on the marker, as on paper); the marks and badges stand in the overlay above.
 */
export function CommentHighlights({ comments, vm, width, height }: { comments: readonly TextComment[]; vm: Matrix; width: number; height: number }) {
  const marked = comments.filter((c) => c.art === 'hervorheben');
  if (marked.length === 0) return null;
  return (
    <svg width={width} height={height} aria-hidden="true" data-plan-highlights="">
      {marked.flatMap((c) =>
        c.rechtecke.map((r) => {
          const s = screenRect(vm, r);
          return <rect key={`${c.id}-${s.x}-${s.y}`} x={s.x} y={s.y} width={s.w} height={s.h} data-plan-highlight={c.status} />;
        }),
      )}
    </svg>
  );
}

export interface CommentMarksProps {
  comments: readonly TextComment[];
  vm: Matrix;
  selected: string | null;
  /** The selection being dragged (its rectangles drawn as a preview), or none. */
  pick: TextSelection | null;
  /** The sheet's width on screen: the badges stand right of it. */
  sheetWidth: number;
}

/**
 * Where each passage's badge stands in the margin: right of the sheet at its last line's height; passages
 * ending on the same line stand side by side, in the order they end on it.
 */
export function badgePlaces(
  comments: readonly TextComment[],
  vm: Matrix,
  sheetWidth: number,
  done: string,
): Map<string, number> {
  const ends = comments
    .filter((c) => c.rechtecke.length > 0)
    .map((c) => {
      const r = screenRect(vm, c.rechtecke[c.rechtecke.length - 1] as PageRect);
      return { c, line: Math.round(r.y + r.h / 2), end: r.x + r.w };
    })
    .sort((a, b) => a.line - b.line || a.end - b.end);
  const places = new Map<string, number>();
  let line = Number.NaN;
  let x = 0;
  for (const e of ends) {
    // the same line: within half a badge of the one before
    if (!(Math.abs(e.line - line) < BADGE_R)) x = sheetWidth + BADGE_GAP;
    line = e.line;
    places.set(e.c.id, x);
    x += badgeWidth(badgeWord(e.c, done)) + 3;
  }
  return places;
}

/** The comments of the page on screen, in the overlay's SVG. */
export function CommentMarks({ comments, vm, selected, pick, sheetWidth }: CommentMarksProps) {
  const { texts } = useDesign();
  const done = texts.planviewer.doneSign;
  const places = badgePlaces(comments, vm, sheetWidth, done);
  return (
    <g data-plan-comment-marks="">
      {comments.map((c) => (
        <CommentMark key={c.id} c={c} vm={vm} selected={c.id === selected} done={done} badgeX={places.get(c.id)} />
      ))}
      {pick
        ? pick.rects.map((r) => {
            const s = screenRect(vm, r);
            return (
              <rect
                key={`p${s.x}-${s.y}`}
                x={s.x}
                y={s.y}
                width={s.w}
                height={s.h}
                data-plan-text-pick=""
              />
            );
          })
        : null}
    </g>
  );
}

/** Where a comment stands on screen (the top of its first line, or its point). */
function anchorY(vm: Matrix, c: TextComment): number {
  const r = c.rechtecke[0];
  if (r) return screenRect(vm, r).y;
  return c.punkt ? on(vm, c.punkt).y - 16 : 0;
}

/**
 * The note boxes in the margin right of the sheet: every note on the page and the chosen comment, at the
 * height of what they belong to, stacked so none covers another. „1 · JA“, then the text (a comment
 * without text shows its title). HTML in the sheet, so the text wraps.
 */
export function NoteBoxes({
  comments,
  vm,
  selected,
  sheetWidth,
  onChoose,
}: {
  comments: readonly TextComment[];
  vm: Matrix;
  selected: string | null;
  sheetWidth: number;
  onChoose: (id: string) => void;
}) {
  const shown = comments
    .filter((c) => c.art === 'notiz' || c.id === selected)
    .sort((a, b) => anchorY(vm, a) - anchorY(vm, b));
  let bottom = Number.NEGATIVE_INFINITY;
  return (
    <>
      {shown.map((c) => {
        const body = c.text.trim() || c.titel;
        const lines = 1 + Math.max(1, Math.ceil(body.length / NOTE_LETTERS));
        const top = Math.max(anchorY(vm, c) - 4, bottom + 6, 0);
        bottom = top + lines * 14 + 12;
        const head = [String(c.nummer), c.kuerzel].filter((x) => x !== '').join(' · ');
        return (
          <button
            key={c.id}
            type="button"
            data-plan-note-box={c.status}
            data-plan-selected={c.id === selected ? '' : undefined}
            style={{ left: sheetWidth + NOTE_GAP, top, width: NOTE_WIDTH }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onChoose(c.id);
            }}
          >
            <b data-plan-note-head="">{head}</b>
            <span data-plan-note-text={c.text.trim() ? '' : 'titel'}>{body}</span>
          </button>
        );
      })}
    </>
  );
}
