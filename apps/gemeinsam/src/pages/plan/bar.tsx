/**
 * The strip of tools at the plan's left edge and the bar above the plan. Shared parts: no class, no
 * colour, no word of their own (the words are the layout's `texts.planviewer`), `data-plan-*` for the
 * layout's stylesheet.
 *
 * - `PlanToolStrip`: the tools the mode offers, in groups, each a sign with its name as tooltip; the
 *   chosen one is pressed (`aria-pressed`, drawn by ground and a line, not by colour alone). „Abzug“ is
 *   disabled until an area on the page shown is chosen (its tooltip says so). „Schwärzen“, while it is not
 *   released (`redactionReleased`), stays in the strip but cannot be chosen and says „in Vorbereitung“.
 * - `PlanBar`: the page (‹ number ›) and the scale under the pointer („Seite 1 / 4 · 1:100“; over a region
 *   „· Ausschnitt „Detail A“ 1:20“; or that there is none, in words), the switch „Ansehen · Markieren · Messen · Kommentieren“, the zoom, „Fangen“ while
 *   measuring, „Vergleichen“ (a second page over this one, PW7: its row `PlanCompareBar` follows under the bar); the
 *   host's own things at its start and end (a document choice, undo and redo, the search). Under it,
 *   only while needed, the tool of the Werkzeugkasten chosen now (its name, „Werkzeug ablegen“), the options of the tool (the shape — for an area also „Raum per Klick“ —, how a circle is given, the stamp's word, the count's symbol and „Gleiche finden“), the
 *   draft's points with „Fertig“ and „Abbrechen“, the calibration's fields, whether the page has text to mark
 *   (a scan has none: said in a word, the sentence as a tip). For a Länge, Polylinie, Umfang or Fläche the height at
 *   the tool (PF): every following marking of those gets it until it is changed.
 * - The last sentence of the session (`PlanState.hint`: a refused calibration, what a tool could not apply) is a notice:
 *   it pops up in the layout's window for warnings (`useWarn`), not on the surface (PF).
 */
import { CIRCLE_INPUTS, COUNT_SYMBOLS, type Calibration, type CircleInput, MARKUP_KINDS, marksText, readGermanNumber, redactionReleased, STAMP_WORDS, type StampWord, scaleText } from '@lv-studio/plaene';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Bar, Button, Segments } from '../../controls/kit.js';
import { ColourSwatches } from './colour-swatches.js';
import { PlanCompareBar } from './compare.js';
import { Explain, useWarn } from './explain.js';
import { PlanRecognitionNote } from './recognition.js';
import { TOOL_SIGNS } from './signs.js';
import { commentKindOf, deductionArea, MODE_TOOLS, PLAN_MODES, type PlanMode, type PlanSession, type PlanShape, type PlanState, stepZoom, usePlan, ZOOM_MAX, ZOOM_MIN } from './session.js';

export function PlanToolStrip({ session }: { session: PlanSession }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const mode = usePlan(session, (s) => s.mode) as PlanMode;
  const tool = usePlan(session, (s) => s.tool);
  const areaChosen = usePlan(session, (s) => deductionArea(s) !== null) as boolean;
  // „Schwärzen“ not released (`redactionReleased`): visible, not choosable, and it says why — in its tooltip and, for a
  // screen reader, as its description; it stays focusable (`aria-disabled`, not `disabled`) so the reason can be read
  const preparing = !redactionReleased();
  return (
    <div role="toolbar" aria-orientation="vertical" aria-label={t.tools} data-plan-strip="">
      {MODE_TOOLS[mode].map((group, i) => (
        <span key={group.join()} data-plan-strip-group="" role="group">
          {i > 0 ? <span data-plan-strip-line="" aria-hidden="true" /> : null}
          {group.map((w) =>
            w === 'schwaerzen' && preparing ? (
              <button key={w} type="button" data-plan-tool={w} data-plan-tool-preparing="" aria-pressed={false} aria-disabled="true" aria-label={t.tool[w]} aria-description={t.redact.inPreparation} title={`${t.tool[w]}: ${t.redact.inPreparation}`}>
                {TOOL_SIGNS[w]}
              </button>
            ) : (
              <button
                key={w}
                type="button"
                data-plan-tool={w}
                data-tip-anchor={`werkzeug:${w}`}
                aria-pressed={tool === w}
                disabled={w === 'abzug' && !areaChosen}
                aria-label={t.tool[w]}
                title={`${t.tool[w]}: ${t.toolTip[w]}`}
                onClick={() => session.setTool(w)}
              >
                {TOOL_SIGNS[w]}
              </button>
            ),
          )}
        </span>
      ))}
    </div>
  );
}

