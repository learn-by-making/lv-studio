/**
 * „Vergleichen“ (PW7): the row under the plan's bar while a second page lies over the page shown. A shared part, the
 * same in the standalone tool and in LV-Studio's plan view: no class, no colour, no word of its own (the words are
 * `texts.planviewer.compare`, the two hues the layout's, drawn on `data-plan-compare-hue`).
 *
 * In it, in this order: the choice of the second page (every page of every PDF open, this one's other pages too), the
 * legend in words („alt: Grundriss a.pdf, Seite 1“ with a sign in the state's colour, never the colour alone) with
 * „alt ⇄ neu“, how the second page is aligned (same size, by points, not yet) with „Von Hand ausrichten“ — or, while
 * aligning, the step in words („Punkt 1 im alten Plan anklicken“), „Punkt zurücknehmen“, „Ausrichten“ and „Abbrechen“ —,
 * the switch „beide · nur alt · nur neu“, the opacity of the second page, „Als PDF ausgeben“, „Vergleich entfernen“ and
 * „Vergleich beenden“. A second PDF that is not open is said in words; the comparison stays remembered.
 */
import { comparisonFileName, comparisonPdf, germanNumber, type LegendLine, type PageComparison } from '@lv-studio/plaene';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import { Bar, Button, Segments } from '../../controls/kit.js';
import { comparisonPicture, hueOf } from './compare-paint.js';
import { type CompareView, type PlanSession, usePlan } from './session.js';

/** The PDFs open beside this session (the desk's), drawn again when one opens or closes. */
function useDocuments(session: PlanSession): readonly PlanSession[] {
  return useSyncExternalStore(
    session.subscribeOwner,
    () => session.documents(),
    () => session.documents(),
  );
}

/** Page units to millimetres on paper (1/72 inch unless the page says otherwise). */
const mm = (units: number, metresPerUnit: number): string => germanNumber(units * metresPerUnit * 1000, 1);

/** How the second page is aligned, in words. */
export function alignmentWords(pair: PageComparison, t: { sameSize: string; notAligned: string; byPoints: (n: number) => string }): string {
  if (pair.wie === 'gleiche-groesse') return t.sameSize;
  if (pair.wie === 'punkte') return t.byPoints(pair.paare?.length ?? 0);
  return t.notAligned;
}

