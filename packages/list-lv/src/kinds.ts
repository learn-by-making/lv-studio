/**
 * What kinds of list this module knows, and what it expects in each.
 *
 * Listen → LV takes **any** list: windows, doors, fittings, furniture,
 * signage — whatever an office keeps as a table. So a kind is only a
 * **preset**: a few fields with their synonyms and a starting text. No kind
 * brings logic of its own, and every column a kind does not name is still
 * usable as a free column (see `listColumns()` in `generate.ts`).
 *
 * Recognition is a proposal, never a decision. A list that matches no kind is
 * still usable: the columns get mapped by hand and the texts are written once.
 * What recognition buys is that a *known* kind arrives with its texts already
 * attached to the right fields.
 */

/** What a field is for. Decides how it may be used, not what it is called. */
export type FieldRole =
  /** The row's identity, e.g. a window number. One per kind. */
  | 'id'
  /** Free description that groups rows but is not a technical property. */
  | 'label'
  /** A technical property: part of what makes two rows the same position. */
  | 'property'
  /** A dimension in mm or m. Formatted and compared as a number. */
  | 'dimension'
  /** A count. Multiplies the position quantity instead of grouping it. */
  | 'count'
  /** Carried along, never part of the position's identity. */
  | 'note';

export interface ListField {
  key: string;
  label: string;
  role: FieldRole;
  /** Spellings seen in the wild. The first one is the canonical heading. */
  synonyms: string[];
}

export interface ListKind {
  id: string;
  label: string;
  /** What the resulting positions are called, e.g. „Fenster". */
  subject: string;
  fields: ListField[];
  /**
   * Headings typical for this kind that it has **no field** for. They only
   * help recognise the list; the columns themselves arrive as free columns.
   */
  hints?: string[];
  /** Short text template, with `{feld}` and `{feld? Text}` placeholders. */
  shortText: string;
  /** Long text, one line per statement. A line with an empty field is dropped. */
  longText: string;
}

/**
 * Doors — a plain preset: number, place, type, material, size.
 *
 * Everything else a door list carries (fire rating, hardware, surface …)
 * arrives as free columns under the file's own headings, like in any other
 * list. The planner decides which of them make two doors the same position.
 */
const DOORS: ListKind = {
  id: 'tueren',
  label: 'Türliste',
  subject: 'Türen',
  shortText: '{typ} {material}, {breite} × {hoehe} mm',
  longText: ['{typ} aus {material}.', 'Rohbaumaß: {breite} × {hoehe} mm.'].join('\n'),
  hints: [
    'Brandschutz',
    'Feuerschutz',
    'Rauchschutz',
    'Schallschutz',
    'Rw',
    'Einbruchschutz',
    'Zarge',
    'Oberfläche',
    'Schloss',
    'Drücker',
    'Zylinder',
    'Panik',
    'Türschließer',
    'Obentürschließer',
    'Türblatt',
  ],
  fields: [
    {
      key: 'nummer',
      label: 'Türnummer',
      role: 'id',
      synonyms: ['Tür-Nr.', 'Türnummer', 'Tür Nr', 'Nr.', 'Nr', 'Kennung', 'Pos.', 'Lfd. Nr.'],
    },
    {
      key: 'geschoss',
      label: 'Geschoss',
      role: 'label',
      synonyms: ['Geschoss', 'Etage', 'Ebene', 'Stockwerk', 'Geschoß'],
    },
    {
      key: 'raum',
      label: 'Raum',
      role: 'label',
      synonyms: ['Raum', 'Raumname', 'Raumbezeichnung', 'Nutzung', 'Zimmer'],
    },
    {
      key: 'typ',
      label: 'Türtyp',
      role: 'property',
      synonyms: ['Türtyp', 'Typ', 'Türart', 'Bauart', 'Art'],
    },
    {
      key: 'material',
      label: 'Material',
      role: 'property',
      synonyms: ['Material', 'Werkstoff', 'Blattmaterial'],
    },
    {
      key: 'breite',
      label: 'Breite',
      role: 'dimension',
      synonyms: ['Breite', 'B', 'Lichte Breite', 'Rohbaumaß B', 'BRM B', 'Türbreite'],
    },
    {
      key: 'hoehe',
      label: 'Höhe',
      role: 'dimension',
      synonyms: ['Höhe', 'H', 'Lichte Höhe', 'Rohbaumaß H', 'BRM H', 'Türhöhe'],
    },
    {
      key: 'anzahl',
      label: 'Anzahl',
      role: 'count',
      synonyms: ['Anzahl', 'Stück', 'Stk', 'Menge'],
    },
    {
      key: 'bemerkung',
      label: 'Bemerkung',
      role: 'note',
      synonyms: ['Bemerkung', 'Anmerkung', 'Hinweis', 'Kommentar', 'Notiz'],
    },
  ],
};

