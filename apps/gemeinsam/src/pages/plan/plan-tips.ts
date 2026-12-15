/**
 * The PDF tool's tips: which context keys the plan view is in now (`planTipContext`), and the anchors its parts
 * carry for the boxes (`PLAN_TIP_ANCHORS`). The tips themselves (German) are `TEXTS_PLAN_TIPS` in
 * `../texts-plan-tips.ts`; which one shows is the general model's answer (`controls/tips-model.ts`).
 *
 * Pure: it reads a plain object the host fills from its session (no session, no React), so the standalone tool and
 * LV-Studio's page hand in the same facts.
 */
import { type MarkupKind, redactionReleased } from '@lv-studio/plaene';
import type { MarkingsView, PlanMode, PlanTool } from './session.js';

/** What the plan view is in now, as far as its tips ask. */
export interface PlanTipInput {
  /** A PDF is open (shown, not only being read). */
  open: boolean;
  /** The host offers „Beispiel öffnen“ while nothing is open. */
  exampleOffered?: boolean;
  mode: PlanMode;
  tool: PlanTool;
  /** The scale of the page shown is confirmed. */
  scaleConfirmed: boolean;
  /** The kind of the chosen marking, or `null`. */
  selectedKind: MarkupKind | null;
  /** The list „Markierungen“ is shown (the window, or LV-Studio's pane on „Markierungen“). */
  markingsShown: boolean;
  markingsView: MarkingsView;
  /** The „Werkzeugkasten“ is shown. */
  toolboxShown: boolean;
  /** The PDF has markings or comments not saved in a marking file. */
  unsaved: boolean;
  /** „Vergleichen“ is shown: looking at the two pages, or aligning by points (`null` or missing: not). */
  compare?: 'ansehen' | 'ausrichten' | null;
  /** The PDF has markings or comments of the tool (so it can be saved as a PDF with markings). */
  marked?: boolean;
  /** How many of the PDF's own annotations are listed „aus der PDF“ (PW8). */
  foreign?: number;
  /** The working copy of the pages differs from the file (Seiten bearbeiten, PW10). */
  pagesChanged?: boolean;
  /** „Seiten benennen“ is open (PW11): a field of the title block is being drawn, or the list is shown (`null` or missing: not). */
  naming?: 'feld' | 'liste' | null;
  /** „Schwärzen“ (PW12): marks are pending, or the summary before saving is shown (`null` or missing: neither). */
  redact?: 'vorgemerkt' | 'pruefen' | null;
  /** „Gleiche finden“ (PW13): the frame is drawn, or the proposals are shown (also while they are searched); `null` or missing: closed. */
  symbolSearch?: 'rahmen' | 'vorschlaege' | null;
  /** „Raum per Klick“ (PW14): waiting for a click into a room, or a proposal shown; `null` or missing: not in that form. */
  room?: 'klick' | 'vorschlag' | null;
  /**
   * „Text erkennen“ (PW15): `bereit` only where the host can recognise and the page shown has no text of its own and none
   * recognised; `erkannt` where the page shown has recognised text (in either host: it may come from a marking file).
   * `null` or missing: neither.
   */
  recognition?: 'bereit' | 'erkannt' | null;
}

/** The tools that only look and choose: no tip of their own (the mode's tip says what they do). */
const PLAIN_TOOLS: readonly PlanTool[] = ['auswahl', 'verschieben', 'zoom'];

/** The kinds a height (Z) turns into a wall area or a volume, so „Zählt als“ has a choice. */
export const HEIGHT_KINDS: readonly MarkupKind[] = ['strecke', 'polylinie', 'umfang', 'flaeche'];

/**
 * The context keys now, ordered as the tips should come: what was just chosen first, what stands around last.
 *
 * - nothing open: `leer`, then `leer:beispiel` where the host offers the example;
 * - „Vergleichen“ shown: `vergleich:ausrichten` while aligning by points, then `vergleich`;
 * - „Seiten benennen“ open (PW11): `seiten:benennen:feld` while a field is drawn, then `seiten:benennen`;
 * - „Gleiche finden“ open (PW13): `symbolsuche:rahmen` while the frame is drawn, `symbolsuche:vorschlaege` with the
 *   proposals (before the tool's own tip);
 * - „Raum per Klick“ (PW14): `raum:klick` while it waits for a click into a room, `raum:vorschlag` with a proposal (before
 *   the tool's own tip);
 * - „Text erkennen“ (PW15): `texterkennung:bereit` on a page without text where the host can recognise (the key — and so
 *   the tip — exists only with the capability), `texterkennung:erkannt` on a page with recognised text;
 * - „Schwärzen“ (PW12): `schwaerzen:pruefen` while the summary before saving is shown, `schwaerzen:vorgemerkt` while
 *   marks are pending (after the tool's own tip); none of them, and no `werkzeug:schwaerzen`, while it is not released;
 * - in „Messen“ without a confirmed scale (and not calibrating): `massstab:fehlt`;
 * - a tool that draws or measures: `werkzeug:<tool>`;
 * - a chosen marking: `markierung:hoehe` (a kind with a height), then `markierung:gewaehlt`;
 * - annotations of the PDF listed „aus der PDF“: `aus-der-pdf`;
 * - the working copy of the pages changed (PW10): `seiten:arbeitskopie`;
 * - the mode: `modus:<mode>`;
 * - the Werkzeugkasten shown: `werkzeugkasten`;
 * - the list shown: `ansicht:<view>`, and with markings or comments to write `in-pdf`, then `bericht`;
 * - unsaved markings: `ungespeichert`.
 */
