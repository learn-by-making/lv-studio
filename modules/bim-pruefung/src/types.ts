import type { ElementFilter } from '@lv-studio/bim';
import type { ConfirmableValue } from '@lv-studio/module-api';

/**
 * The shapes of a model check: rule instances, findings, the report.
 *
 * A rule *template* is code (`vorlagen.ts`); a rule *instance* is data — a
 * template with its parameters, a severity and an on/off switch — and a rule
 * set is a list of instances that travels as JSON. That split is the one
 * Solibri makes between its rule templates and its rulesets, and the one IDS
 * makes between facets and specifications.
 */

/**
 * How much a finding matters *to this rule set*.
 *
 * Solibri's Critical / Moderate / Low, in German. It belongs to the rule
 * instance, not to the finding: the same missing fire rating is critical for
 * „Übergabe an LV Türen" and irrelevant for a floor-covering takeoff. The
 * finding itself says only what it saw (`Befund`), never „falsch".
 */
export const SEVERITIES = ['kritisch', 'mittel', 'gering'] as const;
export type BimSeverity = (typeof SEVERITIES)[number];

export const RULE_TEMPLATE_IDS = [
  'eigenschaft',
  'werte',
  'raum',
  'konsistenz',
  'klassifikation',
  'lichte',
  'vergleich',
] as const;
export type RuleTemplateId = (typeof RULE_TEMPLATE_IDS)[number];

/** Which elements a rule is about: classes, then criteria through `selectElements()`. */
export interface Applicability {
  /** Upper case IFC classes, exact match (IDS entity facets match exactly, too). */
  klassen: string[];
  /** Criteria, judged by `judge()` and applied by `selectElements()` only. */
  auswahl?: ElementFilter[];
  /** Take elements the criteria could not judge („unklar") along. Off by default. */
  mitUnklaren?: boolean;
}

export interface PropertyParameter extends Applicability {
  /** An `ElementField.key`: `pset:Pset_DoorCommon.FireRating`, `attr:Name`, `qto:…`, `ctx:material`. */
  feld: string;
  /** `vorhanden` (IDS required) or `nichtVorhanden` (IDS prohibited). */
  erwartung?: 'vorhanden' | 'nichtVorhanden';
}

export type ValuesCondition =
  | {
      art: 'bereich';
      min?: number | null;
      max?: number | null;
      minInklusiv?: boolean;
      maxInklusiv?: boolean;
      /** `m`, `cm`, `mm`, `m²`, `m³`, or `''` for a plain number as written. */
      einheit: string;
    }
  | { art: 'liste'; werte: string[] }
  | { art: 'muster'; muster: string };

export interface ValuesParameter extends Applicability {
  feld: string;
  bedingung: ValuesCondition;
  /**
   * What an absent value is.
   *
   * `unklar` (default): nobody said anything — reported apart from deviations.
   * `fehlt`: the rule is also about presence (IDS `required` with a value).
   * `erlaubt`: absence is fine (IDS `optional`) — counted, not reported.
   */
  fehlend?: 'unklar' | 'fehlt' | 'erlaubt';
}

export interface RoomParameter {
  /** Room number: IfcSpace.Name, as `modules/bim` reads it. */
  nummerFeld?: string;
  nameFeld?: string;
  /** First field present counts. Base quantities, never the geometry set. */
  flaecheFelder?: string[];
  hoeheFelder?: string[];
  /**
   * Allowed deviation between declared area and outline area, in percent.
   * `value: null` = comparison not applied. Ships vorbelegt and unconfirmed.
   */
  flaechenToleranz?: ConfirmableValue;
}

export interface ConsistencyParameter {
  doppelteGlobalId?: boolean;
  /** GlobalIds that are not 22 characters long (default on, decision 0024). */
  ungueltigeGlobalId?: boolean;
  ohneGeschoss?: boolean;
  ohneName?: boolean;
  proxies?: boolean;
  /** Classes checked for containment and name. Default: `BAUTEIL_KLASSEN`. */
  klassen?: string[];
}

export interface ClassificationParameter extends Applicability {
  /** System name that must be present (case-insensitive); empty = any system. */
  system?: string;
  /** Pattern the identification must match, if given (anchored). */
  muster?: string;
}

