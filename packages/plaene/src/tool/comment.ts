import type { Point } from '../view/types.js';

/**
 * Text comments of the PDF tool's comment view (large text PDFs: a Baubeschreibung, Vorbemerkungen):
 * what the planner marks in the text and what she writes about it. Pure: the viewer hands in the
 * selected text and where it stands; numbering, titles, counts, replies and the list are answered here.
 *
 * Five kinds:
 * - over selected text: `hervorheben`, `unterstreichen`, `durchstreichen` — they keep the quoted text
 *   and its rectangles on the page (one per line of a selection over several lines);
 * - at a point: `notiz` (a note pinned to the page) and `text` (free text written on the page).
 *
 * Every comment has a running number in its document (never reused while the document has a higher
 * one), the initials of who wrote it — empty when none are set: missing, never made up — the day, a
 * status (`offen` | `erledigt`) and its replies. A comment changes only through these functions, each
 * returning a new list, so the tool's undo history (`history.ts`) keeps every step.
 */

export type CommentKind = 'hervorheben' | 'unterstreichen' | 'durchstreichen' | 'notiz' | 'text';

/** Every kind, in the order of the tool strip. */
export const COMMENT_KINDS: readonly CommentKind[] = [
  'hervorheben',
  'unterstreichen',
  'durchstreichen',
  'notiz',
  'text',
];

/** The kinds that mark selected text (and keep a quote). */
export const TEXT_MARK_KINDS: readonly CommentKind[] = [
  'hervorheben',
  'unterstreichen',
  'durchstreichen',
];

/** Whether a comment of this kind marks selected text (rather than a point). */
export const marksText = (kind: CommentKind): boolean => TEXT_MARK_KINDS.includes(kind);

export type CommentStatus = 'offen' | 'erledigt';
export const COMMENT_STATUSES: readonly CommentStatus[] = ['offen', 'erledigt'];

export const COMMENT_KIND_WORD: Record<CommentKind, string> = {
  hervorheben: 'Hervorheben',
  unterstreichen: 'Unterstreichen',
  durchstreichen: 'Durchstreichen',
  notiz: 'Notiz',
  text: 'Text',
};

/** A rectangle on the page in page units (PDF points, y up): left, bottom, right, top. */
export interface PageRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A reply under a comment. */
export interface CommentReply {
  text: string;
  /** Initials of who replied; `''` when none were set. */
  kuerzel: string;
  /** `YYYY-MM-DD`. */
  datum: string;
}

export interface TextComment {
  id: string;
  /** The running number in its document (1, 2, 3 …): on the page's badge and in the list. */
  nummer: number;
  art: CommentKind;
  seite: number;
  /** The quoted text (text marks); `''` for a note or free text. */
  zitat: string;
  /** Where the quoted text stands, one rectangle per line (text marks); empty for a note or free text. */
  rechtecke: PageRect[];
  /** Where a note is pinned or free text stands (page units); absent for text marks. */
  punkt?: Point;
  titel: string;
  /** The comment itself (for `text`: the words written on the page). */
  text: string;
  kuerzel: string;
  /** `YYYY-MM-DD`. */
  datum: string;
  status: CommentStatus;
  antworten: CommentReply[];
  /** Taken over from an annotation of the PDF (PW8): pdf.js's id of that annotation; missing = written here. */
  ausPdf?: string;
  /** The quote comes from recognised text on a scan (PW15): „erkannt, nicht geprüft“. */
  ausErkennung?: true;
}

/** How many words of the quote make a title, and its longest length in characters. */
const TITLE_WORDS = 6;
const TITLE_CHARS = 48;

/**
 * The default title: the first words of the quoted text („CM-Messung ist je angefangene 200 m²“), cut at
 * a word and marked with „…“ when the quote goes on; without a quote the kind's word with the number.
 */
