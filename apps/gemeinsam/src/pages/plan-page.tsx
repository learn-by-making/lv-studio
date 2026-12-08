/**
 * The PDF tool inside LV-Studio („Einbau in LV-Studio“): the same
 * shared viewer as `lv-studio-pdf.html`, opened from the layout's tools. The viewer and pdf.js are
 * loaded only when this page is opened (`lazy`), so a layout that never shows a plan never parses
 * them. Markups stay in the page for now; keeping them in the project follows with
 * the block „Mengen aus PDF-Plan“.
 */
import { lazy, Suspense, useState } from 'react';
import { useDesign } from '../controls/design-core.js';

const PlanViewer = lazy(() => import('./plan-viewer.js').then((m) => ({ default: m.PlanViewer })));

export function PlanToolPage() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.planviewer;
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  return (
    <ui.Section title={t.pageTitle} lead={t.pageLead} data={{ 'data-plan-seite': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button
          kind="haupt"
          onClick={() =>
            services.chooseFile('.pdf,application/pdf', (f) => {
              void f.arrayBuffer().then((b) => setFile({ name: f.name, bytes: new Uint8Array(b) }));
            })
          }
        >
          {t.open}
        </ui.Button>
        {file ? <span className={classes.quiet}>{file.name}</span> : null}
      </ui.Row>
      {file ? (
        <Suspense fallback={<p className={classes.quiet}>{t.loads}</p>}>
          <PlanViewer key={file.name} bytes={file.bytes} name={file.name} />
        </Suspense>
      ) : (
        <p className={classes.quiet}>{t.noPlan}</p>
      )}
    </ui.Section>
  );
}