/** The scale of a page in the bar's words. */
export function scaleWord(cal: Calibration | undefined, t: { scale: (n: string) => string; notCalibrated: string; scaleProposed: (n: string) => string }): string {
  if (!cal) return t.notCalibrated;
  return cal.bestaetigt ? t.scale(scaleText(cal.massstab)) : t.scaleProposed(scaleText(cal.massstab));
}

/** The page number to type, then Enter (or leaving the field) jumps there. */
function PageField({ session, page, pages, label }: { session: PlanSession; page: number; pages: number; label: string }) {
  const [typed, setTyped] = useState(String(page));
  useEffect(() => setTyped(String(page)), [page]);
  const go = () => {
    const n = Number.parseInt(typed, 10);
    if (Number.isFinite(n)) session.goPage(n);
    setTyped(String(session.get().page));
  };
  return (
    <input
      data-plan-page-field=""
      aria-label={label}
      inputMode="numeric"
      value={typed}
      size={Math.max(1, String(pages).length)}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={go}
      onKeyDown={(e) => {
        if (e.key === 'Enter') go();
      }}
    />
  );
}

export interface PlanBarProps {
  session: PlanSession;
  /** The host's things before the page (a choice of the open PDF). */
  start?: ReactNode;
  /** The host's things at the end (undo, redo, save; the search). */
  end?: ReactNode;
}

export function PlanBar({ session, start, end }: PlanBarProps) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const st = usePlan(session, (s) => s) as PlanState;
  const { doc, page, pages, zoom, mode, tool } = st;
  const percent = t.zoom(Math.round(zoom * 100));
  const cal = session.markings.calibrations.get(page);
  // the scale under the pointer: a region's (named), else the page's
  const under = st.pointer?.region ? session.regions.find((r) => r.id === st.pointer?.region && r.seite === page) : undefined;
  const scaleNow = under ? t.regionScale(under.name, scaleWord(under.kalibrierung, t)) : scaleWord(cal, t);
  const confirmed = under ? under.kalibrierung?.bestaetigt : cal?.bestaetigt;
  const where = doc ? t.page(page, pages) : t.loads;
  return (
    <div data-plan-bars="">
      <Bar data={{ 'data-plan-bar': '' }}>
        {start}
        <span data-plan-pager="" role="group" aria-label={where}>
          <Button small label={t.previous} disabled={!doc || page <= 1} onClick={() => session.goPage(page - 1)} data={{ 'data-plan-page-step': 'zurueck' }}>
            ‹
          </Button>
          {doc ? (
            <span data-plan-where="">
              {`${t.pageWord} `}
              <PageField session={session} page={page} pages={pages} label={t.pageOf(page, pages)} />
              {` / ${pages}`}
            </span>
          ) : (
            <span data-plan-where="">{t.loads}</span>
          )}
          <Button small label={t.next} disabled={!doc || page >= pages} onClick={() => session.goPage(page + 1)} data={{ 'data-plan-page-step': 'vor' }}>
            ›
          </Button>
          <span data-plan-scale={confirmed ? 'ja' : 'nein'} data-tip-anchor="massstab">{`· ${scaleNow}`}</span>
        </span>
        <Segments label={t.modes} value={mode} options={PLAN_MODES.map((m) => [m, t.mode[m] ?? m] as const)} onChoose={(m) => session.setMode(m)} each="data-plan-mode" data={{ 'data-tip-anchor': 'modi' }} />
        <Button
          small
          pressed={st.compare !== null}
          label={t.compare.buttonTip}
          disabled={!doc}
          onClick={() => (st.compare ? session.endCompare() : session.startCompare())}
          data={{ 'data-plan-compare-switch': '', 'data-tip-anchor': 'vergleichen' }}
        >
          {t.compare.button}
        </Button>
        <span data-plan-zoom="" role="group" aria-label={percent}>
          <Button small label={t.smaller} disabled={zoom <= ZOOM_MIN} onClick={() => session.setZoom(stepZoom(zoom, -1))}>
            −
          </Button>
          <span data-plan-zoom-value="">{percent}</span>
          <Button small label={t.larger} disabled={zoom >= ZOOM_MAX} onClick={() => session.setZoom(stepZoom(zoom, 1))}>
            +
          </Button>
          <Button small kind="link" onClick={() => session.set({ zoomSet: false })} data={{ 'data-plan-fit': '' }}>
            {t.fit}
          </Button>
        </span>
        {mode === 'messen' ? (
          <Button small pressed={st.snapOn} label={t.snapTip(st.snapOn)} onClick={() => session.set({ snapOn: !st.snapOn })} data={{ 'data-plan-snap-switch': '' }}>
            {t.snap}
          </Button>
        ) : null}
        <span data-plan-bar-space="" />
        {end}
      </Bar>
      <PlanCompareBar session={session} />
      <PlanOptions session={session} st={st} tool={tool} />
      <HintPopup hint={st.hint} />
    </div>
  );
}

