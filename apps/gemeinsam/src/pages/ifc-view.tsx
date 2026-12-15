/**
 * The page of the IFC-Ansicht (NE8.1): the model as a floor plan per storey and as an axonometry, drawn as
 * SVG from the scene of `@lv-studio/bim-ansicht` (no WebGL, no library). Its steps are the definition's
 * (Grundriss, Axonometrie); each step has left what arrived and the planner's choice (the storey or the
 * direction of view, the colour by IFC class or by a column of a Liste at the input, the legend, what cannot
 * be drawn exactly), right the drawing. An Ansicht passes nothing on, so the right side is the model itself
 * (the one named exception to the rule of the block's page, `block-rule.test.tsx`).
 *
 * In the drawing the wheel zooms about the pointer, a drag moves it; „+“, „−“ and „Einpassen“ (buttons, so
 * the keyboard reaches them) do the same. A click on an element chooses it (the one selection, kind
 * `ifc-element`): „Eigenschaften“ shows what the model says of it (`IfcElementProperties`). A chosen element
 * is drawn with a thick line, a lit one (a finding or a row of a Liste at the input) with a dashed line:
 * never by colour alone. The colours are numbered groups (`data-ifc-group`); the legend names each.
 *
 * Everything is read from the authorities in app-state (`ifcViewSceneOf`, `ifcPlanOf`, `ifcAxoOf`,
 * `ifcColouring`, `ifcViewLitOf`, `ifcElementFacts`); nothing is derived here. Like every shared part it
 * writes no class of its own, no colour and no word.
 */
