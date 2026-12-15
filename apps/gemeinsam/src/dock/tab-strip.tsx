/**
 * The content of the window „Workflow“: the open Workflow by its name and its Bausteine (one level up the
 * Workflows of the VE). Workflows are switched by the tabs above alone (NF1): a Workflow's name here only
 * chooses it for „Eigenschaften“ (the layout's `onWorkflow`). A click on a Baustein goes through the one
 * navigation (`navigate`): the layout's navigator shows the block in the middle; IN and OUT list their
 * files in place (`BoundaryFiles`).
 *
 * Three sortings of the open Workflow's Bausteine (the frame's switch „Ablauf | Art | Zustand“ chooses, `view`):
 * - `ablauf`: in the order of the run (`executionOrder()`, as the station model keeps them), one list;
 * - `art`: under the words of their Arten (`ROLE_ORDER`, the model's buckets), the run order kept
 *   inside each; an Art without a Baustein is left out;
 * - `zustand` (grilling 7 Dec 2026, Q49, Q51; NE16.8): what needs the planner first — Fehler, zu prüfen, nicht
 *   aktuell, offen, fertig (`STATE_GROUPS`), the state each block's `nodeState()`; the run order kept inside each,
 *   a state without a Baustein left out. The state's word stands as the group's head and beside each name.
 * In both the sign of the block's Art (`ArtSign`, `roleOf` through the model) stands before its name,
 * the state is a word, and a click takes the same path. The open block is `aria-current` in both.
 *
 * Two shapes, chosen by the layout from where the window stands:
 * - `row` (docked top or bottom): two rows — the open Workflow's name (one level up the Workflows), under
 *   it its Bausteine, one row; sorted by Art at half width (`narrow`) each Art folds
 *   to one button with its count, and a click opens its Bausteine as a small list.
 * - `column` (docked left or right, or floating): one vertical list — the open Workflow's name, unfolded
 *   with its Bausteine (one level up the Workflows in their order). Names that do not fit are cut by the
 *   layout's CSS; the full name stays in the tooltip.
 *
 * One state per block: the blocks, their order and their state come from `stationModel()` (via
 * `useStationModelOf`), the marks — ◆ Prüfpunkt, „ungeprüft“, not current — from `runMarksOf()` (via
 * `useRunMarks`). Never from `Track.steps`. The Arten are the model's (`StationModel.roles`), named by
 * the Art's word (`ROLE_NAME`).
 *
 * Like every shared part it writes no class, no colour and no word of its own: the strip carries
 * `data-tab-strip` with `data-tab-orientation` and `data-tab-view`, the rows `data-tab-row`, the nodes
 * `data-workflow-tab` (in the column inside `data-workflow-item`), the blocks `data-lv-station` (the
 * same attributes the other layouts' tabs carry, so the smoke walk finds them) with the sign
 * `data-art-sign`, `data-state` with the stage, and the marks `data-tab-mark`; the list in the order of
 * the run `data-station-run`; an Art `data-station-group` (the Art) with `data-station-group-name`,
 * folded `data-station-group-button`, `-count`, `-current` and `data-station-group-list`. The other
 * words are the layout's (`TabStripWords`) and the shared ones of the Design (`texts.node.tier`,
 * `texts.refresh`). A state is a word as well, never colour alone.
 */
import {
  type NavModel,
  type NodeStage,
  type NavStation,
  type NavWorkflow,
  type RunMarks,
  type StationBucket,
  type StationEntry,
  stepsOfOpen,
} from '@lv-studio/app-state';
import { type BlockInstance, type BlockRole, INPUT_NODE_ID, instanceLabel, OUTPUT_NODE_ID, reportId, ROLE_NAME } from '@lv-studio/workflow';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArtSign } from './art-sign.js';
import { BoundaryFiles } from './boundary-files.js';
import { useDesign } from '../controls/design.js';
import { navigate, useNavigation } from './frame.js';
import { staleIn, useRunMarks } from './refresh.js';
import { select, useSelection } from './selection.js';
import { openLevelBlock, type ShownLevel, useLevelStates, useShownLevel } from './shown-level.js';
import { useStationModelOf } from './station-view.js';
import { activeLvWorkflow, useLvStation } from './workflow-tabs.js';

