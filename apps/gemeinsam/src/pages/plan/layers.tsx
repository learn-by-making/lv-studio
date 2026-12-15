/**
 * „Gliederung“ of the PDF tool, subject „Ebenen“: the PDF's own layers (its optional content, read by
 * pdf.js; hiding one draws the page anew without it) and the planner's marking layers, each shown or
 * hidden. The state is said by a sign (an eye, or the eye struck through) and a word in the switch's
 * name and tooltip („Grundriss ausblenden“), and a hidden row is marked `data-plan-layer-hidden`, so it
 * never rests on colour. A PDF without layers says so. A shared part: no class, no colour, no word.
 */
import { useDesign } from '../../controls/design-core.js';
import { FieldGroup, Note } from '../../controls/kit.js';
import { layersOf } from './markings.js';
import { EyeClosedSign, EyeSign } from './signs.js';
import { type PlanSession, type PlanState, usePlan } from './session.js';

function LayerRow({ name, shown, onToggle, meta, kind }: { name: string; shown: boolean; onToggle: () => void; meta?: string; kind: 'pdf' | 'markierung' }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const what = shown ? t.hideLayer(name) : t.showLayer(name);
  return (
    <div role="listitem" data-plan-layer={kind} data-plan-layer-hidden={shown ? undefined : ''}>
      <button type="button" data-plan-layer-switch="" aria-pressed={shown} aria-label={what} title={what} onClick={onToggle}>
        {shown ? <EyeSign /> : <EyeClosedSign />}
      </button>
      <span data-plan-layer-name="">{name}</span>
      {shown ? null : <span data-plan-layer-state="">{t.layerHidden}</span>}
      {meta ? <span data-plan-layer-meta="">{meta}</span> : null}
    </div>
  );
}

export function PlanLayers({ session }: { session: PlanSession | null }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const st = usePlan(session, (s) => s);
  if (!session || !st) return <Note data={{ 'data-plan-layers': 'leer' }}>{t.noDocument}</Note>;
  const markups = st.history.present.markups;
  const layers = layersOf(markups);
  return (
    <div data-plan-layers="">
      <FieldGroup>{t.pdfLayers}</FieldGroup>
      <PdfLayers session={session} st={st} />
      <FieldGroup>{t.markingLayers}</FieldGroup>
      {layers.length === 0 ? (
        <Note>{t.noMarkings}</Note>
      ) : (
        <div role="list" aria-label={t.markingLayers} data-plan-layer-list="">
          {layers.map((l) => (
            <LayerRow
              key={`m:${l}`}
              kind="markierung"
              name={l === '' ? t.noLayer : l}
              shown={!st.hiddenLayers.includes(l)}
              meta={t.layerCount(markups.filter((m) => (m.ebene ?? '') === l).length)}
              onToggle={() => session.toggleMarkingLayer(l)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PdfLayers({ session, st }: { session: PlanSession; st: PlanState }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  if (st.pdfLayers === null) return <Note>{st.error ?? t.readingLayers}</Note>;
  if (st.pdfLayers.length === 0) return <Note data={{ 'data-plan-no-layers': '' }}>{t.noPdfLayers}</Note>;
  return (
    <div role="list" aria-label={t.pdfLayers} data-plan-layer-list="">
      {st.pdfLayers.map((l) => (
        <LayerRow key={l.id} kind="pdf" name={l.name} shown={l.visible} onToggle={() => session.togglePdfLayer(l.id)} />
      ))}
    </div>
  );
}
