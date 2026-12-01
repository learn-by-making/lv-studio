import type { Message } from '@lv-studio/wandler';

export type { Message as Meldung };

/** The annotation subtypes read as comments. */
export const COMMENT_KINDS = [
  'Text',
  'FreeText',
  'Highlight',
  'StrikeOut',
  'Underline',
  'Square',
] as const;
export type AnnotationKind = (typeof COMMENT_KINDS)[number];

/** Where a comment's OZ came from. */
export type OzProvenance = 'kommentartext' | 'seitentext' | 'tabelle';

export const OZ_FROM_PAGE_TEXT = 'aus Seitentext nahe der Markierung, zu prüfen';

/** One comment of a Lese-LV round, from a PDF annotation or an exported list. */
export interface ReadComment {
  /** `pdf:<Seite>:<Objekt>` (or `pdf:<Seite>:#<Index>` for an inline annotation), `tabelle:<Zeile>`. */
  id: string;
  quelle: 'pdf' | 'tabelle';
  /** Annotation subtype, or `null` for a table row (the table may name one in `artText`). */
  art: AnnotationKind | null;
  /** 1-based page, or `null` when unknown. */
  seite: number | null;
  /** `/Contents` (or the table's comment), decoded. Empty for a markup without text. */
  text: string;
  /** `/T` or the table's author column; `null` when absent. */
  verfasser: string | null;
  /** ISO date-time where readable, else `null`. */
  datum: string | null;
  /** The date as written, when it could not be read (kept, never dropped). */
  datumRoh: string | null;
  /** `/Rect` [x1 y1 x2 y2] in PDF points. */
  rect: [number, number, number, number] | null;
  /** OZ as found (e.g. `01.0010`); see `ozHerkunft`. */
  oz: string | null;
  ozHerkunft: OzProvenance | null;
  /** Remark on the OZ, e.g. `OZ_AUS_SEITENTEXT`, or why none was found. */
  ozHinweis: string;
  /** For markup annotations: page text inside the rectangle, best effort. */
  markierterText?: string;
  /** Id of the comment this one answers (`/IRT`). */
  antwortAuf?: string;
}

export interface CommentResult {
  kommentare: ReadComment[];
  bericht: Message[];
}

export type ReadResult =
  | { ok: true; ergebnis: CommentResult }
  | { ok: false; fehler: string; bericht: Message[] };
