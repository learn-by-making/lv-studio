import type { Point } from '../view/types.js';
import { type CommentKind, makeComment, type PageRect, type TextComment } from './comment.js';
import type { MarkingState } from './history.js';
import { KIND_WORD, type Markup, type MarkupKind } from './markup.js';
import { ownAnnotationId } from './pdf-annotations.js';

/**
 * Annotations of an opened PDF that are not the tool's own (PW8): read from pdf.js's `getAnnotations` — the reader
 * that already shows the page, so the PDF is not parsed a second time for them — shown in „Kommentare“ and
 * „Markierungen“ as „aus der PDF“, read only, and taken over on request into an own comment or marking. Pure: the
 * session hands in what pdf.js gave per page (plain data) and the annotations' names (`NM`, which pdf.js does not
 * hand out; `@lv-studio/pdf-aendern`'s `annotationNames`).
 *
 * The fields read are those pdf.js's annotation classes fill (its `pdf.worker.mjs`, read for this work): `id` (the
 * object reference, „12R“), `subtype`, `rect`, `contentsObj.str`, `titleObj.str` (T, the author), `modificationDate`
 * (M) and `creationDate`, `lineCoordinates` (L), `vertices` (Vertices, x y …), `quadPoints` (normalised by pdf.js to
 * top left, top right, bottom left, bottom right), `inkLists`, `inReplyTo` with `replyType` (IRT, RT), `it` (IT).
 *
 * **Never silently dropped:** a kind the tool does not show (Link, Widget, Caret, FileAttachment …) is counted by its
 * subtype and named. A Popup is not counted: it is no annotation of its own but the window of the one it belongs to
 * (ISO 32000-1, 12.5.6.14), whose text is shown. A reply (`RT` R) stands under the annotation it answers; a member
 * of a group (`RT` Group) is part of its group's first annotation and not listed on its own.
 *
 * **A foreign measurement is never taken over as a quantity**: it has no scale of ours. Taken over, a Line becomes a
 * Länge measured on OUR calibration of the page (none: no value, and the row says why), and the annotation's own text
 * — with its value in the other program's scale — stays as the note.
 */

/** The subtypes shown: in „Kommentare“ the text marks, notes and free text, in „Markierungen“ the drawings. */
export type ForeignKind = 'Text' | 'FreeText' | 'Highlight' | 'Underline' | 'Squiggly' | 'StrikeOut' | 'Line' | 'PolyLine' | 'Polygon' | 'Square' | 'Circle' | 'Ink' | 'Stamp';

export const FOREIGN_COMMENT_KINDS: readonly ForeignKind[] = ['Text', 'FreeText', 'Highlight', 'Underline', 'Squiggly', 'StrikeOut'];
export const FOREIGN_MARKING_KINDS: readonly ForeignKind[] = ['Line', 'PolyLine', 'Polygon', 'Square', 'Circle', 'Ink', 'Stamp'];

/** Which window lists an annotation of this kind. */
export const foreignWindow = (k: ForeignKind): 'kommentare' | 'markierungen' => (FOREIGN_COMMENT_KINDS.includes(k) ? 'kommentare' : 'markierungen');

/** The kind of a foreign annotation in words. */
export const FOREIGN_KIND_WORD: Readonly<Record<ForeignKind, string>> = {
  Text: 'Notiz',
  FreeText: 'Text',
  Highlight: 'Hervorhebung',
  Underline: 'Unterstreichung',
  Squiggly: 'Wellenlinie',
  StrikeOut: 'Durchstreichung',
  Line: 'Linie',
  PolyLine: 'Polylinie',
  Polygon: 'Polygon',
  Square: 'Rechteck',
  Circle: 'Kreis',
  Ink: 'Freihand',
  Stamp: 'Stempel',
};

export interface ForeignReply {
  id: string;
  text: string;
  verfasser: string;
  datum: string;
}

