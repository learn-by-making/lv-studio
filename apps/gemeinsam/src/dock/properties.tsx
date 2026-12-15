/**
 * The window „Eigenschaften“: the properties of what was selected last — a
 * position of the LV, or a Baustein (a station). One floating window, built once here; Reiter and
 * Stapel mount it and give it a button.
 *
 * The rule: every function is usable without opening the Baukasten or the Fahrplan.
 * So a Baustein's settings and files are edited here (`NodeSettings`, `NodeName` from `node.tsx`),
 * and nothing in this window leads into the Baukasten. A setting group locked in the Baukasten
 * (`setting-lock.tsx`) is shown here read only, with its sign and „gesperrt“.
 *
 * The Baustein parts are keyed by the plain id on the level the Baukasten stands on (`kitPath`); a
 * station chosen through the navigation moves the kit to its workflow (`standAt`). The settings are
 * shown only when the selected block is on that level (`reportId(kitPath, id)` is its report id);
 * otherwise the window shows the facts read only and says why — never another block's settings.
 *
 * A Baustein that reads an input (a list, a model, a file) also shows „Datei“ and „Versionen“
 * (`properties-stands.tsx`). Each name stands once: the Baustein's in the head
 * (its settings keep the field to rename it), each file's in „Datei“ — so the settings leave out their
 * list of file names when „Datei“ names every file. The signs are the section „Status“.
 *
 * Like every shared part it writes no class and no colour: the root is `data-properties` with
 * `data-properties-kind` (position, block, none); the layout's CSS draws it.
 */
