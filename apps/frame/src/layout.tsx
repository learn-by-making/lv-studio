/**
 * The layout "frame" (the new frame), hosted by `apps/studio` like the other layouts and
 * reached by `?layout=frame`; not offered in the first-start question yet.
 *
 * Thin on purpose: this file arranges shared parts. The dock and its windows (`DockFrame`, `useDock`),
 * the block in the middle (`LvStationPage`, `StationView`, `SharedPage`, the LV grid `LvGrid`), the
 * windows' contents (`TabStrip` in „Stationen“, `NetMapView`, `KitGraph`, `LvGridProperties`), the
 * status line (`StatusLine`) and the command palette (`CommandPalette`) are all in
 * `@lv-studio/gemeinsam`. What is here: which windows there are and where each may dock,
 * the top bar (☰, the menu, with the LV list until the Projekt-Browser; the program's name; the
 * Workflow tabs (the shared `TopTabs`) and the plus behind them (it also loads whole Workflows from
 * the palette or a palette file); at the right Fahrplan and Baukasten, undo, redo and save,
 * light/dark and the full-screen sign), the two side rails (the shared `Rail`: at the left Workflow,
 * Dateien and Offene Punkte; at the right Eigenschaften, then Suche, Verlauf, „Hinweise“ (the shared
 * `Notices`) and Info), „Stationen | Kategorie“ in the title line of the Workflow's window, the status
 * line (VE and LP; the Beta mark and „Beispiel-Oberfläche“ at its right end), how a jump is shown
 * (the navigator), the start without a project, and the CSS (`frame.css`, the skin „Standard“ by
 * day and in the evening, and `lv-grid.css`, the grid's Excel look).
 *
 * The words on screen: the track is the Workflow („LV-Erstellung“), a Workflow node is a
 * Station, a block inside is a Baustein, the station groups are `input`, `data`, `work`, `output`, a
 * Gewerk is an LV. Only visible text: no code name, stored value or id changes.
 *
 * The host's fixed switch carries only the layout choice here (`ownScreenButtons`): full screen and
 * light/dark are the frame's own (light/dark: `data-frame-theme` on `<html>`, remembered under
 * `lvs.frame.theme`, `?theme=dark` for a review link).
 */
import './skin-standard.css';
import './frame.css';
import './lv-grid.css';
// The other skins after Standard: each one's day outweighs Standard's evening by coming later.
import './skin-system-os.css';
import './skin-system-ms.css';
import './skin-architekt.css';
import {
  EXAMPLE_PROJECTS,
  type ExampleId,
  examplesOffered,
  missingWorkflowsOf,
  type NavModel,
  type NavTab,
  type NavTarget,
  type NavWorkflow,
  navigationModel,
  type PaletteResult,
  connectProjectFolder,
  download,
  folderSupported,
  projectDownloadName,
  useProjectFolder,
  tradeSwitch,
  usePalette,
  useStack,
  useStore,
  withLiveGraph,
  workflowTabsOf,
} from '@lv-studio/app-state';
import {
  createTrade,
  emptyProject,
  loadDemo,
  loadExampleFiles,
  openTarget,
  openWorkflow,
  PAGES,
  pageForStation,
  readProjectFile,
  repeat,
  SharedPage,
  saveProject,
  saveSentence,
  TEXTS,
  undo,
  useLists,
  useSession,
  insertWholeWorkflow,
  loadWholeWorkflowFile,
  WHOLE_WORKFLOW_FILES,
  type WholeWorkflowAnswer,
  wholeWorkflowEntries,
} from '@lv-studio/gemeinsam/app';
import { AboutLvStudio, Bar, Button, DesignFrame, Field, FieldChoice, FieldGroup, Fields, FieldText, LV_STUDIO_VERSION, Note, SearchField, Segments, TypeRow, WindowHead } from '@lv-studio/gemeinsam/controls';
import {
  activeLvWorkflow,
  currentStation,
  navigationNow,
  FilePreviewWindows,
  type Dock,
  type DockConfig,
  DockFrame,
  type DockWords,
  PageWindows,
  ProjectBrowser,
  resetArrangement,
  Projects,
  setSurfaceInWindow,
  useLvGridShown,
  KIT_WINDOW_ID,
  BlockTabs,
  KitGraph,
  LvStationPage,
  navigate,
  navigateDone,
  Notices,
  PROPERTIES_WINDOW_ID,
  StatusLine,
  useLvStationView,
  select,
  selectionNow,
  setNavigator,
  showLvGrid,
  showWindow,
  standAt,
  TabStrip,
  TopTabs,
  TRANSIT_WINDOW_ID,
  NetMapLevel,
  NetMapView,
  useCursorSelects,
  useDock,
  useNavigation,
  useSelection,
  WindowFrame,
  WorkflowProperties,
} from '@lv-studio/gemeinsam/dock';
import { LvGrid, LvGridProperties, LvOutline, lvGrid } from '@lv-studio/gemeinsam/lv';
import { CommandPalette, ItemPanel, LoadedStands } from '@lv-studio/gemeinsam/pages';
import type { DockRails } from '@lv-studio/gemeinsam/dock';
import { fileDialog } from '@lv-studio/gemeinsam/design-plain';
import { betaCutOn, phaseOffered } from '@lv-studio/workflow';
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { Handover, LayoutModule } from '../../studio/src/choice.js';
import { addressTheme, DENSITY_ROW, FRAME_DESIGN, FRAME_SKINS, FRAME_START, type FrameDensity, type FrameUi, say, setBrowserOrder, setCreateExplanation, setSkin, setDensity, setLeftOverlay, setLegend, setLogo, setStationsView, setTheme, SKIN_ATTR, THEME_ATTR, useFrame, warn } from './design.js';
import {
  CloseSign,
  ConverterSign,
  DockSideSign,
  FilesSign,
  FloatSign,
  FullSign,
  HistorySign,
  InfoSign,
  KitSign,
  LockSign,
  LogoPlaceholder,
  MenuSign,
  NoticesSign,
  OpenItemsSign,
  OutlineSign,
  PdfToolSign,
  PopOutSign,
  ProjectSign,
  ProjectsSign,
  PropertiesSign,
  SettingsSign,
  RedoSign,
  SaveSign,
  SearchSign,
  TransitSign,
  UndoSign,
  UnfullSign,
  WorkflowSign,
} from './icons.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { fileAsDataAddress, isLogoSource, LOGO_ACCEPT, LOGO_TEXT_MAX, logoRefusal } from './logo.js';
import { BLOCK_TABS_WORDS, BROWSER_WORDS, DOCK_WORDS, LOADED_STANDS_WORDS, OUTLINE_WORDS, PROJECTS_WORDS, NOTICES_WORDS, STATUS_WORDS, T, TAB_WORDS, TOP_TABS_WORDS, WORKFLOW_PROPERTIES_WORDS } from './strings.js';

/* ---------- the windows ---------- */

/** Where the arrangement is remembered in this browser. */
export const DOCK_KEY = 'lvs.dock.frame';

/** The window „Stationen“: the Workflow's Stationen and the Bausteine of the open one. */
export const STATIONS_WINDOW_ID = 'stationen';

/** The window „Verlauf“: the LV's undo steps (the shared page `verlauf`), opened from the right rail. */
export const HISTORY_WINDOW_ID = 'verlauf';

/** The window „Gliederung“: the structure of what the middle shows (an LV: its titles and positions). */
export const OUTLINE_WINDOW_ID = 'gliederung';

/** The windows of the left rail besides the Workflow: Projekte, the Projekt-Browser, Dateien, Offene Punkte. */
export const PROJECTS_WINDOW_ID = 'projekte';
export const BROWSER_WINDOW_ID = 'projekt';
export const FILES_WINDOW_ID = 'dateien';
export const ITEMS_WINDOW_ID = 'offene-punkte';

/** The window „Einstellungen“: the gear in the top row of the right rail, and „Einstellungen“ in ☰. */
export const SETTINGS_WINDOW_ID = 'einstellungen';

/** A window of the left rail: left or floating, with the lock; closed until the rail opens it. */
const leftWindow = (id: string) => ({ id, start: 'closed' as const, back: 'left' as const, places: ['left', 'float'] as const, lockable: true });

/**
 * The windows and the sides each may dock at, as the design's table of windows says: the windows of
 * the left rail (the Workflow's „Stationen“) left or floating — it stays a narrow column at half
 * width; „Eigenschaften“, „Gliederung“ and „Verlauf“ right, bottom or floating; the Fahrplan bottom
 * or floating, and it may fill the middle (Vollbild). Every side window has the lock. Opening a window
 * from a rail replaces the unlocked one of its side; „Eigenschaften“ and „Gliederung“ share the right
 * column (`stacksWith`). „Gliederung“ starts open, under „Eigenschaften“ (the maintainer's decision of
 * 7 Dec 2026); an arrangement remembered under `DOCK_KEY` keeps
 * its own, and „Layout zurücksetzen“ brings this start back.
 *
 * The Baukasten is no window any more: it stands in the middle (`FrameUi.middle`). An arrangement
 * remembered under `DOCK_KEY` still loads: its Baukasten is dropped without a word (`retired`), a
 * place a window may no longer have is repaired to its start and said.
 */
export const FRAME_DOCK: DockConfig = {
  replaceIn: ['left', 'right'],
  retired: [KIT_WINDOW_ID],
  windows: [
    leftWindow(PROJECTS_WINDOW_ID),
    leftWindow(BROWSER_WINDOW_ID),
    { id: STATIONS_WINDOW_ID, start: 'left', places: ['left', 'float'], narrowColumn: true, lockable: true },
    leftWindow(FILES_WINDOW_ID),
    leftWindow(ITEMS_WINDOW_ID),
    { id: TRANSIT_WINDOW_ID, start: 'bottom', canBeLarge: true, places: ['bottom', 'float'] },
    { id: PROPERTIES_WINDOW_ID, start: 'right', places: ['right', 'bottom', 'float'], lockable: true, stacksWith: [OUTLINE_WINDOW_ID] },
    { id: OUTLINE_WINDOW_ID, start: 'right', places: ['right', 'bottom', 'float'], lockable: true, stacksWith: [PROPERTIES_WINDOW_ID] },
    { id: HISTORY_WINDOW_ID, start: 'closed', back: 'right', places: ['right', 'bottom', 'float'], lockable: true },
    { id: SETTINGS_WINDOW_ID, start: 'closed', back: 'right', places: ['right', 'float'], lockable: true },
  ],
};

/** The dock's words with the frame's line signs for the group at the right of each title line. */
export const FRAME_DOCK_WORDS: DockWords = {
  ...DOCK_WORDS,
  to: {
    left: { ...DOCK_WORDS.to.left, sign: <DockSideSign side="left" /> },
    right: { ...DOCK_WORDS.to.right, sign: <DockSideSign side="right" /> },
    bottom: { ...DOCK_WORDS.to.bottom, sign: <DockSideSign side="bottom" /> },
    top: { ...DOCK_WORDS.to.top, sign: <DockSideSign side="top" /> },
    float: { ...DOCK_WORDS.to.float, sign: <FloatSign /> },
  },
  large: { ...DOCK_WORDS.large, sign: <FullSign /> },
  unlarge: { ...DOCK_WORDS.unlarge, sign: <UnfullSign /> },
  lock: { ...DOCK_WORDS.lock, sign: <LockSign /> },
  middleFull: { ...DOCK_WORDS.middleFull, signOff: <FullSign />, signOn: <UnfullSign /> },
  signs: { popOut: <PopOutSign />, close: <CloseSign /> },
};