export function planTipContext(input: PlanTipInput): string[] {
  // „Schwärzen“ not released (`redactionReleased`): none of its keys can occur, so none of its tips shows
  const s = redactionReleased() ? input : { ...input, redact: null, tool: input.tool === 'schwaerzen' ? ('auswahl' as const) : input.tool };
  if (!s.open) return s.exampleOffered ? ['leer', 'leer:beispiel'] : ['leer'];
  const keys: string[] = [];
  if (s.compare === 'ausrichten') keys.push('vergleich:ausrichten');
  if (s.compare) keys.push('vergleich');
  if (s.naming === 'feld') keys.push('seiten:benennen:feld');
  if (s.naming) keys.push('seiten:benennen');
  if (s.symbolSearch === 'rahmen') keys.push('symbolsuche:rahmen');
  if (s.symbolSearch === 'vorschlaege') keys.push('symbolsuche:vorschlaege');
  if (s.room) keys.push(`raum:${s.room}`);
  if (s.recognition) keys.push(`texterkennung:${s.recognition}`);
  if (s.redact === 'pruefen') keys.push('schwaerzen:pruefen');
  if (s.mode === 'messen' && !s.scaleConfirmed && s.tool !== 'kalibrieren') keys.push('massstab:fehlt');
  if (!PLAIN_TOOLS.includes(s.tool)) keys.push(`werkzeug:${s.tool}`);
  if (s.redact) keys.push('schwaerzen:vorgemerkt');
  if (s.selectedKind !== null) {
    if (HEIGHT_KINDS.includes(s.selectedKind)) keys.push('markierung:hoehe');
    keys.push('markierung:gewaehlt');
  }
  if ((s.foreign ?? 0) > 0) keys.push('aus-der-pdf');
  if (s.pagesChanged) keys.push('seiten:arbeitskopie');
  keys.push(`modus:${s.mode}`);
  if (s.toolboxShown) keys.push('werkzeugkasten');
  if (s.markingsShown) keys.push(`ansicht:${s.markingsView}`);
  if (s.markingsShown && s.markingsView === 'liste' && s.marked) keys.push('in-pdf', 'bericht');
  if (s.unsaved) keys.push('ungespeichert');
  return keys;
}

/**
 * The anchors the plan view's tips point at, and the element that carries each as `data-tip-anchor` (wired in the
 * parts; a tip whose anchor is not on screen stands in the corner).
 */
export const PLAN_TIP_ANCHORS: Readonly<Record<string, string>> = {
  'pdf-oeffnen': 'the button „PDF öffnen …“ (standalone: the empty middle; LV-Studio: data-plan-open)',
  beispiel: 'the button „Beispiel öffnen“ of the empty middle',
  modi: 'the mode switch in the bar (the Segments of PlanBar)',
  massstab: 'the scale in the bar (data-plan-scale)',
  'werkzeug:<tool>': 'each tool of the strip (data-plan-tool), e.g. werkzeug:flaeche',
  'markierungen-ansicht': 'the switch Liste · Summen je Position · Spalten of PlanMarkings',
  'zaehlt-als': 'the field „Zählt als“ in PlanProperties',
  werkzeugkasten: 'the button „Als Werkzeug speichern“ in PlanToolbox',
  'markierungen-speichern': 'the save action (standalone: ToolActions save; LV-Studio: data-plan-action="speichern")',
  vergleichen: 'the button „Vergleichen“ in the bar (data-plan-compare-switch)',
  'pdf-mit-markierungen': 'the button „Als PDF mit Markierungen speichern“ in the bars of „Markierungen“ and „Kommentare“ (PlanPdfOut)',
  'aus-der-pdf': 'the annotations „aus der PDF“ under the lists of „Markierungen“ and „Kommentare“ (PlanForeign)',
  bericht: 'the button „Bericht (PDF)“ in the bars of „Markierungen“ and „Kommentare“ (PlanReport)',
  'seiten-bearbeiten': 'the pages with their actions in „Seiten“ (PlanPages; standalone: the window, LV-Studio: the column „Seiten“)',
  'seiten-benennen': 'the panel „Seiten benennen“ under the actions of „Seiten“ (PlanPageNames, in both hosts)',
  schwaerzen: 'the panel „Schwärzen“ under the bar of the plan (PlanRedaction, in PlanWorkspace of both hosts)',
  'gleiche-finden': 'the panel „Gleiche finden“ under the bar of the plan (PlanSymbolSearch, in PlanWorkspace of both hosts)',
  'raum-per-klick': 'the panel „Raum per Klick“ under the bar of the plan (PlanRoomSearch, in PlanWorkspace of both hosts)',
  texterkennung:
    'the panel „Texterkennung“ in „Seiten“ (PlanRecognition, in both hosts; drawn only with the host’s recognition or with recognised text, and the tips that name it come only then)',
};

/** Whether `anchor` is one of `PLAN_TIP_ANCHORS` (a tool's by its pattern). */
export const isPlanTipAnchor = (anchor: string): boolean => anchor in PLAN_TIP_ANCHORS || /^werkzeug:[a-z]+$/.test(anchor);