export function commentTitle(kind: CommentKind, quote: string, nummer: number): string {
  const words = quote
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w !== '');
  if (words.length === 0) return `${COMMENT_KIND_WORD[kind]} ${nummer}`;
  let title = '';
  let used = 0;
  for (const w of words) {
    const next = title === '' ? w : `${title} ${w}`;
    if (used >= TITLE_WORDS || (title !== '' && next.length > TITLE_CHARS)) break;
    title = next;
    used += 1;
  }
  if (title === '') title = (words[0] as string).slice(0, TITLE_CHARS);
  return used < words.length ? `${title} …` : title;
}

/** The next free number in a document: one above the highest so far (a deleted number is not reused). */
export function nextCommentNumber(comments: readonly TextComment[]): number {
  return comments.reduce((n, c) => Math.max(n, c.nummer), 0) + 1;
}

export interface NewComment {
  id: string;
  art: CommentKind;
  seite: number;
  zitat?: string;
  rechtecke?: PageRect[];
  punkt?: Point;
  kuerzel: string;
  datum: string;
  text?: string;
  /** The quote is recognised text (PW15). */
  ausErkennung?: boolean;
}

/** A new comment, numbered after the list, titled from its quote, `offen`, without replies. */
export function makeComment(comments: readonly TextComment[], n: NewComment): TextComment {
  const nummer = nextCommentNumber(comments);
  const zitat = n.zitat?.trim() ?? '';
  return {
    id: n.id,
    nummer,
    art: n.art,
    seite: n.seite,
    zitat,
    rechtecke: n.rechtecke ?? [],
    ...(n.punkt ? { punkt: n.punkt } : {}),
    titel: commentTitle(n.art, zitat, nummer),
    text: n.text ?? '',
    kuerzel: n.kuerzel.trim(),
    datum: n.datum,
    status: 'offen',
    antworten: [],
    ...(n.ausErkennung && zitat !== '' ? { ausErkennung: true as const } : {}),
  };
}

/** The list with one comment changed (by id). */
export const changeComment = (
  comments: readonly TextComment[],
  id: string,
  change: (c: TextComment) => TextComment,
): TextComment[] => comments.map((c) => (c.id === id ? change(c) : c));

/** The list without the comment `id`. */
export const removeComment = (comments: readonly TextComment[], id: string): TextComment[] =>
  comments.filter((c) => c.id !== id);

/** The list with a reply added to the comment `id`; an empty reply changes nothing. */
export function addReply(
  comments: readonly TextComment[],
  id: string,
  reply: CommentReply,
): readonly TextComment[] {
  const text = reply.text.trim();
  if (text === '') return comments;
  return changeComment(comments, id, (c) => ({
    ...c,
    antworten: [...c.antworten, { text, kuerzel: reply.kuerzel.trim(), datum: reply.datum }],
  }));
}

/** The list with the comment `id` set to `status`. */
export const setCommentStatus = (
  comments: readonly TextComment[],
  id: string,
  status: CommentStatus,
): TextComment[] => changeComment(comments, id, (c) => ({ ...c, status }));

/** The filter of the window „Kommentare“. */
export type CommentFilter = 'alle' | CommentStatus;
export const COMMENT_FILTERS: readonly CommentFilter[] = ['alle', 'offen', 'erledigt'];

/** The counts for the filter: Alle (n) · Offen (n) · Erledigt (n). */
export function commentCounts(comments: readonly TextComment[]): Record<CommentFilter, number> {
  const offen = comments.filter((c) => c.status === 'offen').length;
  return { alle: comments.length, offen, erledigt: comments.length - offen };
}

/** The comments the filter lets through, in reading order: page, then from the top of the page, then number. */
export function filteredComments(
  comments: readonly TextComment[],
  filter: CommentFilter,
): TextComment[] {
  return sortComments(comments.filter((c) => filter === 'alle' || c.status === filter));
}

/** How many open comments the filter shows: what „alle als erledigt markieren“ would set (none: nothing to do). */
export function openShownCount(comments: readonly TextComment[], filter: CommentFilter): number {
  return filter === 'erledigt' ? 0 : comments.filter((c) => c.status === 'offen').length;
}