export interface ClearanceParameter extends Applicability {
  breiteFeld?: string;
  hoeheFeld?: string;
  /** In metres. Ships `null` — not applied — on purpose. */
  minBreite?: ConfirmableValue;
  minHoehe?: ConfirmableValue;
}

export interface ComparisonParameter {
  /** Classes compared; empty or absent = every class both models have. */
  klassen?: string[];
  /** Fields compared; empty or absent = every field. */
  felder?: string[];
}

export type RuleParameter =
  | ({ vorlage: 'eigenschaft' } & PropertyParameter)
  | ({ vorlage: 'werte' } & ValuesParameter)
  | ({ vorlage: 'raum' } & RoomParameter)
  | ({ vorlage: 'konsistenz' } & ConsistencyParameter)
  | ({ vorlage: 'klassifikation' } & ClassificationParameter)
  | ({ vorlage: 'lichte' } & ClearanceParameter)
  | ({ vorlage: 'vergleich' } & ComparisonParameter);

export interface RuleInstance {
  /** Stable within the rule set; part of every finding key. */
  id: string;
  titel: string;
  schwere: BimSeverity;
  /** The rule's switch. Off is reported as „ausgeschaltet", never silently gone. */
  aktiv: boolean;
  parameter: RuleParameter;
}

/** What a finding saw. Deliberately no „falsch". */
export type BimFinding =
  | 'fehlt'
  | 'vorhanden'
  | 'abweichend'
  | 'unklar'
  | 'doppelt'
  | 'auffaellig'
  | 'neu'
  | 'entfernt'
  | 'geaendert';

export interface BimEvidence {
  label: string;
  value: string;
}

export interface ElementReference {
  globalId: string;
  /** `IfcDoor`. */
  klasse: string;
  name: string;
  geschoss: string;
}

export interface CheckResult {
  /** `regelId|GlobalId|feld` — stable across runs, carries the status. */
  schluessel: string;
  regelId: string;
  regelTitel: string;
  vorlage: RuleTemplateId;
  schwere: BimSeverity;
  befund: BimFinding;
  text: string;
  element: ElementReference;
  /** The field this is about, `''` for findings about the element as a whole. */
  feld: string;
  /** The value found, `null` when there was none. */
  wert: string | null;
  /** What the rule expects, in words. */
  erwartet: string;
  /** Never empty. */
  belege: BimEvidence[];
  /** Further elements involved (the other room with the same number). */
  weitere?: ElementReference[];
}

export interface Application {
  /** Elements of the classes. */
  gesamt: number;
  /** Elements the rule was applied to. */
  geprueft: number;
  /** Excluded by a criterion („nein"). */
  ausgeschlossen: number;
  /** Not judgeable by a criterion, left out unless `mitUnklaren`. */
  unklar: number;
  /** The criteria in words, from `selectElements()`. */
  auswahl: string;
}

export interface RuleRun {
  regelId: string;
  titel: string;
  vorlage: RuleTemplateId;
  schwere: BimSeverity;
  anwendung: Application;
  ergebnisse: number;
  /** Parts of the rule that did not apply (e.g. an empty threshold), with reasons. */
  hinweise: string[];
}

export interface NotRun {
  regelId: string;
  titel: string;
  grund: string;
}

export interface CheckReport {
  regelsatz: string;
  datei: string;
  /**
   * About the model, whichever rules ran: e.g. „GlobalId ungültig (23 statt 22
   * Zeichen) bei 16 Objekt(en)". Absent when there is nothing to say.
   */
  modellHinweise?: string[];
  ran: RuleRun[];
  notRun: NotRun[];
  ergebnisse: CheckResult[];
  /** By rule, then by severity — the tree Solibri's result view shows. */
  gruppen: {
    regelId: string;
    titel: string;
    schwere: BimSeverity;
    nachBefund: Partial<Record<BimFinding, CheckResult[]>>;
  }[];
  zaehler: {
    gesamt: number;
    nachSchwere: Record<BimSeverity, number>;
    nachBefund: Partial<Record<BimFinding, number>>;
  };
}
