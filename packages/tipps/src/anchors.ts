import { ALL_PHASES, isOldLvKind, type PhaseKey, type TrackState } from '@lv-studio/stapel';

/**
 * Anchor keys (decision 0044 §2).
 *
 * An anchor names a thing on screen that a tip explains, independent of the
 * layout that draws it: `spur:mengen`, `schritt:mengen/quellen`,
 * `block:flaechengewerke`. A layout attaches the key to its element (a data
 * attribute, or simply the argument of `tipFor()`), and both layouts reach
 * the same text. The apps never write these strings by hand — `anchorFor`
 * builds them, so a typo is a compile error instead of a silent missing tip.
 */

export const ANCHOR_KINDS = [
  'spur',
  'schritt',
  'block',
  'ansicht',
  'schalter',
  'reiter',
  'status',
  'zustand',
  'lv',
  'werkzeug',
  'ki',
  'datei',
  'begriff',
  'hilfe',
] as const;

export type AnchorKind = (typeof ANCHOR_KINDS)[number];

/** `<art>:<name>` — the name may contain `/` (a step inside a Spur) and `-`. */
export type Anchor = `${AnchorKind}:${string}`;

/** Project views and the two working surfaces. Stapel, Matrix, Aufgaben, Projektnetz are Stapel's. */
export const VIEWS = [
  'stapel',
  'matrix',
  'aufgaben',
  'projektnetz',
  'lv',
  'baukasten',
  'werkzeuge',
  'hilfe',
] as const;
export type ViewName = (typeof VIEWS)[number];

/** Parts of the Stapel-Schalter (layout Stapel). */
export const SWITCH_PARTS = ['stapel', 'punkt', 'fahrplan', 'ebene'] as const;
export type SwitchPart = (typeof SWITCH_PARTS)[number];

/** Parts of the Reiter layout. */
export const REITER_PARTS = ['spuren', 'schritte', 'gewerk', 'lv-seite', 'layout'] as const;
export type ReiterPart = (typeof REITER_PARTS)[number];

/** Status words on positions and values (slug form). */
export const STATUS_WORDS = [
  'neu',
  'geaendert',
  'konflikt',
  'zu-bestaetigen',
  'entfernt',
  'ki-vorschlag',
  'fehlt',
] as const;
export type StatusWord = (typeof STATUS_WORDS)[number];

/** Spur states, in the slug form of `SpurZustand`. */
export const STATES: readonly TrackState[] = [
  'fehlt',
  'nachziehen',
  'zu tun',
  'wartet',
  'fertig',
  'nicht angelegt',
];

/** Things in and around the LV table. */
export const LV_PARTS = [
  'oz',
  'spalten',
  'tastatur',
  'sperre',
  'handwert',
  'positionsart',
  'oz-fest',
  'aus-quelle',
] as const;
export type LvPart = (typeof LV_PARTS)[number];

/** Project-level tools (both layouts list them under „Werkzeuge“). */
export const TOOLS = [
  'termine',
  'wandler',
  'pdfplan',
  'annahmen',
  'bim-pruefung',
  'ablage',
  'post',
  'produktmatrix',
  'preisdatenbank',
  'formblaetter',
  'abrechnung',
] as const;
export type Tool = (typeof TOOLS)[number];

/** The AI surfaces of 0038/0039. */
export const AI_PARTS = ['vorschlaege', 'chat', 'leitplanken', 'mcp-helfer', 'herkunft'] as const;
export type AiPart = (typeof AI_PARTS)[number];

/** File handling. */
export const FILE_PARTS = [
  'speichern',
  'lvstudio',
  'einlesen',
  'ablage',
  'kein-upload',
  'ausgeben',
] as const;
export type FilePart = (typeof FILE_PARTS)[number];

/** Concepts that have no single element but turn up in several places. */
export const TERMS = [
  'nachziehen',
  'hinweise',
  'notiz',
  'protokoll',
  'tipps',
  'eigener-baustein',
  'palette',
  'phasen',
  'baukasten-uebersicht',
  'knoten-parameter',
  'knoten-zustand',
  'referenz-lv',
  'indexkette',
] as const;
export type Term = (typeof TERMS)[number];