/**
 * A click on a Station (a Workflow node) in „Stationen“: the one navigation shows it (`frameNavigator`,
 * which also selects its shown Baustein), then the Station itself is what „Eigenschaften“ shows (package
 * A). Its parts are keyed on the Baukasten's level, so the Baukasten stands on the top level, where the
 * Station is a node — as a click on it there would.
 */
async function chooseStation(w: NavWorkflow): Promise<void> {
  await frameNavigator(w.target);
  const track = useStack.getState().activeTrack;
  if (!track || !w.node || track !== w.track) return;
  useStore.getState().kitJump([]);
  select({ kind: 'block', track, node: null, id: w.node, reportId: w.node });
}

/* ---------- „Eigenschaften“ follows the Workflow ---------- */

/**
 * Whether a selection belongs to the Workflow (track) now open: a Baustein of that track, or a
 * position of the LV the engine holds now. Anything else was left over from another Workflow.
 */
function selectionBelongs(track: string): boolean {
  const sel = selectionNow();
  if (!sel) return true;
  if (sel.kind === 'block') return sel.track === track;
  if (sel.kind === 'table') return false;
  // The project stays what it is; a VE while its own Workflows open (its line opened one of them).
  if (sel.kind === 'project') return true;
  if (sel.kind === 've') return useStack.getState().stack?.tracks.find((t) => t.id === track)?.trade === sel.trade;
  return useStore.getState().project?.positions.some((p) => p.key === sel.key) ?? false;
}

/**
 * On a change of Workflow — a tab, the LV list, the plus, any jump — the selection of the Workflow left
 * is cleared, so „Eigenschaften“ never speaks of a Baustein that is not in the open Workflow; a jump
 * that selects something in the new Workflow keeps it. Choosing an LV without the open Workflow
 * (`missing`) clears it too: no Workflow of that LV is open.
 */
function useSelectionFollowsWorkflow(): void {
  useEffect(() => {
    let last = useStack.getState().activeTrack;
    const offTrack = useStack.subscribe((s) => {
      // While a Workflow loads, no track is open; the change is the next one that is.
      const track = s.activeTrack;
      if (!track || track === last) return;
      last = track;
      if (!selectionBelongs(track)) select(null);
    });
    const offMissing = useFrame.subscribe((u, before) => {
      if (u.missing && u.missing !== before.missing) select(null);
    });
    return () => {
      offTrack();
      offMissing();
    };
  }, []);
}

/** A click on a Workflow (a tab, its line in the Projekt-Browser) shows the Workflow: the project or a VE selected gives way. */
function leaveOuterSelection(): void {
  const sel = selectionNow();
  if (sel?.kind === 'project' || sel?.kind === 've') select(null);
}

/** The project's line in the Projekt-Browser: its settings (the phases) in „Eigenschaften“, which opens. */
function chooseProject(): void {
  select({ kind: 'project' });
  dockNow?.show(PROPERTIES_WINDOW_ID);
}

/**
 * A VE's line in the Projekt-Browser: it opens as before (`chooseTrade`), and „Eigenschaften“ shows its
 * settings — selected after the jump, which selects the Baustein it shows.
 */
function chooseVe(trade: string): void {
  void chooseTrade(trade).then(() => select({ kind: 've', trade }));
}

/** „Eigenschaften“ of the project: its name, then its phases (the shared page, where Workflows are put into a phase). */
function ProjectProperties() {
  const name = useStack((s) => s.stack?.name ?? null);
  if (name === null) return <Note>{T.properties.noProject}</Note>;
  return (
    <div data-properties="" data-properties-kind="project">
      <TypeRow kind={T.properties.project} name={<span data-properties-name="">{name}</span>} data={{ 'data-properties-head': '' }} />
      <div data-properties-page="">
        <SharedPage id="phasen" title={T.properties.phases} table={frameGrid.table} toLv={backToTable} onClose={() => select(null)} />
      </div>
    </div>
  );
}

/** „Eigenschaften“ of a VE: its name and Kostengruppe, set values (nothing else of a VE can be set yet). */
function VeProperties({ trade }: { trade: string }) {
  const ve = useStack((s) => s.stack?.trades.find((g) => g.id === trade) ?? null);
  if (!ve) return <Note>{T.properties.veGone}</Note>;
  return (
    <div data-properties="" data-properties-kind="ve">
      <TypeRow kind={T.properties.ve} name={<span data-properties-name="">{ve.name}</span>} data={{ 'data-properties-head': '' }} />
      <Fields>
        <Field name={T.properties.veName} set data={{ 'data-properties-ve': 'name' }}>
          {ve.name}
        </Field>
        <Field name={T.properties.veCostGroup} set data={{ 'data-properties-ve': 'cost-group' }}>
          {ve.costGroup ?? '–'}
        </Field>
      </Fields>
      <Note>{T.properties.veMore}</Note>
    </div>
  );
}

/**
 * The window „Eigenschaften“: what is selected — the project or a VE (their lines in the
 * Projekt-Browser), a position, the table or a Baustein (the shared `LvGridProperties`); with nothing
 * selected the open Workflow itself, with the way to the table's Gliederung; with an LV chosen that
 * lacks the open Workflow, that.
 */
function FrameProperties() {
  const sel = useSelection();
  const missing = useFrame((u) => u.missing);
  const station = useFrame((u) => u.station);
  const name = useStack((s) => (missing ? (s.stack?.trades.find((g) => g.id === missing.trade)?.name ?? missing.trade) : null));
  if (sel?.kind === 'project') return <ProjectProperties />;
  if (sel?.kind === 've') return <VeProperties trade={sel.trade} />;
  if (missing) return <p data-properties="" data-properties-kind="missing">{T.missing.line(missing.label, name ?? missing.trade)}</p>;
  if (!sel) {
    const outline = (
      <Field name={T.properties.tableOutline}>
        <Button kind="link" data={{ 'data-settings-table-link': '' }} onClick={showTableProperties}>
          {T.properties.tableOutlineLink}
        </Button>
      </Field>
    );
    return <WorkflowProperties words={WORKFLOW_PROPERTIES_WORDS} station={station} lockSign={<LockSign />} more={outline} />;
  }
  // A Baustein in tabs (Baustein · Zustand · Eingänge · Ausgang); a block with a table leads to its Gliederung.
  if (sel.kind === 'block') return <BlockTabs key={`${sel.track}|${sel.reportId}`} sel={sel} words={BLOCK_TABS_WORDS} onOutline={showTableProperties} />;
  return <LvGridProperties grid={frameGrid} />;
}

/* ---------- the LV grid (shared): the frame's one binding of the LV table ---------- */

let dockNow: Dock | null = null;

/**
 * The grid in the middle. `frameGrid.table` is the frame's `LvTable` wherever a shared part wants one;
 * values are written through the grid's default path (the engine's), not a layout's own.
 */
export const frameGrid = lvGrid({
  id: 'frame',
  words: T.lvGrid,
  hint: say,
  // A jump to a position shows the grid: the workflow of the main LV opens, its LVZ is the station.
  showTable: () => {
    useFrame.getState().set({ page: null });
    showLvGrid();
  },
  // „aus n Räumen“: the row details are in the window „Eigenschaften“.
  openDetails: () => dockNow?.show(PROPERTIES_WINDOW_ID),
});

/* ---------- the navigator: how a jump is shown here (minimal for now) ---------- */

export async function frameNavigator(target: NavTarget): Promise<void> {
  // Any jump leaves the LV chosen without its Workflow.
  if (useFrame.getState().missing) useFrame.getState().set({ missing: null });
  // A jump shows the middle: a window made large gives it back.
  dockNow?.act((a) => (a.large ? { ...a, large: null } : a));
  // The middle shows the work again, unless the jump asks for the Baukasten (set below).
  if (useFrame.getState().middle !== 'werk') useFrame.getState().set({ middle: 'werk' });
  if (target.kind === 'position') {
    frameGrid.table.jumpTo(target.key);
    return;
  }
  if (target.kind === 'werkzeug') {
    // A page not in the Beta is not opened; the status line says so.
    const entry = PAGES.find((p) => p.id === target.id);
    if (entry?.beta === false && betaCutOn()) {
      say(T.beta.pageOut(entry.text.split(':')[0] ?? entry.text));
      return;
    }
    useFrame.getState().set({ page: target.id });
    return;
  }
  const before = useFrame.getState().page === null ? lvShownNow() : null;
  const r = await openTarget(target, T.occasion);
  if (r.problem) {
    warn(r.problem);
    return;
  }
  frameGrid.view.set({ editing: null, unlockAsk: null, sel: [], open: {} });
  useFrame.getState().set({ page: null, station: r.station });
  if (standAt(target) && target.kit) showKit();
  // A jump to the page already in the middle changes nothing to see — say so and flash it.
  const after = lvShownNow();
  if (target.kind === 'workflow' && !target.kit && before && after && before.key === after.key) shownAlready(after.name);
}

/** The Baukasten in the middle (the top bar's „Baukasten“, a jump to it, a Fahrplan stop). */
export function showKit(): void {
  useFrame.getState().set({ middle: 'baukasten' });
}

/** The LV workflow's station shown in the middle now (track, node and station), or null. */
function lvShownNow(): { key: string; name: string } | null {
  const w = activeLvWorkflow(navigationNow());
  const station = w ? currentStation(w) : null;
  return w && station ? { key: `${useStack.getState().activeTrack}#${w.key}/${station.id}`, name: station.label } : null;
}

/** The page asked for is the one shown: the status line names it and the middle flashes once. */
function shownAlready(name: string | null): void {
  say(T.shownAlready(name));
  const middle = document.querySelector('[data-dock-middle]');
  if (!middle) return;
  middle.removeAttribute('data-shown-again');
  void (middle as HTMLElement).offsetWidth;
  middle.setAttribute('data-shown-again', '');
  setTimeout(() => middle.removeAttribute('data-shown-again'), 900);
}

/* ---------- the pages opened from the top: „Ablage“ and „Gliederung und Nummerierung“ ---------- */

/** The pages the top bar and the menu open; their way back is to the table, not to a Baustein. */
export const TOP_PAGES = ['ablage', 'oz-gliederung'] as const;

/** Open the page „Ablage“ or „Gliederung und Nummerierung“ in the middle, through the one navigation. */
export function openPageFromTop(id: (typeof TOP_PAGES)[number]): void {
  void navigate({ kind: 'werkzeug', id });
}

/**
 * The two tools of the right rail, each a shared page shown in the middle: the PDF-Werkzeug (the shared
 * plan viewer, `pdf-plan`) and the Wandler (the shared Drehscheibe and the single Wandler, `wandler`),
 * the same parts the tools on their own show. They need no project: the middle shows a tool without one.
 */
export const TOOL_PAGES = { pdfTool: 'pdf-plan', converter: 'wandler' } as const;

type ToolPage = (typeof TOOL_PAGES)[keyof typeof TOOL_PAGES];

/** Whether a page is one of the tools of the right rail. */
export function isToolPage(id: string | null): id is ToolPage {
  return id !== null && (Object.values(TOOL_PAGES) as string[]).includes(id);
}

/** A tool's sign in the right rail: open, it closes the tool (the middle shows the work again); closed, it opens it in the middle. */
function toggleTool(id: ToolPage, shown: boolean): void {
  if (shown) useFrame.getState().set({ page: null });
  else void navigate({ kind: 'werkzeug', id });
}

