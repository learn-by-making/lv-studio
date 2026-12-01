/**
 * AVA-Datenaustausch (decision 0046): what went to which AVA program, what came
 * back, and where each position stands between the two.
 *
 * Everything here is about *this app's* side of the exchange. Nothing in this
 * package claims how an AVA program behaves: the profile names are labels the
 * planner picks, and what an office learned about an import goes into
 * `AvaProfil.erfahrungen`, written by the office. The GAEB exporter and reader
 * are **not validated** (`docs/open-questions-gaeb.md`) and every result says
 * so.
 */
import type { GaebVersion } from '@lv-studio/gaeb';
import type { OzMask, PositionFingerprint, PositionKind } from '@lv-studio/lv-model';
import type { Meldung, ReimportOptions, ReimportComparison } from '@lv-studio/rueckimport';

export type { Meldung };

/** Format marker of the exchange log in `Projektstapel.werkzeuge.ava`. */
export const AVA_FORMAT = 'lvstudio-ava/1' as const;
/** Format marker of a profile file (the office's compatibility table, to carry to the next project). */
export const PROFILE_FORMAT = 'lvstudio-ava-profile/1' as const;

/**
 * Travels with every result that rests on the GAEB reader: the reader is our
 * own and tested with the files of one AVA program. The name is older than the sentence.
 */
export const DRAFT_HINT =
  'Gelesen mit dem eigenen GAEB-Leser; an Dateien aus einem AVA-Programm geprüft, an anderen nicht — Ergebnis prüfen.' as const;

/**
 * The sentence for every dispatch and every written GAEB file: every file the exporter writes
 * is valid against the XSD 3.3 in the tests and was read by one AVA program. The name is older
 * than the sentence.
 */
export const VIEWER_HINT =
  'GAEB gegen XSD 3.3 geprüft und in einem AVA-Programm ohne Fehler eingelesen, andere nicht geprüft — Datei vor dem Versand in der eigenen AVA kontrollieren.' as const;

export type AvaDirection = 'aus' | 'ein';

/** Exchange phases as people name them. Only 82/83 are written, only 82/84/86 are read. */
export const AVA_PHASES = ['X81', 'X82', 'X83', 'X84', 'X85', 'X86'] as const;
export type AvaPhase = (typeof AVA_PHASES)[number];

/** What the unvalidated exporter of `packages/gaeb` writes. */
export const WRITABLE_PHASES = ['X83', 'X82'] as const satisfies readonly AvaPhase[];
export type WritablePhase = (typeof WRITABLE_PHASES)[number];
/** What `packages/rueckimport` reads (83 carries no prices and is refused there). */
export const READABLE_PHASES = ['X82', 'X84', 'X86'] as const satisfies readonly AvaPhase[];

/**
 * The GAEB versions the exporter supports. `satisfies` ties the list to the
 * exporter's type: a version dropped there is a compile error here.
 */
export const EXPORTER_VERSIONS = ['3.2', '3.3'] as const satisfies readonly GaebVersion[];

/* ---------------------------------------------------------------- profiles */

/**
 * AVA program names — **labels only**. Nothing about their import behaviour is
 * claimed anywhere in this package; that is what `erfahrungen` is for.
 */
export const AVA_PROGRAMS = [
  'ORCA AVA',
  'California',
  'iTWO',
  'Nevaris',
  'RIB',
  'Sidoun',
  'andere',
] as const;
export type AvaProgram = (typeof AVA_PROGRAMS)[number];

/** One line of the office's compatibility table , written by the office. */
export interface Experience {
  id: string;
  /** When the import was tried (ISO date or timestamp, as entered). */
  am: string;
  wer: string;
  /** „Langtexte kamen an“, „OZ-Maske musste angepasst werden“ … — the office's words. */
  text: string;
  phase?: AvaPhase;
  gaebVersion?: string;
  /** The AVA program's own version, as the office writes it. */
  programmVersion?: string;
}

/**
 * Settings for one AVA program the office exchanges with. Settings only:
 * `gaebVersion` is chosen from what the exporter supports, `ozMaske` is used
 * for the Prüfliste (it is **not** written into the file — `BoQBkdn` is open
 * question 3), and there is no `zeichensatz` because the exporter has no choice
 * (it always writes UTF-8).
 */
export interface AvaProgramProfile {
  id: string;
  name: string;
  programm: AvaProgram;
  /** `null` = not chosen yet; a dispatch then asks for it. */
  gaebVersion: (typeof EXPORTER_VERSIONS)[number] | null;
  /** The phases the office exchanges with this program. Empty = not stated. */
  phasen: AvaPhase[];
  /** The OZ mask the office uses with this program, `null` = not stated. */
  ozMaske: OzMask | null;
  notizen: string;
  /** Ships empty. Only ever appended. */
  erfahrungen: Experience[];
}