/** Chapters of the Hilfe page (see `hilfe.ts`). */
export const HELP_CHAPTER_IDS = [
  'arbeitsweise',
  'ansichten',
  'lv',
  'bausteine',
  'werkzeuge',
  'ki',
  'dateien',
] as const;
export type HelpChapterId = (typeof HELP_CHAPTER_IDS)[number];

/** „zu bestätigen“ → `zu-bestaetigen`, „Zu tun“ → `zu-tun`. */
export function anchorSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9/]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The old LV kind whose step `step` is (Mengen & Preise first); Mengen & Preise when none has it. */
function lvStepKind(step: string): PhaseKey {
  const kinds = ALL_PHASES.filter((p) => isOldLvKind(p.key)).sort((a, b) => (a.key === 'mengen' ? -1 : b.key === 'mengen' ? 1 : 0));
  return kinds.find((p) => p.steps.some((x) => x.id === step))?.key ?? 'mengen';
}

/** The only way the apps should build an anchor. */
export const anchorFor = {
  spur: (phase: PhaseKey): Anchor => `spur:${phase}`,
  /**
   * A step of a Spur. A step of the LV-Erstellung (`lvprojekt/4`, no steps of its own) is the step
   * of the old LV kind that has it, Mengen & Preise first, so its tip stays where it was.
   */
  schritt: (phase: PhaseKey, step: string): Anchor => `schritt:${phase === 'lv-erstellung' ? lvStepKind(step) : phase}/${step}`,
  /** A catalogue block id (the block's `definition`, not its instance id). */
  block: (id: string): Anchor => `block:${id}`,
  ansicht: (name: ViewName): Anchor => `ansicht:${name}`,
  schalter: (part: SwitchPart): Anchor => `schalter:${part}`,
  reiter: (part: ReiterPart): Anchor => `reiter:${part}`,
  /** Takes the slug or the display word („zu bestätigen“, „KI-Vorschlag“, „geändert“). */
  status: (word: StatusWord | string): Anchor => `status:${anchorSlug(word)}`,
  zustand: (state: TrackState): Anchor => `zustand:${anchorSlug(state)}`,
  lv: (part: LvPart): Anchor => `lv:${part}`,
  werkzeug: (tool: Tool): Anchor => `werkzeug:${tool}`,
  ki: (part: AiPart): Anchor => `ki:${part}`,
  datei: (part: FilePart): Anchor => `datei:${part}`,
  begriff: (term: Term): Anchor => `begriff:${term}`,
  hilfe: (chapter: HelpChapterId): Anchor => `hilfe:${chapter}`,
} as const;

/** Splits an anchor; `null` for a string that is not one. */
export function anchorParts(anchor: string): { kind: AnchorKind; name: string } | null {
  const i = anchor.indexOf(':');
  if (i <= 0) return null;
  const kind = anchor.slice(0, i);
  const name = anchor.slice(i + 1);
  if (!(ANCHOR_KINDS as readonly string[]).includes(kind) || name === '') return null;
  return { kind: kind as AnchorKind, name };
}

export function isAnchor(value: unknown): value is Anchor {
  return typeof value === 'string' && anchorParts(value) !== null;
}

/**
 * The DOM id of the hover text for an anchor, for `aria-describedby`.
 * Only [a-z0-9-], so it is a valid id and CSS selector; unique per anchor
 * (tested over the whole catalogue).
 */
export function tipDomId(anchor: string): string {
  return `tipp-${anchor
    .replace(/:/g, '--')
    .replace(/\//g, '__')
    .replace(/[^a-z0-9_-]/gi, '-')}`;
}

/** The DOM id of a first-visit popup (its title gets `${id}-titel` for `aria-labelledby`). */
export function popupDomId(anchor: string): string {
  return `${tipDomId(anchor)}-fenster`;
}