/** „zurück zur Tabelle“: the page closes and the LV grid of the open LV is shown (as a jump to a position does). */
function backToTable(): void {
  useFrame.getState().set({ page: null });
  showLvGrid();
}

/** The project-wide tracks the left rail has windows for: „Dateien“ (the Grundlagen) and „Offene Punkte“. */
const RAIL_PHASES = ['grundlagen', 'offen'];

/**
 * The tabs of the top bar: the Workflows of the shown LV (and a project-wide one the rail does not
 * open), a small gap where the phase changes. „Dateien“ and „Offene Punkte“ stand in the left rail.
 * While the page „Dateien“ is open, no tab is marked.
 */
export function barTabs(list: readonly NavTab[], documentsOpen: boolean): NavTab[] {
  const tabs = list.filter((t) => !(t.projektweit && RAIL_PHASES.includes(t.phase)));
  return tabs.map((t, i) => ({
    ...t,
    groupStart: i > 0 && t.ablaufphaseId !== tabs[i - 1]?.ablaufphaseId,
    active: documentsOpen ? false : t.active,
  }));
}

/**
 * The page „Dateien“: the Ablage, the one store of all files of the project (KA3) — every file loaded
 * at IN, per LV (the shared `LoadedStands`), then the project folder they are filed into, its
 * folder plan and the backups (the shared `FilingTool` of the page „Ablage“). Shown by the tab
 * „Dateien“ (the Grundlagen) and by „Projektordner …“ in the menu.
 */
function Documents({ page }: { page?: boolean }) {
  const back = () => useFrame.getState().set({ page: null });
  return (
    <div data-frame-documents="" data-frame-page={page ? 'ablage' : undefined}>
      <h2 className="fr-seitentitel">{T.documents.title}</h2>
      <LoadedStands words={LOADED_STANDS_WORDS} />
      <SharedPage id="ablage" title={T.documents.filing} table={frameGrid.table} toLv={back} onClose={back} />
    </div>
  );
}

/* ---------- the menu „LV-Studio ▾“ ---------- */

/** „Speichern unter …“: a copy of the project file as a download, beside the save (the folder stays as it is). */
function saveCopy(): void {
  const stack = useStack.getState().stack;
  if (!stack) {
    warn(T.menu.noProject);
    return;
  }
  const name = projectDownloadName(stack);
  download(name, useStack.getState().saveStack(), 'application/json');
  say(T.menu.savedAs(name));
}

/** „Zuletzt geöffnet“ in ☰: the projects this browser knows, each opens, set in under the word; with none the word alone stands greyed. */
function RecentInMenu({ run }: { run: (what: () => void) => () => void }) {
  const recent = useStore((s) => s.recent);
  useEffect(() => {
    void useStore.getState().refreshRecent();
  }, []);
  return (
    <div role="group" aria-label={T.menu.recent} data-frame-menu-recent="" data-empty={recent.length === 0 ? '' : undefined}>
      <span className="fr-menu-kopf" aria-disabled={recent.length === 0 ? true : undefined}>
        {T.menu.recent}
      </span>
      {recent.slice(0, 5).map((r) => (
        <button key={r.id} type="button" role="menuitem" data-frame-menu-item="zuletzt" onClick={run(() => void useStore.getState().openRecentProject(r.id))}>
          {r.name}
        </button>
      ))}
    </div>
  );
}

/** Open a project file from the disk (the one open path of the session). */
function openFromDisk(): void {
  fileDialog('.lvstudio,.lvprojekt,.gbn,.json', (f) =>
    void readProjectFile(f).then((r) => (r.ok ? say(T.message.opened(f.name)) : warn(T.message.notOpened(f.name, r.reason)))),
  );
}

/** Save the open project: the one save of every thin layout (`saveProject`), after the open edit is taken. */
export async function saveFromMenu(): Promise<void> {
  if (!(await frameGrid.table.commitEdit())) return;
  const r = await saveProject();
  if (!r) warn(T.menu.noProject);
  else if (r.where === 'fehler') warn(saveSentence(r, TEXTS.filing.save));
  else say(saveSentence(r, TEXTS.filing.save));
}

/**
 * Rückgängig and Wiederholen: the session's `undo`/`repeat`, which are the store's `undoLv`/`redoLv`
 * that the visible history (`history.tsx`) uses too — one step each, one log line each. What the step did
 * goes to the status line; a refusal is a note at the foot.
 */
export function undoFromMenu(direction: 'zurueck' | 'vor'): void {
  const r = direction === 'zurueck' ? undo() : repeat();
  if (!r) {
    say(direction === 'zurueck' ? T.menu.nothingToUndo : T.menu.nothingToRedo);
    return;
  }
  if (!r.ok) {
    warn(r.grund);
    return;
  }
  say([r.text, ...(r.meldungen ?? [])].filter(Boolean).join(' '));
}

/** Whether a cell of the LV grid is being edited: then Strg+Z belongs to its field, and the menu's two entries wait. */
function cellEditing(): boolean {
  return frameGrid.view.getState().editing !== null;
}

/**
 * Strg+Z, Strg+Y and Strg+Umschalt+Z: the frame had no keys for them. Never inside a field (an
 * input, a text area, the cell being edited, the palette's search), where the browser undoes the typing.
 */
function useUndoKeys(): void {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable || cellEditing()) return;
      if (useFrame.getState().palette) return;
      e.preventDefault();
      undoFromMenu(k === 'y' || e.shiftKey ? 'vor' : 'zurueck');
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
}

/* ---------- the window the menu opens: „Über LV-Studio“ ---------- */

/** „Projektordner …“ opens the page „Dateien“, not a window, so the menu's one window is „Über“. */
export type MenuWindow = 'ueber';

/** The shared `WindowFrame`'s id of each (it keys its remembered place, `lvs.window.<id>`). */
export const MENU_WINDOW_IDS: Record<MenuWindow, string> = { ueber: 'frame-ueber' };

/** The menu's windows that are open, in the order they were opened. */
export const useMenuWindows = create<{ open: MenuWindow[] }>(() => ({ open: [] }));

/** Open a window of the menu; open already, it comes back from small and to the front. */
export function openMenuWindow(w: MenuWindow): void {
  if (useMenuWindows.getState().open.includes(w)) {
    showWindow(MENU_WINDOW_IDS[w]);
    return;
  }
  useMenuWindows.setState((s) => ({ open: [...s.open, w] }));
}

function closeMenuWindow(w: MenuWindow): void {
  useMenuWindows.setState((s) => ({ open: s.open.filter((x) => x !== w) }));
  document.querySelector<HTMLElement>('[data-frame-menu] > button')?.focus();
}

/** Where a window of the menu starts the first time: in the middle under the top bar, not over the whole frame. */
function menuWindowRect(w: number, h: number) {
  const vw = globalThis.innerWidth || 1280;
  const vh = globalThis.innerHeight || 800;
  const width = Math.min(w, vw - 32);
  return { x: Math.max(16, Math.round((vw - width) / 2)), y: 64, w: width, h: Math.min(h, Math.max(240, vh - 120)) };
}

/** One window of the menu: the shared `WindowFrame` on its own (— □ ⧉ ✕), Escape closes it, the focus goes in and back. */
function MenuWindowFrame({ which }: { which: MenuWindow }) {
  const id = MENU_WINDOW_IDS[which];
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    holder.current?.querySelector<HTMLElement>('[data-window-close]')?.focus();
  }, []);
  const close = () => closeMenuWindow(which);
  return (
    <div
      ref={holder}
      data-frame-menu-window={which}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        close();
      }}
    >
      <WindowFrame id={id} title={T.menu.about} onClose={close} initial={menuWindowRect(560, 440)}>
        {/* The fixed wording of the notice (AGPL § 7): not through the frame's words, not shortened. */}
        <AboutLvStudio />
      </WindowFrame>
    </div>
  );
}

/** The menu's open windows, drawn beside the palette. */
function MenuWindows() {
  const open = useMenuWindows((s) => s.open);
  return (
    <>
      {open.map((w) => (
        <MenuWindowFrame key={w} which={w} />
      ))}
    </>
  );
}

/** The LV list, opened from the menu ☰ until the Projekt-Browser takes it. */
export const useLvList = create<{ open: boolean }>(() => ({ open: false }));

/**
 * Left in the top bar: ☰, the menu: Neues Projekt · Projekt öffnen … | LV wechseln … |
 * Projektordner … · Gliederung und Nummerierung … | Über LV-Studio. No examples. Lines between the
 * groups, no headings. „LV wechseln …“ opens the LV list (until the Projekt-Browser); the two in the
 * third group open a page in the middle (`ablage`, `oz-gliederung`), the same the rail's „Dateien“ and
 * the table's „Gliederung“ open. Undo, redo and save are buttons of the top bar.
 * The arrows move between the entries, Escape closes and gives the focus back to the button.
 */
function ProjectMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hasProject = useStore((s) => s.project !== null);
  const folderName = useProjectFolder((f) => (f.status === 'verbunden' ? f.name : null));
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        button.current?.focus();
      } else if (root.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open]);
  const run = (what: () => void) => () => {
    setOpen(false);
    button.current?.focus();
    what();
  };
  return (
    <div className="fr-menu" ref={root} data-frame-menu="">
      <button
        ref={button}
        type="button"
        className="fr-menu-knopf"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={T.menu.button}
        title={T.menu.button}
        onClick={() => setOpen(!open)}
      >
        <MenuSign />
      </button>
      {open ? (
        <div
          className="fr-menu-liste"
          role="menu"
          aria-label={T.menu.name}
          onKeyDown={(e) => {
            const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
            const i = items.indexOf(document.activeElement as HTMLElement);
            const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
            if (to === null || items.length === 0) return;
            e.preventDefault();
            items[(to + items.length) % items.length]?.focus();
          }}
        >
          <button
            type="button"
            role="menuitem"
            data-frame-menu-item="neu"
            onClick={run(() => {
              emptyProject(T.empty.newName, T.empty.newTrade);
              say(T.message.created);
            })}
          >
            {T.menu.newProject}
          </button>
          <button type="button" role="menuitem" data-frame-menu-item="oeffnen" onClick={run(openFromDisk)}>
            {T.menu.open}
          </button>
          <RecentInMenu run={run} />
          <hr className="fr-menu-linie" />
          <button
            type="button"
            role="menuitem"
            data-frame-menu-item="speichern-unter"
            disabled={!hasProject}
            title={hasProject ? undefined : T.menu.noProject}
            onClick={run(saveCopy)}
          >
            {T.menu.saveAs}
          </button>
          {/* A linked folder is a state, said in a quiet line; unlinked, the entry links one. */}
          {folderName ? (
            <p role="none" data-frame-menu-note="" data-frame-menu-linked="">
              {T.menu.linked(folderName)}
            </p>
          ) : (
            <button
              type="button"
              role="menuitem"
              data-frame-menu-item="ablage"
              disabled={!hasProject || !folderSupported()}
              title={!folderSupported() ? T.menu.noFolder : undefined}
              onClick={run(() => void connectProjectFolder())}
            >
              {T.menu.link}
            </button>
          )}
          <hr className="fr-menu-linie" />
          <button type="button" role="menuitem" data-frame-menu-item="einstellungen" onClick={run(() => dockNow?.show(SETTINGS_WINDOW_ID))}>
            {T.menu.settings}
          </button>
          <hr className="fr-menu-linie" />
          <button type="button" role="menuitem" data-frame-menu-item="ueber" onClick={run(() => openMenuWindow('ueber'))}>
            {T.menu.about}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ---------- the LV and its Workflows ---------- */

/** The stack with the open track's live graph: what the navigation model reads too. */
function liveStack() {
  const sp = useStack.getState();
  return sp.stack ? withLiveGraph(sp.stack, sp.activeTrack, useStore.getState().workflow) : null;
}

/** The node of the LV-Erstellung open last, per track: a click on its tab goes back there. */
const lastNode = new Map<string, string>();

/** Remember the open node of the open track (for its tab). */
function useLastNode(): void {
  const track = useStack((s) => s.activeTrack);
  const node = useStack((s) => s.activeNode);
  useEffect(() => {
    if (track && node) lastNode.set(track, node);
  }, [track, node]);
}

/**
 * The navigation model the top bar shows: the open one; after choosing an LV that lacks the open
 * Workflow (`missing`), that LV's, with no Workflow open (nothing is opened before the planner says so).
 */
function useShownNavigation(): NavModel | null {
  const nav = useNavigation();
  const missing = useFrame((u) => u.missing);
  const stack = useStack((s) => s.stack);
  return useMemo(() => (missing && stack ? navigationModel(stack, null, missing.trade) : nav), [nav, missing, stack]);
}

/**
 * Choose an LV: the open Workflow stays — the same kind in the other LV (`tradeSwitch`). If that
 * LV has none, nothing is opened: the bar shows its Workflows and the middle offers to add it. Done
 * when the jump is.
 */
export async function chooseTrade(trade: string): Promise<void> {
  const stack = liveStack();
  if (!stack) return;
  const sp = useStack.getState();
  const r = tradeSwitch(stack, trade, { track: sp.activeTrack, node: sp.activeNode });
  if (r.kind === 'open') {
    await navigateDone(r.target);
    return;
  }
  useFrame.getState().set({ missing: { trade, label: r.label, target: r.target, offered: phaseOffered(r.phase) } });
}

/** A Workflow tab: through the one navigation; the LV-Erstellung goes back to the node open last there. */
function chooseTab(t: NavTab, onShown: () => void): void {
  leaveOuterSelection();
  if (t.active && !useFrame.getState().missing) {
    onShown();
    return;
  }
  const back = lastNode.get(t.track);
  const node = back && t.workflows.some((w) => w.node === back) ? back : null;
  navigate(node && t.target.kind === 'workflow' ? { ...t.target, node } : t.target);
}

/** Close a list of the top bar on Escape (the focus back to its button) or a press outside it. */
function useAway(open: boolean, root: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        button.current?.focus();
      } else if (root.current?.contains(e.target as Node)) return;
      close();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open, root, button, close]);
}

/** The search of the LV list: case is ignored, umlauts are taken as typed (ö is not o). */
export function lvMatches(name: string, query: string): boolean {
  return name.toLocaleLowerCase('de').includes(query.trim().toLocaleLowerCase('de'));
}

/**
 * The LV list, opened by „LV wechseln …“ in the menu ☰ (until the Projekt-Browser takes it; the open
 * LV is the one the bar's Workflows belong to — for a project-wide Workflow the LV last looked at, as
 * `switches` decides). A search field (focused), every LV of the project in its order, the open one
 * `aria-current` and marked by a tick, an LV whose Workflows need work with its count; at the end
 * „Neues LV“ (`createTrade`, the session's one way to add a Gewerk). Arrows move, Enter opens, Escape
 * closes and gives the focus back to ☰.
 */