/**
 * „alle als erledigt markieren“ (the maintainer, 14 Dec 2026): every open comment the filter shows set `erledigt`, the
 * others as they are, in their order. The same list (by identity) when none is open, so the caller records no step.
 */
export function resolveShownComments(
  comments: readonly TextComment[],
  filter: CommentFilter,
): readonly TextComment[] {
  if (openShownCount(comments, filter) === 0) return comments;
  return comments.map((c) => (c.status === 'offen' && (filter === 'alle' || filter === 'offen') ? { ...c, status: 'erledigt' } : c));
}

/** Where a comment stands on its page (its first rectangle's top left, or its point). */
export function commentAnchor(c: TextComment): Point | null {
  const r = c.rechtecke[0];
  if (r) return { x: Math.min(r.x0, r.x1), y: Math.max(r.y0, r.y1) };
  return c.punkt ?? null;
}

/** Reading order: page, top to bottom (y up), left to right, then number. */
export function sortComments(comments: readonly TextComment[]): TextComment[] {
  return [...comments].sort((a, b) => {
    if (a.seite !== b.seite) return a.seite - b.seite;
    const pa = commentAnchor(a);
    const pb = commentAnchor(b);
    if (pa && pb && Math.abs(pa.y - pb.y) > 1) return pb.y - pa.y;
    if (pa && pb && Math.abs(pa.x - pb.x) > 1) return pa.x - pb.x;
    return a.nummer - b.nummer;
  });
}

/** A `YYYY-MM-DD` day in German form („08.12.2026“); anything else as it is. */
export function germanDate(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : day;
}

/**
 * The topmost comment on `page` under `p` (page units): inside one of its rectangles (grown by
 * `tolerance`), or within `reach` of its point. The last one drawn wins.
 */
export function commentAt(
  comments: readonly TextComment[],
  page: number,
  p: Point,
  tolerance: number,
  reach: number,
): string | null {
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    const c = comments[i] as TextComment;
    if (c.seite !== page) continue;
    const inRect = c.rechtecke.some(
      (r) =>
        p.x >= Math.min(r.x0, r.x1) - tolerance &&
        p.x <= Math.max(r.x0, r.x1) + tolerance &&
        p.y >= Math.min(r.y0, r.y1) - tolerance &&
        p.y <= Math.max(r.y0, r.y1) + tolerance,
    );
    if (inRect) return c.id;
    if (c.punkt && Math.hypot(p.x - c.punkt.x, p.y - c.punkt.y) <= reach) return c.id;
  }
  return null;
}

/* ---------- the list as CSV ---------- */

const CSV_HEADER = [
  'Nr.',
  'Seite',
  'Art',
  'Titel',
  'zitierter Text',
  'Kommentar',
  'Kürzel',
  'Datum',
  'Status',
  'Antworten',
] as const;

/** One reply in the column „Antworten“: „JA, 09.12.2026: Text“ (without initials: „09.12.2026: Text“). */
const replyLine = (r: CommentReply): string =>
  `${[r.kuerzel, germanDate(r.datum)].filter((x) => x !== '').join(', ')}: ${r.text}`;

/**
 * The comments as CSV for a German Excel: semicolon, UTF-8 with BOM, CRLF, in reading order. Replies stand
 * in one cell, one per line. An empty value stays empty (no initials: an empty cell, never made up).
 */
export function commentsCsv(comments: readonly TextComment[]): string {
  const field = (v: string | number) => {
    const s = String(v);
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = sortComments(comments).map((c) =>
    [
      c.nummer,
      c.seite,
      COMMENT_KIND_WORD[c.art],
      c.titel,
      c.zitat,
      c.text,
      c.kuerzel,
      germanDate(c.datum),
      c.status,
      c.antworten.map(replyLine).join('\n'),
    ]
      .map(field)
      .join(';'),
  );
  return `﻿${[CSV_HEADER.join(';'), ...rows].join('\r\n')}\r\n`;
}
