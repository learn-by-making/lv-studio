import { z } from 'zod';

/**
 * The `.gbn` project format. Every change here bumps SCHEMA_VERSION and ships a
 * migration in @lv-studio/core, because a saved project outlives the app build
 * that wrote it.
 */
export const SCHEMA_VERSION = 'gbn/24' as const;

/** Fields of a position a planner may override by hand. */
export const overridableFields = ['shortText', 'longText', 'quantity'] as const;
export const OverridableField = z.enum(overridableFields);
export type OverridableField = z.infer<typeof OverridableField>;

/** An opening in a room: a door (`door`) or a window (`window`), with its area in m². */
export const Opening = z.object({
  kind: z.enum(['door', 'window']),
  area: z.number().nullable(),
});
export type Opening = z.infer<typeof Opening>;

/** Where an opening came from. Shown in the breakdown, never guessed. */
export const openingSources = ['raumbuch', 'tuerliste', 'ifc'] as const;
export const OpeningSource = z.enum(openingSources);
export type OpeningSource = z.infer<typeof OpeningSource>;

/**
 * An opening as an object of the building model, rather than a number on one
 * room.
 *
 * `rooms` is what makes relation quantities possible: a door between 1.02 and
 * 1.03 is one object that both rooms know about. One entry means the other
 * side is unknown — a room book writes „T 2,15" without saying where the door
 * leads — and that is a missing value, not an outside wall. Nothing infers the
 * second room.
 *
 * `width` and `height` are nullable for the same reason: a room book gives an
 * area, a door list gives dimensions, and the area may be the only thing there
 * is. Working to a door frame needs the width; without it the position is
 * skipped with a reason, like every other missing input.
 */
export const BuildingOpening = z.object({
  /** Stable within the project: `T01`, or derived from the room it came from. */
  id: z.string(),
  kind: z.enum(['door', 'window']),
  /** Clear width in m. */
  width: z.number().nullable(),
  /** Clear height in m. */
  height: z.number().nullable(),
  /** Area in m², as written or as width × height. */
  area: z.number().nullable(),
  /** The rooms this opening belongs to: one when the other side is unknown. */
  rooms: z.array(z.string()),
  source: OpeningSource,
  /** Door type as written in the source, e.g. `Holztür`. Informational. */
  type: z.string(),
  /**
   * Wall thickness at the opening in m, as the door list writes it (gbn/15). Missing stays missing:
   * a reveal is never sized by a guessed wall.
   */
  wallThickness: z.number().nullable().optional(),
  /**
   * The frame type as written („Umfassungszarge“, „Blockzarge“, gbn/15). Text only: what a frame
   * type means for the painter's reveal is an ATV question (docs/open-questions-gaeb.md).
   */
  frame: z.string().optional(),
});
export type BuildingOpening = z.infer<typeof BuildingOpening>;

/** Which part of a room a fixture sits in. Decides which trade it belongs to. */
export const components = ['boden', 'wand', 'decke'] as const;
export const Component = z.enum(components);
export type Component = z.infer<typeof Component>;

/**
 * A fixture in a room: floor drain, access panel, duct outlet.
 *
 * One room and one component, unlike an opening — a floor drain is in the
 * floor of exactly one room, and that is what attaches it to the right trade.
 * Modelling it as an opening with an empty second room would be a lie every
 * later rule would have to work around.
 *
 * `kind` is the word the source wrote, not an enum: the list of things that can
 * sit in a floor is open, and an enum would quietly drop whatever is not in it.
 */
export const Fixture = z.object({
  id: z.string(),
  /** As written in the source, e.g. `Bodeneinlauf`. */
  kind: z.string(),
  room: z.string(),
  component: Component,
  /** How many of them, where the source counts rather than lists. */
  count: z.number(),
  /** Area it takes up in m², where that is known. Null is not zero. */
  area: z.number().nullable(),
  note: z.string(),
});
export type Fixture = z.infer<typeof Fixture>;

/**
 * One room as read from the source list. Numeric fields are nullable on
 * purpose: a missing clear height must surface as a warning, not as a zero.
 */
export const Room = z.object({
  /** Stable id within the project; equals `number` unless that was duplicated. */
  id: z.string(),
  /** Room number as written in the source. */
  number: z.string(),
  name: z.string(),
  storey: z.string(),
  /** Floor area in m². */
  floorArea: z.number().nullable(),
  /** Room perimeter in m. */
  perimeter: z.number().nullable(),
  /** Clear height in m. */
  height: z.number().nullable(),
  finishFloor: z.string(),
  finishWall: z.string(),
  finishCeiling: z.string(),
  finishSkirting: z.string(),
  /** Openings as written in the source, kept for traceability. */
  openingsRaw: z.string(),
  openings: z.array(Opening),
  usage: z.string(),
  note: z.string(),
  /**
   * Construction section as the list names it, e.g. `BA2` (gbn/13). Absent when the list has
   * no such column — never guessed from the note. Carried into the breakdown rows.
   */
  section: z.string().optional(),
});
export type Room = z.infer<typeof Room>;