function LvSwitch({ nav }: { nav: NavModel }) {
  const open = useLvList((l) => l.open);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [naming, setNaming] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLElement | null>(null);
  const close = useCallback(() => {
    useLvList.setState({ open: false });
    setNaming(null);
  }, []);
  useAway(open, root, button, close);
  // Each opening starts at the open LV, with an empty search.
  useEffect(() => {
    if (!open) return;
    // The focus goes back to the lens in the Projekt-Browser that opened it (else ☰).
    button.current = document.querySelector<HTMLElement>('[data-frame-lv-search-open]') ?? document.querySelector<HTMLElement>('[data-frame-menu] > button');
    setQuery('');
    setNaming(null);
    setAt(Math.max(0, nav.trades.findIndex((g) => g.active)));
  }, [open, nav.trades]);
  const current = nav.trade;
  if (!current || !open) return null;
  const shown = nav.trades.filter((g) => lvMatches(g.name, query));
  // The rows a key can reach: the LVs found, then „Neues LV“.
  const count = shown.length + 1;
  const pick = (i: number) => {
    const g = shown[i];
    if (!g) {
      setNaming('');
      return;
    }
    close();
    button.current?.focus();
    if (!g.active || useFrame.getState().missing) void chooseTrade(g.id);
  };
  const create = (name: string) => {
    const n = name.trim();
    if (!n) return;
    const reason = createTrade(n);
    if (reason) {
      warn(reason);
      return;
    }
    close();
    button.current?.focus();
    const made = useStack.getState().stack?.trades.at(-1);
    if (made) void chooseTrade(made.id);
  };
  return (
    <div className="fr-lv" ref={root} data-frame-lv="">
      {open ? (
        <div className="fr-lv-liste" data-frame-lv-list="" role="dialog" aria-label={T.lv.tip(current.name)}>
          {naming === null ? (
            // The list was opened on purpose: the search, the kit's one field, is its first step.
            <SearchField
              focus
              label={T.lv.search}
              value={query}
              inputData={{ 'data-frame-lv-search': '', 'aria-controls': 'fr-lv-optionen', 'aria-activedescendant': `fr-lv-${at}` }}
              onChange={(v) => {
                setQuery(v);
                setAt(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  setAt((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  pick(at);
                }
              }}
            />
          ) : (
            <input
              // biome-ignore lint/a11y/noAutofocus: opened on purpose by „Neues LV“
              autoFocus
              data-frame-lv-new-name=""
              aria-label={T.lv.newName}
              placeholder={T.lv.newName}
              value={naming}
              onChange={(e) => setNaming(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  create(naming);
                }
              }}
            />
          )}
          <div role="listbox" id="fr-lv-optionen" aria-label={T.lv.list}>
            {shown.map((g, i) => (
              <div
                key={g.id}
                id={`fr-lv-${i}`}
                role="option"
                tabIndex={-1}
                data-frame-lv-option={g.id}
                aria-selected={i === at}
                aria-current={g.active ? 'true' : undefined}
                aria-label={g.open > 0 ? `${g.name}, ${T.lv.work(g.open)}` : g.name}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') pick(i);
                }}
              >
                <span data-frame-lv-tick="" aria-hidden="true">
                  {g.active ? '✓' : ''}
                </span>
                <span data-frame-lv-option-name="">{g.name}</span>
                {g.open > 0 ? (
                  <span className="fr-zahl-marke" aria-hidden="true">
                    {g.open}
                  </span>
                ) : null}
              </div>
            ))}
            {shown.length === 0 ? <div data-frame-lv-none="">{T.lv.none}</div> : null}
            <div
              id={`fr-lv-${shown.length}`}
              role="option"
              tabIndex={-1}
              data-frame-lv-new=""
              aria-selected={at === shown.length}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(shown.length)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') pick(shown.length);
              }}
            >
              <span data-frame-lv-tick="" aria-hidden="true">
                +
              </span>
              <span data-frame-lv-option-name="">{T.lv.newLv}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * What the plus says after loading: the palette's answers in the status line, what was left
 * out or refused as one note at the foot (nothing silent); the first new Workflow opens as its tab.
 */
function answerLoad(answers: readonly WholeWorkflowAnswer[], file?: PaletteResult): void {
  const said: string[] = [];
  const notes: string[] = [];
  if (file) {
    (file.ok ? said : notes).push(file.text);
    notes.push(...file.messages);
  }
  let first: string | null = null;
  for (const a of answers) {
    if (a.kind === 'inserted') {
      said.push(a.result.text);
      notes.push(...a.result.messages);
      first ??= a.tracks[0] ?? null;
    } else if (a.kind === 'refused') notes.push(a.result.text, ...a.result.messages);
    else if (a.kind === 'station') notes.push(T.add.station(a.name));
    else if (a.kind === 'lv-exists') notes.push(T.add.lvExists(a.lv));
    else notes.push(T.add.unknown);
  }
  if (said.length > 0) say(said.join(' '));
  if (notes.length > 0) warn(notes.join(' '));
  const track = first ? useStack.getState().stack?.tracks.find((t) => t.id === first) : undefined;
  if (track) navigate({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade, station: null });
}

/** „Aus Datei laden …“: the layout's file dialog for a palette file; its whole Workflows go into the LV `trade`. */
function loadFromFile(trade: string): void {
  FRAME_DESIGN.services.chooseFile(WHOLE_WORKFLOW_FILES, (f) => {
    void f.text().then((text) => {
      const r = loadWholeWorkflowFile(text, trade);
      answerLoad(r.entries, r.file);
    });
  });
}

/**
 * The plus behind the tabs. It offers the Workflows this LV (and the project) does not have yet, by
 * their names; a choice opens it through the navigation with `track: null`, which creates it
 * (`openTarget`). Below a line: „Aus der Palette“, the palette's entries that hold whole
 * Workflows (kind `phase`; a Station, kind `workflow`, belongs in the Baukasten), and „Aus Datei laden …“.
 * Both go into the LV the bar shows.
 */
function AddWorkflow({ nav }: { nav: NavModel }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useAway(open, root, button, close);
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open]);
  const palette = usePalette((p) => p.palette);
  const whole = useMemo(() => wholeWorkflowEntries(palette, usePalette.getState().examples()), [palette]);
  // Vergabe and Abrechnung are not offered in the Beta, nor the palette and its files.
  const notYet = missingWorkflowsOf(nav);
  const missing = notYet.filter((w) => phaseOffered(w.phase));
  const held = notYet.length > missing.length;
  const paletteOffered = !betaCutOn();
  const trade = nav.trade?.id ?? null;
  return (
    <div className="fr-plus" ref={root} data-frame-add-workflow="">
      <button
        ref={button}
        type="button"
        className="fr-oben-knopf"
        data-frame-add-workflow-button=""
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={T.add.tip}
        title={T.add.tip}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">+</span>
      </button>
      {open ? (
        <div
          className="fr-menu-liste fr-plus-liste"
          role="menu"
          aria-label={T.add.tip}
          style={{ left: Math.round(button.current?.getBoundingClientRect().left ?? 0) }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
            const i = items.indexOf(document.activeElement as HTMLElement);
            items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
          }}
        >
          {missing.map((w) => (
            <button
              key={w.key}
              type="button"
              role="menuitem"
              data-frame-add-workflow-item={w.phase}
              onClick={() => {
                close();
                navigate(w.target);
              }}
            >
              {w.label}
            </button>
          ))}
          {/* Nothing to add is a fact, not a button that waits: a quiet line. */}
          {missing.length === 0 ? (
            <p role="none" data-frame-menu-note="" data-frame-add-workflow-none="">
              {held ? T.beta.plusNone : T.add.none}
            </p>
          ) : null}
          {paletteOffered ? <hr className="fr-plus-linie" data-frame-add-workflow-line="" /> : null}
          {paletteOffered && whole.length > 0 ? (
            <div role="group" aria-label={T.add.palette} className="fr-plus-gruppe" data-frame-add-workflow-palette-group="">
              <div className="fr-plus-gruppe-wort" aria-hidden="true">
                {T.add.palette}
              </div>
              {whole.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  role="menuitem"
                  data-frame-add-workflow-palette={e.id}
                  disabled={trade === null}
                  onClick={() => {
                    close();
                    if (trade) answerLoad([insertWholeWorkflow(e.id, trade)]);
                  }}
                >
                  {e.name}
                </button>
              ))}
            </div>
          ) : null}
          {paletteOffered ? (
            <button
              type="button"
              role="menuitem"
              data-frame-add-workflow-file=""
              disabled={trade === null}
              onClick={() => {
                close();
                if (trade) loadFromFile(trade);
              }}
            >
              {T.add.file}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The tabs of the project and the Workflow tabs of the shown LV (the shared `TopTabs`, `barTabs`), the plus behind them. */
function WorkflowTabsInBar({ nav, onShown }: { nav: NavModel; onShown: () => void }) {
  const stack = useStack((s) => s.stack);
  const documentsOpen = useFrame((u) => u.page === 'ablage');
  const tabs = useMemo(() => barTabs(workflowTabsOf(nav, stack), documentsOpen), [nav, stack, documentsOpen]);
  useGiveWay(tabs);
  return (
    <TopTabs
      tabs={tabs}
      words={TOP_TABS_WORDS}
      onTab={(t) => chooseTab(t, onShown)}
      after={<AddWorkflow nav={nav} />}
    />
  );
}

/** The attribute on the top bar that makes its right side give way before the tabs shrink (frame.css). */
export const GIVE_WAY_ATTR = 'data-frame-give';

/**
 * The right of the bar gives way before a tab is cut: Fahrplan and Baukasten keep only their sign
 * (step 1). The media queries of frame.css do this by the window's width; how wide the tabs are, CSS
 * cannot know, so here the step is chosen at which every tab fits at its full name (measured with the
 * tab's own font). Only then the tabs shrink and overflow (`TopTabs`).
 */
function useGiveWay(tabs: readonly NavTab[]): void {
  const key = tabs.map((t) => [t.label, t.active, t.needsWork, t.groupStart].join('|')).join(';');
  const now = useRef(tabs);
  now.current = tabs;
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when what is drawn in a tab changes (`key`); the tabs are read from `now`
  useLayoutEffect(() => {
    const bar = document.querySelector<HTMLElement>('[data-dock-top]');
    if (!bar) return;
    let canvas: CanvasRenderingContext2D | null | undefined;
    const fit = () => {
      const row = bar.querySelector<HTMLElement>('[data-top-tabs]');
      const label = bar.querySelector<HTMLElement>('[data-top-tab-label]');
      if (!row || !label) return bar.removeAttribute(GIVE_WAY_ATTR);
      try {
        canvas ??= document.createElement('canvas').getContext('2d');
      } catch {
        canvas = null;
      }
      if (!canvas) return;
      const ctx = canvas;
      const style = getComputedStyle(label);
      const width = (text: string, bold: boolean) => {
        ctx.font = `${bold ? 600 : 400} ${style.fontSize} ${style.fontFamily}`;
        return Math.ceil(ctx.measureText(text).width);
      };
      const plus = bar.querySelector('[data-top-tabs-after]')?.getBoundingClientRect().width ?? 0;
      // A tab: its name, 2 × 12 px padding and its line, the sign of work with its 6 px gap, 9 px before a new phase.
      const list = now.current;
      const need =
        list.reduce((sum, t) => sum + width(t.label, t.active) + 25 + (t.needsWork ? width(TOP_TABS_WORDS.work.sign, true) + 6 : 0) + (t.groupStart ? 9 : 0), 0) +
        plus +
        4;
      for (const step of ['0', '1']) {
        if (step === '0') bar.removeAttribute(GIVE_WAY_ATTR);
        else bar.setAttribute(GIVE_WAY_ATTR, step);
        if (row.getBoundingClientRect().width >= need) return;
      }
    };
    fit();
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('resize', fit);
      bar.removeAttribute(GIVE_WAY_ATTR);
    };
  }, [key]);
}

/** The other LV has no Workflow of the open kind — one line, and the button that creates it. */
function MissingWorkflow({ missing }: { missing: NonNullable<FrameUi['missing']> }) {
  const name = useStack((s) => s.stack?.trades.find((g) => g.id === missing.trade)?.name ?? missing.trade);
  return (
    <div className="fr-fehlt" data-frame-missing="">
      <p>{T.missing.line(missing.label, name)}</p>
      {/* Vergabe and Abrechnung are not created in the Beta; the line says so instead of the button. */}
      {missing.offered === false ? (
        <p data-frame-missing-beta="">{T.beta.workflowOut(missing.label)}</p>
      ) : (
        <button type="button" className="fr-k fr-k-haupt" data-frame-missing-create="" onClick={() => navigate(missing.target)}>
          {T.missing.create(missing.label)}
        </button>
      )}
    </div>
  );
}

/* ---------- the right of the top bar ---------- */

/**
 * Undo, redo and save in the top bar: the session's one undo and save (`undoFromMenu`,
 * `saveFromMenu`); Strg+Z, Strg+Y and Strg+Umschalt+Z press the first two. While a cell of the LV grid
 * is being edited, its field has Strg+Z and the two buttons wait.
 */
function TopActions() {
  const hasProject = useStore((s) => s.project !== null);
  const canUndo = useStore((s) => s.canUndoLv());
  const canRedo = useStore((s) => s.canRedoLv());
  const editing = useSyncExternalStore(frameGrid.view.subscribe, () => frameGrid.view.getState().editing !== null);
  return (
    <span data-frame-actions="" role="group" aria-label={T.top.actions}>
      <button
        type="button"
        className="fr-zeichen-knopf"
        data-frame-action="rueckgaengig"
        aria-label={T.menu.undo}
        aria-keyshortcuts="Control+Z"
        disabled={!canUndo || editing}
        title={editing && canUndo ? T.menu.cellOpen : `${T.menu.undo} (${T.menu.undoKey})`}
        onClick={() => undoFromMenu('zurueck')}
      >
        <UndoSign />
      </button>
      <button
        type="button"
        className="fr-zeichen-knopf"
        data-frame-action="wiederholen"
        aria-label={T.menu.redo}
        aria-keyshortcuts="Control+Y Control+Shift+Z"
        disabled={!canRedo || editing}
        title={editing && canRedo ? T.menu.cellOpen : `${T.menu.redo} (${T.menu.redoKey})`}
        onClick={() => undoFromMenu('vor')}
      >
        <RedoSign />
      </button>
      <button
        type="button"
        className="fr-zeichen-knopf"
        data-frame-action="speichern"
        aria-label={T.menu.save}
        disabled={!hasProject}
        title={hasProject ? T.menu.save : T.menu.noProject}
        onClick={() => void saveFromMenu()}
      >
        <SaveSign />
      </button>
    </span>
  );
}

/** „Beta“ with the version at the right of the status line, then „Beispiel-Oberfläche“: words, not a colour. */
function StatusEnd() {
  const density = useFrame((u) => u.density);
  return (
    <>
      <span data-frame-density="">{T.densityWord(T.settings.densities[density])}</span>
      {betaCutOn() ? (
        <span className="fr-beta" data-frame-beta="" title={T.beta.markTip}>
          {T.beta.mark(LV_STUDIO_VERSION)}
        </span>
      ) : null}
      <ExampleWord />
    </>
  );
}

/** How long the colours fade when the switch is pressed (frame.css: under 200 ms; none with reduced motion). */
const THEME_FADE_MS = 180;

/**
 * Light or dark: a sign between the window switches and full screen. Its name stays
 * „Dunkel“ and `aria-pressed` says whether it is on (as the host's own button did); the tooltip says
 * where a press leads („Dunkel“ / „Hell“). Only a press fades the colours.
 */
function ThemeButton() {
  const dark = useFrame((u) => u.theme) === 'dunkel';
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (fade.current && clearTimeout(fade.current)), []);
  const press = () => {
    const html = document.documentElement;
    html.setAttribute('data-frame-theme-fade', '');
    if (fade.current) clearTimeout(fade.current);
    fade.current = setTimeout(() => html.removeAttribute('data-frame-theme-fade'), THEME_FADE_MS + 40);
    setTheme(dark ? 'hell' : 'dunkel');
  };
  return (
    <button type="button" className="fr-zeichen-knopf" data-frame-theme-button="" aria-pressed={dark} aria-label={T.top.toDark} title={dark ? T.top.toLight : T.top.toDark} onClick={press}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {dark ? (
          <>
            <circle cx="8" cy="8" r="2.75" />
            <path d="M8 1.75v1.5 M8 12.75v1.5 M1.75 8h1.5 M12.75 8h1.5 M3.6 3.6l1 1 M11.4 11.4l1 1 M3.6 12.4l1-1 M11.4 4.6l1-1" />
          </>
        ) : (
          <path d="M12.6 10.1A5.25 5.25 0 0 1 5.9 3.4a5.25 5.25 0 1 0 6.7 6.7z" />
        )}
      </svg>
    </button>
  );
}

/** Light or dark and the skin on `<html>`, where the frame's custom properties live; taken away when the frame goes. */
function useThemeOnRoot(search: string): void {
  // The address (`?theme=dark`) holds for this visit, not remembered.
  useLayoutEffect(() => {
    const t = addressTheme(search);
    if (t) setTheme(t, false);
  }, [search]);
  const theme = useFrame((u) => u.theme);
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.setAttribute(THEME_ATTR, theme);
    return () => html.removeAttribute(THEME_ATTR);
  }, [theme]);
  const density = useFrame((u) => u.density);
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-density', density);
    return () => html.removeAttribute('data-density');
  }, [density]);
  const skin = useFrame((u) => u.skin);
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.setAttribute(SKIN_ATTR, skin);
    return () => html.removeAttribute(SKIN_ATTR);
  }, [skin]);
}

/** The command palette over the frame (Strg+K or „Suchen und Befehle“); the focus goes back where it was. */
function Palette() {
  const open = useFrame((u) => u.palette);
  const before = useRef<Element | null>(null);
  useEffect(() => {
    if (open) before.current = document.activeElement;
    else if (before.current instanceof HTMLElement) before.current.focus();
  }, [open]);
  if (!open) return null;
  const close = () => useFrame.getState().set({ palette: false });
  return (
    <div
      className="fr-palette-grund"
      data-frame-palette-backdrop=""
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="fr-palette" role="dialog" aria-modal="true" aria-label={T.top.search} data-frame-palette="">
        <CommandPalette onClose={close} />
      </div>
    </div>
  );
}

/** Strg+K opens and closes the palette (as in Stapel's keyboard); Escape closes the palette, else the Fahrplan's legend. */
function useFrameKeys(): void {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const u = useFrame.getState();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        u.set({ palette: !u.palette });
        return;
      }
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Escape closes the palette even where the focus is not inside it; otherwise the legend.
      if (u.palette) {
        e.preventDefault();
        u.set({ palette: false });
      } else if (u.legend) setLegend(false);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
}

/** The button „Legende“ in the Fahrplan's title line. */
function LegendButton() {
  const open = useFrame((u) => u.legend);
  return (
    <button type="button" data-frame-legend-button="" aria-pressed={open} title={open ? T.legend.close : T.legend.open} onClick={() => setLegend(!open)}>
      {T.legend.label}
    </button>
  );
}