import { sourcesOfBlock, standsOf, useStack, useStore } from '@lv-studio/app-state';
import type { Position } from '@lv-studio/lv-model';
import { reportId, ROLE_NAME, workflowAtPath, instanceLabel } from '@lv-studio/workflow';
import { type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { useDesign } from '../controls/design.js';
import { openFilePreview } from './file-preview.js';
import { navigate } from './frame.js';
import { BlockPageWays, surfaceTarget } from './level.js';
import type { LvTable } from '../lv/lv-table.js';
import { PositionParts } from '../lv/lv-table-parts.js';
import { KitNodeGeneral } from './kit-menu.js';
import { NodeHelp, NodeInfo, NodeName, NodeSettings, RetiredNote, useNodeState } from './node.js';
import { PositionWindow } from '../lv/position-window.js';
import { StandSections } from './properties-stands.js';
import { useResultFilesOf } from './result-tile.js';
import { select, type Selection, useSelection } from './selection.js';
import type { SettingsView } from './setting-lock.js';
import { stationEntryOf, useStationModelOf } from './station-view.js';
import { WindowFrame } from './window-frame.js';

/* ---------- open or closed (per session) ---------- */

/** The window's frame id: its place and size are remembered under it. */
export const PROPERTIES_WINDOW_ID = 'eigenschaften';

let shown = false;
const listeners = new Set<() => void>();

/** Open or close the window „Eigenschaften“. */
export function showProperties(on: boolean): void {
  if (shown === on) return;
  shown = on;
  for (const l of listeners) l();
}

/** Whether the window is open. */
export function usePropertiesShown(): boolean {
  return useSyncExternalStore(
    (h) => {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    () => shown,
    () => shown,
  );
}

/* ---------- the table's cursor selects its position ---------- */

/**
 * Moving the cursor of the layout's LV table selects the position in its row (the
 * cursor row). Any new cursor counts — a click on the row it already stood on as well, so the row
 * wins again after a station was chosen.
 */
export function useCursorSelects(table: LvTable): void {
  useEffect(() => {
    const view = table.binding.view;
    let last = view.getState().cur;
    return view.subscribe(() => {
      const cur = view.getState().cur;
      if (cur === last) return;
      last = cur;
      const p = table.rows()[cur.r];
      if (p) select({ kind: 'position', key: p.key });
    });
  }, [table]);
}

/* ---------- the parts ---------- */

/** A value as the window shows it: missing as the dash with its word, never 0 or „nein“. */
function Value({ value }: { value: ReactNode | null }) {
  const { texts, classes } = useDesign();
  const t = texts.properties;
  if (value === null) {
    return (
      <span className={classes.quiet} data-properties-missing="" role="img" title={t.missing} aria-label={t.missing}>
        {t.missingSign}
      </span>
    );
  }
  return <>{value}</>;
}

/** A position: the Positionsfenster without ✕, with Rechenweg and conflicts as the page „Position“ has them. */
function PositionProperties({ table, positionKey }: { table: LvTable; positionKey: string }) {
  const { classes, texts } = useDesign();
  useStore((s) => s.project);
  useSyncExternalStore(table.binding.view.subscribe, table.binding.view.getState);
  const p: Position | undefined = table.rows().find((x) => x.key === positionKey) ?? useStore.getState().project?.positions.find((x) => x.key === positionKey);
  if (!p) return <p className={classes.quiet}>{texts.properties.noPosition}</p>;
  return (
    <PositionWindow
      p={p}
      onEdit={(f) => table.startEdit(p, f)}
      onReset={(f) => useStore.getState().resetValue(p.key, f)}
      calculationPath={<PositionParts table={table} p={p} only={['aufschluesselung']} />}
      manualValues={<PositionParts table={table} p={p} only={['konflikte', 'preiskonflikt', 'artkonflikt']} />}
    />
  );
}

export type BlockSelection = Extract<NonNullable<Selection>, { kind: 'block' }>;

/** A Baustein: head, name and settings (on the kit's level), signs, neighbours, files, state, help. */
function BlockProperties({ sel }: { sel: BlockSelection }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.properties;
  const active = useStack((s) => s.activeTrack);
  const kitPath = useStore((s) => s.kitPath);
  const kitBlock = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === sel.id));
  const here = active === sel.track;
  // On the level the Baukasten stands on: only then the kit-keyed parts speak of this block.
  const onLevel = here && !!kitBlock && reportId(kitPath, sel.id) === sel.reportId;
  const live = useNodeState(sel.id);
  const model = useStationModelOf(sel.node ? { track: sel.track, node: sel.node } : null);
  const found = stationEntryOf(model, sel.id);
  const entry = found?.reportId === sel.reportId ? found : null;
  const files = useResultFilesOf(here ? sel.reportId : null);
  // „Datei“ names every file the block reads (an active version with a name): the settings need not.
  const filesNamed = useStore((s) => {
    if (!here) return false;
    const sources = sourcesOfBlock(s.workflow, sel.reportId, s.blockFiles);
    return sources.length > 0 && sources.every((src) => !!standsOf(s.project, src).find((x) => x.active)?.fileName);
  });
  const label = entry?.label ?? (onLevel && kitBlock ? instanceLabel(kitBlock) : null);
  const view: SettingsView = sel.view === 'kit' ? 'kit' : 'normal';
  const stage = entry?.state.stage ?? (onLevel ? live.stage : null);
  const sign = stage ? texts.node.sign[stage] : undefined;
  const neighbour = (id: string) => {
    const s = stationEntryOf(model, id);
    if (!s) return null;
    return (
      <ui.Button key={id} kind="link" label={t.toNeighbour(s.label)} onClick={() => navigate(s.nav.target)} data={{ 'data-properties-neighbour': id }}>
        {s.label}
      </ui.Button>
    );
  };
  const yesNo = (v: boolean | null) => (v === null ? null : v ? t.yes : t.no);
  if (!label && !entry) {
    return <p className={classes.quiet}>{t.unknownBlock}</p>;
  }
  return (
    <>
      <p data-properties-head="" data-state={stage ?? undefined} data-art={entry?.role ?? undefined}>
        <span className={classes.strong} data-properties-name="">
          {label}
        </span>
        {entry ? <span data-properties-art="">{` · ${ROLE_NAME[entry.role]}`}</span> : null}
        {stage ? <span data-properties-state="">{` · ${sign ? `${sign} ` : ''}${texts.node.tier[stage] ?? stage}`}</span> : null}
      </p>
      {/* A retired block says so once, under its head; its help below does not repeat it. */}
      <RetiredNote definition={entry?.type ?? kitBlock?.definition} />
      {onLevel ? (
        <section data-properties-settings="" data-properties-view={view} aria-label={t.settings}>
          <ui.Subheading>{t.settings}</ui.Subheading>
          {/* Another block starts with a fresh name draft (the key). */}
          {/* The normal view: a group locked in the Baukasten is shown read only. Chosen in the
              frame's Baukasten: the Baukasten's view, with the lock ticks. */}
          <NodeName key={sel.reportId} id={sel.id} view={view} />
          {/* „Seite öffnen“ goes to the station's own page, never into the Baukasten. A block chosen in the
              frame's Baukasten that is no station opens its page as the parameter window did (package A). */}
          <NodeSettings
            id={sel.id}
            view={view}
            fileNames={!filesNamed}
            {...(entry ? { onPage: () => navigate(entry.nav.target) } : view === 'kit' ? { onPage: (page: string) => navigate({ kind: 'werkzeug', id: page }) } : {})}
            {...(view === 'kit' && surfaceTarget(sel.id) ? { pageWays: <BlockPageWays id={sel.id} /> } : {})}
          />
          {/* What the Baukasten's „Allgemein“ had: block, family, ports, hineinsteigen, removing. */}
          {view === 'kit' ? (
            <div data-properties-general="">
              <KitNodeGeneral id={sel.id} name={false} />
            </div>
          ) : null}
        </section>
      ) : (
        <div data-properties-unreachable="">
          <p className={classes.quiet} title={t.notReachableTip}>
            {t.notReachable}
          </p>
          {entry ? (
            <ui.Button onClick={() => navigate(entry.nav.target)} data={{ 'data-properties-to-station': sel.id }}>
              {t.toStation}
            </ui.Button>
          ) : null}
        </div>
      )}
      {/* The input the Baustein reads and its versions, on the open track (the store's data). */}
      {here ? <StandSections rid={sel.reportId} /> : null}
      {entry ? (
        <section data-properties-signs="" aria-label={t.signs}>
          <ui.Subheading>{t.signs}</ui.Subheading>
          <dl>
            <dt>{t.handEdited}</dt>
            <dd data-properties-sign="handEdited">
              <Value value={entry.signs.handEdited === null ? null : t.handEditedCount(entry.signs.handEdited)} />
            </dd>
            <dt>{t.refresh}</dt>
            <dd data-properties-sign="refresh">
              <Value value={yesNo(entry.signs.refresh)} />
            </dd>
            <dt>{t.changed}</dt>
            <dd data-properties-sign="changed">
              <Value value={yesNo(entry.signs.changed)} />
            </dd>
          </dl>
        </section>
      ) : null}
      {entry ? (
        <section data-properties-neighbours="" aria-label={t.neighbours}>
          <ui.Subheading>{t.neighbours}</ui.Subheading>
          <dl>
            <dt>{t.receivesFrom}</dt>
            <dd data-properties-inputs="">{entry.inputs.length > 0 ? entry.inputs.map(neighbour) : <span className={classes.quiet}>{t.noNeighbour}</span>}</dd>
            <dt>{t.givesTo}</dt>
            <dd data-properties-outputs="">{entry.outputs.length > 0 ? entry.outputs.map(neighbour) : <span className={classes.quiet}>{t.noNeighbour}</span>}</dd>
          </dl>
        </section>
      ) : null}
      {here ? (
        <section data-properties-files="" aria-label={t.files}>
          <ui.Subheading>{t.files}</ui.Subheading>
          {files.length === 0 ? (
            <p className={classes.quiet} title={t.noFilesTip}>
              {t.noFiles}
            </p>
          ) : null}
          {files.length > 0 ? (
            <ul>
              {files.map((f) => (
                <li key={f.name} data-properties-file={f.name}>
                  <ui.Button kind="link" label={texts.workflowTabs.stationPreviewOf(f.name)} onClick={() => openFilePreview(f)}>
                    {f.name}
                  </ui.Button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      {onLevel ? (
        <>
          <section data-properties-state-info="" aria-label={t.stateHead}>
            <ui.Subheading>{t.stateHead}</ui.Subheading>
            <NodeInfo id={sel.id} />
          </section>
          <section data-properties-help="" aria-label={t.help}>
            <ui.Subheading>{t.help}</ui.Subheading>
            <NodeHelp id={sel.id} retiredNote={false} />
          </section>
        </>
      ) : entry?.state.error ? (
        <p className={classes.warning}>{entry.state.error.text}</p>
      ) : null}
    </>
  );
}

/** What the window shows: the selected position or Baustein, or one sentence. */
export function Properties({ table }: { table: LvTable }) {
  const { texts, classes } = useDesign();
  const sel = useSelection();
  return (
    <div data-properties="" data-properties-kind={sel?.kind ?? 'none'}>
      {sel?.kind === 'position' ? <PositionProperties table={table} positionKey={sel.key} /> : null}
      {sel?.kind === 'block' ? <BlockProperties key={`${sel.track}|${sel.reportId}`} sel={sel} /> : null}
      {!sel ? (
        <p className={classes.quiet} title={texts.properties.nothingTip}>
          {texts.properties.nothing}
        </p>
      ) : null}
    </div>
  );
}

/**
 * One Baustein with the same form as the window „Eigenschaften“, bound to a selection of its own
 * instead of the global one: the Baukasten's docked bar shows the block chosen there with it.
 */
export function BlockPropertiesOf({ sel }: { sel: BlockSelection }) {
  return (
    <div data-properties="" data-properties-kind="block">
      <BlockProperties key={`${sel.track}|${sel.reportId}`} sel={sel} />
    </div>
  );
}

/** Where the window opens first: at the right edge, under the app's first bar. */
function startRect(): { x: number; y: number; w: number; h: number } {
  const width = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const height = typeof window === 'undefined' ? 800 : window.innerHeight;
  const w = Math.min(420, Math.max(300, Math.round(width * 0.3)));
  return { x: Math.max(0, width - w - 16), y: 96, w, h: Math.max(320, height - 140) };
}

/**
 * The window „Eigenschaften“ with the layout's LV table. Mount it always (also while closed): the
 * table's cursor selects its position even when the window is not open.
 */
export function PropertiesWindow({ table }: { table: LvTable }) {
  const { texts } = useDesign();
  useCursorSelects(table);
  const open = usePropertiesShown();
  if (!open) return null;
  return (
    <WindowFrame id={PROPERTIES_WINDOW_ID} title={texts.properties.title} onClose={() => showProperties(false)} initial={startRect()}>
      <Properties table={table} />
    </WindowFrame>
  );
}