/* ------------------------------------------------------------ fingerprints */

/**
 * `archive`'s fingerprint (OZ, Menge, Einheit, Kurztext) plus what a dispatch
 * to an AVA also has to answer for: Positionsart and the long text (as a hash).
 */
export interface AvaFingerprint extends PositionFingerprint {
  art: PositionKind;
  /** Hash of the normalised long text — only for comparing, not a checksum. */
  langtext: string;
  /** The quantity was missing (the 0 in `quantity` is a placeholder). */
  mengeFehlt: boolean;
}

/** The LV state a dispatch went out from (or an import was compared against). */
export interface LvVersion {
  /** SHA-256 over the canonical JSON of `positionen`. */
  pruefsumme: string;
  positionen: AvaFingerprint[];
  /** `lv`: from the LV in LV-Studio; `datei`: read back from a file sent earlier (reader unvalidated). */
  quelle: 'lv' | 'datei';
}

/* ------------------------------------------------- full content (0048) */

/** Format marker of the full content of an exchanged LV (the base of the three-way comparison). */
export const CONTENT_FORMAT = 'lvstudio-ava-inhalt/1' as const;

/**
 * One position as it was sent (or as a returned file had it) — everything the
 * three-way comparison needs, texts in full. Decision 0048 reverses 0046 §2
 * („no copy of every text per dispatch“): without the texts the planner
 * cannot see *what* the AVA changed, only *that* it did.
 */
export interface ContentPosition {
  oz: string;
  /** Position key in LV-Studio when sent; absent when the content was read from a file. */
  key?: string;
  /** Title part of the OZ. */
  titel: string;
  /**
   * Positionsart as a plain string (the kinds are being widened, 0047);
   * `null` = not known — our GAEB reader reads no kind from a file.
   */
  art: string | null;
  wahlGruppe?: string;
  kurztext: string;
  langtext: string;
  /** `textHash` of the long text — what a fingerprint-only dispatch can still compare. */
  langtextHash: string;
  /** `null` = missing (never 0). */
  menge: number | null;
  einheit: string;
  /** `null` = no price (X83 carries none). */
  ep: number | null;
  /** A generated position (quantity from sources) at the time it was sent. */
  erzeugt?: boolean;
}

/** The full content of an LV as exchanged with an AVA. */
export interface LvContent {
  format: typeof CONTENT_FORMAT;
  /** `lv`: from the LV in LV-Studio; `datei`: as our (unvalidated) reader read a file. */
  quelle: 'lv' | 'datei';
  titel: { key: string; name: string }[];
  positionen: ContentPosition[];
}

/** Which side's value is pre-selected in a conflict (0048). Nothing is applied without the planner. */
export type LeadingSystem = 'lvstudio' | 'ava' | 'nachVersand';
export const LEADING_SYSTEMS = [
  'lvstudio',
  'ava',
  'nachVersand',
] as const satisfies readonly LeadingSystem[];

export const LEADING_WORD: Readonly<Record<LeadingSystem, string>> = {
  lvstudio: 'LV-Studio führt',
  ava: 'die AVA führt',
  nachVersand: 'LV-Studio bis zum ersten Versand, danach die AVA',
};

/* -------------------------------------------------------------- the record */

export type DeviationField = 'EP' | 'Menge' | 'Einheit' | 'Kurztext' | 'Langtext';

/** What the AVA file said for one position, kept compact (texts as hashes). */
export interface ReturnValue {
  /** OZ of the LV position it was matched to (at import time). */
  oz: string;
  positionKey: string | null;
  ep: number | null;
  menge: number | null;
  einheit: string;
  /** Hash of the normalised short text, `null` when the file had none. */
  kurztext: string | null;
  langtext: string | null;
  bieterkommentar: boolean;
  /** Fields that differed from the LV at import time. */
  felder: DeviationField[];
}

/** The compact result of comparing a returned file with the LV. */
export interface Feedback {
  werte: ReturnValue[];
  /** OZ of the file without a match in the LV. */
  nurInDatei: string[];
  /** OZ of the LV the file does not contain. */
  nurImLv: string[];
  zahlen: ReimportComparison['zahlen'];
  bericht: Meldung[];
}

export type ReferenceCertainty = 'eindeutig' | 'nach Datum' | 'mehrdeutig' | 'keiner' | 'von Hand';