/**
 * The button „Einpassen“ in the Fahrplan's title line: the whole plan in the window, even below the
 * 60 % the Fahrplan otherwise keeps; a second press, or a zoom with Strg + wheel, leaves it.
 */
function FitButton() {
  const whole = useFrame((u) => u.fahrplanWhole);
  return (
    <button
      type="button"
      data-frame-fit-button=""
      aria-pressed={whole}
      title={whole ? T.fit.off : T.fit.on}
      onClick={() => useFrame.getState().set({ fahrplanWhole: !whole })}
    >
      {T.fit.label}
    </button>
  );
}

/**
 * The sorting of the Workflow-Gliederung, a switch filling the row under the head of „Workflow“:
 * Reihenfolge · Bausteinart · Datenart, the pressed one by weight and ground (not colour alone);
 * remembered in this browser.
 */
function StationsViewButtons() {
  const view = useFrame((u) => u.stationsView);
  return (
    <Bar>
      <Segments
        label={T.stationsView.group}
        value={view}
        options={(['stationen', 'kategorie', 'datenart'] as const).map((v) => [v, T.stationsView[v]] as const)}
        onChoose={setStationsView}
        wide
        data={{ 'data-frame-stations-view': '' }}
        each="data-frame-stations-view-button"
      />
    </Bar>
  );
}

/* ---------- the middle ---------- */

/** The element in the middle's head the grid's head is drawn into (set when the head is mounted). */
const useMiddleHead = create<{ el: HTMLElement | null }>(() => ({ el: null }));

/** A stable ref for that element (a new function each render would unmount the grid's head every time). */
function setMiddleHead(el: HTMLElement | null): void {
  if (useMiddleHead.getState().el !== el) useMiddleHead.setState({ el });
}

/** The LV grid in the middle: its head (views, fold, filter, „+“, search …) stands in the middle's head. */
function GridInMiddle() {
  const el = useMiddleHead((h) => h.el);
  return <LvGrid grid={frameGrid} barTarget={el} />;
}

/** The LV grid of a station whose page is the LV (`LvStationPage` puts it there). */
function lvGridOf(): ReactNode {
  return <GridInMiddle />;
}

/** A tool page, or a station of a track that is not the LV track. */
function PageInMiddle({ id, onBack }: { id: string; onBack: () => void }) {
  const title = PAGES.find((p) => p.id === id)?.text ?? id;
  // A page opened from the top bar or the menu goes back to the table; a tool of the right rail has no
  // way back here: its sign in the rail closes it.
  const fromTop = (TOP_PAGES as readonly string[]).includes(id);
  return (
    <div data-frame-page={id}>
      {isToolPage(id) ? null : (
        <button type="button" className="fr-k fr-k-link" data-frame-page-back="" onClick={fromTop ? backToTable : onBack}>
          {fromTop ? T.backToTable : T.back}
        </button>
      )}
      <SharedPage id={id} title={title} table={frameGrid.table} toLv={onBack} onClose={onBack} />
    </div>
  );
}

/**
 * The Baukasten in the middle, where the table is otherwise (the top bar's „Baukasten“ switches).
 * A Baustein chosen is shown in „Eigenschaften“, which opens if it is closed: the one place for its
 * settings. Fixed columns in „Baustein hinzufügen“, a click on a port opens it filtered, „+ Baustein“.
 */
function KitInMiddle() {
  const head = useMiddleHead((h) => h.el);
  return (
    // The scope of the shared node-mark rules (kit-window.css); it draws nothing itself.
    <div data-kit-window="" data-frame-kit="">
      <KitGraph
        onPage={(id) => navigate({ kind: 'werkzeug', id })}
        onSelect={() => dockNow?.show(PROPERTIES_WINDOW_ID)}
        columns
        portOpensDialog
        addButton
        headTarget={head}
      />
    </div>
  );
}

/**
 * „Baukasten“ in the top bar, beside „Fahrplan“ and drawn like it: it switches the middle between
 * the work (table, page) and the Baukasten; pressed while the Baukasten is in the middle.
 */
function KitButton() {
  const on = useFrame((u) => u.middle) === 'baukasten';
  return (
    <button
      type="button"
      data-dock-toggle={KIT_WINDOW_ID}
      aria-pressed={on}
      title={on ? T.kit.toWork : T.kit.toKit}
      onClick={() => useFrame.getState().set({ middle: on ? 'werk' : 'baukasten' })}
    >
      <KitSign />
      {T.windows.baukasten}
    </button>
  );
}

/**
 * The window „Gliederung“: the structure of what the middle shows. For the LV grid its titles and
 * positions (the shared `LvOutline`; a click shows the row in the table); anything else in the middle
 * has no structure the frame can show yet, and the window says so in words.
 */
function FrameOutline() {
  const gridShown = useLvGridShown();
  const middle = useFrame((u) => u.middle);
  const page = useFrame((u) => u.page);
  const missing = useFrame((u) => u.missing);
  const project = useStore((s) => s.project !== null);
  if (!project) return <Note data={{ 'data-frame-outline-none': '' }}>{T.outline.noProject}</Note>;
  if (middle === 'werk' && !page && !missing && gridShown) return <LvOutline words={OUTLINE_WORDS} onPosition={(key) => void navigate({ kind: 'position', key })} />;
  return <Note data={{ 'data-frame-outline-none': '' }}>{middle === 'baukasten' ? T.outline.kit : T.outline.none}</Note>;
}

/** Open a Workflow by its track, through the one navigation (the Projekt-Browser's click); „Eigenschaften“ shows it. */
function openTrack(id: string): void {
  leaveOuterSelection();
  const t = useStack.getState().stack?.tracks.find((x) => x.id === id);
  if (t) void navigate({ kind: 'workflow', phase: t.phase, track: t.id, trade: t.trade ?? null, station: null });
}

/** „als Tabelle“ in the window „Offene Punkte“: the project-wide Workflow „Offene Punkte“ in the middle. */
function openItemsTable(): void {
  const t = useStack.getState().stack?.tracks.find((x) => x.trade === null && x.phase === 'offen');
  if (t) openTrack(t.id);
}

/**
 * The window „Projekt“: the Projekt-Browser (shared) by AVA or by VE, the order remembered; a VE opens
 * as the LV switch did (`chooseTrade`) and „Eigenschaften“ shows its settings; the project's name
 * above the tree shows the project's settings there; „+ VE“ asks for a name in a line under the tree.
 * A Workflow's phase is set in „Eigenschaften“.
 */
function FrameBrowser() {
  const order = useFrame((u) => u.browserOrder);
  const trade = useStack((s) => s.activeTrade);
  const projectSelected = useSelection()?.kind === 'project';
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const add = () => {
    const n = name.trim();
    if (!n) return;
    const reason = createTrade(n);
    if (reason) {
      warn(reason);
      return;
    }
    setAdding(false);
    setName('');
    say(T.browser.created(n));
  };
  return (
    <>
      <ProjectBrowser
        words={BROWSER_WORDS}
        order={order}
        onOrder={setBrowserOrder}
        onWorkflow={openTrack}
        onVe={chooseVe}
        onAddVe={() => setAdding(true)}
        openVe={trade}
        onProject={chooseProject}
        projectSelected={projectSelected}
      />
      {adding ? (
        <Bar data={{ 'data-frame-new-ve': '' }}>
          <input
            aria-label={T.browser.newName}
            placeholder={T.browser.newName}
            // biome-ignore lint/a11y/noAutofocus: the line opens on the planner's press to take the name
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add();
              if (e.key === 'Escape') setAdding(false);
            }}
          />
          <Button small disabled={!name.trim()} onClick={add}>
            {T.browser.create}
          </Button>
        </Bar>
      ) : null}
    </>
  );
}

/**
 * The window „Dateien“: the Ablage (KA3), one list of all files of the project — what was loaded
 * at IN, per LV (the shared `LoadedStands`) — and the linked project folder they are filed into, its
 * backups (the shared page „Ablage“): the same as the page „Dateien“, in a narrow window. The
 * second list „Im Projekt“ went (june, 08.12.2026).
 */
function FilesWindow() {
  return (
    <div data-frame-files="">
      <LoadedStands words={LOADED_STANDS_WORDS} />
      <SharedPage id="ablage" title={T.documents.filing} table={frameGrid.table} toLv={backToTable} onClose={() => dockNow?.toggle(FILES_WINDOW_ID)} />
    </div>
  );
}

/** The head of the Projekt-Browser: the LV list with its search (once in ☰), a lens. */
function LvSearchButton() {
  return (
    <button type="button" data-frame-lv-search-open="" aria-label={T.menu.lvSearch} title={T.menu.lvSearch} onClick={() => useLvList.setState({ open: true })}>
      <SearchSign />
    </button>
  );
}

/** Show the whole table in „Eigenschaften“ (Gliederung, Spalten): the one place for the table's structure. */
function showTableProperties(): void {
  select({ kind: 'table' });
  dockNow?.show(PROPERTIES_WINDOW_ID);
}

/** In the head of „Gliederung“ (and in the Workflow's „Eigenschaften“): to the table's Gliederung in „Eigenschaften“. */
function TableLink() {
  return (
    <button type="button" data-frame-table-link="" title={T.properties.tableOutline} onClick={showTableProperties}>
      {T.properties.tableOutline}
    </button>
  );
}

/** One line of Einstellungen: the name right, the value left (the kit's field). */
function SettingRow({ name, set = false, children }: { name: string; set?: boolean; children: ReactNode }) {
  return (
    <Field name={name} set={set} data={{ 'data-settings-value': '' }}>
      {children}
    </Field>
  );
}

/**
 * Two or more choices as the kit's segmented switch (the pressed one by weight and ground): two fill the
 * value's column, more keep their words whole and wrap.
 */
function Choice<T extends string>({ name, value, options, onChoose }: { name: string; value: T; options: readonly (readonly [T, string])[]; onChoose: (v: T) => void }) {
  return <Segments label={name} value={value} options={options} onChoose={onChoose} wide={options.length <= 2} data={{ 'data-settings-choice': '' }} />;
}

/** „Eigenes Logo laden …“: the file dialog for a picture; `takeLogo` checks and keeps it. */
function loadLogo(): void {
  FRAME_DESIGN.services.chooseFile(LOGO_ACCEPT, (f) => void takeLogo(f));
}

/**
 * Take a file as the planner's logo: refused with the reason when it is not a PNG, JPEG, WebP or SVG
 * of at most 200 KB (`logoRefusal`); kept as a data address in this browser and drawn as an `<img>`.
 * The text beside the logo stays.
 */
export async function takeLogo(f: File): Promise<void> {
  const refusal = logoRefusal(f);
  if (refusal) {
    warn(refusal);
    return;
  }
  let src: string;
  try {
    src = await fileAsDataAddress(f);
  } catch {
    warn(T.logo.unreadable(f.name));
    return;
  }
  if (!isLogoSource(src)) {
    warn(T.logo.wrongType(f.name));
    return;
  }
  if (setLogo({ src, name: f.name, text: useFrame.getState().logo?.text ?? '' })) say(T.logo.loaded(f.name));
  else warn(T.logo.notKept);
}

/** „Standard-Logo“: the placeholder again, the own logo and its text forgotten. */
function resetLogo(): void {
  setLogo(null);
  say(T.logo.reset);
}

