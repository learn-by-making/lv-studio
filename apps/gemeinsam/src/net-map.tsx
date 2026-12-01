/**
 * The Fahrplan of the frame after the draft „Netz fein“: the open Workflow as a
 * reduced node graph. The LVZ is one long stop, a capsule standing upright, every line arrives at it
 * on its own height; sources at the left (○, with their file), steps between (◇ übersetzt, □ Arbeit),
 * what goes out as branches at the right (■, with its file, dashed while not written). Track 5 px
 * at right angles, dotted where it starts at a stop that is not current. A line is one of the 14
 * families, coloured as in the Baukasten, and carries the family's three letters on a plaque
 * where it starts, never colour alone.
 *
 * Where everything stands is `netLayout()` (packages/stapel), pure and tested; this part only draws,
 * in grid units scaled here. Like every shared part it writes no class, no colour and no word: the
 * track and the plaques carry `data-line` and `data-fam` (the family, the attribute the Baukasten's
 * colours read), a stop `data-stop-kind`, `data-state`,
 * `data-current`, `data-frozen`, a piece of track `data-stale`; the layout's CSS draws them and the
 * words come from the layout's texts (`texts.transitMap.net`). The open Spur's marks come from
 * `useRunMarks()` (`runMarksOf`), never computed here.
 *
 * A stop is a button (Tab, Enter, Space) and opens what it opens in the old Fahrplan: in the
 * LV-Erstellung the block at its node (its page or the general station view), elsewhere the
 * station's page or, without one, the Baukasten (`onStation`).
 */
import { type NavTarget, useStack, useStore, withLiveGraph } from '@lv-studio/app-state';
import { countManualChanges } from '@lv-studio/lv-model';
import { isLvTrack, type NetMap, type NetStop, netLayout, netLinesOf, trackTitle, workflowNodesOf } from '@lv-studio/stapel';
import { familyInfo, mainLvBlock } from '@lv-studio/workflow';
import { type KeyboardEvent, useEffect, useMemo, useRef } from 'react';
import { useDesign } from './design.js';
import { navigate } from './frame.js';
import { stationForBlock } from './level.js';
import { useRunMarks } from './refresh.js';
import { KIT_WINDOW_ID, minimizeWindow, TRANSIT_WINDOW_ID } from './window-frame.js';
import { useLvStation } from './workflow-tabs.js';

export interface NetMapProps {
  /** A block without a page of its own outside the LV-Erstellung: the layout shows it in the Baukasten. */
  onStation: (track: string, block: string) => void;
  /** Whether the legend „Linien / Stationen / Zeichen“ is shown (the frame's button „Legende“). */
  legend?: boolean;
}

/* The grid in pixels, after the draft (7-netz-fein.html, `function fahrplan()`). */
const COL = 150;
const ROW = 38;
const LEFT = 84;
const TOP = 54;
const RIGHT = 110;
const x = (col: number) => LEFT + col * COL;
const y = (row: number) => TOP + row * ROW;

/** The shape of a stop by its kind; a capsule spans its rows. */
function Shape({ s }: { s: NetStop }) {
  const cx = x(s.column);
  const cy = y(s.row);
  if (s.kind === 'kapsel') {
    const top = y(s.row) - 14;
    return <rect data-shape="" x={cx - 10} y={top} width={20} height={y(s.rowEnd) + 14 - top} rx={10} />;
  }
  if (s.kind === 'eingang') return <circle data-shape="" cx={cx} cy={cy} r={6.5} />;
  if (s.kind === 'uebersetzt') return <rect data-shape="" x={cx - 6} y={cy - 6} width={12} height={12} transform={`rotate(45 ${cx} ${cy})`} />;
  return <rect data-shape="" x={cx - 6.5} y={cy - 6.5} width={13} height={13} />;
}

/** The area a click finds the stop in: its shape and its name, not only their painted lines. */
function HitArea({ s, name }: { s: NetStop; name: string }) {
  const cx = x(s.column);
  const w = Math.max(28, name.length * 7 + 8);
  const top = y(s.row) - (s.kind === 'kapsel' ? 38 : 26);
  const bottom = (s.kind === 'kapsel' ? y(s.rowEnd) : y(s.row)) + 14;
  return <rect data-hit="" x={cx - w / 2} y={top} width={w} height={bottom - top} />;
}

/** The small file sign: a sheet with a folded corner. */
function FileSign({ at, left, top, title }: { at: NetStop['file']; left: number; top: number; title: string }) {
  return (
    <path data-file="" data-unwritten={at === 'unwritten' ? '' : undefined} d={`M${left} ${top} h6 l4 4 v9 h-10 z M${left + 6} ${top} v4 h4`}>
      <title>{title}</title>
    </path>
  );
}