/**
 * What the subject of a breakdown row is.
 *
 * A row about a door
 * in a column headed „Raum" is mislabelled, and the breakdown is the one
 * screen whose whole job is being checkable.
 *
 * `bauteil` (gbn/9) is a component that is neither room nor opening: a
 * façade or a wall, e.g. one row per façade of a Gerüst quantity.
 */
export const subjectKinds = ['raum', 'tuer', 'einbau', 'bauteil'] as const;
export const SubjectKind = z.enum(subjectKinds);
export type SubjectKind = z.infer<typeof SubjectKind>;

/** One row of the quantity breakdown: what it is about, and what it contributes. */
export const Contribution = z.object({
  /**
   * What this row is about. `raum` for every surface quantity, `tuer` for a
   * relation quantity whose subject is an opening, `einbau` for a fixture,
   * `bauteil` for a façade or wall (gbn/9).
   */
  subjectKind: SubjectKind.default('raum'),
  /** The subject's id: a room number, or a door number. */
  roomId: z.string(),
  /** The subject's name, and for a door the rooms it connects. */
  roomName: z.string(),
  storey: z.string(),
  floorArea: z.number().nullable(),
  perimeter: z.number().nullable(),
  height: z.number().nullable(),
  /** Height actually used, after trade-specific adjustments (e.g. above a suspended ceiling). */
  effectiveHeight: z.number().nullable(),
  /** Quantity before deductions. */
  base: z.number(),
  /** Deducted amount. */
  deduction: z.number(),
  /** Resulting quantity for this row. */
  quantity: z.number(),
  /**
   * The model component this row was measured from, e.g. an IFC GlobalId (gbn/13). Lets an
   * outside tool tie a position's share to a component (4D: component → Vorgang → week). Absent
   * where the row is not about one component (a room of a room list).
   */
  elementId: z.string().optional(),
  /** Construction section the row belongs to, e.g. `BA2` (gbn/13) — costs per section. */
  section: z.string().optional(),
  /**
   * Further properties of the row as the source named them (gbn/13), passed through unchanged:
   * `{ "System": "Sprinkler", "Seite": "Süd" }`. Read by nobody here; never interpreted.
   */
  properties: z.record(z.string(), z.string()).optional(),
});
export type Contribution = z.infer<typeof Contribution>;

/** A manual value, with everything needed to explain and undo it. */
export const Override = z.object({
  value: z.union([z.string(), z.number()]),
  /** The generated value this replaced, so it can be reset and compared. */
  original: z.union([z.string(), z.number()]),
  /** ISO timestamp. */
  date: z.string(),
  reason: z.string(),
});
export type Override = z.infer<typeof Override>;

/** A source update produced a new value where a manual one exists. The planner decides. */
export const Conflict = z.object({
  source: z.union([z.string(), z.number()]),
  manual: z.union([z.string(), z.number()]),
});
export type Conflict = z.infer<typeof Conflict>;

/** The generated (source) values of a position, before any manual change. */
export const PositionSource = z.object({
  shortText: z.string(),
  /**
   * May hold references to other positions by key (`{{Pos:<key>}}`, NE11.1, unreleased `gbn/24`): read
   * through `resolveTextRefs` / `withResolvedTextRefs` (`text-ref.ts`), never shown as stored.
   */
  longText: z.string(),
  quantity: z.number(),
});
export type PositionSource = z.infer<typeof PositionSource>;

/**
 * What kind of position this is (gbn/7, widened in gbn/11).
 *
 * With quantity and price: `normal` (Grundposition), `bedarf` (+ `mitGp`),
 * `wahl` (+ `wahlGruppe`, `wahlRolle`), `zulage` (+ `zulageZu`). Stundenlohn
 * is no kind of its own (gbn/12): the planner makes it a Grund- or a
 * Bedarfsposition. Without quantity and price, but with an OZ:
 * `ausfuehrungsbeschreibung` (other positions point to it with
 * `ausfuehrungWie`). A text between positions, placed in the LV order without position
 * semantics: `text` (one kind of text, NE1b.1, 10.12.2026: what was the Vortext, kind
 * `dokument`, is a `text` too; in GAEB a `Remark`, the Hinweistext).
 *
 * Stored on the position because it is the planner's decision about the
 * tender, not a fact of the source: a regeneration keeps it like a manual value.
 * It is **not** written to GAEB yet — the exporter is unvalidated and the
 * element for it is an open question (docs/open-questions-gaeb.md) — and every
 * export that leaves it out says so, by kind.
 */
export const positionKinds = [
  'normal',
  'bedarf',
  'wahl',
  'zulage',
  'ausfuehrungsbeschreibung',
  'text',
] as const;
export const PositionKind = z.enum(positionKinds);
export type PositionKind = z.infer<typeof PositionKind>;

/**
 * The role of a Wahlposition in its group (gbn/11): `grund` is the one priced
 * into the total, `alternativ` the one offered instead and kept out of it.
 * Absent: nobody said — the position counts in the total and the
 * quality check reports the group.
 */