/**
 * The logo at the foot of the left rail: the placeholder with „learnbymaking“ beside it, or the
 * planner's own picture (always as wide as the closed rail, at its left) with her text, if any. The
 * word stands only while the rail is open (frame.css).
 */
function RailLogo() {
  const logo = useFrame((u) => u.logo);
  const word = logo ? logo.text : T.logo.word;
  return (
    <span data-frame-logo={logo ? 'eigen' : 'standard'} title={logo ? logo.text || T.logo.own : T.logo.word}>
      <span data-frame-logo-box="">{logo ? <img src={logo.src} alt={logo.text || T.logo.own} data-frame-logo-image="" /> : <LogoPlaceholder label={T.logo.placeholder} />}</span>
      {word ? (
        <span data-frame-logo-word="" aria-hidden="true">
          {word}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The window „Einstellungen“: only what holds for every project, the program's settings — Darstellung
 * (the skin, the density; row height and text size of the table are in the table's properties), Layout (the left windows beside or over the middle,
 * reset the layout), Benutzerdefiniert (an own logo for the foot of the left rail, its text), the keys. The settings of the project, a VE and a Workflow are in „Eigenschaften“
 * (select it). Only what exists; nothing pretends. Built of the kit: fields with the names right and
 * the values left, a group's heading.
 */
function Settings() {
  const S = T.settings;
  const skin = useFrame((u) => u.skin);
  const density = useFrame((u) => u.density);
  const overlay = useFrame((u) => u.leftOverlay);
  const logo = useFrame((u) => u.logo);
  const createExplanation = useFrame((u) => u.createExplanation);
  const project = useStore((st) => st.project !== null);
  return (
    <div data-frame-settings="">
      <Fields names="wide">
        <FieldGroup>{S.display}</FieldGroup>
        <FieldChoice name={S.skin} value={skin} options={FRAME_SKINS.map((s) => [s, S.skins[s]] as const)} onChoose={setSkin} data={{ 'data-settings-skin': '' }} />
        <Note>{S.skinEvening}</Note>
        <SettingRow name={S.density}>
          <Choice name={S.density} value={density} options={[['kompakt', S.densities.kompakt], ['komfort', S.densities.komfort]]} onChoose={chooseDensity} />
        </SettingRow>
        <SettingRow name={S.createExplanation}>
          <Choice name={S.createExplanation} value={createExplanation ? 'an' : 'aus'} options={[['an', S.onOff.an], ['aus', S.onOff.aus]]} onChoose={(v) => setCreateExplanation(v === 'an')} />
        </SettingRow>
        <FieldGroup>{S.layout}</FieldGroup>
        <SettingRow name={S.leftWindows}>
          <Choice name={S.leftWindows} value={overlay ? 'over' : 'beside'} options={[['beside', S.leftDocked], ['over', S.leftOverlay]]} onChoose={(v) => setLeftOverlay(v === 'over')} />
        </SettingRow>
        <SettingRow name="">
          <Button
            small
            data={{ 'data-settings-reset': '' }}
            onClick={() => {
              dockNow?.act((_a, v) => resetArrangement(FRAME_DOCK, v));
              say(S.resetDone);
            }}
          >
            {S.reset}
          </Button>
        </SettingRow>
        <FieldGroup>{S.ownSettings}</FieldGroup>
        <SettingRow name="">
          <Button small disabled={!project} data={{ 'data-settings-own': '' }} onClick={() => void navigate({ kind: 'werkzeug', id: 'eigene-einstellungen' })}>
            {S.ownSettingsOpen}
          </Button>
        </SettingRow>
        <Note>{S.ownSettingsLead}</Note>
        <FieldGroup>{S.own}</FieldGroup>
        <SettingRow name={S.logo} set>
          <span data-settings-logo-name="">{logo ? logo.name : S.logoStandard}</span>
        </SettingRow>
        <SettingRow name="">
          <Button small data={{ 'data-settings-logo-load': '' }} onClick={loadLogo}>
            {S.logoLoad}
          </Button>
          {logo ? (
            <Button small data={{ 'data-settings-logo-reset': '' }} onClick={resetLogo}>
              {S.logoReset}
            </Button>
          ) : null}
        </SettingRow>
        {logo ? (
          <FieldText
            name={S.logoText}
            value={logo.text}
            placeholder={S.logoTextHint}
            onChange={(text) => setLogo({ ...logo, text: text.slice(0, LOGO_TEXT_MAX) })}
            data={{ 'data-settings-logo-text': '' }}
          />
        ) : null}
        <Note>{S.logoLoadTip}</Note>
        <FieldGroup>{S.keys}</FieldGroup>
        {S.keyList.map(([k, what]) => (
          <SettingRow key={k} name={k} set>
            {what}
          </SettingRow>
        ))}
      </Fields>
    </div>
  );
}

/** Kompakt or Komfort: remembered, and the LV grid's rows follow (20 or 26 px; finer steps stay possible). */
function chooseDensity(d: FrameDensity): void {
  setDensity(d);
  frameGrid.setSurface({ rowHeight: DENSITY_ROW[d] });
}

function Middle() {
  const nav = useNavigation();
  const mode = useFrame((u) => u.middle);
  const page = useFrame((u) => u.page);
  const station = useFrame((u) => u.station);
  const missing = useFrame((u) => u.missing);
  const back = () => useFrame.getState().set({ page: null });
  if (mode === 'baukasten') return <KitInMiddle />;
  if (missing) return <MissingWorkflow missing={missing} />;
  if (page === 'ablage') return <Documents page />;
  if (page) return <PageInMiddle id={page} onBack={back} />;
  const active = nav?.active ?? null;
  // A Spur that is not the LV-Erstellung (Vergabe, Bau, project-wide): its page, if it has one.
  if (active && !active.node && active.phase !== 'lv-erstellung') {
    const other = pageForStation(active.phase, station);
    // Grundlagen is project-wide: what is loaded are the LVs' inputs, not its own track's
    // sources — so its room-list station, and a station without a page, show the page „Dateien“.
    if (active.phase === 'grundlagen' && (other === 'quellen' || !other)) return <Documents />;
    if (other) return <PageInMiddle id={other} onBack={back} />;
    return <p className="fr-hinweis">{T.notYet.track}</p>;
  }
  return <LvStationPage lvGrid={lvGridOf()} table={frameGrid.table} toLv={back} />;
}

/**
 * The middle without a project: the start page, or, when „Baukasten“ is pressed, the Baukasten's
 * empty state, which says that a project must be open first and leads back to the start page.
 */
function NoProjectMiddle() {
  const kit = useFrame((u) => u.middle) === 'baukasten';
  if (!kit) return <Empty />;
  return (
    <div className="fr-leer" data-frame-kit-empty="">
      <h2>{T.windows.baukasten}</h2>
      <p>{T.kit.noProject}</p>
      <div className="fr-reihe">
        <button type="button" className="fr-k" onClick={() => useFrame.getState().set({ middle: 'werk' })}>
          {T.kit.toStart}
        </button>
      </div>
    </div>
  );
}

/** Without a project: new, open, the examples. The full start page comes later. */
/**
 * The start page. No „Beispiel Lindenhof“ (`loadDemo`, a demo state without Workflows; `?demo=1`
 * stays for tests); only the examples this build bundles, in the Beta only those not marked
 * `beta: false`. „Beispiel laden“ beside „Neues Projekt“ and „Projekt öffnen …“ loads the one example
 * through `loadExampleFiles` (the path of `?beispiel=`); with several it opens their list.
 */
function Empty() {
  const examples = examplesOffered(BEISPIEL_DATEIEN, betaCutOn());
  const [listOpen, setListOpen] = useState(false);
  const only = examples.length === 1 ? examples[0] : undefined;
  const load = (id: ExampleId) => void loadExampleFiles(id, BEISPIEL_DATEIEN);
  return (
    <div className="fr-leer" data-frame-empty="">
      <h2>{T.empty.title}</h2>
      <p>{T.empty.text}</p>
      <div className="fr-reihe">
        <button type="button" className="fr-k fr-k-haupt" onClick={() => emptyProject(T.empty.newName, T.empty.newTrade)}>
          {T.empty.create}
        </button>
        <button type="button" className="fr-k" onClick={openFromDisk}>
          {T.empty.open}
        </button>
        {examples.length > 0 ? (
          <button
            type="button"
            className="fr-k"
            data-frame-example-load=""
            title={only ? T.empty.exampleTip(only.name, only.shows) : undefined}
            aria-expanded={only ? undefined : listOpen}
            onClick={() => (only ? load(only.id) : setListOpen((o) => !o))}
          >
            {T.empty.example}
          </button>
        ) : null}
      </div>
      {!only && listOpen ? (
        <ul className="fr-beispiele">
          {examples.map((b) => (
            <li key={b.id}>
              <button type="button" className="fr-k fr-k-link" onClick={() => load(b.id)}>
                {b.name}
              </button>{' '}
              <span className="fr-leise">{b.shows}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * „Beispiel-Oberfläche“ at the right end of the status line: the frame is one
 * example surface. Short („Beispiel“) when the line is narrow; the full word stays its name.
 */
function ExampleWord() {
  return (
    <span data-frame-example="">
      <span data-frame-word="lang">{T.example.long}</span>
      <span data-frame-word="kurz" aria-hidden="true">
        {T.example.short}
      </span>
    </span>
  );
}

/** Failures (`warn`) as short notes at the foot; a plain message stands in the status line instead. */
function Messages() {
  const list = useFrame((u) => u.messages);
  return (
    <div className="fr-meldungen" role="alert" aria-live="assertive" data-frame-messages="">
      {list.map((m) => (
        <div key={m.id} className="fr-nachricht">
          <span>{m.text}</span>
          <button
            type="button"
            aria-label={T.message.close}
            onClick={() => useFrame.setState((s) => ({ messages: s.messages.filter((x) => x.id !== m.id) }))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------- the start from the address ---------- */

/** `?demo=1` or `?demo=<example>`, `?beispiel=<example>` (review links, the smoke run). */
export function startOptions(search: string): { demo: boolean; example: ExampleId | null } {
  const p = new URLSearchParams(search);
  const named = (x: string | null) => (x && EXAMPLE_PROJECTS.some((b) => b.id === x) ? (x as ExampleId) : null);
  const demo = p.get('demo');
  return { demo: p.has('demo') && demo !== '0' && named(demo) === null, example: named(p.get('beispiel')) ?? named(demo) };
}

/** The words of the two rails. */
const RAIL_WORDS = {
  name: (side: 'left' | 'right') => (side === 'left' ? T.rails.left : T.rails.right),
  expand: T.rails.expand,
  collapse: T.rails.collapse,
};

/**
 * The two side rails. Left, each a window of the left side: Projekte, Projekt (the Projekt-Browser),
 * Workflow (the Workflow-Gliederung), Dateien and Offene Punkte. Right, the windows of the right
 * column: „Eigenschaften“, „Gliederung“ and „Einstellungen“ (the gear); then the search (the palette,
 * Strg+K), „Verlauf“, „Hinweise“ (its list opens beside the rail) and „Info“ (the window „Über
 * LV-Studio“); then the two tools, PDF-Werkzeug and Wandler, each opened in the middle
 * (`TOOL_PAGES`). At the foot of the left rail the logo.
 */
function useRails(): DockRails {
  const palette = useFrame((u) => u.palette);
  const about = useMenuWindows((m) => m.open.includes('ueber'));
  const page = useFrame((u) => (u.middle === 'werk' ? u.page : null));
  const tool = (id: string, label: string, icon: ReactNode, pageId: ToolPage) => ({
    id,
    label,
    icon,
    marked: page === pageId,
    section: 2,
    onPress: () => toggleTool(pageId, page === pageId),
  });
  return {
    words: RAIL_WORDS,
    foot: <RailLogo />,
    left: [{ window: PROJECTS_WINDOW_ID }, { window: BROWSER_WINDOW_ID }, { window: STATIONS_WINDOW_ID }, { window: FILES_WINDOW_ID }, { window: ITEMS_WINDOW_ID }],
    // What belongs to the project stands at the top (Eigenschaften, Gliederung, Hinweise, Verlauf), the tools after
    // a line; what belongs to the program stands at the foot: Einstellungen, then the search and the info.
    right: [
      { window: PROPERTIES_WINDOW_ID },
      { window: OUTLINE_WINDOW_ID },
      { id: 'hinweise', node: <Notices words={NOTICES_WORDS} icon={<NoticesSign />} opens="beside" /> },
      { window: HISTORY_WINDOW_ID },
      tool('pdf-werkzeug', T.rails.pdfTool, <PdfToolSign />, TOOL_PAGES.pdfTool),
      tool('wandler', T.rails.converter, <ConverterSign />, TOOL_PAGES.converter),
      { window: SETTINGS_WINDOW_ID, end: true },
      {
        id: 'suche',
        label: T.rails.search,
        icon: <SearchSign />,
        marked: palette,
        popup: 'dialog',
        keys: 'Control+K',
        end: true,
        onPress: () => useFrame.getState().set({ palette: !palette }),
      },
      {
        id: 'info',
        label: T.rails.info,
        icon: <InfoSign />,
        marked: about,
        end: true,
        onPress: () => (about ? closeMenuWindow('ueber') : openMenuWindow('ueber')),
      },
    ],
  };
}

/* ---------- what each window's head says it shows ---------- */

/** A page's own kind: the first part of its title in the catalogue („Ablage“, „Mengen und Preise“). */
function pageWord(id: string): string {
  return (PAGES.find((p) => p.id === id)?.text ?? id).split(':')[0] ?? id;
}

/**
 * What the middle shows, as a fixed word for the kind of view (`T.head`): the Baukasten, an LV
 * („LV-Ansicht“), a page by its kind, a Baustein's view, a Workflow; never the name of what is open
 * (the Projekt-Browser and the status line say which VE and Workflow that is). Follows `Middle`.
 */
function useMiddleSubject(): string | null {
  const nav = useNavigation();
  const mode = useFrame((u) => u.middle);
  const page = useFrame((u) => u.page);
  const missing = useFrame((u) => u.missing);
  const station = useFrame((u) => u.station);
  const lvView = useLvStationView();
  const project = useStore((s) => s.project !== null);
  const stack = useStack((s) => s.stack !== null);
  if (mode === 'baukasten') return T.head.kit;
  if (missing) return T.head.workflow;
  if (page === 'ablage') return T.head.files;
  if (page === TOOL_PAGES.pdfTool) return T.head.pdfTool;
  if (page === TOOL_PAGES.converter) return T.head.converter;
  // Without a project the middle is the start page (a tool of the right rail aside).
  if (!project || !stack) return T.head.start;
  if (page) return pageWord(page);
  const active = nav?.active ?? null;
  if (active && !active.node && active.phase !== 'lv-erstellung') {
    const other = pageForStation(active.phase, station);
    if (active.phase === 'grundlagen' && (other === 'quellen' || !other)) return T.head.files;
    return other ? pageWord(other) : T.head.workflow;
  }
  if (!lvView) return null;
  if (lvView.kind === 'lv') return T.head.lv;
  if (lvView.kind === 'page') return pageWord(lvView.page);
  return lvView.kind === 'station' ? T.head.block : T.head.workflow;
}

/** The middle's head, top left: what the middle shows (it has no name of its own), then the slot of the grid's head. */
function MiddleHead() {
  const subject = useMiddleSubject();
  return (
    <>
      <WindowHead {...(subject ? { subject } : {})} />
      <span data-frame-middle-slot="" ref={setMiddleHead} />
    </>
  );
}

function Frame() {
  const project = useStore((s) => s.project);
  const stack = useStack((s) => s.stack);
  const said = useFrame((u) => u.said);
  const legend = useFrame((u) => u.legend);
  const fahrplanWhole = useFrame((u) => u.fahrplanWhole);
  const stationsView = useFrame((u) => u.stationsView);
  const dock = useDock({ storageKey: DOCK_KEY, config: FRAME_DOCK, words: FRAME_DOCK_WORDS });
  const leftOverlay = useFrame((u) => u.leftOverlay);
  dockNow = dock;
  useCursorSelects(frameGrid.table);
  useFrameKeys();
  useUndoKeys();
  useSelectionFollowsWorkflow();
  const station = useFrame((u) => u.station);
  const open = project !== null && stack !== null;
  // A tool of the right rail is shown in the middle with or without a project.
  const toolShown = useFrame((u) => u.middle === 'werk' && isToolPage(u.page));
  const shownNav = useShownNavigation();
  useLastNode();
  const rails = useRails();
  const windows = [
    {
      id: STATIONS_WINDOW_ID,
      // The head says „Workflow“, the kind of view; which one is said in the Projekt-Browser and the status line.
      title: T.windows.workflow,
      switchLabel: T.rails.workflow,
      switchAt: 'rail' as const,
      icon: <WorkflowSign />,
      // The sorting under the head, then the list; without a project the list says „Kein LV geöffnet“ (TAB_WORDS.noWorkflows).
      content: (
        <>
          <StationsViewButtons />
          <TabStrip words={TAB_WORDS} narrow={dock.narrow} orientation="column" view={stationsView} currentStep={station} onWorkflow={(w) => void chooseStation(w)} />
        </>
      ),
    },
    {
      id: TRANSIT_WINDOW_ID,
      title: T.windows.fahrplan,
      icon: <TransitSign />,
      bar: (
        <>
          <LegendButton />
          <FitButton />
        </>
      ),
      // „Ebene: Projekt › VE › Workflow“ under the head: names stand in the window, never in its head.
      content: (
        <>
          <NetMapLevel />
          <NetMapView
            legend={legend}
            whole={fahrplanWhole}
            onWholeEnd={() => useFrame.getState().set({ fahrplanWhole: false })}
            onStation={(track) => void openWorkflow(track, T.occasion).then(showKit)}
          />
        </>
      ),
    },
    { id: PROJECTS_WINDOW_ID, title: T.windows.projekte, switchAt: 'rail' as const, icon: <ProjectsSign />, content: <Projects words={PROJECTS_WORDS} /> },
    {
      id: BROWSER_WINDOW_ID,
      // The head says what the window is; the project's name stands above its tree.
      title: T.windows.projektBrowser,
      switchLabel: T.rails.project,
      switchAt: 'rail' as const,
      icon: <ProjectSign />,
      bar: <LvSearchButton />,
      content: <FrameBrowser />,
    },
    { id: FILES_WINDOW_ID, title: T.windows.dateien, switchAt: 'rail' as const, icon: <FilesSign />, content: <FilesWindow /> },
    { id: ITEMS_WINDOW_ID, title: T.windows.offenePunkte, switchAt: 'rail' as const, icon: <OpenItemsSign />, content: <ItemPanel toLv={backToTable} onTable={openItemsTable} /> },
    // The head says only „Eigenschaften“; a position's kind and OZ stand in the window's first line, above its tabs.
    { id: PROPERTIES_WINDOW_ID, title: T.windows.eigenschaften, switchAt: 'rail' as const, icon: <PropertiesSign />, content: <FrameProperties /> },
    { id: OUTLINE_WINDOW_ID, title: T.windows.gliederung, switchAt: 'rail' as const, icon: <OutlineSign />, bar: <TableLink />, content: <FrameOutline /> },
    { id: SETTINGS_WINDOW_ID, title: T.settings.title, switchAt: 'rail' as const, icon: <SettingsSign />, content: <Settings /> },
    {
      id: HISTORY_WINDOW_ID,
      title: T.windows.verlauf,
      switchAt: 'rail' as const,
      icon: <HistorySign />,
      content: <SharedPage id="verlauf" title={T.windows.verlauf} table={frameGrid.table} toLv={backToTable} onClose={() => dock.toggle(HISTORY_WINDOW_ID)} />,
    },
  ];
  return (
    <>
      <DockFrame
        dock={dock}
        windows={windows}
        brand={
          <>
            <ProjectMenu />
            <span className="fr-name" data-frame-name="">
              {T.top.name}
            </span>
            {open && shownNav ? <LvSwitch nav={shownNav} /> : null}
            {open && shownNav ? <WorkflowTabsInBar nav={shownNav} onShown={() => dock.show(STATIONS_WINDOW_ID)} /> : null}
          </>
        }
        tail={
          <>
            <TopActions />
            <ThemeButton />
          </>
        }
        toggleAfter={<KitButton />}
        rails={rails}
        leftOverlay={leftOverlay}
        middleHead={<MiddleHead />}
        middle={open || toolShown ? <Middle /> : <NoProjectMiddle />}
        status={<StatusLine words={STATUS_WORDS} narrow={dock.narrow} message={said} end={<StatusEnd />} shown={open ? shownNav : null} />}
        onMessage={say}
      />
      <Messages />
      <Palette />
      <MenuWindows />
      <FilePreviewWindows />
      <PageWindows lvGrid={<LvGrid grid={frameGrid} />} table={frameGrid.table} toLv={backToTable} />
    </>
  );
}

export function FrameLayout({ search = '' }: { search?: string }) {
  useSession();
  useThemeOnRoot(search);
  useEffect(() => setNavigator(frameNavigator), []);
  // While the Baukasten fills the work area, „Oberfläche öffnen“ opens a large floating window over it.
  useEffect(() => setSurfaceInWindow(() => useFrame.getState().middle === 'baukasten' && dockNow?.full === true), []);
  const [started] = useState(() => ({ done: false }));
  useEffect(() => {
    if (started.done) return;
    started.done = true;
    const o = startOptions(search);
    if (o.example) void loadExampleFiles(o.example, BEISPIEL_DATEIEN);
    else if (o.demo) void loadDemo(T.occasion);
    else if (!useStore.getState().project) void useStore.getState().checkRecovery();
  }, [search, started]);
  return (
    <DesignFrame value={FRAME_DESIGN}>
      <div className="fr" data-layout-wurzel="frame">
        <Frame />
      </div>
    </DesignFrame>
  );
}

export const frameLayout: LayoutModule = {
  key: 'frame',
  Component: FrameLayout,
  // The host's answer (first-start question, a switch elsewhere) is the frame's choice too, remembered
  // like a press on the frame's own sign; the frame shows it the next time it is drawn.
  lightDark: (value) => setTheme(value === 'dark' ? 'dunkel' : 'hell'),
  // Full screen and light/dark are the frame's own signs in its top bar.
  ownScreenButtons: true,
  submit(): Handover {
    frameGrid.view.set({ editing: null, unlockAsk: null });
    return { lists: { ...useLists.get() } };
  },
  adopt(u) {
    useLists.replace(u.lists as Parameters<typeof useLists.replace>[0]);
    frameGrid.view.set({ editing: null, unlockAsk: null, sel: [], open: {} });
    useFrame.setState({ ...FRAME_START });
  },
};