/** The session's last sentence as a notice that pops up (each new sentence once), never a line on the surface. */
function HintPopup({ hint }: { hint: string | null }) {
  const warn = useWarn();
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (hint && hint !== said.current) warn(hint);
    said.current = hint;
  }, [hint, warn]);
  return null;
}

/** A number as a field shows it: with a decimal comma; none is empty. */
const numberText = (v: number | null): string => (v === null ? '' : String(v).replace('.', ','));

/**
 * The height at the tool (PF), metres with a decimal comma: every following Länge, Polylinie, Umfang and Fläche gets it
 * until it is changed; empty is none. A text that is no number stays as typed, marked, and sets none.
 */
function ToolHeight({ session, value }: { session: PlanSession; value: number | null }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const [text, setText] = useState(() => numberText(value));
  useEffect(() => {
    setText((now) => (readGermanNumber(now) === value ? now : numberText(value)));
  }, [value]);
  const wrong = text.trim() !== '' && readGermanNumber(text) === null;
  return (
    <label data-plan-input="" data-plan-tool-height="" title={wrong ? t.notANumber(text.trim()) : t.toolHeightTip}>
      <span>{t.toolHeight}</span>
      <input
        aria-label={t.toolHeightLabel}
        value={text}
        inputMode="decimal"
        placeholder={t.noMeasureValue}
        aria-invalid={wrong || undefined}
        onChange={(e) => {
          setText(e.target.value);
          session.setToolHeight(readGermanNumber(e.target.value));
        }}
      />
      <span>{t.metresUnit}</span>
    </label>
  );
}