export interface ForeignAnnotation {
  /** pdf.js's id: the object reference („12R“). */
  id: string;
  seite: number;
  art: ForeignKind;
  rect: PageRect;
  /** Line: its two ends; PolyLine and Polygon: the vertices; Ink: its first stroke; otherwise empty. */
  punkte: Point[];
  /** Ink: every stroke. */
  wege: Point[][];
  /** Text marks: one rectangle per quadrilateral. */
  rechtecke: PageRect[];
  /** The annotation's text (`Contents`), lines by a line break. */
  inhalt: string;
  /** Who wrote it (`T`); `''` when it does not say. */
  verfasser: string;
  /** `YYYY-MM-DD` from the date it was changed, else made; `''` when it has none readable. */
  datum: string;
  /** A Polygon drawn as a cloud (`IT` PolygonCloud). */
  wolke: boolean;
  /** Its name (`NM`), when the PDF gives one. */
  name: string | null;
  antworten: ForeignReply[];
}

export interface ForeignRead {
  items: ForeignAnnotation[];
  /** The kinds not shown, with their counts, in the order first met („Link“: 3). */
  others: { art: string; anzahl: number }[];
}

type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null;
const nums = (v: unknown): number[] => (v && typeof v === 'object' && 'length' in (v as object) ? Array.from(v as ArrayLike<unknown>).filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : []);
const pairs = (v: number[]): Point[] => {
  const out: Point[] = [];
  for (let i = 0; i + 1 < v.length; i += 2) out.push({ x: v[i] as number, y: v[i + 1] as number });
  return out;
};
const str = (v: unknown): string => (isRaw(v) && typeof v.str === 'string' ? v.str : '');

/** A PDF date („D:20261208143000+01'00'“) as `YYYY-MM-DD`; `''` when it is not one. */
export function dayOfPdfDate(v: unknown): string {
  if (typeof v !== 'string') return '';
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?/.exec(v.trim());
  if (!m) return '';
  return `${m[1]}-${m[2] ?? '01'}-${m[3] ?? '01'}`;
}

const SHOWN = new Set<string>([...FOREIGN_COMMENT_KINDS, ...FOREIGN_MARKING_KINDS]);

/**
 * The annotations of a PDF from what pdf.js gave per page (`page` 1, 2, …), with their names by id (may be empty).
 * Replies are put under the annotation they answer; group members and popups are not listed on their own.
 */
export function readForeign(pages: readonly { page: number; annotations: readonly unknown[] }[], names: ReadonlyMap<string, string> = new Map()): ForeignRead {
  const items: ForeignAnnotation[] = [];
  const replies: { to: string; reply: ForeignReply }[] = [];
  const others = new Map<string, number>();
  for (const { page, annotations } of pages) {
    for (const a of annotations) {
      if (!isRaw(a) || typeof a.subtype !== 'string' || typeof a.id !== 'string') continue;
      const subtype = a.subtype;
      if (subtype === 'Popup') continue;
      const replyTo = typeof a.inReplyTo === 'string' ? a.inReplyTo : null;
      const group = a.replyType === 'Group';
      if (replyTo && group) continue;
      const verfasser = str(a.titleObj).trim();
      const datum = dayOfPdfDate(a.modificationDate) || dayOfPdfDate(a.creationDate);
      const inhalt = str(a.contentsObj).replace(/\r\n?/g, '\n');
      if (replyTo && subtype === 'Text') {
        replies.push({ to: replyTo, reply: { id: a.id, text: inhalt, verfasser, datum } });
        continue;
      }
      if (!SHOWN.has(subtype)) {
        others.set(subtype, (others.get(subtype) ?? 0) + 1);
        continue;
      }
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = nums(a.rect);
      const quads = nums(a.quadPoints);
      const rechtecke: PageRect[] = [];
      for (let i = 0; i + 7 < quads.length; i += 8) {
        const q = pairs(quads.slice(i, i + 8));
        rechtecke.push({ x0: Math.min(...q.map((p) => p.x)), y0: Math.min(...q.map((p) => p.y)), x1: Math.max(...q.map((p) => p.x)), y1: Math.max(...q.map((p) => p.y)) });
      }
      const wege = Array.isArray(a.inkLists) ? (a.inkLists as unknown[]).map((l) => pairs(nums(l))).filter((w) => w.length > 0) : [];
      const punkte = subtype === 'Line' ? pairs(nums(a.lineCoordinates)).slice(0, 2) : subtype === 'Ink' ? (wege[0] ?? []) : pairs(nums(a.vertices));
      items.push({
        id: a.id,
        seite: page,
        art: subtype as ForeignKind,
        rect: { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) },
        punkte,
        wege,
        rechtecke,
        inhalt,
        verfasser,
        datum,
        wolke: subtype === 'Polygon' && a.it === 'PolygonCloud',
        name: names.get(a.id) ?? null,
        antworten: [],
      });
    }
  }
  for (const { to, reply } of replies) {
    const parent = items.find((x) => x.id === to);
    if (parent) parent.antworten.push(reply);
    else others.set('Antwort ohne Bezug', (others.get('Antwort ohne Bezug') ?? 0) + 1);
  }
  return { items, others: [...others.entries()].map(([art, anzahl]) => ({ art, anzahl })) };
}

