/**
 * The PDF tool's tip box while a PDF is open, the same in `pdf-werkzeug.html` and in LV-Studio's page: it reads
 * the session (mode, tool, the scale of what is calibrated now, the chosen marking's kind, the list's view, unsaved
 * markings, „Vergleichen“ and its step, whether there is something to write into a PDF, how many of the PDF's own
 * annotations are listed, whether the working copy of the pages was changed), takes from the host what only the host knows (whether „Markierungen“ and the „Werkzeugkasten“ are
 * shown: a dock window alone, a view of the pane under the plan in LV-Studio), asks `planTipContext` for the keys
 * and draws `TipBox` with the layout's tips and words. A shared part: no class, no colour, no word of its own.
 *
 * Nothing while the PDF is still read or failed: the start tips („PDF öffnen …“) belong to the host's empty page.
 */
import { foreignToList, type MarkupKind } from '@lv-studio/plaene';
import { useDesign } from '../../controls/design-core.js';
import { TipBox, type TipStore } from '../../controls/tips.js';
import { planTipContext } from './plan-tips.js';
import { type MarkingsView, type PlanMode, type PlanSession, type PlanState, type PlanTool, usePlan } from './session.js';

export interface PlanTipBoxProps {
  session: PlanSession;
  /** The list „Markierungen“ is shown (the window; in LV-Studio the pane on „Markierungen“). */
  markingsShown: boolean;
  /** The „Werkzeugkasten“ is shown. */
  toolboxShown: boolean;
  /** The tips' state; this browser's by default. */
  store?: TipStore;
}

/**
 * Whether the scale that measures now is confirmed: the chosen region's on the page shown (while one is chosen,
 * „Maßstab kalibrieren“ calibrates it), else the page's. The scale under the pointer is left out on purpose: the tip
 * would change with every move of the mouse.
 */
function scaleConfirmed(session: PlanSession): boolean {
  const region = session.calibrationTarget();
  if (region) return region.kalibrierung?.bestaetigt === true;
  return session.markings.calibrations.get(session.get().page)?.bestaetigt === true;
}

/** How many of the PDF's own annotations the two windows list „aus der PDF“ now. */
const foreignListed = (s: PlanState): number => (s.foreign ? foreignToList(s.foreign, s.history.present, 'kommentare').length + foreignToList(s.foreign, s.history.present, 'markierungen').length : 0);

/** The kind of the chosen marking, or `null`. */
const selectedKindOf = (s: PlanState): MarkupKind | null => (s.selected ? (s.history.present.markups.find((m) => m.id === s.selected)?.art ?? null) : null);

export function PlanTipBox({ session, markingsShown, toolboxShown, store }: PlanTipBoxProps) {
  const { texts } = useDesign();
  const open = usePlan(session, (s) => s.doc !== null && s.error === null) === true;
  const mode = usePlan(session, (s) => s.mode) as PlanMode;
  const tool = usePlan(session, (s) => s.tool) as PlanTool;
  const confirmed = usePlan(session, () => scaleConfirmed(session)) === true;
  const selectedKind = usePlan(session, selectedKindOf) ?? null;
  const markingsView = usePlan(session, (s) => s.markingsView) as MarkingsView;
  const unsaved = usePlan(session, () => session.unsaved()) === true;
  const compare = usePlan(session, (s) => s.compare?.step ?? null) ?? null;
  const marked = usePlan(session, (s) => s.history.present.markups.length + s.history.present.comments.length > 0) === true;
  const foreign = usePlan(session, foreignListed) ?? 0;
  const pagesChanged = usePlan(session, (s) => s.history.present.pagePlan !== undefined) === true;
  const naming = usePlan(session, (s) => (s.naming ? (s.naming.step === 'liste' ? ('liste' as const) : ('feld' as const)) : null)) ?? null;
  // „Schwärzen“: the summary shown for the marks of now, or marks pending
  const redact = usePlan(session, (s) => (s.redact.check && s.redact.check.marks === s.history.present.redactions ? ('pruefen' as const) : (s.history.present.redactions?.length ?? 0) > 0 ? ('vorgemerkt' as const) : null)) ?? null;
  // „Gleiche finden“: the frame drawn, or the proposals (searched or shown)
  const symbolSearch = usePlan(session, (s) => (s.symbolSearch ? (s.symbolSearch.step === 'rahmen' ? ('rahmen' as const) : ('vorschlaege' as const)) : null)) ?? null;
  // „Raum per Klick“: waiting for a click, or a proposal shown
  const room = usePlan(session, (s) => (s.tool === 'flaeche' && s.shape === 'raum' && s.room ? (s.room.ergebnis?.ok ? ('vorschlag' as const) : ('klick' as const)) : null)) ?? null;
  // „Text erkennen“ (PW15): ready only with the host's recognition on a page without text; recognised in either host
  const capable = session.recognitionCapability() !== null;
  const recognition =
    usePlan(session, (s) =>
      s.history.present.recognised?.some((r) => r.seite === s.page) ? ('erkannt' as const) : capable && s.recognition.textless?.includes(s.page) ? ('bereit' as const) : null,
    ) ?? null;
  if (!open) return null;
  const context = planTipContext({ open, mode, tool, scaleConfirmed: confirmed, selectedKind, markingsShown, markingsView, toolboxShown, unsaved, compare, marked, foreign, pagesChanged, naming, redact, symbolSearch, room, recognition });
  return <TipBox tips={texts.planTips} context={context} words={texts.tips} {...(store ? { store } : {})} />;
}