/** How wide a plaque is: room for a family's three letters. */
const PLAQUE = 30;

/** A line's plaque: its family's letters on the family's colour. */
function Plaque({ line, left, top }: { line: string; left: number; top: number }) {
  return (
    <g data-plaque="" data-line={line} data-fam={line}>
      <rect x={left} y={top} width={PLAQUE} height={16} rx={4} />
      <text x={left + PLAQUE / 2} y={top + 12} textAnchor="middle">
        {line}
      </text>
    </g>
  );
}

function Drawing({ map, current, nodeName, open }: { map: NetMap; current: string | null; nodeName: (id: string | null) => string | null; open: (s: NetStop) => void }) {
  const { texts } = useDesign();
  const t = texts.transitMap.net;
  const word = (s: string) => texts.node.tier[s] ?? s;
  const width = x(Math.max(0, map.columns - 1)) + RIGHT;
  const height = y(Math.max(0, map.rows - 1)) + 26;
  const signsOf = (s: NetStop) => [
    ...(s.hand ? [['hand', t.signs.hand, t.signWords.hand] as const] : []),
    ...(s.state === 'fehler' ? [['error', t.signs.error, t.signWords.error] as const] : []),
    ...(s.stale ? [['stale', t.signs.stale, t.signWords.stale] as const] : s.fresh ? [['fresh', t.signs.fresh, t.signWords.fresh] as const] : []),
  ];
  const key = (e: KeyboardEvent, s: NetStop) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    open(s);
  };
  return (
    <svg data-net="" width={width} height={height}>
      {map.segments.map((g) => (
        <path
          key={`${g.from}>${g.to}`}
          data-segment=""
          data-line={g.line}
          data-fam={g.line}
          data-stale={g.stale ? '' : undefined}
          d={g.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.x)} ${y(p.y)}`).join(' ')}
        />
      ))}
      {map.stops.map((s) => {
        const cx = x(s.column);
        const cy = y(s.row);
        const here = current === s.rid;
        const signs = signsOf(s);
        const name = `${s.label}${signs.map((g) => ` ${g[1]}`).join('')}`;
        const label = t.stop(s.label, t.kinds[s.kind] ?? s.kind, nodeName(s.node), word(s.state), signs.map((g) => g[2]));
        return (
          <g
            key={s.rid}
            role="button"
            tabIndex={0}
            data-stop={s.rid}
            data-stop-kind={s.kind}
            data-line={s.line}
            data-fam={s.line}
            data-state={s.state}
            data-signs={signs.length > 0 ? '' : undefined}
            data-current={here ? '' : undefined}
            data-frozen={s.frozen ? '' : undefined}
            data-checkpoint={s.checkpoint ? '' : undefined}
            aria-current={here ? 'true' : undefined}
            aria-label={label}
            onClick={() => open(s)}
            onKeyDown={(e) => key(e, s)}
          >
            <title>{label}</title>
            <HitArea s={s} name={name} />
            {here && s.kind !== 'kapsel' ? <circle data-ring="" cx={cx} cy={cy} r={12} /> : null}
            <Shape s={s} />
            {s.kind === 'kapsel' ? (
              <text data-stop-name="" x={cx} y={cy - 24} textAnchor="middle">
                {name}
              </text>
            ) : (
              <text data-stop-name="" x={cx} y={cy - 12} textAnchor="middle">
                {name}
              </text>
            )}
            {s.plaque === 'before' ? <Plaque line={s.line} left={cx - 12 - PLAQUE} top={cy - 8} /> : null}
            {s.plaque === 'after' ? <Plaque line={s.line} left={cx + 12} top={cy - 8} /> : null}
            {s.file === 'in' ? <FileSign at={s.file} left={cx - 26 - PLAQUE} top={cy - 7} title={t.file.in} /> : null}
            {s.file && s.file !== 'in' && s.kind !== 'kapsel' ? (
              <FileSign at={s.file} left={cx + 12} top={cy - 7} title={s.file === 'out' ? t.file.out : t.file.unwritten} />
            ) : null}
            {s.file && s.kind === 'kapsel' ? <FileSign at={s.file} left={cx + 16} top={y(s.rowEnd) - 2} title={t.file.out} /> : null}
          </g>
        );
      })}
    </svg>
  );
}

/** The legend: the families the map uses (letters and name), the four kinds of stop and the capsule, the signs. */
function Legend({ map }: { map: NetMap }) {
  const { texts } = useDesign();
  const t = texts.transitMap.net;
  const l = t.legend;
  return (
    <div data-transit-legend="" data-net-legend="" role="group" aria-label={texts.transitMap.legend}>
      <div data-legend-part="lines">
        <b>{l.lines}</b>
        {netLinesOf(map).map((line) => (
          <span key={line} data-key="line">
            <span data-plaque-key="" data-line={line} data-fam={line} aria-hidden="true">
              {line}
            </span>
            {familyInfo(line).name}
          </span>
        ))}
      </div>
      <div data-legend-part="stops">
        <b>{l.stops}</b>
        {(['eingang', 'uebersetzt', 'arbeit', 'ausgabe', 'kapsel'] as const).map((k) => (
          <span key={k} data-key="stop">
            <span data-stop-key={k} aria-hidden="true" />
            {t.kinds[k]}
          </span>
        ))}
      </div>
      <div data-legend-part="signs">
        <b>{l.signs}</b>
        {(['hand', 'stale', 'fresh', 'error'] as const).map((k) => (
          <span key={k} data-key="sign">
            <span data-sign-key="" aria-hidden="true">
              {t.signs[k]}
            </span>
            {t.signWords[k]}
          </span>
        ))}
        <span data-key="sign">
          <span data-dotted-key="" aria-hidden="true" />
          {l.dotted}
        </span>
        <span data-key="sign">
          <span data-file-key="" aria-hidden="true" />
          {l.file}
        </span>
        <span data-key="sign">
          <span data-file-key="" data-unwritten="" aria-hidden="true" />
          {l.unwritten}
        </span>
      </div>
    </div>
  );
}

/** The Fahrplan of the open Workflow (the LV-Erstellung of the open Gewerk, or the Spur open now). */
export function NetMapView({ onStation, legend = false }: NetMapProps) {
  const { texts, classes } = useDesign();
  const t = texts.transitMap;
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const live = useStore((s) => s.workflow);
  const positions = useStore((s) => s.project?.positions);
  const marks = useRunMarks();
  const shown = useLvStation();
  const current = shown.workflow?.node && shown.station ? `${shown.workflow.node}/${shown.station.id}` : (shown.station?.id ?? null);
  const shownStack = stack ? withLiveGraph(stack, active, live) : null;
  const track = shownStack ? (shownStack.tracks.find((x) => x.id === active) ?? shownStack.tracks.find((x) => isLvTrack(x)) ?? null) : null;
  const isOpen = track !== null && track.id === active;
  const main = track ? mainLvBlock(track.workflow) : undefined;
  const mainRid = main ? [...main.path, main.block.id].join('/') : null;
  const handEdited = isOpen && mainRid !== null && countManualChanges(positions ?? []) > 0;
  const map = useMemo(
    () => (track ? netLayout(track, isOpen ? { changed: marks.changed, hand: new Set(handEdited && mainRid ? [mainRid] : []) } : {}) : null),
    [track, isOpen, marks.changed, handEdited, mainRid],
  );
  // The stop shown now stays in sight: the map scrolls sideways to it when it lies outside.
  const scroller = useRef<HTMLDivElement>(null);
  const here = map?.stops.find((s) => s.rid === current);
  const hereX = here ? x(here.column) : null;
  useEffect(() => {
    const el = scroller.current;
    if (!el || hereX === null) return;
    if (hereX < el.scrollLeft + 60 || hereX > el.scrollLeft + el.clientWidth - 100) el.scrollLeft = Math.max(0, hereX - el.clientWidth / 2);
  }, [hereX]);
  if (!stack || !track || !map) return <p className={classes.quiet}>{t.noProject}</p>;
  const nodes = new Map(workflowNodesOf(track).map((n) => [n.id, n.label]));
  const nodeName = (id: string | null) => (id ? (nodes.get(id) ?? id) : null);
  const trade = track.trade;
  // A stop opens what it opens in the old Fahrplan (the Fahrplan's frame goes small where it
  // would cover what opens; an open Baukasten window goes small too).
  const toPage = (target: NavTarget) => {
    navigate(target);
    minimizeWindow(KIT_WINDOW_ID);
  };
  const open = (s: NetStop) => {
    minimizeWindow(TRANSIT_WINDOW_ID);
    if (s.node) {
      toPage({ kind: 'workflow', phase: track.phase, track: track.id, trade, node: s.node, station: s.block });
      return;
    }
    const station = stationForBlock(s.definition, track.phase);
    if (station) toPage({ kind: 'workflow', phase: track.phase, track: track.id, trade, station });
    else onStation(track.id, s.block);
  };
  const title = trackTitle(stack, track);
  return (
    <div data-transit-map="" data-net-map="" role="group" aria-label={t.net.area(title)}>
      {map.stops.length === 0 ? (
        <p className={classes.quiet}>{t.net.empty}</p>
      ) : (
        <div data-net-scroll="" ref={scroller}>
          <Drawing map={map} current={current} nodeName={nodeName} open={open} />
        </div>
      )}
      {legend ? <Legend map={map} /> : null}
    </div>
  );
}