/**
 * The foreign annotations to list now, for one window. Not listed, so nothing shows twice:
 * - an annotation the tool wrote itself (`NM` `lvstudio:<id>`) while the marking or comment `<id>` is in the open
 *   state (the marking file was loaded, or it was just drawn): the own one is shown, editable;
 * - an annotation taken over already (a marking or comment with `ausPdf` = its id).
 * An annotation of ours whose marking is not loaded is listed like any other, and can be taken over.
 */
export function foreignToList(read: ForeignRead, state: MarkingState, window: 'kommentare' | 'markierungen'): ForeignAnnotation[] {
  const ids = new Set<string>([...state.markups.map((m) => m.id), ...state.comments.map((c) => c.id)]);
  const taken = new Set<string>([...state.markups.flatMap((m) => (m.ausPdf ? [m.ausPdf] : [])), ...state.comments.flatMap((c) => (c.ausPdf ? [c.ausPdf] : []))]);
  return read.items.filter((f) => {
    if (foreignWindow(f.art) !== window || taken.has(f.id)) return false;
    const own = ownAnnotationId(f.name);
    return !(own && ids.has(own));
  });
}

/** „3 weitere Anmerkungen (Link, Widget) werden nicht gezeigt.“; `null` when there are none. */
export function othersSentence(read: ForeignRead): string | null {
  const n = read.others.reduce((s, o) => s + o.anzahl, 0);
  if (n === 0) return null;
  return `${n === 1 ? 'Eine weitere Anmerkung' : `${n} weitere Anmerkungen`} (${read.others.map((o) => o.art).join(', ')}) ${n === 1 ? 'wird' : 'werden'} nicht gezeigt.`;
}

/** The note a taken-over annotation keeps: where it came from, who wrote it when, and its own text. */
export function foreignNote(f: ForeignAnnotation): string {
  const who = [f.verfasser, f.datum ? germanDay(f.datum) : ''].filter((x) => x !== '').join(', ');
  const head = `Aus der PDF übernommen (${FOREIGN_KIND_WORD[f.art]}${who ? `, ${who}` : ''})`;
  return f.inhalt.trim() === '' ? `${head}.` : `${head}: ${f.inhalt.trim()}`;
}

const germanDay = (d: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : d;
};

/** The corners of the ellipse inscribed in `r`, as a polygon of `n` corners (a Circle taken over as a Fläche). */
function ellipseCorners(r: PageRect, n = 24): Point[] {
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const rx = (r.x1 - r.x0) / 2;
  const ry = (r.y1 - r.y0) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: cx + rx * Math.cos((2 * Math.PI * i) / n), y: cy + ry * Math.sin((2 * Math.PI * i) / n) }));
}