export function PlanCompareBar({ session }: { session: PlanSession }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer;
  const c = t.compare;
  const view = usePlan(session, (s) => s.compare) as CompareView | null;
  const page = usePlan(session, (s) => s.page) as number;
  const pair = usePlan(session, () => session.comparisonNow()) ?? null;
  const documents = useDocuments(session);
  const other = pair ? session.compareDocument(pair) : null;
  // the page counts of the other PDFs: each is opened (read by pdf.js) when the choice is shown
  const counts = documents.map((d) => d.get().pages);
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!view) return;
    const offs = documents.map((d) => {
      d.open();
      return d.subscribe(() => redraw((n) => n + 1));
    });
    return () => {
      for (const off of offs) off();
    };
  }, [documents, view]);
  const altSign = useRef<HTMLSpanElement>(null);
  const neuSign = useRef<HTMLSpanElement>(null);
  const [busy, setBusy] = useState(false);
  if (!view) return null;

  const options: { value: string; label: string; doc: PlanSession; page: number }[] = [];
  documents.forEach((d, i) => {
    for (let p = 1; p <= (counts[i] ?? 0); p += 1) if (d !== session || p !== page) options.push({ value: `${d.id}:${p}`, label: c.option(d.name, p), doc: d, page: p });
  });
  const chosen = pair && other ? `${other.id}:${pair.andereSeite}` : '';
  const next = session.compareNext();
  const aligning = view.step === 'ausrichten';
  const pairsSoFar = session.comparePairs().length;
  const say = (s: string) => {
    session.say(s);
    services.reportMessage(s);
  };

  const exportPdf = async () => {
    const doc = session.get().doc;
    const otherDoc = other?.get().doc;
    if (!pair || !doc || !otherDoc || !other) {
      say(c.exportFailed(c.why['nicht-offen'] ?? ''));
      return;
    }
    const alt = hueOf(altSign.current);
    const neu = hueOf(neuSign.current);
    setBusy(true);
    try {
      const owner = altSign.current?.ownerDocument ?? document;
      const picture = await comparisonPicture(doc, page, otherDoc, pair.andereSeite, { pair, hues: alt && neu ? { alt, neu } : null, show: view.show, opacity: view.opacity }, owner);
      if (typeof picture === 'string') {
        say(c.exportFailed(c.why[picture] ?? picture));
        return;
      }
      const name = comparisonFileName(session.name, page);
      const here = { name: session.name, page };
      const there = { name: other.name, page: pair.andereSeite };
      const [altOf, neuOf] = pair.offen === 'neu' ? [there, here] : [here, there];
      const legend: LegendLine[] = [
        { text: c.exportTitle, bold: true },
        { text: c.key(c.role.alt ?? 'alt', altOf.name, altOf.page), ...(alt ? { colour: alt } : {}) },
        { text: c.key(c.role.neu ?? 'neu', neuOf.name, neuOf.page), ...(neu ? { colour: neu } : {}) },
        { text: c.exportAlignment(alignmentWords(pair, c)) },
        { text: c.exportNote },
      ];
      download(name, comparisonPdf({ jpeg: picture.jpeg, width: picture.width, height: picture.height, legend, title: c.exportTitle }), 'application/pdf', owner);
      say(c.exported(name));
    } finally {
      setBusy(false);
    }
  };

  const roleOf = (role: 'alt' | 'neu') => {
    if (!pair) return null;
    const isHere = pair.offen === role;
    const name = isHere ? session.name : pair.dokument;
    const p = isHere ? page : pair.andereSeite;
    return (
      <span key={role} data-plan-compare-key={role}>
        <span data-plan-compare-hue={role} ref={role === 'alt' ? altSign : neuSign} aria-hidden="true">
          ■
        </span>
        {` ${c.key(c.role[role] ?? role, name, p)}`}
      </span>
    );
  };

  return (
    <Bar data={{ 'data-plan-compare': view.step }}>
      <label data-plan-input="">
        <span>{c.second}</span>
        <select
          aria-label={c.second}
          data-plan-compare-choose=""
          value={chosen}
          onChange={(e) => {
            const o = options.find((x) => x.value === e.target.value);
            if (o) void session.chooseCompare(o.doc, o.page);
          }}
        >
          {chosen === '' ? <option value="">{c.choose}</option> : null}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {options.length === 0 ? <span data-plan-note="">{c.noOther}</span> : null}
      {pair ? (
        <>
          <span data-plan-compare-legend="" role="group" aria-label={c.keyLabel}>
            {roleOf('alt')}
            {roleOf('neu')}
          </span>
          <Button small kind="link" label={c.swapTip} onClick={() => session.swapCompareRoles()} data={{ 'data-plan-compare-swap': '' }}>
            {c.swap}
          </Button>
          {!other ? (
            <span data-plan-note="" data-plan-compare-missing="">
              {c.missing(pair.dokument, pair.andereSeite)}
            </span>
          ) : null}
          {aligning ? (
            <span data-plan-compare-align="" role="group" aria-label={c.alignByHand}>
              <span data-plan-compare-step={next?.role ?? ''} role="status">
                {next ? c.pickStep(next.number, next.role) : c.pairsSoFar(pairsSoFar)}
              </span>
              <span data-plan-points={pairsSoFar}>{c.pairsSoFar(pairsSoFar)}</span>
              <Button small label={c.undoPointTip} disabled={view.picks.length === 0} onClick={() => session.undoComparePick()} data={{ 'data-plan-compare-undo-point': '' }}>
                {c.undoPoint}
              </Button>
              <Button small kind="primary" label={c.alignNowTip} disabled={pairsSoFar < 2} onClick={() => alignNow(session, c)} data={{ 'data-plan-compare-align-now': '' }}>
                {c.alignNow}
              </Button>
              <Button small onClick={() => session.cancelAlign()} data={{ 'data-plan-compare-cancel': '' }}>
                {c.cancelAlign}
              </Button>
            </span>
          ) : (
            <>
              <span data-plan-compare-way={pair.wie}>{alignmentWords(pair, c)}</span>
              <Button small label={c.alignByHandTip} disabled={!other} onClick={() => session.startAlign()} data={{ 'data-plan-compare-align-start': '' }}>
                {c.alignByHand}
              </Button>
            </>
          )}
          <Segments label={c.show} value={view.show} options={(['beide', 'alt', 'neu'] as const).map((s) => [s, c.shows[s] ?? s] as const)} onChoose={(s) => session.setCompareShow(s)} each="data-plan-compare-show" />
          <label data-plan-input="" data-plan-compare-opacity="">
            <span>{c.opacity}</span>
            <input
              type="range"
              aria-label={c.opacity}
              min={10}
              max={100}
              step={5}
              value={Math.round(view.opacity * 100)}
              onChange={(e) => session.setCompareOpacity(Number(e.target.value) / 100)}
            />
            <span>{c.opacityValue(Math.round(view.opacity * 100))}</span>
          </label>
          {view.drawn && view.drawn !== 'ja' ? <span data-plan-note="">{c.onlyThisPage(c.why[view.drawn] ?? view.drawn)}</span> : null}
          <Button small label={c.exportTip} disabled={!other || busy} onClick={() => void exportPdf()} data={{ 'data-plan-compare-export': '' }}>
            {busy ? c.exporting : c.exportPdf}
          </Button>
          <Button small kind="link" label={c.removeTip} onClick={() => session.removeCompare()} data={{ 'data-plan-compare-remove': '' }}>
            {c.remove}
          </Button>
        </>
      ) : null}
      <span data-plan-bar-space="" />
      <Button small label={c.endTip} onClick={() => session.endCompare()} data={{ 'data-plan-compare-end': '' }}>
        {c.end}
      </Button>
    </Bar>
  );
}

/** Align by the pairs so far and say the result: the residual in millimetres on the sheet, or why not. */
export function alignNow(session: PlanSession, c: { aligned: (pairs: number, mean: string, max: string) => string }): void {
  const r = session.align();
  if (r.ok) sayAligned(session, r, c);
}

/** The sentence after an alignment by points: with three pairs, how well they agree, in millimetres on the sheet. */
export function sayAligned(session: PlanSession, r: { ok: true; residual: { mean: number; max: number } }, c: { aligned: (pairs: number, mean: string, max: string) => string }): void {
  const metres = session.modelNow()?.einheitMeter ?? 0.0254 / 72;
  const pairs = session.comparisonNow()?.paare?.length ?? 0;
  session.say(c.aligned(pairs, mm(r.residual.mean, metres), mm(r.residual.max, metres)));
}