/** The words the strip needs, from the layout. */
export interface TabStripWords {
  /** The accessible name of the row (or list) of Workflow nodes. */
  workflows: string;
  /** The accessible name of the row of the open node's blocks. */
  stations: string;
  /** Said where there is no LV track open. */
  noWorkflows: string;
  /** Said where the open node has no blocks. */
  noStations: string;
  /** Said where the open Workflow has no Bausteine (Vergabe, Grundlagen: no Workflow nodes). */
  workflowWithoutStations: string;
  /** The group of the blocks on the top level beside the Workflow nodes („Ohne Workflow“). */
  outside: string;
  /** The heads of the sorting „Zustand“, one per group of `STATE_GROUPS` (NE16.8). */
  stateGroups: Record<StateGroup, string>;
}

/**
 * The blocks on the top level of the open LV track that stand in no Workflow node (`NavModel.outside`,
 * NB1.2): a group of their own after the Workflows, its word first. A click chooses the block for
 * „Eigenschaften“ (the layout's `onBlock` shows that window); it never opens the Baukasten, which is reached by
 * its own sign (NF2, as a Baustein's click in the Baukasten). The chosen one is current. Nothing when there is none.
 */
function OutsideGroup({ words, nav, row = false, onBlock }: { words: TabStripWords; nav: NavModel | null; row?: boolean; onBlock?: (id: string) => void }) {
  const sel = useSelection();
  const blocks = nav?.outside ?? [];
  if (blocks.length === 0) return null;
  const track = nav?.active?.track ?? null;
  // Like a step (`StepTab`): the state stands as attributes only (`data-state`, `data-needs-work`).
  return (
    <div data-workflow-outside="" {...(row ? { 'data-tab-row': 'outside' } : {})} role="group" aria-label={words.outside}>
      <span data-station-group-name="" aria-hidden="true">
        {words.outside}
      </span>
      {blocks.map((s) => {
        const current = sel?.kind === 'block' && sel.node === null && sel.track === track && sel.id === s.id;
        return (
          <button
            key={s.id}
            type="button"
            data-outside-block={s.id}
            data-state={s.state}
            data-needs-work={s.needsWork ? '' : undefined}
            aria-current={current ? 'true' : undefined}
            title={s.label}
            onClick={() => {
              if (!track) return;
              select({ kind: 'block', track, node: null, id: s.id, reportId: s.id, view: 'kit' });
              onBlock?.(s.id);
            }}
          >
            <span data-tab-label="">{s.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The block „Ohne Workflow“ the strip stands at, or null (NB1.6): the chosen block is one of `NavModel.outside`
 * of the open LV track. While it is chosen the strip unfolds no Workflow and marks no block of one as current, so
 * only the chosen block is current (NF2: the click only chooses it, the open tab stays).
 */
function useOutsideChosen(nav: NavModel | null): string | null {
  const sel = useSelection();
  if (sel?.kind !== 'block' || sel.node !== null || sel.track !== (nav?.active?.track ?? null)) return null;
  return nav?.outside.some((s) => s.id === sel.id) ? sel.id : null;
}

/**
 * The Workflow nodes the strip lists: those of the open Workflow only — never the LV-Erstellung's under
 * another Workflow's name. A Workflow without nodes (Vergabe, Abrechnung, Grundlagen) lists its steps
 * instead (`stepsOfOpen`). Without an open Workflow: every Workflow node of the model.
 */
export function stripWorkflows(nav: NavModel | null): NavWorkflow[] {
  const nodes = (nav?.workflows ?? []).filter((w) => w.node !== null);
  const open = nav?.active;
  return open ? nodes.filter((w) => w.track === open.track) : nodes;
}

/**
 * One step of a Workflow whose entries are steps (Vergabe, Abrechnung, Grundlagen, Offene Punkte):
 * its name; a click goes through the one navigation to its target (its page). The shown
 * one is `aria-current`. The model's state stands only as attributes (`data-state`, `data-needs-work`)
 * and no count is drawn: a project-wide Workflow's steps count its own content, not the LVs' („keine“
 * beside a room list that is loaded), so a number here could say what is not so.
 */
function StepTab({ s, current, role }: { s: NavStation; current: boolean; role?: 'tab' }) {
  return (
    <button
      type="button"
      {...(role ? { role, 'aria-selected': current } : {})}
      data-workflow-tab={s.id}
      data-workflow-step=""
      data-state={s.state}
      data-needs-work={s.needsWork ? '' : undefined}
      aria-current={current ? 'true' : undefined}
      title={s.label}
      onClick={() => navigate(s.target)}
    >
      <span data-tab-label="">{s.label}</span>
    </button>
  );
}

/** The steps of the open Workflow as the strip's entries, in every sorting and both shapes. */
function StepList({ steps, current, orientation, words, view }: { steps: NavStation[]; current: string | null; orientation: TabStripOrientation; words: TabStripWords; view: TabStripView }) {
  if (orientation === 'column') {
    return (
      <nav data-tab-strip="" data-tab-orientation="column" data-tab-view={view} data-tab-steps="" aria-label={words.workflows}>
        {steps.map((s) => (
          <div key={s.id} data-workflow-item={s.id} data-open={s.id === current ? '' : undefined}>
            <StepTab s={s} current={s.id === current} />
          </div>
        ))}
      </nav>
    );
  }
  return (
    <div data-tab-strip="" data-tab-orientation="row" data-tab-view={view} data-tab-steps="">
      <div data-tab-row="workflows" role="tablist" aria-label={words.workflows}>
        {steps.map((s) => (
          <StepTab key={s.id} s={s} current={s.id === current} role="tab" />
        ))}
      </div>
    </div>
  );
}

/** What the strip says when it lists no Station: the open Workflow has none, or no LV is open. */
function emptyWord(nav: NavModel | null, words: TabStripWords): string {
  return nav?.active ? words.workflowWithoutStations : words.noWorkflows;
}

/** The two shapes of the strip: two rows, or one vertical list. */
export type TabStripOrientation = 'row' | 'column';

/**
 * The sortings of the open Workflow's Bausteine (9 Dec 2026; „Zustand“ NE16.8): `ablauf` in the order of
 * the run, `art` under the words of their Arten, `zustand` by what needs the planner first. Default: `ablauf`.
 */
export type TabStripView = 'ablauf' | 'art' | 'zustand';

/** The groups of the sorting „Zustand“, worst first, and the stages of `nodeState()` each holds. */
export type StateGroup = 'fehler' | 'pruefen' | 'veraltet' | 'offen' | 'fertig' | 'geplant';
export const STATE_GROUPS: readonly { key: StateGroup; stages: readonly NodeStage[] }[] = [
  { key: 'fehler', stages: ['fehler'] },
  { key: 'pruefen', stages: ['warnung'] },
  { key: 'veraltet', stages: ['veraltet'] },
  { key: 'offen', stages: ['offen', 'wartet'] },
  { key: 'fertig', stages: ['gut'] },
  { key: 'geplant', stages: ['geplant'] },
];

/** The entries under the groups of „Zustand“, each group in the run order of `entries`; empty groups left out. */
export function stateGroupsOf(entries: readonly StripEntry[], stageOf: (e: StripEntry) => NodeStage, words: Record<StateGroup, string>): Group[] {
  return STATE_GROUPS.map((g) => ({ key: g.key, label: words[g.key], entries: entries.filter((e) => g.stages.includes(stageOf(e))) })).filter((g) => g.entries.length > 0);
}

/** „nicht aktuell“ (a workflow: any block inside it), ◆ and „ungeprüft“ of a report id. */
function Marks({ marks, rid, inside }: { marks: RunMarks; rid: string; inside: boolean }) {
  const t = useDesign().texts.refresh;
  const checkpoints = inside ? [...marks.checkpoints].filter(([k]) => k.startsWith(`${rid}/`)).map(([, v]) => v) : [marks.checkpoints.get(rid)].filter((v) => v !== undefined);
  const checkpoint = checkpoints.includes('open') ? 'open' : checkpoints.length > 0 ? 'confirmed' : null;
  return (
    <>
      {staleIn(marks, rid, inside) ? (
        <span data-tab-mark="stale" data-node-stale="" title={t.staleTitle}>
          {t.refreshSign} {t.stale}
        </span>
      ) : null}
      {checkpoint ? (
        <span data-tab-mark="checkpoint" data-checkpoint={checkpoint} title={checkpoint === 'open' ? t.checkpointOpen : t.checkpointConfirmed}>
          {checkpoint === 'open' ? t.checkpointSign : t.checkpointConfirmedSign}
        </span>
      ) : null}
      {!inside && marks.unchecked.has(rid) ? (
        <span data-tab-mark="unchecked" title={t.uncheckedTitle}>
          {t.unchecked}
        </span>
      ) : null}
    </>
  );
}

/** The group's key on screen (`data-station-group`): its Art, or its state in „Zustand“. */
const groupKey = (b: { key: string }): string => b.key;

/** The Arten that hold a Baustein of the open node, in the model's order (`ROLE_ORDER`). */
export function shownGroups(model: { roles: StationBucket[] } | null): StationBucket[] {
  return (model?.roles ?? []).filter((b) => b.stations.length > 0);
}

/**
 * One Baustein as a tab: the sign of its Art, its name, its state as a word, the marks; the open one is
 * selected and current. The sign is named by the Art's word (`ROLE_NAME`), so it is never alone.
 */
function StationTab({ s, current, marks, word, onChosen }: { s: StationEntry; current: boolean; marks: RunMarks; word: string; onChosen?: () => void }) {
  const name = `${s.label}: ${word}`;
  return (
    <button
      type="button"
      role="tab"
      data-lv-station={s.id}
      data-state={s.state.stage}
      aria-selected={current}
      aria-current={current ? 'true' : undefined}
      aria-label={name}
      title={name}
      onClick={() => {
        // The one path of a click on a block, in both sortings: the navigation to its target.
        navigate(s.nav.target);
        onChosen?.();
      }}
    >
      <ArtSign role={s.role} label={ROLE_NAME[s.role]} />
      <span data-tab-label="">{s.label}</span>
      <span data-tab-state="">{word}</span>
      <Marks marks={marks} rid={s.reportId} inside={false} />
    </button>
  );
}

/**
 * IN or OUT of the open Workflow as a tab (NE3): Bausteine of the Baukasten like any other, so the window
 * lists them where the Baukasten and the Fahrplan have them. Its state is the level's (`nodeState()`); a
 * click chooses it (`openLevelBlock`) and lists its files right under it (`BoundaryFiles`, NF1), never the
 * Baukasten; a second click closes the list.
 */
function BoundaryTab({ b, level, word, onChosen }: { b: BlockInstance; level: ShownLevel; word: (stage: string) => string; onChosen?: () => void }) {
  const states = useLevelStates(level);
  const sel = useSelection();
  const [files, setFiles] = useState(false);
  const closeFiles = useCallback(() => setFiles(false), []);
  // Chosen when it is the Baustein chosen now (it has no page the window could show).
  const current = sel?.kind === 'block' && sel.track === level.track.id && sel.reportId === reportId(level.path, b.id);
  const stage = states.get(b.id)?.stage ?? 'offen';
  const label = instanceLabel(b);
  const name = `${label}: ${word(stage)}`;
  return (
    <>
      <button
        type="button"
        role="tab"
        data-lv-station={b.id}
        data-lv-boundary=""
        data-state={stage}
        aria-selected={current}
        aria-current={current ? 'true' : undefined}
        aria-expanded={files}
        aria-label={name}
        title={name}
        onClick={() => {
          openLevelBlock(level, b.id);
          setFiles(!files);
          if (files) onChosen?.();
        }}
      >
        <ArtSign role={BOUNDARY_ART} label={ROLE_NAME[BOUNDARY_ART]} />
        <span data-tab-label="">{label}</span>
        <span data-tab-state="">{word(stage)}</span>
      </button>
      {files ? (
        <BoundaryFiles
          level={level}
          id={b.id}
          place="fenster"
          onClose={() => {
            closeFiles();
            onChosen?.();
          }}
        />
      ) : null}
    </>
  );
}

/** The Art of IN and OUT: Strukturbaustein. */
const BOUNDARY_ART: BlockRole = 'struktur';

/** A row of the window: a Baustein of the station model, or IN or OUT of the level. */
export type StripEntry = { kind: 'station'; s: StationEntry } | { kind: 'boundary'; b: BlockInstance };

/**
 * The Bausteine of the open Workflow as the window lists them: in the order of the shown level
 * (`levelView`: the Baukasten's and the Fahrplan's), IN and OUT included, while that level is the open
 * Workflow; else the model's order. The one list both sortings read.
 */
export function stripEntries(model: { stations: StationEntry[] } | null, level: ShownLevel | null, node: string | null): StripEntry[] {
  const stations = model?.stations ?? [];
  if (!level || level.upper || level.path.length !== 1 || level.path[0] !== node) return stations.map((s) => ({ kind: 'station', s }));
  const byId = new Map(stations.map((s) => [s.id, s]));
  return level.view.blocks.flatMap((b): StripEntry[] => {
    const s = byId.get(b.id);
    if (s) return [{ kind: 'station', s }];
    return b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID ? [{ kind: 'boundary', b }] : [];
  });
}

/** One row of the window, whatever it is. */
function EntryTab({ e, level, current, marks, word, onChosen }: { e: StripEntry; level: ShownLevel | null; current: string | null; marks: RunMarks; word: (stage: string) => string; onChosen?: () => void }) {
  if (e.kind === 'station') return <StationTab s={e.s} current={current === e.s.id} marks={marks} word={word(e.s.state.stage)} {...(onChosen ? { onChosen } : {})} />;
  return level ? <BoundaryTab b={e.b} level={level} word={word} {...(onChosen ? { onChosen } : {})} /> : null;
}

/** The Arten of the entries, in the model's order (`ROLE_ORDER`): IN and OUT under the Strukturbausteine. */
function entryGroups(groups: StationBucket[], entries: readonly StripEntry[]): Group[] {
  const boundaries = entries.filter((e) => e.kind === 'boundary');
  const rank = new Map(entries.map((e, i) => [e.kind === 'station' ? e.s.id : e.b.id, i]));
  const all: Group[] = groups.map((g) => ({ key: g.role, label: g.label, entries: g.stations.map((s): StripEntry => ({ kind: 'station', s })) }));
  if (boundaries.length > 0) {
    const struktur = all.find((g) => g.key === 'struktur');
    if (struktur) struktur.entries = [...struktur.entries, ...boundaries].sort((a, b) => (rank.get(a.kind === 'station' ? a.s.id : a.b.id) ?? 0) - (rank.get(b.kind === 'station' ? b.s.id : b.b.id) ?? 0));
    else all.push({ key: 'struktur', label: ROLE_NAME.struktur, entries: boundaries });
  }
  return all.filter((g) => g.entries.length > 0);
}

/** A group of the window: an Art (`key` its role) or, in „Zustand“, a state (`key` its `StateGroup`). */
export type Group = { key: string; label: string; entries: StripEntry[] };
const entryId = (e: StripEntry) => (e.kind === 'station' ? e.s.id : e.b.id);
const entryLabel = (e: StripEntry) => (e.kind === 'station' ? e.s.label : instanceLabel(e.b));

/**
 * Half width, sorted by Art: each Art is one button with its count; the Art of the current Baustein
 * names it. A click opens the Art's Bausteine as a small list under it (Escape or a click elsewhere closes).
 */
function FoldedGroups({ groups, level, current, marks, word }: { groups: Group[]; level: ShownLevel | null; current: string | null; marks: RunMarks; word: (stage: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open === null) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && root.current?.contains(e.target as Node)) return;
      setOpen(null);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open]);
  return (
    <div data-station-groups-folded="" ref={root}>
      {groups.map((b) => {
        const key = groupKey(b);
        const here = b.entries.find((e) => entryId(e) === current) ?? null;
        return (
          <div key={key} data-station-group={key} data-current={here ? '' : undefined}>
            <button
              type="button"
              data-station-group-button={key}
              aria-expanded={open === key}
              aria-haspopup="true"
              onClick={() => setOpen(open === key ? null : key)}
            >
              <span data-station-group-name="">{b.label}</span>
              <span data-station-group-count="">{b.entries.length}</span>
              {here ? <span data-station-group-current="">{entryLabel(here)}</span> : null}
            </button>
            {open === key ? (
              <div data-station-group-list={key} role="tablist" aria-label={b.label}>
                {b.entries.map((e) => (
                  <EntryTab key={entryId(e)} e={e} level={level} current={current} marks={marks} word={word} onChosen={() => setOpen(null)} />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Sorted by Art: each Art's word before its Bausteine (a row, or under each other in the column). */
function Groups({
  groups,
  level,
  current,
  marks,
  word,
  orientation,
}: {
  groups: Group[];
  level: ShownLevel | null;
  current: string | null;
  marks: RunMarks;
  word: (stage: string) => string;
  orientation: TabStripOrientation;
}) {
  return (
    <>
      {groups.map((b) => (
        <div
          key={groupKey(b)}
          data-station-group={groupKey(b)}
          role="tablist"
          aria-label={b.label}
          aria-orientation={orientation === 'column' ? 'vertical' : 'horizontal'}
        >
          <span data-station-group-name="" aria-hidden="true">
            {b.label}
          </span>
          {b.entries.map((e) => (
            <EntryTab key={entryId(e)} e={e} level={level} current={current} marks={marks} word={word} />
          ))}
        </div>
      ))}
    </>
  );
}

/** Sorted by „Ablauf“: the Bausteine of the open node in the order of the run, one list. */
function RunList({
  entries,
  level,
  current,
  marks,
  word,
  label,
  orientation,
}: {
  entries: StripEntry[];
  level: ShownLevel | null;
  current: string | null;
  marks: RunMarks;
  word: (stage: string) => string;
  label: string;
  orientation: TabStripOrientation;
}) {
  if (entries.length === 0) return null;
  return (
    <div data-station-run="" role="tablist" aria-label={label} aria-orientation={orientation === 'column' ? 'vertical' : 'horizontal'}>
      {entries.map((e) => (
        <EntryTab key={entryId(e)} e={e} level={level} current={current} marks={marks} word={word} />
      ))}
    </div>
  );
}

/**
 * The Workflow nodes in the order of the run of their level (`levelView`, as the Fahrplan one level up has
 * them); without a shown level the model's order.
 */
export function inRunOrder(workflows: NavWorkflow[], level: ShownLevel | null): NavWorkflow[] {
  if (!level) return workflows;
  const rank = new Map(level.top.blocks.map((b, i) => [b.id, i]));
  return [...workflows].sort((a, b) => (rank.get(a.node ?? '') ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.node ?? '') ?? Number.MAX_SAFE_INTEGER));
}

/**
 * The Workflow nodes the window lists (NF1): on the open Workflow's level only that one, by its name (the
 * tabs above switch); one level up every Workflow of the open LV track in the run order of that level.
 */
export function shownWorkflows(nav: NavModel | null, level: ShownLevel | null): NavWorkflow[] {
  const all = stripWorkflows(nav);
  if (level?.upper) return inRunOrder(all, level);
  return all.filter((w) => w.active);
}

/** A Workflow's name in the window: the Workflow chosen as such, so „Eigenschaften“ shows it; nothing is opened. */
function chooseWorkflow(w: NavWorkflow): void {
  if (w.track) select({ kind: 'workflow', track: w.track, node: w.node });
}

/**
 * The open Workflow by its name and its Bausteine, sorted by `view` — one level up the Workflows of the VE —
 * as two rows (`row`) or one vertical list (`column`). `narrow` (half width) folds the Arten of the row.
 * `onWorkflow` replaces the plain choosing for a click on a Workflow's name (the frame shows „Eigenschaften“
 * too); a Workflow is never opened from here (NF1). `onBlock` follows the choosing of a block „Ohne Workflow“ (the
 * frame shows „Eigenschaften“, NF2).
 */
export function TabStrip({
  words,
  narrow = false,
  orientation = 'row',
  view = 'ablauf',
  onWorkflow,
  onBlock,
  currentStep = null,
}: {
  words: TabStripWords;
  narrow?: boolean;
  orientation?: TabStripOrientation;
  /** The sorting: the order of the run (default) or by Art. */
  view?: TabStripView;
  onWorkflow?: (w: NavWorkflow) => void;
  onBlock?: (id: string) => void;
  /** The step the layout shows of a Workflow whose entries are steps (`aria-current`); null: none. */
  currentStep?: string | null;
}) {
  const nav = useNavigation();
  const steps = stepsOfOpen(nav);
  // A Workflow whose entries are steps has no Bausteine to sort: both sortings list its steps.
  if (steps.length > 0) return <StepList steps={steps} current={currentStep} orientation={orientation} words={words} view={view} />;
  return <StationsView words={words} narrow={narrow} orientation={orientation} view={view} {...(onWorkflow ? { onWorkflow } : {})} {...(onBlock ? { onBlock } : {})} />;
}

/** The Workflow nodes, the open one with its Bausteine in the order of the run or by Art. */
function StationsView({
  words,
  narrow,
  orientation,
  view,
  onWorkflow,
  onBlock,
}: {
  words: TabStripWords;
  narrow: boolean;
  orientation: TabStripOrientation;
  view: TabStripView;
  onWorkflow?: (w: NavWorkflow) => void;
  onBlock?: (id: string) => void;
}) {
  const { texts } = useDesign();
  const nav = useNavigation();
  const marks = useRunMarks();
  const { station: lvStation } = useLvStation();
  // A block „Ohne Workflow“ chosen: no Workflow unfolded, none of its blocks current.
  const outside = useOutsideChosen(nav) !== null;
  // The level the Baukasten and the Fahrplan show (NE3): one level up no Workflow is unfolded.
  const level = useShownLevel();
  const upper = level?.upper ?? false;
  const current = outside || upper ? null : lvStation;
  const open = outside || upper ? null : activeLvWorkflow(nav);
  const model = useStationModelOf(open);
  const entries = stripEntries(model, level, open?.node ?? null);
  // NF1: Workflows are switched only by the tabs above. On the Workflow's level the window names the open
  // one and lists its Bausteine; one level up it lists the Workflows of the VE. A name chooses its Workflow
  // for „Eigenschaften“, it never opens another.
  const workflows = shownWorkflows(nav, level);
  const tier = texts.node.tier;
  const word = (stage: string) => tier[stage] ?? stage;
  const choose = (w: NavWorkflow) => (onWorkflow ? onWorkflow(w) : chooseWorkflow(w));
  const empty = model && entries.length === 0 ? <span data-tab-empty="">{words.noStations}</span> : null;
  const here = current?.id ?? null;
  const levelStates = useLevelStates(level);
  const stageOf = (e: StripEntry): NodeStage => (e.kind === 'station' ? e.s.state.stage : (levelStates.get(e.b.id)?.stage ?? 'offen'));
  const groups = view === 'zustand' ? stateGroupsOf(entries, stageOf, words.stateGroups) : entryGroups(shownGroups(model), entries);
  const blocks = (o: TabStripOrientation) =>
    view !== 'ablauf' ? (
      narrow && o === 'row' ? (
        <FoldedGroups groups={groups} level={level} current={here} marks={marks} word={word} />
      ) : (
        <Groups groups={groups} level={level} current={here} marks={marks} word={word} orientation={o} />
      )
    ) : (
      <RunList entries={entries} level={level} current={here} marks={marks} word={word} label={words.stations} orientation={o} />
    );

  if (orientation === 'column') {
    return (
      <nav data-tab-strip="" data-tab-orientation="column" data-tab-view={view} aria-label={words.workflows}>
        {workflows.map((w) => (
          <div key={w.key} data-workflow-item={w.node ?? ''} data-open={w.active && open ? '' : undefined}>
            <button
              type="button"
              data-workflow-tab={w.node ?? ''}
              aria-current={w.active && open ? 'true' : undefined}
              aria-expanded={w.active && !!open}
              title={w.label}
              onClick={() => choose(w)}
            >
              <span data-tab-label="">{w.label}</span>
              <Marks marks={marks} rid={w.node ?? ''} inside />
            </button>
            {w.active && open ? (
              <div data-tab-row="stations" role="group" aria-label={words.stations}>
                {blocks('column')}
                {empty}
              </div>
            ) : null}
          </div>
        ))}
        {workflows.length === 0 ? <span data-tab-empty="">{emptyWord(nav, words)}</span> : null}
        <OutsideGroup words={words} nav={nav} {...(onBlock ? { onBlock } : {})} />
      </nav>
    );
  }

  return (
    <div data-tab-strip="" data-tab-orientation="row" data-tab-view={view}>
      <div data-tab-row="workflows" role="tablist" aria-label={words.workflows}>
        {workflows.map((w) => (
          <button
            key={w.key}
            type="button"
            role="tab"
            data-workflow-tab={w.node ?? ''}
            aria-selected={w.active && !!open}
            title={w.label}
            onClick={() => choose(w)}
          >
            <span data-tab-label="">{w.label}</span>
            <Marks marks={marks} rid={w.node ?? ''} inside />
          </button>
        ))}
        {workflows.length === 0 ? <span data-tab-empty="">{emptyWord(nav, words)}</span> : null}
      </div>
      {open ? (
        <div data-tab-row="stations" data-folded={narrow && view !== 'ablauf' ? '' : undefined} role="group" aria-label={words.stations}>
          {blocks('row')}
          {empty}
        </div>
      ) : null}
      <OutsideGroup words={words} nav={nav} row {...(onBlock ? { onBlock } : {})} />
    </div>
  );
}