const COMMENT_OF: Partial<Record<ForeignKind, CommentKind>> = { Text: 'notiz', FreeText: 'text', Highlight: 'hervorheben', Underline: 'unterstreichen', Squiggly: 'unterstreichen', StrikeOut: 'durchstreichen' };

export type TakenOver = { kind: 'kommentar'; comment: TextComment } | { kind: 'markierung'; markup: Markup };

/**
 * An own comment or marking made of a foreign annotation, editable and saved in the marking file (`ausPdf` keeps
 * where it came from). `id` the new one's id, `day` today (for an annotation without a date). A drawing becomes:
 * Line → Länge, PolyLine → Polylinie, Ink → Polylinie through its first stroke, Polygon → Fläche (a cloud → Wolke),
 * Square → Fläche (Rechteck), Circle → Fläche through 24 corners of its ellipse, Stamp → Text. A measurement's
 * value is ours: from our calibration, never the foreign text's.
 */
export function takeOverForeign(f: ForeignAnnotation, state: MarkingState, id: string, day: string): TakenOver {
  const comment = COMMENT_OF[f.art];
  if (comment) {
    const point = comment === 'notiz' ? { x: (f.rect.x0 + f.rect.x1) / 2, y: (f.rect.y0 + f.rect.y1) / 2 } : comment === 'text' ? { x: f.rect.x0, y: f.rect.y1 - 6 } : undefined;
    const made = makeComment(state.comments, {
      id,
      art: comment,
      seite: f.seite,
      ...(point ? { punkt: point } : { rechtecke: f.rechtecke.length > 0 ? f.rechtecke : [f.rect] }),
      kuerzel: f.verfasser,
      datum: f.datum || day,
      text: f.inhalt.trim(),
    });
    return { kind: 'kommentar', comment: { ...made, antworten: f.antworten.map((r) => ({ text: r.text, kuerzel: r.verfasser, datum: r.datum || day })), ausPdf: f.id } };
  }
  const corners = (r: PageRect): Point[] => [
    { x: r.x0, y: r.y0 },
    { x: r.x1, y: r.y0 },
    { x: r.x1, y: r.y1 },
    { x: r.x0, y: r.y1 },
  ];
  let art: MarkupKind;
  let punkte: Point[];
  let form: Markup['form'];
  switch (f.art) {
    case 'Line':
      art = 'strecke';
      punkte = f.punkte;
      break;
    case 'PolyLine':
    case 'Ink':
      art = 'polylinie';
      punkte = f.punkte;
      break;
    case 'Polygon':
      art = f.wolke ? 'wolke' : 'flaeche';
      punkte = f.punkte;
      form = 'polygon';
      break;
    case 'Square':
      art = 'flaeche';
      punkte = corners(f.rect);
      form = 'rechteck';
      break;
    case 'Circle':
      art = 'flaeche';
      punkte = ellipseCorners(f.rect);
      form = 'polygon';
      break;
    default:
      art = 'text';
      punkte = [{ x: f.rect.x0, y: (f.rect.y0 + f.rect.y1) / 2 }];
  }
  const strokes = f.art === 'Ink' && f.wege.length > 1 ? ` Nur der erste von ${f.wege.length} Strichen ist übernommen.` : '';
  const circle = f.art === 'Circle' ? ' Der Kreis ist als Vieleck aus 24 Ecken angenähert.' : '';
  const same = state.markups.filter((m) => m.art === art).length + 1;
  const markup: Markup = {
    id,
    seite: f.seite,
    art,
    punkte,
    fang: punkte.map(() => null),
    bezeichnung: art === 'text' ? f.inhalt.split('\n')[0]?.trim() || `${KIND_WORD.text} ${same}` : `${KIND_WORD[art]} ${same}`,
    notiz: `${foreignNote(f)}${strokes}${circle}`,
    ...(form ? { form } : {}),
    ausPdf: f.id,
  };
  return { kind: 'markierung', markup };
}
