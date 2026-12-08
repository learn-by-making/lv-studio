/**
 * The navigation of the frame (the content of the window „Stationen“): the
 * Workflow nodes of the open LV track and the blocks of the open one. A click goes through the one
 * navigation (`navigate`, or the layout's `onWorkflow` for a node): the layout's navigator shows the
 * block in the middle.
 *
 * Two views (the frame's title line of „Stationen“ chooses, `view`): „Stationen“ as described here,
 * and „Kategorie“ — every block of the whole track under its group (`byCategory`, pure: the groups are
 * the station model's, never derived anew), in workflow order, the workflow's name small behind each
 * (`data-tab-where`); in the row the first row carries the group words (`data-tab-row="categories"`,
 * `data-category-tab`), the second the blocks of the chosen one; a group without a block keeps its
 * word with the layout's sign (`data-category-empty`). A click on a block takes the same path in both.
 * The open block is `aria-current` in both.
 *
 * Two shapes, chosen by the layout from where the window stands:
 * - `row` (docked top or bottom): two rows — the nodes as tabs built like a browser's, under
 *   them the blocks of the open one in their groups, one row; at half width (`narrow`) each group folds
 *   to one button with its count, and a click opens its blocks as a small list.
 * - `column` (docked left or right, or floating): one vertical list — the nodes in their order; the
 *   open one unfolded, its blocks under the group words. Names that do not fit are cut by the layout's
 *   CSS; the full name stays in the tooltip.
 *
 * One state per block: the blocks, their order and their state come from `stationModel()` (via
 * `useStationModelOf`), the marks — ◆ Prüfpunkt, „ungeprüft“, not current — from `runMarksOf()` (via
 * `useRunMarks`). Never from `Track.steps`. The groups are the model's (`StationModel.groups`), named by
 * the layout's words (`texts.stationGroups`, `stationGroupWord`; without them the model's German labels);
 * an empty group is left out.
 *
 * Like every shared part it writes no class, no colour and no word of its own: the strip carries
 * `data-tab-strip` with `data-tab-orientation`, the rows `data-tab-row`, the nodes `data-workflow-tab`
 * (in the column inside `data-workflow-item`), the blocks `data-lv-station` (the same attributes the
 * other layouts' tabs carry, so the smoke walk finds them), `data-state` with the stage, and the marks
 * `data-tab-mark`; a group `data-station-group` (its id, or `ohne`) with `data-station-group-name`,
 * folded `data-station-group-button`, `-count`, `-current` and `data-station-group-list`. The other
 * words are the layout's (`TabStripWords`) and the shared ones of the Design (`texts.node.tier`,
 * `texts.refresh`). A state is a word as well, never colour alone.
 */
import {
  NO_STATION_GROUP_LABEL,
  type NavModel,
  type NavStation,
  type NavWorkflow,
  type RunMarks,
  type StationBucket,
  type StationEntry,
  type StationModel,
  stepsOfOpen,
} from '@lv-studio/app-state';
import { classificationOf, FAMILIES, type Family, STATION_GROUP_LABEL, STATION_GROUPS, type StationGroup } from '@lv-studio/workflow';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { navigate, useNavigation } from './frame.js';
import { staleIn, useRunMarks } from './refresh.js';
import { useStationModelOf, useStationModelsOf } from './station-view.js';
import { stationGroupWord } from '../texts.js';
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
  /** Said where the open Workflow has no Stationen (Vergabe, Grundlagen: no Workflow nodes). */
  workflowWithoutStations: string;
  /** The view „Kategorie“: the accessible name of its list (or of its row of group words). */
  categories: string;
  /** The view „Kategorie“: a group without a block shows this sign, named by `name`. */
  noneInGroup: { sign: string; name: string };
  /** The view „Datenart“: the accessible name of its list, and the heading of blocks without a family. */
  dataKinds: string;
  noFamily: string;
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
 * One Station of a Workflow whose Stationen are steps (Vergabe, Abrechnung, Grundlagen, Offene Punkte):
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

/** The steps of the open Workflow as the strip's Stationen, in both views and both shapes. */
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
 * The three views of the strip (the sorting of the Workflow-Gliederung): `stationen` („Reihenfolge“: the
 * nodes, the open one with its blocks in their groups), `kategorie` („Bausteinart“: every block of the
 * whole track by its group, in workflow order) and `datenart` (every block by the data family it
 * belongs to, `byDataKind`). Default: `stationen`.
 */