export const alternativeRoles = ['grund', 'alternativ'] as const;
export const AlternativeRole = z.enum(alternativeRoles);
export type AlternativeRole = z.infer<typeof AlternativeRole>;

/**
 * A manual unit price (gbn/8): the EP's counterpart of `Override`.
 *
 * `Position.unitPrice` stays the **effective** price every consumer reads (PDF,
 * GAEB, totals, the apps) — this records where it came from: the value that was
 * there before (`original`, `null` when there was none), the reason and the
 * moment. A price is not an `OverridableField`, because it has no generated
 * source value of the same kind: a generator's price is the planner's own
 * entry (`settings.prices`), an imported one is the file's. Adding it to
 * `overridableFields` would have changed the shape of every override map the
 * apps read.
 */
export const ManualPrice = z.object({
  value: z.number(),
  /** The price this replaced; `null` when the position had none. */
  original: z.number().nullable(),
  /** ISO timestamp. */
  date: z.string(),
  reason: z.string(),
});
export type ManualPrice = z.infer<typeof ManualPrice>;

/**
 * The price underneath a manual EP moved (a regeneration with another price,
 * or a changed billing unit), or a re-import brought a different price. The
 * planner decides; nothing is overwritten.
 */
export const PriceConflict = z.object({
  /** The price the source says now (`null`: none, e.g. after a unit change). */
  source: z.number().nullable(),
  /** The manual price standing in its way. */
  manual: z.number(),
  /** Why it is a conflict, in German, where it is not just „Quelle anders". */
  reason: z.string().optional(),
});
export type PriceConflict = z.infer<typeof PriceConflict>;

/** A planner's deletion of a position: it stays „entfernt" and a regeneration does not bring it back. */
export const Deletion = z.object({
  /** ISO timestamp. */
  at: z.string(),
  reason: z.string().optional(),
});
export type Deletion = z.infer<typeof Deletion>;

/**
 * The value fields of a position a Prüfmarke can sit on (gbn/21): the ones the LV grid shows as
 * values. Named like the position's own fields, as `ManualChange.field` names them.
 */
export const checkMarkFields = ['quantity', 'unitPrice', 'shortText', 'longText', 'unit'] as const;
export const CheckMarkField = z.enum(checkMarkFields);
export type CheckMarkField = z.infer<typeof CheckMarkField>;

/** The kinds of Prüfmarke the app sets itself (gbn/22); stored values stay German. */
export const checkMarkKinds = ['duplikat'] as const;
export const CheckMarkKind = z.enum(checkMarkKinds);
export type CheckMarkKind = z.infer<typeof CheckMarkKind>;

/**
 * A Prüfmarke set by hand (gbn/21): „!“ on a position or on one of its values — a reminder to check
 * it later, with an optional note. Internal: no GAEB file, PDF or CSV carries it.
 *
 * A mark is a reminder, never a value: it changes no quantity, price or text, locks nothing and
 * makes nothing „nicht aktuell“. Dealt with, it is `done` with its moment and stays readable; it
 * can also be removed. Every step writes one log line.
 */
export const CheckMark = z.object({
  /** Unique within its position (`m1`, `m2` …). */
  id: z.string(),
  /** The value the mark is about; absent: the whole position. */
  field: CheckMarkField.optional(),
  /** The planner's note (Hinweis, offener Punkt, Zettel); absent when none was written. */
  note: z.string().optional(),
  /** ISO timestamp: when it was set. */
  at: z.string(),
  /** Dealt with („erledigt“), with its moment. Absent: open. */
  done: z.object({ at: z.string() }).optional(),
  /**
   * What set the mark, where not the planner by hand (gbn/22). `duplikat`: the position was made by
   * copying or duplicating; the mark goes by itself with the first change of the position. Absent:
   * set by hand.
   */
  kind: CheckMarkKind.optional(),
});
export type CheckMark = z.infer<typeof CheckMark>;