/** The second row: what the tool asks for, the draft, the calibration, the last sentence. */
function PlanOptions({ session, st, tool }: { session: PlanSession; st: PlanState; tool: PlanState['tool'] }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const [stretch, setStretch] = useState('');
  const [scale, setScale] = useState('100');
  const points = st.draft.points.length;
  const model = session.modelNow();
  const raw = st.models[st.page];
  const modelError = typeof raw === 'string' ? raw : null;
  const shaped = tool === 'flaeche' || tool === 'umfang' || tool === 'wolke' || tool === 'abzug';
  const open = tool === 'polylinie' || (shaped && st.shape === 'polygon');
  const rows: ReactNode[] = [];
  if (st.activeTool) {
    rows.push(
      <span key="werkzeug" data-plan-active-tool={st.activeTool.id}>
        {t.activeTool(st.activeTool.name)}
      </span>,
      <Button key="ablegen" small kind="link" label={t.dropToolTip} onClick={() => session.chooseTool(null)} data={{ 'data-plan-drop-tool': '' }}>
        {t.dropTool}
      </Button>,
    );
  }
  if (shaped) {
    rows.push(
      <Segments
        key="form"
        label={t.shape}
        value={st.shape}
        // „Raum per Klick“ (PW14) is a form of the area only; its panel stands under the bar (`PlanRoomSearch`)
        options={(tool === 'flaeche' ? (['polygon', 'rechteck', 'raum'] as const) : (['polygon', 'rechteck'] as const)).map((f) => [f, t.shapes[f] ?? f] as const)}
        onChoose={(f: PlanShape) => session.setShape(f)}
        each="data-plan-shape"
      />,
    );
  }
  // the height at the tool (PF) for the kinds that take one (Länge, Polylinie, Umfang, Fläche; an area from „Raum per Klick“ too)
  if ((tool === 'strecke' || tool === 'polylinie' || tool === 'umfang' || tool === 'flaeche')) rows.push(<ToolHeight key="hoehe" session={session} value={st.toolHeight} />);
  // the colour at the tool (PF, finding 9) for every tool that draws a marking
  if ((MARKUP_KINDS as readonly string[]).includes(tool)) {
    rows.push(
      // swatches instead of words (14 Dec 2026); a span, not a label: a label would hand a click on its word to the first swatch
      <span key="farbe" data-plan-input="" data-plan-tool-colour="">
        <span aria-hidden="true">{t.lookField.colour}</span>
        <ColourSwatches label={t.toolColourLabel} tip={t.toolColourTip} value={st.toolColour ?? null} onChoose={(c) => session.setToolColour(c)} />
      </span>,
    );
  }
  if (tool === 'radius' || tool === 'durchmesser') {
    const words = t.circleInputs[tool];
    rows.push(
      <Segments
        key="kreis"
        label={t.circleBy}
        value={st.circleBy}
        options={CIRCLE_INPUTS.map((c) => [c, words?.[c] ?? c] as const)}
        onChoose={(c: CircleInput) => session.set({ circleBy: c, draft: { points: [], snaps: [] } })}
        each="data-plan-circle-by"
      />,
    );
  }
  if (tool === 'stempel') {
    rows.push(
      <Segments key="wort" label={t.stampWord} value={st.stampWord} options={STAMP_WORDS.map((w) => [w, w] as const)} onChoose={(w: StampWord) => session.set({ stampWord: w })} each="data-plan-stamp-word" />,
    );
  }
  if (tool === 'zaehlen') {
    rows.push(
      <span key="symbol" role="group" aria-label={t.symbolTitle} data-plan-symbols="">
        {COUNT_SYMBOLS.map((z) => (
          <Button key={z} small pressed={st.symbol === z} label={t.symbolLabel(z)} onClick={() => session.set({ symbol: z })} data={{ 'data-plan-symbol': z }}>
            {z}
          </Button>
        ))}
      </span>,
      <span key="gezaehlt" data-plan-counter={points}>
        {t.counted(points)}
      </span>,
      // „Gleiche finden“ (PW13): its panel stands under the bar (`PlanSymbolSearch`); a second press closes it
      <Button
        key="gleiche"
        small
        pressed={st.symbolSearch !== null}
        disabled={!st.doc}
        label={t.symbolSearch.buttonTip}
        onClick={() => (st.symbolSearch ? session.endSymbolSearch() : session.startSymbolSearch())}
        data={{ 'data-plan-symbol-start': '' }}
      >
        {t.symbolSearch.button}
      </Button>,
    );
  }
  if (points > 0 && tool !== 'zaehlen' && tool !== 'kalibrieren') rows.push(<span key="punkte" data-plan-points={points}>{t.items(points)}</span>);
  if (points > 0 && tool !== 'kalibrieren' && (open || tool === 'zaehlen')) {
    rows.push(
      <Button key="fertig" small kind="primary" onClick={() => session.finish()} data={{ 'data-plan-finish': '' }}>
        {t.done}
      </Button>,
    );
  }
  if (points > 0 && tool !== 'kalibrieren') {
    rows.push(
      <Button key="abbrechen" small onClick={() => session.cancelDraft()} data={{ 'data-plan-cancel': '' }}>
        {t.cancel}
      </Button>,
    );
  }
  if (tool === 'kalibrieren') {
    rows.push(
      <span key="kal" data-plan-calibrate="" role="group" aria-label={t.tool.kalibrieren}>
        <span data-plan-calibrate-for="">{t.calibrateFor(session.calibrationTarget()?.name ?? null, st.page)}</span>
        <span data-plan-points={points}>{t.items(points)}</span>
        <label data-plan-input="">
          <span>{t.stretch}</span>
          <input aria-label={t.stretch} value={stretch} onChange={(e) => setStretch(e.target.value)} />
        </label>
        <Button small kind="primary" disabled={points < 2 || !model} onClick={() => session.calibrateOnPoints(readGermanNumber(stretch), t.noCount)} data={{ 'data-plan-adopt': '' }}>
          {t.adopt}
        </Button>
        <label data-plan-input="">
          <span>{t.scaleInput}</span>
          <input aria-label={t.scaleInput} value={scale} onChange={(e) => setScale(e.target.value)} />
        </label>
        <Button small disabled={!model} onClick={() => session.calibrateByScale(readGermanNumber(scale), t.noCount)} data={{ 'data-plan-set-scale': '' }}>
          {t.setScale}
        </Button>
      </span>,
    );
  }
  const notes: ReactNode[] = [];
  const commentKind = commentKindOf(tool);
  if (commentKind && marksText(commentKind)) {
    const runs = st.pageTexts[st.page];
    if (runs === null) notes.push(<span key="lesen" data-plan-note="">{t.readingText}</span>);
    else if (runs && runs.length === 0)
      notes.push(
        <span key="ohne-text" data-plan-note="" data-plan-no-text="">
          {t.noTextWord}
          <Explain text={t.noTextOnPage} />
        </span>,
      );
    // PW15: „Text erkennen“ where the host can, else the one line which file can; recognised text says so
    if (runs && (runs.length === 0 || runs.some((r) => r.erkannt))) notes.push(<PlanRecognitionNote key="erkennung" session={session} st={st} noText={runs.length === 0} />);
  }
  if (modelError)
    notes.push(
      <span key="modell" data-plan-note="" data-plan-no-model="">
        {t.modelMissingWord}
        <Explain text={t.modelMissing(modelError)} />
      </span>,
    );
  if (rows.length === 0 && notes.length === 0) return null;
  return (
    <Bar data={{ 'data-plan-options': '' }}>
      {rows}
      {notes}
    </Bar>
  );
}
