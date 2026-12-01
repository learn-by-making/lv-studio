/**
 * Ausfüllhilfen für Formblätter (0053).
 *
 * The idea: an award needs the same data in many forms — Vergabenummer,
 * Auftraggeber, Frist, Kostenschätzung — and every form wants it typed again.
 * Here the data is listed **once** (the Datenliste: the project's master data,
 * values derived from the LV, and the office's own fields), and each form is a
 * **Formblatt**: a list of its fields, each saying where its value comes from.
 * Filling a form is then a lookup, and a value nobody entered stays visibly
 * empty — never a plausible default.
 *
 * LV-Studio ships **no official form**. Which forms an award needs, and their
 * wording, are the office's and the procurement rules' business; a form typed
 * from memory and labelled like an official one would be trusted as complete.
 * The office builds its forms (or reads them from its own fillable PDFs); the
 * examples here are fictional and say so.
 */

export const FORM_SHEET_FORMAT = 'lvstudio-formblaetter/1' as const;

/** How a value is written into a form. */
export type FieldKind = 'text' | 'mehrzeilig' | 'datum' | 'betrag' | 'zahl' | 'ja-nein';

/** Where a field of the Datenliste gets its value. */
export type DataProvenance =
  /** The project's master data (`packages/projekt`, per Gewerk/Vergabe). */
  | 'projekt'
  /** Computed from the LV (net sum, number of positions) — read-only. */
  | 'abgeleitet'
  /** A field the office added; its value is typed per project. */
  | 'eigen'
  /** A column or row of a list the planner read in (`quellen.ts`), per project. */
  | 'liste';

export interface DataField {
  /** Stable key, e.g. `vergabenummer`, `lvNetto`, `eigen:tariftreue`. */
  key: string;
  label: string;
  gruppe: string;
  art: FieldKind;
  herkunft: DataProvenance;
  hinweis?: string;
}

/** A value of the Datenliste for one Vergabe, with where it came from. */
export interface DataValue {
  /** `null`: nobody entered it — not „", not 0. */
  wert: string | null;
  herkunft: DataProvenance;
  /** For a derived value: how it was obtained („Netto des LV Trockenbau, 15 Positionen"). */
  wie?: string;
}

/** Where a form field takes its value from. */
export type FieldSource =
  /** A field of the Datenliste, written in its `art`'s format. */
  | { art: 'daten'; key: string }
  /** A fixed text the office set for this form (e.g. its own address line). */
  | { art: 'fest'; text: string }
  /**
   * A checkbox ticked when a Datenliste value equals `gleich` (case-insensitive),
   * e.g. „Öffentliche Ausschreibung" for Vergabeart. Without `gleich`: ticked
   * when the value is „ja".
   */
  | { art: 'ankreuzen'; key: string; gleich?: string }
  /** Deliberately left for the hand: a signature, a stamp. Not „fehlt". */
  | { art: 'hand' }
  /** Not assigned yet. Counts as open, never as filled. */
  | { art: 'offen' }
  /**
   * A formula over the Datenliste (`formel.ts`): text with `{Platzhalter}`, or a Rechnung
   * starting with `=`. `format` sets how a Rechnung's result is written.
   */
  | { art: 'formel'; formel: string; format?: FieldKind };

export interface FormFieldEntry {
  /** The field's name in the form — for a fillable PDF exactly its field name (`/T`). */
  name: string;
  /** What a person reads (defaults to `name`). */
  label?: string;
  quelle: FieldSource;
  /** Must the field be filled for the form to be complete? */
  pflicht: boolean;
  /**
   * `vorgeschlagen`: the assignment came from a name match when a PDF was read
   * and nobody has looked at it — shown as such, and the form is not proposed
   * as complete while one is left. `bestaetigt`: a person chose or confirmed it.
   */
  zuordnung: 'vorgeschlagen' | 'bestaetigt';
  /** For a fillable PDF: the field's kind there. */
  pdfTyp?: PdfFieldType;
  /** For a PDF checkbox: the name its „on" state has (`/Yes`, `/On`, `/Ja` …). */
  pdfEin?: string;
}

export interface FormSheet {
  id: string;
  name: string;
  /** The office's own number or code („FB 12"), free text, may be empty. */
  kennung: string;
  beschreibung: string;
  felder: FormFieldEntry[];
  /** Set when the form was read from a fillable PDF; the PDF itself is stored beside it. */
  pdf?: { datei: string; pruefsumme: string; seiten: number };
  /** `beispiel`: fictional, shipped to try the tool — never an official form. */
  herkunft: 'eigene' | 'beispiel';
}

/** The kinds of field a fillable PDF (AcroForm) has. */
export type PdfFieldType =
  | 'text'
  | 'ankreuzen'
  | 'auswahl'
  | 'unterschrift'
  | 'schaltflaeche'
  | 'unbekannt';

export interface PdfField {
  /** Fully qualified name (`Teil.Feld`), what `/T` along the parent chain says. */
  name: string;
  typ: PdfFieldType;
  /** The value stored in the file, if any. */
  wert: string | null;
  /** A checkbox's „on" state name; a choice field's options. */
  ein?: string;
  optionen?: string[];
  /** Read-only flag (`/Ff` bit 1). */
  nurLesen: boolean;
  /** Object number of the field dictionary (internal, for filling). */
  objekt: number;
}

/** What the office keeps and shares as a file: its forms and its own fields. */
export interface FormSheetCollectionData {
  format: typeof FORM_SHEET_FORMAT;
  formblaetter: FormSheet[];
  eigeneFelder: DataField[];
}

/** The forms an award (one Gewerk's Vergabe) needs, and what was ticked. */
export interface AwardFolder {
  /** Ids of the forms that belong to this award, in order. */
  formblaetter: string[];
  /** Ticked by a person: form id → when, and the values it was ticked with. */
  abgehakt: Record<string, { am: string; fingerabdruck: string }>;
}