export const Position = z.object({
  /** Stable key, unique per project. Generated positions use `<module>:<definition>`. */
  key: z.string(),
  oz: z.string(),
  /** The key of the Gliederungspunkt the position stands in (its OZ without the position part). */
  title: z.string(),
  unit: z.string(),
  source: PositionSource,
  /** Unit price in €, `null` when no price is known. Never defaulted to 0. */
  unitPrice: z.number().nullable(),
  contributions: z.array(Contribution),
  /** Rooms that matched but could not be calculated (e.g. height missing). */
  skipped: z.array(z.string()),
  /** The calculation path, in words, e.g. "Wandfläche = Umfang × Höhe − Öffnungen > 2,50 m²". */
  formula: z.string(),
  overrides: z.partialRecord(OverridableField, Override),
  unlocked: z.partialRecord(OverridableField, z.boolean()),
  conflicts: z.partialRecord(OverridableField, Conflict),
  /** What the last source update changed, for the "changed" badge and the log. */
  changes: z.partialRecord(
    OverridableField,
    z.object({ from: z.union([z.string(), z.number()]), to: z.union([z.string(), z.number()]) }),
  ),
  flags: z.object({
    isNew: z.boolean().optional(),
    isChanged: z.boolean().optional(),
    isRemoved: z.boolean().optional(),
  }),
  /** Created by hand or imported from GAEB: freely editable, no lock. */
  manual: z.boolean().optional(),
  /** Id of the module that generated it. Absent for manual positions. */
  module: z.string().optional(),
  /** Positionsart; absent reads as `normal` (Grundposition). */
  kind: PositionKind.optional(),
  /** The group of a Wahlposition („A"), so alternatives can be read together. */
  alternativeGroup: z.string().optional(),
  /**
   * The Positionsart the generator proposed (gbn/10, an own block's rule).
   * `art` is the effective one; where it differs from this, the planner set
   * it and a regeneration keeps the planner's. Absent: the generator said
   * nothing, so any `art` is the planner's.
   */
  kindSource: z
    .object({
      kind: PositionKind,
      alternativeGroup: z.string().optional(),
      alternativeRole: AlternativeRole.optional(),
      withTotal: z.boolean().optional(),
    })
    .optional(),
  /**
   * The generator's Positionsart changed under one the planner set (gbn/10).
   * Nothing is overwritten; setting the Positionsart again decides it.
   */
  kindConflict: z.object({ source: PositionKind, manual: PositionKind }).optional(),
  /** The role of a Wahlposition in its group (gbn/11). Only with `art: 'wahl'`. */
  alternativeRole: AlternativeRole.optional(),
  /**
   * Bedarfsposition mit (`true`) or ohne (`false`) Gesamtpreis (gbn/11). Only
   * with `art: 'bedarf'`. Ohne GP: the line total is not formed and never
   * enters a sum. Absent reads as mit GP — how every Bedarfsposition counted
   * before gbn/11; the migration states it on every one.
   */
  withTotal: z.boolean().optional(),
  /**
   * The key of the position this Zulage is a surcharge to (gbn/11). A key,
   * not an OZ, so it survives renumbering and moves; shown as the base's
   * current OZ. A key that points nowhere is reported by the quality check.
   */
  addOnTo: z.string().optional(),
  /**
   * „Ausführung wie AB …": the key of an Ausführungsbeschreibung this
   * position refers to (gbn/11). A key for the same reason as `zulageZu`.
   */
  executionAs: z.string().optional(),
  /**
   * The OZ and title were set by the planner (moved, renumbered). A
   * regeneration keeps them instead of the generator's numbering, so a
   * generated position keeps its source link wherever it was moved to.
   */
  ozSet: z.boolean().optional(),
  /** Deleted by the planner. Set together with `flags.isRemoved`. */
  deleted: Deletion.optional(),
  /**
   * The quantity is **missing** (gbn/8): the source had none — a GAEB file
   * without `<Qty>`, a position taken from a template. `source.quantity` then
   * holds 0 as the data model's placeholder and must not be read as a
   * quantity: `quantityMissing()` answers, `totalOf()` is `null`, sums count it as
   * „ohne Menge". A manual quantity ends it.
   */
  quantityMissing: z.boolean().optional(),
  /** A manual unit price with original, reason and timestamp (gbn/8). */
  manualPrice: ManualPrice.optional(),
  /** The price underneath a manual one moved; the planner decides (gbn/8). */
  priceConflict: PriceConflict.optional(),
  /**
   * Prüfmarken set by hand (gbn/21), open and done, in the order they were set. Part of the
   * planner's layer: a regeneration and an undo step carry them. Absent: none.
   */
  marks: z.array(CheckMark).optional(),
});
export type Position = z.infer<typeof Position>;

/**
 * A Gliederungspunkt (gbn/23: one to four levels, no level names). Its key is its whole path as
 * the OZ writes it (`1`, `1.02`, `1.02.03`): the depth is the number of parts, the parent the key
 * without its last part. It holds either Gliederungspunkte (and texts beside them, `OutlineText`)
 * or positions (and the text kinds among them), never both: `headingContent()` answers which.
 * What was the Los is the top level.
 */
export const Title = z.object({
  /** The whole key, e.g. "1.02". */
  key: z.string(),
  name: z.string(),
  /**
   * The generator's key for this title when the planner renumbered or moved
   * it, so new generated positions of that title still land here (gbn/7).
   */
  origin: z.string().optional(),
  /** Inserted by hand: kept even while it holds no position. */
  manual: z.boolean().optional(),
});
export type Title = z.infer<typeof Title>;

/**
 * A text beside Gliederungspunkte (gbn/23): it has no OZ and is no position. It stands among the
 * Gliederungspunkte of `parent` (absent: the top level, so `slot` 0 there is the start of the LV),
 * after `slot` of them; texts with the same parent and slot keep their order in the list. A text
 * among positions stays a position of kind `text`.
 */
