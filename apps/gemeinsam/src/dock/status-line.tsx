/**
 * The status line under the work area of the frame. Left the place: the VE (the Gewerk) and the phase
 * of the open Workflow — a project-wide Workflow says „projektweit“ alone (it spans all VEs) — with the whole path
 * project / Gewerk / group / station as its tooltip; then the station's state as a word and its Stand
 * where the model has one. In the middle the layout's last message. No sum and no counter: the sum
 * stands in the table's sum row, what is open in „Offene Punkte“ and „Hinweise“.
 *
 * At half width (`narrow`) only the VE and a button „mehr“ stand there; the rest opens as a small
 * panel above it.
 *
 * Everything comes from existing models: `useNavigation`, the station model (`useStationModel`), the
 * Stände (`sourcesOfBlock`, `activeStand`). Nothing is calculated here.
 *
 * Like every shared part it writes no class, no colour and no word of its own: `data-status-line`,
 * `data-status-part` = ort | zustand | stand | meldung | mehr, inside „ort“
 * `data-status-place` = ve | lp, `data-status-more`
 * the panel at half width; words from the layout (`StatusLineWords`) and the Design (`texts.node.tier`).
 *
 * `end` (optional) is the layout's own piece at the right end (`data-status-part="ende"`), after
 * everything else, in both widths, and also without a project; the line says nothing of its own there.
 */
import { type NavModel, sourcesOfBlock, useStore } from '@lv-studio/app-state';
import { activeStand, type Project, type SumWithGaps } from '@lv-studio/lv-model';
import type { Workflow } from '@lv-studio/workflow';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { useNavigation } from './frame.js';
import { stationGroupWord } from '../texts.js';
import { useStationModel } from './workflow-tabs.js';

/** The words of the status line, from the layout. */
export interface StatusLineWords {
  /** The accessible name of the line. */
  line: string;
  /** The accessible name of the place (VE and phase). */
  path: string;
  /** The VE and the LP of the open Workflow; `all…` where a project-wide Workflow is open. */
  place: { ve: (name: string) => string; lp: (phase: string) => string; /** A project-wide Workflow: over all VEs, in no single phase. */ wide: string };
  /** Between two parts of the path (a sign; the frame: „/“). */
  separator: string;
  /** The station's Stand: the file it was read from. */
  stand: (file: string) => string;
  /** The button at half width, and its tooltip. */
  more: string;
  moreTip: string;
}

/* ---------- pure ---------- */

/** The path project / Gewerk / group / station; a part the model does not have is left out. */
export function statusPath(parts: { project?: string | null; trade?: string | null; group?: string | null; station?: string | null }): string[] {
  return [parts.project, parts.trade, parts.group, parts.station].filter((x): x is string => typeof x === 'string' && x.trim() !== '');
}

/** What is open in the LV: the counts of the sum row and the open Prüfmarken, or null when nothing is. */
export function openCounts(
  gaps: Pick<SumWithGaps, 'noQuantity' | 'noPrice'> | null | undefined,
  marks = 0,
): { quantities: number; prices: number; marks: number } | null {
  const quantities = gaps?.noQuantity ?? 0;
  const prices = gaps?.noPrice ?? 0;
  if (quantities === 0 && prices === 0 && marks === 0) return null;
  return { quantities, prices, marks };
}

/**
 * The Stand of a station: the file name of the active Stand of the first input it reads that has one;
 * null where the block reads no input, or no Stand records a file name.
 */
export function standOfStation(
  project: Pick<Project, 'stands'> | null | undefined,
  workflow: Workflow,
  rid: string,
  blockFiles: Parameters<typeof sourcesOfBlock>[2],
): string | null {
  for (const source of sourcesOfBlock(workflow, rid, blockFiles)) {
    const name = activeStand(project?.stands ?? [], source)?.fileName;
    if (name) return name;
  }
  return null;
}

/* ---------- the part ---------- */

export function StatusLine({
  words,
  narrow = false,
  message = null,
  end = null,
  shown,
}: {
  words: StatusLineWords;
  narrow?: boolean;
  message?: ReactNode;
  /** The layout's piece at the right end of the line (the frame: „Beispiel-Oberfläche“). */
  end?: ReactNode;
  /** The navigation the layout shows, where it is not the open one (an LV chosen that lacks the open Workflow). */
  shown?: NavModel | null;
}) {
  const { texts, classes } = useDesign();
  const openNav = useNavigation();
  const nav = shown === undefined ? openNav : shown;
  const here = useStationModel();
  const project = useStore((s) => s.project);
  const workflow = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const [more, setMore] = useState(false);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!more) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return;
      setMore(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', away);
    };
  }, [more]);
  const endPart = end ? <span data-status-part="ende">{end}</span> : null;
  if (!nav)
    return endPart ? (
      <section data-status-line="" data-narrow={narrow ? '' : undefined} aria-label={words.line}>
        <span data-status-space="" />
        {endPart}
      </section>
    ) : null;

  const entry = here?.entry ?? null;
  // The group by the layout's word (the frame says input, data, work, output).
  const bucket = entry ? (here?.model.groups.find((b) => b.stations.includes(entry)) ?? null) : null;
  const group = bucket ? stationGroupWord(texts, bucket.group) : null;
  const path = statusPath({ project: nav.project, trade: nav.trade?.name ?? null, group, station: entry?.label ?? nav.active?.label ?? null });
  const state = entry ? (texts.node.tier[entry.state.stage] ?? entry.state.stage) : null;
  const stand = entry ? standOfStation(project, workflow, entry.reportId, blockFiles) : null;

  const wide = nav.active?.projektweit === true;
  const trade = nav.trade?.name ?? null;
  const phase = nav.active?.ablaufphase ?? null;
  // A project-wide Workflow says so once, in the place of the phase: no VE.
  const ve = wide ? null : trade ? words.place.ve(trade) : null;
  const lp = wide ? words.place.wide : phase ? words.place.lp(phase) : null;
  const ort = (withLp: boolean) => (
    <span data-status-part="ort" role="group" aria-label={words.path} title={path.join(` ${words.separator} `)}>
      {ve ? <span data-status-place="ve">{ve}</span> : null}
      {withLp && lp ? <span data-status-place="lp">{lp}</span> : null}
    </span>
  );
  const stateAndStand = (
    <>
      {state ? <span data-status-part="zustand">{state}</span> : null}
      {stand ? <span data-status-part="stand">{words.stand(stand)}</span> : null}
    </>
  );
  const said = message ? (
    <span data-status-part="meldung" className={classes.quiet}>
      {message}
    </span>
  ) : null;

  if (narrow) {
    return (
      <section ref={root} data-status-line="" data-narrow="" aria-label={words.line}>
        {ort(false)}
        <span data-status-space="" />
        <button type="button" data-status-part="mehr" aria-expanded={more} title={words.moreTip} onClick={() => setMore(!more)}>
          {words.more}
        </button>
        {more ? (
          <div data-status-more="" role="group" aria-label={words.line}>
            {ort(true)}
            {stateAndStand}
            {said}
          </div>
        ) : null}
        <span role="status" aria-live="polite" data-status-said="">
          {more ? null : said}
        </span>
        {endPart}
      </section>
    );
  }
  return (
    <section ref={root} data-status-line="" aria-label={words.line}>
      {ort(true)}
      {stateAndStand}
      <span data-status-space="" />
      <span role="status" aria-live="polite" data-status-said="">
        {said}
      </span>
      <span data-status-space="" />
      {endPart}
    </section>
  );
}