export type TabStripView = 'stationen' | 'kategorie' | 'datenart';

/** One family of the view „Datenart“: its code (`data-fam`) and its name as the label (no Kürzel outside the Baukasten), its blocks over all workflows. */
export interface DataKindBucket<W = NavWorkflow> {
  family: Family | null;
  label: string;
  entries: CategoryEntry<W>[];
}

/**
 * Every block of the given workflows by its data family (pure), in the catalogue's order of the
 * families; only families that hold a block, then the blocks the catalogue gives no family. The
 * family is the catalogue's (`classificationOf`), never derived here. Inside a family: workflow order.
 */
export function byDataKind<W>(models: readonly { workflow: W; model: StationModel | null }[], none: string): DataKindBucket<W>[] {
  const buckets: DataKindBucket<W>[] = [
    ...FAMILIES.map((f): DataKindBucket<W> => ({ family: f.code, label: f.name, entries: [] })),
    { family: null, label: none, entries: [] },
  ];
  for (const { workflow, model } of models) {
    for (const b of model?.groups ?? []) {
      for (const entry of b.stations) {
        const family = classificationOf(entry.type)?.family ?? null;
        buckets.find((x) => x.family === family)?.entries.push({ entry, workflow });
      }
    }
  }
  return buckets.filter((b) => b.entries.length > 0);
}

/** One block in the view „Kategorie“, with the workflow (Station) it belongs to. */
export interface CategoryEntry<W = NavWorkflow> {
  entry: StationEntry;
  workflow: W;
}

/** One group of the view „Kategorie“: its blocks over all workflows. */
export interface CategoryBucket<W = NavWorkflow> {
  group: StationGroup | null;
  /** German: the group's label as the model names it (the layout's word comes from `stationGroupWord`). */
  label: string;
  entries: CategoryEntry<W>[];
}

/**
 * Every block of the given workflows by its group (pure): the four groups always, in their fixed order
 * — an empty one stays, its emptiness is shown —, then the blocks without a group when there are any.
 * The group of a block is the station model's (`StationModel.groups`, the very buckets the view
 * „Stationen“ shows), never derived here. Inside a group: workflow order, then station order.
 */