export const OutlineText = z.object({
  /** Unique in the LV (`t1`, `t2` …); stays when keys are renumbered. */
  id: z.string(),
  /** The key of the Gliederungspunkt it stands in; absent: the top level. */
  parent: z.string().optional(),
  /** How many of the parent's Gliederungspunkte stand before it. */
  slot: z.number().int().nonnegative(),
  /** The text: paragraphs separated by an empty line. */
  text: z.string(),
});
export type OutlineText = z.infer<typeof OutlineText>;

export const logKinds = [
  'import',
  'mapping',
  'generation',
  'unlock',
  'edit',
  'reset',
  'update',
  'export',
  'copy',
] as const;
export const LogKind = z.enum(logKinds);
export type LogKind = z.infer<typeof LogKind>;

/** A row of a log detail table (update diffs, conflict decisions). */
export const LogDetailRow = z.object({
  kind: z.string(),
  subject: z.string(),
  before: z.string(),
  after: z.string(),
});

export const LogEntry = z.object({
  id: z.number(),
  /** ISO timestamp. */
  ts: z.string(),
  kind: LogKind,
  text: z.string(),
  /** Optional expandable detail, e.g. the room and position diff of an update. */
  details: z
    .object({
      sections: z.array(z.object({ title: z.string(), rows: z.array(LogDetailRow) })),
    })
    .optional(),
});
export type LogEntry = z.infer<typeof LogEntry>;

/** One line of the manual-change history, kept even when the value is replaced later. */
export const ManualChange = z.object({
  id: z.number(),
  ts: z.string(),
  positionKey: z.string(),
  oz: z.string(),
  field: OverridableField,
  from: z.union([z.string(), z.number()]),
  to: z.union([z.string(), z.number()]),
  reason: z.string(),
  /** 'active' while the override stands; otherwise why it ended. */
  status: z.string(),
});
export type ManualChange = z.infer<typeof ManualChange>;

/** How a source column was matched to a field. Drives the confidence badge. */
export const confidences = ['high', 'medium', 'low', 'none', 'manual', 'profile'] as const;
export const Confidence = z.enum(confidences);
export type Confidence = z.infer<typeof Confidence>;

export const ColumnMapping = z.object({
  column: z.string(),
  /** Target field key, or `''` for a column kept as extra information. */
  field: z.string(),
  confidence: Confidence,
});
export type ColumnMapping = z.infer<typeof ColumnMapping>;

/* ---------- provenance of the files a project produced and consumed ---------- */

/**
 * Why a produced file exists — and therefore how long it must be kept.
 *
 * The distinction is not bookkeeping. A file that went out or entered a
 * round trip is **evidence**: regenerating it later would produce a different
 * file, because rules get confirmed, values get edited and generators improve.
 */
export const outputPurposes = ['arbeitsstand', 'versendet', 'schnittstelle'] as const;
export const OutputPurpose = z.enum(outputPurposes);
export type OutputPurpose = z.infer<typeof OutputPurpose>;

/** Just enough of a position to answer "what changed since". */
export const PositionFingerprint = z.object({
  oz: z.string(),
  quantity: z.number(),
  unit: z.string(),
  shortText: z.string(),
});
export type PositionFingerprint = z.infer<typeof PositionFingerprint>;

/** The project state a file was produced from. */
export const OutputOrigin = z.object({
  sourceFile: z.string(),
  sourceRevision: z.number(),
  /** How many rule values were still unconfirmed at the time. */
  unconfirmedRules: z.number(),
  manualValues: z.number(),
  openConflicts: z.number(),
  positions: z.array(PositionFingerprint),
});
export type OutputOrigin = z.infer<typeof OutputOrigin>;

export const OutputRecord = z.object({
  id: z.string(),
  fileName: z.string(),
  /**
   * The folder inside the project folder it was written to (since the linked project
   * folder `<Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>` or `…/Mengenermittlung`; older records name
   * `ausgang`, `versendet` or `schnittstelle`, read as written), or `null` when it only went to
   * downloads.
   */
  folder: z.string().nullable(),
  purpose: OutputPurpose,
  /** What kind of file: `x83`, `x82`, `csv`, `vorlage`, … */
  kind: z.string(),
  createdAt: z.string(),
  /** Who it went to — only for `versendet`. */
  recipient: z.string().optional(),
  /** Which tool it is meant for — only for `schnittstelle`. */
  tool: z.string().optional(),
  /** SHA-256 of the bytes written, so the file can be verified later. */
  checksum: z.string(),
  byteLength: z.number(),
  origin: OutputOrigin,
  /** Set when the planner marked an existing file as sent, with the moment. */
  sentAt: z.string().optional(),
});
export type OutputRecord = z.infer<typeof OutputRecord>;

export const InputRecord = z.object({
  id: z.string(),
  fileName: z.string(),
  kind: z.string(),
  importedAt: z.string(),
  checksum: z.string(),
  byteLength: z.number(),
  /** The output this file is the answer to, for round trips. */
  answerTo: z.string().optional(),
});
export type InputRecord = z.infer<typeof InputRecord>;