/** Windows — a preset with the properties a window list usually has. */
const WINDOWS: ListKind = {
  id: 'fenster',
  label: 'Fensterliste',
  subject: 'Fenster',
  shortText: '{typ} {material}, {breite} × {hoehe} mm{verglasung? , }{verglasung}',
  longText: [
    '{typ} aus {material}.',
    'Rohbaumaß: {breite} × {hoehe} mm.',
    'Verglasung: {verglasung}.',
    'Öffnungsart: {oeffnungsart}.',
    'Schallschutz: Rw = {schallschutz} dB.',
    'Einbruchschutz: {einbruchschutz}.',
    'Beschlag: {beschlag}.',
    'Sonnenschutz: {sonnenschutz}.',
    'Bemerkung: {bemerkung}.',
  ].join('\n'),
  fields: [
    {
      key: 'nummer',
      label: 'Fensternummer',
      role: 'id',
      synonyms: ['Fenster-Nr.', 'Fensternummer', 'Nr.', 'Nr', 'Pos.', 'Kennung'],
    },
    {
      key: 'geschoss',
      label: 'Geschoss',
      role: 'label',
      synonyms: ['Geschoss', 'Etage', 'Ebene', 'Geschoß'],
    },
    { key: 'raum', label: 'Raum', role: 'label', synonyms: ['Raum', 'Raumbezeichnung', 'Nutzung'] },
    {
      key: 'typ',
      label: 'Fenstertyp',
      role: 'property',
      synonyms: ['Fenstertyp', 'Typ', 'Fensterart', 'Bauart'],
    },
    {
      key: 'material',
      label: 'Material',
      role: 'property',
      synonyms: ['Material', 'Rahmenmaterial', 'Werkstoff', 'Profil'],
    },
    {
      key: 'breite',
      label: 'Breite',
      role: 'dimension',
      synonyms: ['Breite', 'B', 'Rohbaumaß B', 'Fensterbreite'],
    },
    {
      key: 'hoehe',
      label: 'Höhe',
      role: 'dimension',
      synonyms: ['Höhe', 'H', 'Rohbaumaß H', 'Fensterhöhe'],
    },
    {
      key: 'anzahl',
      label: 'Anzahl',
      role: 'count',
      synonyms: ['Anzahl', 'Stück', 'Stk', 'Menge'],
    },
    {
      key: 'verglasung',
      label: 'Verglasung',
      role: 'property',
      synonyms: ['Verglasung', 'Glas', 'Glasaufbau', 'Isolierglas'],
    },
    {
      key: 'oeffnungsart',
      label: 'Öffnungsart',
      role: 'property',
      synonyms: ['Öffnungsart', 'Öffnung', 'Dreh-Kipp', 'Flügel'],
    },
    {
      key: 'schallschutz',
      label: 'Schallschutz',
      role: 'property',
      synonyms: ['Schallschutz', 'Rw', 'dB'],
    },
    {
      key: 'einbruchschutz',
      label: 'Einbruchschutz',
      role: 'property',
      synonyms: ['Einbruchschutz', 'RC', 'WK'],
    },
    {
      key: 'beschlag',
      label: 'Beschlag',
      role: 'property',
      synonyms: ['Beschlag', 'Griff', 'Fenstergriff', 'Olive'],
    },
    {
      key: 'sonnenschutz',
      label: 'Sonnenschutz',
      role: 'property',
      synonyms: ['Sonnenschutz', 'Raffstore', 'Jalousie', 'Rollladen', 'Markise'],
    },
    {
      key: 'bemerkung',
      label: 'Bemerkung',
      role: 'note',
      synonyms: ['Bemerkung', 'Anmerkung', 'Hinweis'],
    },
  ],
};

/**
 * A list nobody recognised.
 *
 * Not an error: an office's own equipment schedule matches nothing and is
 * still perfectly usable. The columns are mapped by hand, the texts written
 * once, and the result is a normal LV. What is missing is only the head start.
 */
const GENERIC: ListKind = {
  id: 'frei',
  label: 'Freie Liste',
  subject: 'Positionen',
  shortText: '{bezeichnung}{typ? , }{typ}',
  longText: [
    '{bezeichnung}.',
    'Typ: {typ}.',
    'Material: {material}.',
    'Bemerkung: {bemerkung}.',
  ].join('\n'),
  fields: [
    {
      key: 'nummer',
      label: 'Nummer',
      role: 'id',
      synonyms: ['Nr.', 'Nr', 'Nummer', 'Pos.', 'Position', 'Kennung', 'Lfd. Nr.'],
    },
    {
      key: 'bezeichnung',
      label: 'Bezeichnung',
      role: 'property',
      synonyms: ['Bezeichnung', 'Benennung', 'Gegenstand', 'Leistung', 'Beschreibung'],
    },
    {
      key: 'typ',
      label: 'Typ',
      role: 'property',
      synonyms: ['Typ', 'Art', 'Ausführung', 'Variante'],
    },
    {
      key: 'material',
      label: 'Material',
      role: 'property',
      synonyms: ['Material', 'Werkstoff', 'Oberfläche'],
    },
    {
      key: 'raum',
      label: 'Raum',
      role: 'label',
      synonyms: ['Raum', 'Ort', 'Einbauort', 'Geschoss'],
    },
    {
      key: 'anzahl',
      label: 'Anzahl',
      role: 'count',
      synonyms: ['Anzahl', 'Stück', 'Stk', 'Menge'],
    },
    {
      key: 'bemerkung',
      label: 'Bemerkung',
      role: 'note',
      synonyms: ['Bemerkung', 'Anmerkung', 'Hinweis'],
    },
  ],
};

export const LIST_KINDS: readonly ListKind[] = [DOORS, WINDOWS, GENERIC];

export const GENERIC_KIND = GENERIC;

export function kindById(id: string): ListKind | undefined {
  return LIST_KINDS.find((kind) => kind.id === id);
}

export function fieldOf(kind: ListKind, key: string): ListField | undefined {
  return kind.fields.find((field) => field.key === key);
}

/**
 * The kind's own fields that make two rows the same position, by default.
 *
 * Properties and dimensions, never the id, the labels, the count or a note —
 * two windows that differ only in their number are one position with quantity
 * 2, and that is the whole point of generating an LV from a list. Free columns
 * join this default in `generateFromList()`; the planner can change all of it.
 */
export function identityFields(kind: ListKind): string[] {
  return kind.fields
    .filter((field) => field.role === 'property' || field.role === 'dimension')
    .map((field) => field.key);
}