import {
  IFC_ISOMETRIC,
  type IfcColourBy,
  ifcAxoOf,
  ifcColouring,
  ifcElementFacts,
  ifcPlanOf,
  ifcViewListsOf,
  ifcViewLitOf,
  ifcViewSceneOf,
  type IfcScene,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import {
  type PointerEvent,
  type ReactNode,
  useMemo,
  useRef,
  useState,
  type WheelEvent,
} from 'react';
import { useDesign } from '../controls/design.js';
import { BlockArrived } from '../dock/block-flow.js';
import { BlockSteps, StepHalves } from '../dock/block-steps.js';
import { select, type Selection, useSelection } from '../dock/selection.js';

type Point = { x: number; y: number };
type Ring = readonly Point[];

/** One shape of a drawing: a section polygon or a face, with what the view marks on it. */
export interface IfcShape {
  id: string;
  key: string;
  label: string;
  kind: 'raum' | 'bauteil';
  source: 'koerper' | 'huellquader';
  outer: Ring;
  holes: readonly Ring[];
  /** The face's light (axonometry): how much it faces the viewer. */
  light?: 'hoch' | 'mittel' | 'tief';
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const ZOOM_STEP = 1.25;
const ZOOM_MIN = 0.2;
const ZOOM_MAX = 40;

function pathOf(outer: Ring, holes: readonly Ring[], flip: boolean): string {
  const ring = (r: Ring) =>
    r.length === 0
      ? ''
      : `M${r.map((p) => `${round(p.x)} ${round(flip ? -p.y : p.y)}`).join('L')}Z`;
  return [outer, ...holes].map(ring).join('');
}

const round = (n: number) => Math.round(n * 1000) / 1000;

const lightOf = (facing: number): IfcShape['light'] =>
  facing > 0.75 ? 'hoch' : facing > 0.4 ? 'mittel' : 'tief';

/**
 * The drawing with zoom and pan. `flip`: the plan's y points north (up), SVG's down. `bounds` in the
 * shapes' units (m). The view's own state is its zoom and offset; nothing of it is kept.
 */
export function IfcDrawing({
  shapes,
  bounds,
  flip,
  label,
  groupOf,
  lit,
  chosen,
  onChoose,
}: {
  shapes: readonly IfcShape[];
  bounds: Bounds;
  flip: boolean;
  label: string;
  groupOf: ReadonlyMap<string, number>;
  lit: ReadonlySet<string>;
  chosen: string | null;
  onChoose: (key: string) => void;
}) {
  const { ui, texts } = useDesign();
  const t = texts.ifcView;
  const [zoom, setZoom] = useState({ s: 1, x: 0, y: 0 });
  const svg = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const top = flip ? -bounds.maxY : bounds.minY;
  const w = Math.max(bounds.maxX - bounds.minX, 1);
  const h = Math.max(bounds.maxY - bounds.minY, 1);
  const margin = Math.max(w, h) * 0.05;
  const box = { x: bounds.minX - margin, y: top - margin, w: w + 2 * margin, h: h + 2 * margin };
  /** Screen pixels to drawing units. */
  const perPixel = () => {
    const r = svg.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return 1;
    return Math.max(box.w / r.width, box.h / r.height);
  };
  const toView = (clientX: number, clientY: number): Point => {
    const r = svg.current?.getBoundingClientRect();
    if (!r || r.width === 0) return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const k = perPixel();
    // preserveAspectRatio xMidYMid meet: the box is centred in the element.
    const cx = box.x + box.w / 2 + (clientX - (r.left + r.width / 2)) * k;
    const cy = box.y + box.h / 2 + (clientY - (r.top + r.height / 2)) * k;
    return { x: cx, y: cy };
  };
  const zoomAt = (factor: number, at: Point = { x: box.x + box.w / 2, y: box.y + box.h / 2 }) => {
    setZoom((z) => {
      const s = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z.s * factor));
      // The point under the pointer stays where it is.
      const cx = (at.x - z.x) / z.s;
      const cy = (at.y - z.y) / z.s;
      return { s, x: at.x - cx * s, y: at.y - cy * s };
    });
  };
  const fit = () => setZoom({ s: 1, x: 0, y: 0 });
  const move = (dx: number, dy: number) => setZoom((z) => ({ ...z, x: z.x + dx, y: z.y + dy }));
  const onWheel = (e: WheelEvent<SVGSVGElement>) => {
    zoomAt(e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, toView(e.clientX, e.clientY));
  };
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    // A click that wobbles a little is still a click.
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) svg.current?.setPointerCapture?.(e.pointerId);
    d.moved = true;
    const k = perPixel();
    move(dx * k, dy * k);
    d.x = e.clientX;
    d.y = e.clientY;
  };
  // A click chooses; a drag that moved the drawing chooses nothing.
  const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const key = (e.target as Element | null)
      ?.closest?.('[data-ifc-shape]')
      ?.getAttribute('data-ifc-key');
    if (key) onChoose(key);
  };
  return (
    <div data-ifc-view="">
      <ui.Row kind="aktionen" data={{ 'data-ifc-zoom': '' }}>
        <ui.Button
          kind="link"
          label={t.zoomOut}
          onClick={() => zoomAt(1 / ZOOM_STEP)}
          data={{ 'data-ifc-zoom-out': '' }}
        >
          −
        </ui.Button>
        <span data-ifc-zoom-value="">{t.zoomValue(Math.round(zoom.s * 100))}</span>
        <ui.Button
          kind="link"
          label={t.zoomIn}
          onClick={() => zoomAt(ZOOM_STEP)}
          data={{ 'data-ifc-zoom-in': '' }}
        >
          +
        </ui.Button>
        <ui.Button kind="link" onClick={fit} data={{ 'data-ifc-fit': '' }}>
          {t.fit}
        </ui.Button>
      </ui.Row>
      <svg
        ref={svg}
        data-ifc-drawing=""
        role="img"
        aria-label={label}
        viewBox={`${round(box.x)} ${round(box.y)} ${round(box.w)} ${round(box.h)}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <title>{label}</title>
        <g
          transform={`translate(${round(zoom.x)} ${round(zoom.y)}) scale(${round(zoom.s * 1000) / 1000})`}
        >
          {shapes.map((s) => {
            const group = groupOf.get(s.key);
            return (
              <path
                key={s.id}
                d={pathOf(s.outer, s.holes, flip)}
                fillRule="evenodd"
                data-ifc-shape=""
                data-ifc-key={s.key}
                data-ifc-kind={s.kind}
                data-ifc-source={s.source}
                {...(group === undefined ? {} : { 'data-ifc-group': String(group) })}
                {...(s.light ? { 'data-ifc-light': s.light } : {})}
                {...(lit.has(s.key) ? { 'data-ifc-lit': '' } : {})}
                {...(chosen === s.key ? { 'data-ifc-chosen': '' } : {})}
              >
                <title>{s.label}</title>
              </path>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

/** The colour choices: by IFC class, or by a column of a Liste that arrived (its GlobalId column says the element). */
function colourOptions(lists: readonly { note: string; table: { header: readonly string[] } }[]) {
  const out: { value: string; list: number; column: string }[] = [];
  lists.forEach((l, i) => {
    if (!l.table.header.some((h) => /^global\s*-?id$/i.test(h.trim()))) return;
    for (const h of l.table.header) {
      if (h.trim() === '' || /^global\s*-?id$/i.test(h.trim())) continue;
      out.push({ value: `${i}:${h}`, list: i, column: h });
    }
  });
  return out;
}

/** The legend: each group's swatch with its word and count, then what is neutral and the signs of the lines. */
function Legend({
  groups,
  notes,
}: {
  groups: readonly { index: number; label: string | null; count: number }[];
  notes: readonly { text: string; tip?: string }[];
}) {
  const { texts, classes } = useDesign();
  const t = texts.ifcView;
  // No heading „Legende“ over the swatches (NF8b): they say themselves what they are; the name stays accessible.
  return (
    <section data-ifc-legend="" aria-label={t.legend}>
      <ul>
        {groups.map((g) => (
          <li key={g.index} data-ifc-legend-group={String(g.index)}>
            <svg data-ifc-swatch="" viewBox="0 0 10 10" aria-hidden="true">
              <rect x="0" y="0" width="10" height="10" data-ifc-group={String(g.index)} />
            </svg>{' '}
            {g.label ?? t.more} <span className={classes.quiet}>{`· ${g.count}`}</span>
          </li>
        ))}
      </ul>
      {notes.map((n) => (
        <p key={n.text} className={`${classes.quiet} ${classes.small}`} title={n.tip}>
          {n.text}
        </p>
      ))}
    </section>
  );
}

/** What the model cannot draw exactly, named with the reason (never approximated). */
function NotDrawn({
  list,
}: {
  list: readonly { key: string; classLabel: string; reason: string }[];
}) {
  const { ui, texts, classes } = useDesign();
  const t = texts.ifcView;
  return (
    <div data-ifc-not-drawn={String(list.length)}>
      <p className={list.length > 0 ? classes.strong : classes.quiet}>{t.notDrawn(list.length)}</p>
      {list.length > 0 ? (
        <ui.Expand title={t.notDrawnList}>
          <ul>
            {list.map((n) => (
              <li key={n.key}>
                {n.classLabel} <span className={classes.quiet}>{`· ${n.reason}`}</span>
              </li>
            ))}
          </ul>
        </ui.Expand>
      ) : null}
    </div>
  );
}

/** The page of the IFC-Ansicht at report id `block`. */
export function IfcViewPage({ block }: { block: string }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.ifcView;
  const workflow = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const report = useStore((s) => s.runReport);
  const ifcSource = useStore((s) => s.ifcSource);
  const track = useStack((s) => s.activeTrack);
  const sel = useSelection();
  const seen = useMemo(
    () => ifcViewSceneOf({ workflow, blockFiles, runReport: report, ifcSource }, block),
    [workflow, blockFiles, report, ifcSource, block],
  );
  const lists = useMemo(() => ifcViewListsOf(workflow, report, block), [workflow, report, block]);
  const [storeyChosen, setStorey] = useState<string | null>(null);
  const [yaw, setYaw] = useState<number>(IFC_ISOMETRIC.yaw);
  const [colourBy, setColourBy] = useState('klasse');
  const scene: IfcScene | null = 'scene' in seen ? seen.scene : null;
  const options = useMemo(() => colourOptions(lists), [lists]);
  const how: IfcColourBy = useMemo(() => {
    const o = options.find((x) => x.value === colourBy);
    const list = o ? lists[o.list] : undefined;
    return o && list ? { by: 'spalte', table: list.table, column: o.column } : { by: 'klasse' };
  }, [colourBy, lists, options]);
  const colouring = useMemo(() => (scene ? ifcColouring(scene, how) : null), [scene, how]);
  const lit = useMemo(
    () => (scene ? ifcViewLitOf(scene, report, block) : null),
    [scene, report, block],
  );
  const chosen = sel?.kind === 'ifc-element' && sel.block === block ? sel.key : null;
  const choose = (key: string) => {
    if (!track) return;
    const next: Selection = { kind: 'ifc-element', track, block, key };
    select(next);
  };

  if (!scene) {
    const unreadable = 'why' in seen && seen.why === 'nicht-lesbar';
    const why = unreadable ? t.unreadable(seen.file ?? '', seen.error ?? '') : t.noModel;
    const tip = unreadable ? undefined : t.noModelTip;
    const missing = (step: string) => (
      <StepHalves
        step={step}
        start={36}
        first={
          <>
            <BlockArrived block={block} />
            <p className={classes.warning} data-ifc-missing="" title={tip}>
              {why}
            </p>
          </>
        }
        second={
          <p className={classes.quiet} data-ifc-missing="" title={tip}>
            {why}
          </p>
        }
      />
    );
    return (
      <div data-ifc-page={block}>
        <BlockSteps
          definition="ifc-ansicht"
          steps={{
            Grundriss: { lead: t.leads.Grundriss, content: missing('Grundriss') },
            Axonometrie: { lead: t.leads.Axonometrie, content: missing('Axonometrie') },
          }}
        />
      </div>
    );
  }

  const storeys = scene.storeys;
  const storey =
    storeyChosen ?? storeys.find((s) => s.elevation !== null)?.name ?? storeys[0]?.name ?? '';
  const plan = storey ? ifcPlanOf(scene, storey, lit ? { highlight: lit.keys } : {}) : null;
  const axo = ifcAxoOf(scene, { yaw, ...(lit ? { highlight: lit.keys } : {}) });
  const labelOf = (key: string) => {
    const e = scene.byKey.get(key);
    return e ? `${e.classLabel} ${e.name}`.trim() : key;
  };
  const planShapes: IfcShape[] = (plan?.polygons ?? []).map((p) => ({
    id: p.id,
    key: p.key,
    label: labelOf(p.key),
    kind: p.kind,
    source: p.source,
    outer: p.outer,
    holes: p.holes,
  }));
  const axoShapes: IfcShape[] = axo.faces.map((f) => ({
    id: f.id,
    key: f.key,
    label: labelOf(f.key),
    kind: f.kind,
    source: f.source,
    outer: f.outer,
    holes: f.holes,
    light: lightOf(f.facing),
  }));
  const groupOf = colouring?.groupOf ?? new Map<string, number>();
  const litKeys = lit?.keys ?? new Set<string>();
  const legendNotes = [
    ...(colouring?.noGlobalId ? [{ text: t.noGlobalId, tip: t.noGlobalIdTip }] : []),
    ...(colouring && colouring.withoutValue > 0
      ? [{ text: t.withoutValue(colouring.withoutValue), tip: t.withoutValueTip }]
      : []),
    ...(colouring && colouring.notInList > 0
      ? [{ text: t.notInList(colouring.notInList), tip: t.notInListTip }]
      : []),
    { text: t.chosenSign },
    { text: t.litSign, tip: t.litSignTip },
    { text: t.boxSign, tip: t.boxSignTip },
  ];
  const colourChoice = (
    <ui.Choice
      label={t.colourBy}
      name={`ifc-farbe-${block}`}
      value={options.some((o) => o.value === colourBy) ? colourBy : 'klasse'}
      options={[
        { value: 'klasse', label: t.byClass },
        ...options.map((o) => ({
          value: o.value,
          label: t.byColumn(lists.length > 1 ? o.list + 1 : null, o.column),
        })),
      ]}
      onChoice={setColourBy}
    />
  );
  const common = (
    choice: ReactNode,
    notDrawn: readonly { key: string; classLabel: string; reason: string }[],
  ) => (
    <>
      <BlockArrived block={block} />
      <p data-ifc-file="">{t.file(seen.file ?? '', scene.schema)}</p>
      {choice}
      {colourChoice}
      {lit && lit.keys.size > 0 ? (
        <p className={classes.small} title={t.litTip}>
          {t.lit(lit.keys.size)}
        </p>
      ) : null}
      <Legend groups={colouring?.groups ?? []} notes={legendNotes} />
      <NotDrawn list={notDrawn} />
    </>
  );
  const storeyChoice = (
    <ui.Choice
      label={t.storey}
      name={`ifc-geschoss-${block}`}
      value={storey}
      options={storeys.map((s) => ({
        value: s.name,
        label: s.elevation === null ? t.storeyNoHeight(s.name) : s.name,
      }))}
      onChoice={setStorey}
    />
  );
  const turnChoice = (
    <ui.Choice
      label={t.turn}
      name={`ifc-blick-${block}`}
      value={String(yaw)}
      options={[45, 135, 225, 315].map((y) => ({ value: String(y), label: t.turns[y] ?? `${y}°` }))}
      onChoice={(v) => setYaw(Number(v))}
    />
  );
  const planDrawing = !plan ? (
    <p className={classes.quiet}>{t.noStoreyHeight}</p>
  ) : plan.reason ? (
    <p className={classes.warning}>{plan.reason}</p>
  ) : planShapes.length === 0 ? (
    <p className={classes.quiet} data-ifc-empty="" title={t.nothingCutTip}>
      {t.nothingCut}
    </p>
  ) : (
    <IfcDrawing
      shapes={planShapes}
      bounds={plan.bounds}
      flip
      label={t.drawing('Grundriss')}
      groupOf={groupOf}
      lit={litKeys}
      chosen={chosen}
      onChoose={choose}
    />
  );
  const axoDrawing =
    axoShapes.length === 0 ? (
      <p className={classes.quiet} data-ifc-empty="" title={t.nothingFacesTip}>
        {t.nothingFaces}
      </p>
    ) : (
      <IfcDrawing
        shapes={axoShapes}
        bounds={axo.bounds}
        flip={false}
        label={t.drawing('Axonometrie')}
        groupOf={groupOf}
        lit={litKeys}
        chosen={chosen}
        onChoose={choose}
      />
    );
  return (
    <div data-ifc-page={block}>
      <BlockSteps
        definition="ifc-ansicht"
        steps={{
          Grundriss: {
            lead: t.leads.Grundriss,
            content: (
              <StepHalves
                step="Grundriss"
                start={30}
                first={common(storeyChoice, plan?.notDrawn ?? [])}
                second={planDrawing}
              />
            ),
          },
          Axonometrie: {
            lead: t.leads.Axonometrie,
            content: (
              <StepHalves
                step="Axonometrie"
                start={30}
                first={common(turnChoice, axo.notDrawn)}
                second={axoDrawing}
              />
            ),
          },
        }}
      />
    </div>
  );
}

/** „Eigenschaften“ of an element chosen in the IFC-Ansicht: what the model says of it, missing as missing. */
export function IfcElementProperties({
  sel,
}: {
  sel: Extract<NonNullable<Selection>, { kind: 'ifc-element' }>;
}) {
  const { ui, texts, classes } = useDesign();
  const t = texts.ifcView;
  const workflow = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const report = useStore((s) => s.runReport);
  const ifcSource = useStore((s) => s.ifcSource);
  const facts = useMemo(() => {
    const seen = ifcViewSceneOf({ workflow, blockFiles, runReport: report, ifcSource }, sel.block);
    return 'scene' in seen ? ifcElementFacts(seen.scene, sel.key) : null;
  }, [workflow, blockFiles, report, ifcSource, sel.block, sel.key]);
  if (!facts) {
    return (
      <div data-properties="" data-properties-kind="ifc-element">
        <p className={classes.quiet}>{t.elementGone}</p>
      </div>
    );
  }
  const value = (v: string) =>
    v === '' ? (
      <span
        className={classes.quiet}
        data-properties-missing=""
        role="img"
        title={t.missing}
        aria-label={t.missing}
      >
        {t.missingSign}
      </span>
    ) : (
      v
    );
  const groups = [...new Set(facts.fields.map((f) => f.group))];
  return (
    <div data-properties="" data-properties-kind="ifc-element" data-ifc-element={facts.key}>
      <p data-properties-head="">
        <span className={classes.strong} data-properties-name="">
          {facts.name || facts.classLabel}
        </span>
        <span>{` · ${t.element}`}</span>
      </p>
      <dl data-ifc-facts="">
        <dt>{t.facts.klasse}</dt>
        <dd>{facts.classLabel}</dd>
        <dt>{t.facts.name}</dt>
        <dd>{value(facts.name)}</dd>
        <dt>{t.facts.geschoss}</dt>
        <dd>{value(facts.storey)}</dd>
        <dt>{t.facts.globalId}</dt>
        <dd>{value(facts.globalId)}</dd>
        <dt>{t.facts.darstellung}</dt>
        <dd data-ifc-status={facts.status}>
          {t.status[facts.status] ?? facts.status}
          {facts.reason ? <span className={classes.quiet}>{` · ${facts.reason}`}</span> : null}
        </dd>
      </dl>
      {facts.fields.length === 0 ? <p className={classes.quiet}>{t.noFields}</p> : null}
      {groups.map((g) => (
        <section key={g} data-ifc-fields={g} aria-label={t.fieldsHead[g] ?? g}>
          <ui.Subheading>{t.fieldsHead[g] ?? g}</ui.Subheading>
          <dl>
            {facts.fields
              .filter((f) => f.group === g)
              .map((f) => [
                <dt key={`${f.label}-n`}>{f.label}</dt>,
                <dd key={`${f.label}-v`}>{value(f.value)}</dd>,
              ])}
          </dl>
        </section>
      ))}
    </div>
  );
}