/**
 * A table as a reader hands it over: one header row plus data rows.
 *
 * The common shape between the importer and whatever consumes it — a CSV, a
 * sheet of a workbook and a markup summary all arrive like this, so nothing
 * downstream needs to know where the rows came from.
 */
export const SourceTable = z.object({
  header: z.array(z.string()),
  rows: z.array(z.array(z.string())),
  /**
   * The 1-based line of the file each row came from, when the reader knows it
   * (a header block above the table, blank lines left out). Optional: a table
   * built by hand has none, and a consumer then counts from the header.
   */
  lines: z.array(z.number()).optional(),
});
export type SourceTable = z.infer<typeof SourceTable>;

/* ---------- Stände: the versions of an imported input (gbn/19) ---------- */

/**
 * The sources whose data a Spur keeps in **one slot each** (gbn/19): the room list
 * (`Project.rooms`), the door list (`Project.openings` from `tuerliste`, file in
 * `workState.doors`), the fixtures (`Project.fixtures`, `workState.fixtures`), the free list of
 * „Listen → LV“ (`workState.list`), the component list of the Mengenfächer (`workState.fans`) and
 * the IFC model (`workState.bim`; the model itself is never stored). A new import replaces the slot,
 * so the kind alone names the source — no block instance owns these slots, and none is invented.
 */
export const slotSourceKinds = ['raumliste', 'tuerliste', 'einbauten', 'liste', 'mengenfaecher', 'ifc'] as const;
export const SlotSourceKind = z.enum(slotSourceKinds);
export type SlotSourceKind = z.infer<typeof SlotSourceKind>;

/**
 * Which source a Stand belongs to (gbn/19), addressed the way the project addresses the data today:
 * a slot kind, or a block's file (`workState.blockFiles`, keyed by block instance id, one file per
 * name in that block). A block that holds exactly one file (`holdsOneFile` on its definition in
 * `@lv-studio/workflow`: a new file replaces the old one whatever its name) is one source: `file` is
 * absent, and the name is the Stand's `fileName` — a renamed new version is a new Stand, not a new
 * source.
 */
export const SourceRef = z.discriminatedUnion('kind', [
  z.object({ kind: SlotSourceKind }),
  z.object({
    kind: z.literal('bausteindatei'),
    /** The block instance id the file is kept under. */
    block: z.string(),
    /** The file's name in that block; absent for a block that holds one file. */
    file: z.string().optional(),
  }),
]);
export type SourceRef = z.infer<typeof SourceRef>;

/**
 * The copy of a Stand's file in the project folder (gbn/20): which file in the folder this version
 * is. `path` is relative inside the project folder with forward slashes — the same string as the
 * Ablage manifest's `pfad`; nothing absolute and no folder name is stored. `sha256` is the hash of
 * the **bytes that were copied**, not the Stand's `checksum` (IFC and GAEB are hashed as read text),
 * so a check against the folder compares like with like. `size` is the copy's size in bytes.
 */
export const StandFile = z.object({
  path: z
    .string()
    .min(1)
    .refine(
      (p) => !p.startsWith('/') && !p.includes('\\') && !/^[A-Za-z]:/.test(p) && !p.split('/').includes('..'),
      'Pfad nicht relativ im Projektordner',
    ),
  sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
  size: z.number().int().nonnegative(),
});
export type StandFile = z.infer<typeof StandFile>;

/**
 * One Stand of a source (gbn/19): one loaded version of an input, as the planner had it.
 *
 * The data of the **active** Stand stays where it always was (`rooms`, `openings`, `fixtures`, the
 * list table in the working state, the block's files); a Stand records where it came from, and keeps
 * the read table where there is one. No raw bytes. Every fact is optional because older projects did
 * not record it: a missing load time, checksum or size stays **absent**, never an invented value.
 */
export const SourceStand = z.object({
  id: z.string(),
  source: SourceRef,
  /** The Stand whose data the project holds now. At most one per source. */
  active: z.boolean(),
  /** ISO time the file was loaded. Absent where no record says it. */
  loadedAt: z.string().optional(),
  /** The file's name as loaded. Absent where the project does not know it. */
  fileName: z.string().optional(),
  /** SHA-256 of the file's bytes, hex. */
  checksum: z.string().optional(),
  /** The file's size in bytes. */
  size: z.number().optional(),
  /** The date of the content as the planner states it (ISO date), next to the loading day. */
  contentDate: z.string().optional(),
  /** The table as read from the file: header and text rows, before any mapping. */
  table: SourceTable.optional(),
  /**
   * The mapping used: column → field (`ColumnMapping[]`, room list and free list), or the
   * Mengenfächer's component mapping (an object, owned by `packages/mengenfaecher`).
   */
  mapping: z.union([z.array(ColumnMapping), z.record(z.string(), z.unknown())]).optional(),
  /**
   * The free list only (`liste`): the id of the list kind the mapping names fields of (`ListKind.id`
   * in `@lv-studio/list-lv`). A mapping without its kind cannot be read back without guessing.
   */
  listKind: z.string().optional(),
  /**
   * The link to the copy in the project folder (gbn/20); absent for a Stand loaded without a
   * connected folder and for every Stand older than gbn/20. A link that is not one (no relative
   * path, no SHA-256, no size) is dropped on reading rather than refusing the project: the version
   * then shows „nicht im Ordner“, which is what it is.
   */
  file: StandFile.optional().catch(undefined),
});
export type SourceStand = z.infer<typeof SourceStand>;