export interface ReferenceCandidate {
  exportId: string;
  /** Jaccard share of the OZ sets (title.position), 0…1. */
  ozAnteil: number;
  nameGleich: boolean;
  am: string;
}

/** Which dispatch an import answers. Ambiguity is reported, never decided silently. */
export interface AvaReference {
  exportId: string | null;
  sicherheit: ReferenceCertainty;
  grund: string;
  kandidaten: ReferenceCandidate[];
}

/** One exchange with an AVA, in either direction. Append-only. */
export interface ExchangeProcess {
  /** `ava-1`, `ava-2` … in recording order. */
  id: string;
  nr: number;
  richtung: AvaDirection;
  /** Profile id, `null` when the planner named none. */
  programm: string | null;
  /** File name as sent or received. */
  datei: string;
  phase: AvaPhase;
  gaebVersion: string | null;
  /** For `aus`: the LV state sent. For `ein`: the LV state the file was compared against. */
  lvFassung: LvVersion | null;
  /** SHA-256 of the file's bytes. */
  pruefsumme: string;
  bytes: number;
  am: string;
  wer: string;
  empfaenger?: string;
  anlass: string;
  gewerk: string | null;
  spur: string | null;
  /** Project / LV name as written into (or read from) the file. */
  lvName: string;
  /** For `ein`: the automatic answer to „which dispatch is this the answer to“. */
  bezug?: AvaReference;
  /** For `ein`: what the file said. */
  rueckmeldung?: Feedback;
  /** Id of the `OutputRecord` in the project, when the dispatch made one. */
  ausgabeId?: string;
  /** For `aus`: the files of the Austausch-Paket. */
  paket?: string[];
  /** Recorded after the fact (the file was sent before or outside this module). */
  nachgetragen?: boolean;
  /**
   * The full content (0048): for `aus` the LV as sent, for an `ein` read as
   * „bearbeitetes LV“ the file as read. Absent on records made before 0048 —
   * those allow only the fingerprint (`lvFassung`) as the base.
   */
  inhalt?: LvContent;
  /** For `ein`: read as an LV the AVA worked on (three-way comparison), not as a price return. */
  bearbeitet?: boolean;
  /**
   * The sentence of its direction (`gaebNoteFor`): `aus` the written file, `ein` the reader (290,
   * 776). A record from before holds the older sentence; the CSV asks `gaebNoteFor` again.
   */
  hinweis: string;
}

/** The GAEB sentence of a dispatch (`aus`, the exporter) or of a return (`ein`, the reader), 290/776. */
export function gaebNoteFor(direction: AvaDirection): string {
  return direction === 'aus' ? VIEWER_HINT : DRAFT_HINT;
}

/** The planner's own answer to „which dispatch“. The last one for an import wins. */
export interface AvaAssignment {
  importId: string;
  exportId: string | null;
  am: string;
  wer: string;
  grund: string;
}

/** That (and what) a returned file was applied — appended by `rueckimportAnwenden` through the store. */
export interface ApplicationNote {
  importId: string;
  am: string;
  wer: string;
  optionen: ReimportOptions;
  angewendet: number;
  konflikte: number;
  text: string;
  /** Per field what the planner decided in a three-way comparison (0048). */
  entscheidungen?: FieldDecision[];
}

/** „aus AVA übernommen“ / „LV-Studio behalten“ for one field of one position. */
export interface FieldDecision {
  oz: string;
  positionKey: string | null;
  /** `Menge`, `Langtext`, `OZ`, `Position`, `Titel` … */
  feld: string;
  wahl: 'ava' | 'lvstudio';
  /** The AVA's value, readable — so a later status can tell „still the value the planner refused“. */
  avaWert: string;
}

export interface AvaSettings {
  /** The Prüfliste stops a dispatch while a point is „auffällig“ — only when the planner wants it. */
  prueflisteBlockiert: boolean;
  /** Which system leads in a conflict (pre-selection only, 0048). Absent = `nachVersand`. */
  fuehrend?: LeadingSystem;
}

/** `Projektstapel.werkzeuge.ava`. */
export interface AvaProtocolData {
  format: typeof AVA_FORMAT;
  profile: AvaProgramProfile[];
  vorgaenge: ExchangeProcess[];
  zuordnungen: AvaAssignment[];
  anwendungen: ApplicationNote[];
  einstellungen: AvaSettings;
}

/** When and by whom. Nothing here reads a clock. */
export interface AvaWhen {
  jetzt: string;
  wer?: string;
}

export type AvaResult<T> = { ok: true; wert: T } | { ok: false; grund: string };
