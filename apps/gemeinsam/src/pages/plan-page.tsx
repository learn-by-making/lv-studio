/**
 * The PDF tool inside LV-Studio (the page `pdf-plan`, `AnsichtPDF`): the same shared parts as
 * `pdf-werkzeug.html` (`./plan/`), arranged for LV-Studio's middle — the bar with the open PDF, its
 * own undo, redo and the marking file (LV-Studio's undo in the top bar stays the LV's), the strip and
 * the plan, a column for the pages or the search that folds in and out, and the window „Markierungen“
 * below. While the page is shown, the frame's windows „Eigenschaften“ and „Gliederung“ show the
 * marking's properties and the layers (`PlanStudioProperties`, `PlanStudioLayers`, `usePlanShown`).
 *
 * The open PDFs live in `studioPlanDesk`, outside the page: leaving the page and opening it again
 * keeps them and their markings for this session. They are not stored in the project file (that would
 * need a new version of the project format); a marking file saves them by hand.
 *
 * The empty page offers „PDF öffnen …“ and the two examples of the tool alone: the example plan (`openExample`),
 * opened into the same desk as a PDF picked from disk — with its markings (counted as saved) and its tool set in
 * this browser's Werkzeugkasten —, and the set of seven plans to try „Seiten“ on (`openPagesExample`), never in the
 * project (no Ablage entry, no change, the project stays as saved). The switch „Tipps“ and the start tips stand there
 * too.
 *
 * A marking is not linked to an LV position for now (PF, 13 Dec 2026: the OZ shift during a takeoff), so the page reads
 * nothing of the open LV.
 */
import { lazy, Suspense, useEffect } from 'react';
import { LV_STUDIO_TEXTERKENNUNG } from '../controls/about.js';
import { useDesign } from '../controls/design-core.js';
import { Note } from '../controls/kit.js';
import { TipBox, TipsSwitch } from '../controls/tips.js';
import { PlanDesk, type PlanSession, useDesk } from './plan/session.js';

/** The empty page's tips: how to open a PDF, then the example. */
const EMPTY_TIPS = ['leer', 'leer:beispiel'] as const;

/**
 * The open PDFs of LV-Studio's PDF-Werkzeug, for the session. Without a text recognition, except in
 * `lv-studio-texterkennung.html`, whose entry hands one in (`studioPlanDesk.handRecognition`) before the first render.
 */
export const studioPlanDesk = new PlanDesk();

/**
 * LV-Studio's name: „LV-Studio mit Texterkennung“ when its PDF-Werkzeug has the text recognition (the file
 * `lv-studio-texterkennung.html`), as the PDF tool's second file names itself; „LV-Studio“ otherwise. The top bar, „Über“
 * and the page's title read it.
 */
export function studioProgramName(): string {
  return studioPlanDesk.recognition() ? LV_STUDIO_TEXTERKENNUNG : 'LV-Studio';
}

/**
 * Whether a PDF open in LV-Studio's PDF-Werkzeug has markings or comments not yet saved in a marking file:
 * they are not in the project, so the tab closing would lose them (the session asks then, as for the project).
 */
export function planWorkUnsaved(): boolean {
  return studioPlanDesk.get().sessions.some((s) => s.unsaved());
}

/** Whether the PDF tool is shown now (the frame's windows then show its parts). */
export function usePlanShown(): boolean {
  return useDesk(studioPlanDesk, (d) => d.shown > 0 && d.current !== null);
}

/** The session shown now, or `null`. */
function useCurrent(): PlanSession | null {
  const current = useDesk(studioPlanDesk, (d) => d.current);
  const sessions = useDesk(studioPlanDesk, (d) => d.sessions);
  return sessions.find((s) => s.id === current) ?? null;
}

// The parts and pdf.js load only when the page is opened, so a layout that never shows a plan never parses them.
const Parts = lazy(() => import('./plan/studio.js').then((m) => ({ default: m.StudioPlanParts })));
const Properties = lazy(() => import('./plan/properties.js').then((m) => ({ default: m.PlanProperties })));
const Layers = lazy(() => import('./plan/layers.js').then((m) => ({ default: m.PlanLayers })));

/** „Eigenschaften“ while the PDF tool is shown: the chosen marking, or the document. */
export function PlanStudioProperties() {
  const session = useCurrent();
  return (
    <Suspense fallback={null}>
      <Properties session={session} />
    </Suspense>
  );
}

/** „Gliederung“ while the PDF tool is shown: the layers of the PDF and of the markings. */
export function PlanStudioLayers() {
  const session = useCurrent();
  return (
    <Suspense fallback={null}>
      <Layers session={session} />
    </Suspense>
  );
}

/** The page `pdf-plan`. */
export function PlanToolPage() {
  const { texts, services } = useDesign();
  const t = texts.planviewer;
  const session = useCurrent();
  // While the page is shown, the frame's windows follow the tool.
  useEffect(() => {
    studioPlanDesk.showing(true);
    return () => studioPlanDesk.showing(false);
  }, []);
  const open = () =>
    services.chooseFile('.pdf,application/pdf', (f) => {
      void f.arrayBuffer().then((b) => studioPlanDesk.open(f.name, new Uint8Array(b)));
    });
  // the example as the tool alone opens it, into the desk (not the project); its generator loads only on the click
  const example = () =>
    void import('./plan/example.js').then(({ openExample }) => {
      const r = openExample(studioPlanDesk);
      services.reportMessage(t.exampleOpened(r.markings, r.toolSet, r.toolSetAdded));
    });
  const pagesExample = () =>
    void import('./plan/example.js').then(({ openPagesExample, EXAMPLE_PAGES_COUNT }) => {
      openPagesExample(studioPlanDesk);
      services.reportMessage(t.examplePagesOpened(EXAMPLE_PAGES_COUNT));
    });
  if (!session) {
    return (
      <section data-plan-page="leer" aria-label={t.title}>
        <Note>{t.noPlan}</Note>
        <div data-plan-page-actions="">
          {/* the kit's buttons, each with a tooltip that is not its name */}
          <button type="button" data-kit-button="primary" title={t.dropOrOpen} onClick={open} data-plan-open="" data-tip-anchor="pdf-oeffnen">
            {t.open}
          </button>
          <button type="button" data-kit-button="secondary" title={t.exampleTip} onClick={example} data-plan-example="" data-tip-anchor="beispiel">
            {t.example}
          </button>
          <button type="button" data-kit-button="secondary" title={t.examplePagesTip} onClick={pagesExample} data-plan-example="seiten">
            {t.examplePages}
          </button>
          <TipsSwitch words={texts.tips} />
        </div>
        <TipBox tips={texts.planTips} context={EMPTY_TIPS} words={texts.tips} />
      </section>
    );
  }
  return (
    <section data-plan-page="" aria-label={t.title}>
      <Suspense fallback={<Note>{t.loads}</Note>}>
        <Parts key={session.id} session={session} desk={studioPlanDesk} onOpen={open} />
      </Suspense>
    </section>
  );
}