/** Do two references name the same source? A block's one file (no `file`) is not one of its named files. */
export function sameSource(a: SourceRef, b: SourceRef): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'bausteindatei' && b.kind === 'bausteindatei') return a.block === b.block && (a.file ?? null) === (b.file ?? null);
  return true;
}

/** The active Stand of a source, if there is one. */
export function activeStand(stands: readonly SourceStand[], source: SourceRef): SourceStand | undefined {
  return stands.find((s) => s.active && sameSource(s.source, source));
}

/**
 * One side of an undo step: the titles, the order of the positions and the
 * positions that differ between the two sides. Only those are stored, so a
 * bounded undo stack in the project file stays small (gbn/7).
 */
export const LvState = z.object({
  titles: z.array(Title),
  order: z.array(z.string()),
  positions: z.array(Position),
  /** The texts beside Gliederungspunkte (gbn/23); absent: none. */
  outlineTexts: z.array(OutlineText).optional(),
});
export type LvState = z.infer<typeof LvState>;

export const HistoryEntry = z.object({
  label: z.string(),
  /** ISO timestamp. */
  at: z.string(),
  before: LvState,
  after: LvState,
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;

/** The undo and redo stack of the LV's manual layer, kept with the project. */
export const History = z.object({
  undo: z.array(HistoryEntry),
  redo: z.array(HistoryEntry),
});
export type History = z.infer<typeof History>;

/* ---------- Stände of an LV (gbn/24) ---------- */

/**
 * A position as it stood in a Stand of the LV (gbn/24): the values that leave the house, already
 * read through the planner's layer (a manual text or quantity is the value here), with the key that
 * pairs it with the position of today. Not the breakdown, the overrides or the log: a Stand is what
 * the LV said, not how it came about.
 */
export const StandPosition = z.object({
  key: z.string(),
  oz: z.string(),
  /** The key of the Gliederungspunkt it stood in. */
  title: z.string(),
  /** Positionsart; absent reads as `normal`. */
  kind: PositionKind.optional(),
  shortText: z.string(),
  longText: z.string(),
  unit: z.string(),
  /** `null`: no quantity (missing, or a kind without one). Never 0 for missing. */
  quantity: z.number().nullable(),
  /** `null`: no price. */
  unitPrice: z.number().nullable(),
  addOnTo: z.string().optional(),
  executionAs: z.string().optional(),
  withTotal: z.boolean().optional(),
  alternativeGroup: z.string().optional(),
  alternativeRole: AlternativeRole.optional(),
});
export type StandPosition = z.infer<typeof StandPosition>;

/** How a Stand of the LV arose: saved by hand („Stand sichern“) or at „LV ausgeben“. Stored German. */
export const lvStandOrigins = ['von-hand', 'lv-ausgeben'] as const;
export const LvStandOrigin = z.enum(lvStandOrigins);
export type LvStandOrigin = z.infer<typeof LvStandOrigin>;

/**
 * A Stand of an LV (gbn/24, decision 0071): the LV of one LV block as it was at a moment, kept in the
 * project and never changed afterwards. Keyed by the LV block's report id (`wf-x/id`), never by kind:
 * every LV block may keep Stände of its own.
 */
export const LvStand = z.object({
  /** Unique in the project (`s1`, `s2` …). */
  id: z.string(),
  /** The report id of the LV block whose LV this is. */
  block: z.string(),
  name: z.string(),
  /** ISO timestamp. */
  at: z.string(),
  origin: LvStandOrigin,
  /** At „LV ausgeben“: the file written, where one was. */
  file: z.string().optional(),
  titles: z.array(Title),
  /** Texts beside Gliederungspunkte; absent: none. */
  outlineTexts: z.array(OutlineText).optional(),
  positions: z.array(StandPosition),
});
export type LvStand = z.infer<typeof LvStand>;

/**
 * The manual layer of an LV block that is not the main LV (gbn/24, NE10): its LV as the planner has
 * it (Gliederungspunkte, texts beside them, positions with their values by hand, conflicts and
 * marks), with its own undo stack and record of manual changes. Keyed by the LV block's report id
 * (`wf-x/id`), never by kind: every LV block, a Teil-LV too, is a Hauptbaustein. The main LV
 * (`mainLvBlock`) keeps its layer where it always was, in `titles`, `positions`, `outlineTexts`,
 * `history` and `manualHistory` of the project.
 */
export const LvLayer = z.object({
  /** The report id of the LV block. */
  block: z.string(),
  titles: z.array(Title),
  /** Texts beside Gliederungspunkte; absent: none. */
  outlineTexts: z.array(OutlineText).optional(),
  positions: z.array(Position),
  /** Undo and redo of this LV's manual layer; absent: none yet. */
  history: History.optional(),
  /** The record of its manual changes; absent: none yet. */
  manualHistory: z.array(ManualChange).optional(),
});
export type LvLayer = z.infer<typeof LvLayer>;

/**
 * Which LV block's layer stands in the project's own LV fields while the planner works in a Teil-LV
 * (NE10): `block` is held there, the main LV's layer (`main`) waits among the `lvLayers`. Only in the
 * open session; a written project never carries it (`releaseLvLayer`).
 */
export const LvHeld = z.object({ block: z.string(), main: z.string() });
export type LvHeld = z.infer<typeof LvHeld>;

/**
 * The text of a Hauptbaustein of texts (NE12.5: Vorbemerkungen, Projektbeschreibung), by the block's report id
 * (`wf-x/id`), once the planner wrote there: a run never overwrites it. `source` is the text of its source (the
 * Vorbemerkungen's own blocks, the Projektangaben) when the planner last took or confirmed it; a source that
 * moved since is said on the block's page, never taken over by itself. The text may carry formatting and
 * fields (`rich-text.ts`).
 */
export const BlockText = z.object({
  block: z.string(),
  text: z.string(),
  source: z.string().optional(),
});
export type BlockText = z.infer<typeof BlockText>;

export const Project = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  name: z.string(),
  /** Module that produced the positions, e.g. "flaechen". */
  module: z.string().optional(),
  /** Source file name, shown in the UI and in the log. */
  sourceFile: z.string().optional(),
  /**
   * The project's master data: what is built, for whom, by when.
   *
   * A free record rather than a fixed object, because the fields are the
   * Projektbeschreibung block's business and not the file format's. What the
   * format guarantees is that whatever was entered survives being saved —
   * including a field a later version added and this one does not know.
   */
  info: z.record(z.string(), z.string()).default({}),
  /** Which revision of the source list is loaded, for update diffs. */
  sourceRevision: z.number().default(1),
  rooms: z.array(Room).default([]),
  /**
   * The building model's openings, with their room references.
   *
   * Separate from `Room.openings`, which stays the per-room view the area
   * deductions use. This list is what relation rules read.
   */
  openings: z.array(BuildingOpening).default([]),
  /** The building model's fixtures: what sits in a floor, wall or ceiling. */
  fixtures: z.array(Fixture).default([]),
  mapping: z.array(ColumnMapping).default([]),
  /** Module settings as stored in the project: rules, prices, templates. */
  settings: z.record(z.string(), z.unknown()).default({}),
  titles: z.array(Title).default([]),
  /** Texts beside Gliederungspunkte and at the start of the LV, without OZ (gbn/23); absent: none. */
  outlineTexts: z.array(OutlineText).optional(),
  positions: z.array(Position).default([]),
  log: z.array(LogEntry).default([]),
  manualHistory: z.array(ManualChange).default([]),
  /** Files this project consumed and produced. */
  inputs: z.array(InputRecord).default([]),
  outputs: z.array(OutputRecord).default([]),
  /**
   * The working state of the blocks that is not the LV: notes, services,
   * catalogue, check rules, list tables, door and fixture lists, unconfirmed
   * source values (gbn/7). Opaque here — each block's package owns its shape,
   * and app-state folds it in and out (`arbeitsstandAus`). Without it a Spur
   * switch or a save lost them.
   */
  workState: z.record(z.string(), z.unknown()).default({}),
  /** Undo / redo of the manual layer (gbn/7). Bounded; the log stays the record. */
  history: History.default({ undo: [], redo: [] }),
  /** The Stände of the imported inputs, per source (gbn/19). The active one's data is above. */
  stands: z.array(SourceStand).default([]),
  /** The Stände of the LVs (gbn/24), per LV block, oldest first; absent: none. Never changed once taken. */
  lvStands: z.array(LvStand).optional(),
  /** The manual layers of the LV blocks besides the main LV (gbn/24, NE10), by report id; absent: none. */
  lvLayers: z.array(LvLayer).optional(),
  /** The texts the planner wrote in a Hauptbaustein of texts (gbn/24, NE12.5), by report id; absent: none. */
  blockTexts: z.array(BlockText).optional(),
  /** In the open session only: the Teil-LV whose layer stands above (NE10). Never written. */
  lvHeld: LvHeld.optional(),
});
export type Project = z.infer<typeof Project>;

export function emptyProject(name: string): Project {
  return {
    schemaVersion: SCHEMA_VERSION,
    name,
    info: {},
    sourceRevision: 1,
    rooms: [],
    openings: [],
    fixtures: [],
    mapping: [],
    settings: {},
    titles: [],
    positions: [],
    log: [],
    manualHistory: [],
    inputs: [],
    outputs: [],
    workState: {},
    history: { undo: [], redo: [] },
    stands: [],
  };
}