export function byCategory<W>(models: readonly { workflow: W; model: StationModel | null }[]): CategoryBucket<W>[] {
  const buckets: CategoryBucket<W>[] = [
    ...STATION_GROUPS.map((g): CategoryBucket<W> => ({ group: g, label: STATION_GROUP_LABEL[g], entries: [] })),
    { group: null, label: NO_STATION_GROUP_LABEL, entries: [] },
  ];
  for (const { workflow, model } of models) {
    for (const b of model?.groups ?? []) {
      const into = buckets.find((x) => x.group === b.group);
      if (into) for (const entry of b.stations) into.entries.push({ entry, workflow });
    }
  }
  return buckets.filter((b) => b.group !== null || b.entries.length > 0);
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

/** The group's key on screen (`data-station-group`): its id, or `ohne` for the stations without one. */
const groupKey = (b: { group: StationGroup | null }): string => b.group ?? 'ohne';

/** The groups that have stations, in the model's order (the four groups, then „ohne Gruppe“). */
export function shownGroups(model: StationModel | null): StationBucket[] {
  return (model?.groups ?? []).filter((b) => b.stations.length > 0);
}

/**
 * One station as a tab: its name, its state as a word, the marks; the open one is selected and current.
 * `where` (the view „Kategorie“): the name of the workflow it belongs to, small behind its own.
 */
function StationTab({
  s,
  current,
  marks,
  word,
  where,
  onChosen,
}: {
  s: StationEntry;
  current: boolean;
  marks: RunMarks;
  word: string;
  where?: string;
  onChosen?: () => void;
}) {
  const name = where ? `${s.label} (${where}): ${word}` : `${s.label}: ${word}`;
  const family = classificationOf(s.type)?.family ?? null;
  return (
    <button
      type="button"
      role="tab"
      data-lv-station={s.id}
      data-state={s.state.stage}
      data-group={s.group ?? ''}
      data-fam={where ? (family ?? undefined) : undefined}
      aria-selected={current}
      aria-current={current ? 'true' : undefined}
      aria-label={name}
      title={name}
      onClick={() => {
        // The one path of a click on a block, in both views: the navigation to its target.
        navigate(s.nav.target);
        onChosen?.();
      }}
    >
      <span data-tab-label="">{s.label}</span>
      {where ? <span data-tab-where="">{where}</span> : null}
      {/* The views „Kategorie“ and „Datenart“: the block's family only as its colour (`data-fam`); its letters, a Kürzel, stand only in the Baukasten. */}
      <span data-tab-state="">{word}</span>
      <Marks marks={marks} rid={s.reportId} inside={false} />
    </button>
  );
}

/**
 * Half width: each group is one button with its count; the group of the current station names that
 * station. A click opens the group's stations as a small list under it (Escape or a click elsewhere closes).
 */
function FoldedGroups({ groups, current, marks, word, name }: { groups: StationBucket[]; current: string | null; marks: RunMarks; word: (s: StationEntry) => string; name: (b: StationBucket) => string }) {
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
        const here = b.stations.find((s) => s.id === current) ?? null;
        return (
          <div key={key} data-station-group={key} data-current={here ? '' : undefined}>
            <button
              type="button"
              data-station-group-button={key}
              aria-expanded={open === key}
              aria-haspopup="true"
              onClick={() => setOpen(open === key ? null : key)}
            >
              <span data-station-group-name="">{name(b)}</span>
              <span data-station-group-count="">{b.stations.length}</span>
              {here ? <span data-station-group-current="">{here.label}</span> : null}
            </button>
            {open === key ? (
              <div data-station-group-list={key} role="tablist" aria-label={name(b)}>
                {b.stations.map((s) => (
                  <StationTab key={s.id} s={s} current={s.id === current} marks={marks} word={word(s)} onChosen={() => setOpen(null)} />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** The groups of the open node, each group's name before its stations (a row, or under each other in the column). */
function Groups({
  groups,
  current,
  marks,
  word,
  name,
  orientation,
}: {
  groups: StationBucket[];
  current: string | null;
  marks: RunMarks;
  word: (s: StationEntry) => string;
  name: (b: StationBucket) => string;
  orientation: TabStripOrientation;
}) {
  return (
    <>
      {groups.map((b) => (
        <div
          key={groupKey(b)}
          data-station-group={groupKey(b)}
          role="tablist"
          aria-label={name(b)}
          aria-orientation={orientation === 'column' ? 'vertical' : 'horizontal'}
        >
          <span data-station-group-name="" aria-hidden="true">
            {name(b)}
          </span>
          {b.stations.map((s) => (
            <StationTab key={s.id} s={s} current={current === s.id} marks={marks} word={word(s)} />
          ))}
        </div>
      ))}
    </>
  );
}

/**
 * The Workflow nodes of the open LV track and the blocks of the open one: two rows (`row`) or one
 * vertical list (`column`). `narrow` (half width) folds the groups of the row. `onWorkflow`
 * replaces the plain `navigate` for a click on a node (the frame selects the node for „Eigenschaften“
 * after its navigator has shown it).
 */
export function TabStrip({
  words,
  narrow = false,
  orientation = 'row',
  view = 'stationen',
  onWorkflow,
  currentStep = null,
}: {
  words: TabStripWords;
  narrow?: boolean;
  orientation?: TabStripOrientation;
  /** Which view: the Stationen (default) or every block by its category. */
  view?: TabStripView;
  onWorkflow?: (w: NavWorkflow) => void;
  /** The step the layout shows of a Workflow whose Stationen are steps (`aria-current`); null: none. */
  currentStep?: string | null;
}) {
  const nav = useNavigation();
  const steps = stepsOfOpen(nav);
  // A Workflow whose Stationen are steps has no Bausteine to sort: both views list its steps.
  if (steps.length > 0) return <StepList steps={steps} current={currentStep} orientation={orientation} words={words} view={view} />;
  if (view === 'kategorie') return <CategoryView words={words} orientation={orientation} />;
  if (view === 'datenart') return <DataKindView words={words} />;
  return <StationsView words={words} narrow={narrow} orientation={orientation} {...(onWorkflow ? { onWorkflow } : {})} />;
}

/**
 * The view „Kategorie“: every block of the open track's workflows under its group word (input, data,
 * work, output in the frame), in workflow order, the workflow's name small behind each. In the column
 * all groups under each other; in two rows (`row`) the first row carries the group words, the second
 * the blocks of the chosen one — at the start the group of the block shown in the middle.
 */
function CategoryView({ words, orientation }: { words: TabStripWords; orientation: TabStripOrientation }) {
  const { texts } = useDesign();
  const nav = useNavigation();
  const marks = useRunMarks();
  const { station: current } = useLvStation();
  const workflows = stripWorkflows(nav);
  const buckets = byCategory(useStationModelsOf(workflows));
  const [chosen, setChosen] = useState<string | null>(null);
  const tier = texts.node.tier;
  const word = (s: StationEntry) => tier[s.state.stage] ?? s.state.stage;
  const name = (b: { group: StationGroup | null }) => stationGroupWord(texts, b.group);
  const isCurrent = (c: CategoryEntry) => c.workflow.active && current?.id === c.entry.id;
  const tab = (c: CategoryEntry) => (
    <StationTab key={`${c.workflow.key}/${c.entry.id}`} s={c.entry} current={isCurrent(c)} marks={marks} word={word(c.entry)} where={c.workflow.label} />
  );
  const none = (
    <span data-category-empty="" role="img" aria-label={words.noneInGroup.name} title={words.noneInGroup.name}>
      {words.noneInGroup.sign}
    </span>
  );

  if (workflows.length === 0) {
    return (
      <div data-tab-strip="" data-tab-orientation={orientation} data-tab-view="kategorie">
        <span data-tab-empty="">{emptyWord(nav, words)}</span>
      </div>
    );
  }

  if (orientation === 'column') {
    return (
      <nav data-tab-strip="" data-tab-orientation="column" data-tab-view="kategorie" aria-label={words.categories}>
        {buckets.map((b) => (
          <CategoryGroup key={groupKey(b)} id={groupKey(b)} label={name(b)} orientation="vertical" none={none}>
            {b.entries.map(tab)}
          </CategoryGroup>
        ))}
      </nav>
    );
  }

  const holding = buckets.find((b) => b.entries.some(isCurrent));
  const shown = buckets.find((b) => groupKey(b) === chosen) ?? holding ?? buckets[0];
  return (
    <div data-tab-strip="" data-tab-orientation="row" data-tab-view="kategorie">
      <div data-tab-row="categories" role="tablist" aria-label={words.categories}>
        {buckets.map((b) => (
          <button
            key={groupKey(b)}
            type="button"
            role="tab"
            data-category-tab={groupKey(b)}
            data-current={b === holding ? '' : undefined}
            data-empty={b.entries.length === 0 ? '' : undefined}
            aria-selected={b === shown}
            title={name(b)}
            onClick={() => setChosen(groupKey(b))}
          >
            <span data-tab-label="">{name(b)}</span>
          </button>
        ))}
      </div>
      {shown ? (
        <CategoryGroup id={groupKey(shown)} label={name(shown)} orientation="horizontal" none={none} row>
          {shown.entries.map(tab)}
        </CategoryGroup>
      ) : null}
    </div>
  );
}

/** The view „Datenart“: every block of the track under its data family, in one column. */
function DataKindView({ words }: { words: TabStripWords }) {
  const { texts } = useDesign();
  const nav = useNavigation();
  const marks = useRunMarks();
  const { station: current } = useLvStation();
  const workflows = stripWorkflows(nav);
  const buckets = byDataKind(useStationModelsOf(workflows), words.noFamily);
  const tier = texts.node.tier;
  if (workflows.length === 0) {
    return (
      <div data-tab-strip="" data-tab-orientation="column" data-tab-view="datenart">
        <span data-tab-empty="">{emptyWord(nav, words)}</span>
      </div>
    );
  }
  return (
    <nav data-tab-strip="" data-tab-orientation="column" data-tab-view="datenart" aria-label={words.dataKinds}>
      {buckets.map((b) => (
        <div key={b.family ?? 'ohne'} data-category-group={b.family ?? 'ohne'} data-fam={b.family ?? undefined} role="tablist" aria-label={b.label} aria-orientation="vertical">
          <span data-station-group-name="" aria-hidden="true">
            {b.label}
          </span>
          {b.entries.map((c) => (
            <StationTab
              key={`${c.workflow.key}/${c.entry.id}`}
              s={c.entry}
              current={c.workflow.active && current?.id === c.entry.id}
              marks={marks}
              word={tier[c.entry.state.stage] ?? c.entry.state.stage}
              where={c.workflow.label}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

/**
 * One group of the view „Kategorie“: a tab list of its blocks, or — without one — a plain group with the
 * layout's sign, so the group stays visible. In the column its word stands first; in the row (`row`) the
 * word is the chosen tab above, and the group is the second row.
 */
function CategoryGroup({
  id,
  label,
  orientation,
  none,
  row = false,
  children,
}: {
  id: string;
  label: string;
  orientation: 'vertical' | 'horizontal';
  none: ReactNode;
  row?: boolean;
  children: ReactNode[];
}) {
  const head = row ? null : (
    <span data-station-group-name="" aria-hidden="true">
      {label}
    </span>
  );
  const at = row ? { 'data-tab-row': 'stations' } : {};
  if (children.length === 0)
    return (
      <div {...at} data-category-group={id} role="group" aria-label={label}>
        {head}
        {none}
      </div>
    );
  return (
    <div {...at} data-category-group={id} role="tablist" aria-label={label} aria-orientation={orientation}>
      {head}
      {children}
    </div>
  );
}

/** The view „Stationen“: the Workflow nodes, the open one with its blocks in their groups. */
function StationsView({
  words,
  narrow,
  orientation,
  onWorkflow,
}: {
  words: TabStripWords;
  narrow: boolean;
  orientation: TabStripOrientation;
  onWorkflow?: (w: NavWorkflow) => void;
}) {
  const { texts } = useDesign();
  const nav = useNavigation();
  const marks = useRunMarks();
  const { station: current } = useLvStation();
  const open = activeLvWorkflow(nav);
  const model = useStationModelOf(open);
  const workflows = stripWorkflows(nav);
  const tier = texts.node.tier;
  const word = (s: StationEntry) => tier[s.state.stage] ?? s.state.stage;
  const name = (b: StationBucket) => stationGroupWord(texts, b.group);
  const groups = shownGroups(model);
  const choose = (w: NavWorkflow) => (onWorkflow ? onWorkflow(w) : navigate(w.target));
  const empty = model && model.stations.length === 0 ? <span data-tab-empty="">{words.noStations}</span> : null;

  if (orientation === 'column') {
    return (
      <nav data-tab-strip="" data-tab-orientation="column" aria-label={words.workflows}>
        {workflows.map((w) => (
          <div key={w.key} data-workflow-item={w.node ?? ''} data-open={w.active ? '' : undefined}>
            <button
              type="button"
              data-workflow-tab={w.node ?? ''}
              aria-current={w.active ? 'true' : undefined}
              aria-expanded={w.active}
              title={w.label}
              onClick={() => choose(w)}
            >
              <span data-tab-label="">{w.label}</span>
              <Marks marks={marks} rid={w.node ?? ''} inside />
            </button>
            {w.active && open ? (
              <div data-tab-row="stations" role="group" aria-label={words.stations}>
                <Groups groups={groups} current={current?.id ?? null} marks={marks} word={word} name={name} orientation="column" />
                {empty}
              </div>
            ) : null}
          </div>
        ))}
        {workflows.length === 0 ? <span data-tab-empty="">{emptyWord(nav, words)}</span> : null}
      </nav>
    );
  }

  return (
    <div data-tab-strip="" data-tab-orientation="row">
      <div data-tab-row="workflows" role="tablist" aria-label={words.workflows}>
        {workflows.map((w) => (
          <button
            key={w.key}
            type="button"
            role="tab"
            data-workflow-tab={w.node ?? ''}
            aria-selected={w.active}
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
        <div data-tab-row="stations" data-folded={narrow ? '' : undefined} role="group" aria-label={words.stations}>
          {narrow ? (
            <FoldedGroups groups={groups} current={current?.id ?? null} marks={marks} word={word} name={name} />
          ) : (
            <Groups groups={groups} current={current?.id ?? null} marks={marks} word={word} name={name} orientation="row" />
          )}
          {empty}
        </div>
      ) : null}
    </div>
  );
}
