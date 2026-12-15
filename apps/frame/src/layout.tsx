/**
 * The layout "frame" (the new frame), hosted by `apps/studio` like the other layouts and
 * reached by `?layout=frame`; not offered in the first-start question yet.
 *
 * Thin on purpose: this file arranges shared parts. The dock and its windows (`DockFrame`, `useDock`),
 * the block in the middle (`LvStationPage`, `StationView`, `SharedPage`, the LV grid `LvGrid`), the
 * windows' contents (`TabStrip` in „Workflow“, `NetMapView`, `KitGraph`, `LvGridProperties`), the
 * status line (`StatusLine`) and the command palette (`CommandPalette`) are all in
 * `@lv-studio/gemeinsam`. What is here: which windows there are and where each may dock,
 * the top bar (☰, the menu, with the LV list until the Projekt-Browser; the program's name; the
 * Workflow tabs (the shared `TopTabs`) and the plus behind them (it also loads whole Workflows from
 * the palette or a palette file); at the right Fahrplan and Baukasten, undo, redo and save,
 * light/dark and the full-screen sign), the two side rails (the shared `Rail`: at the left Workflow,
 * Dateien and Offene Punkte; at the right Eigenschaften, then Suche, Verlauf, „Hinweise“ (the shared
 * `Notices`) and Info), „Ablauf | Art | Zustand“ in the title line of the Workflow's window, the status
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
  EXAMPLES_WITHOUT_RUN,
  type ExampleId,
  examplesOffered,
  missingWorkflowsOf,
  type NavModel,
  type NavTab,
  type NavTarget,
  type NavWorkflow,
  navigationModel,
  type PaletteResult,
  refreshAll,
  aiHuman,
  checkBackup,
  connectProjectFolder,
  demoSteps,
  download,
  folderSupported,
  projectDownloadName,
  projectUnsavedNow,
  useProjectFolder,
  useRunProgress,
  tradeSwitch,
  usePalette,
  useStack,
  useStore,
  withLiveGraph,
  workflowTabsOf,
} from '@lv-studio/app-state';
import {
  backToStart,
  createTrade,
  emptyProject,
  loadDemo,
  loadExampleFiles,
  openTarget,
  startDemoFiles,
  PAGES,
  pageForStation,
  readProjectFile,
  RecoveryOffer,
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
import { AboutLvStudio, Bar, Button, closeHint, DesignFrame, Field, FieldGroup, Fields, FieldText, FloatingHint, hintsOn, LV_STUDIO_VERSION, Note, SearchField, Segments, setHintsOn, showHint, TypeRow, useHintsOn, WindowHead } from '@lv-studio/gemeinsam/controls';
import {
  activeLvWorkflow,
  closeWindow,
  currentStation,
  demoNow,
  useDemo,
  endDemo,
  levelUp,
  navigationNow,
  shownLevelNow,
  FilePreviewWindows,
  type Dock,
  type DockConfig,
  DockFrame,
  moveWindow,
  PageWindows,
  ProjectBrowser,
  resetArrangement,
  resetBlockSteps,
  setSurfaceInWindow,
  useLvGridShown,
  KIT_WINDOW_ID,
  BlockTabs,
  ChosenBlocksProperties,
  KitGraph,
  LvStationPage,
  navigate,
  navigateDone,
  Notices,
  PROPERTIES_WINDOW_ID,
  RemoveWorkflowConfirm,
  StatusLine,
  useLvStationView,
  followSelection,
  select,
  selectionNow,
  setNavigator,
  showLvGrid,
  showWindow,
  standAt,
  TabStrip,
  toggleLarge,
  TopTabs,
  TRANSIT_WINDOW_ID,
  NetMapLevel,
  NetMapView,
  useCursorSelects,
  useDock,
  useNavigation,
  useRemoveWorkflowProblem,
  useSelection,
  WorkflowProperties,
} from '@lv-studio/gemeinsam/dock';
import {
  cursorIsText,
  cursorRow,
  deleteCursorTitle,
  insertAtCursor,
  insertTextAt,
  insertTextAtCursor,
  insertTextBesideCursorTitle,
  LV_KEYS,
  LvGrid,
  LvGridProperties,
  LvOutline,
  lvGrid,
  markCurrentCell,
  openCursorText,
  openTextDocument,
  renameCursorTitle,
  showCursorInWindow,
  showTitleRow,
} from '@lv-studio/gemeinsam/lv';
import { CommandPalette, type PaletteCommand, ConverterStudioProperties, IfcElementProperties, ItemPanel, LoadedStands, PlanStudioLayers, PlanStudioProperties, studioPlanDesk, studioProgramName, useConverterShown, usePlanShown } from '@lv-studio/gemeinsam/pages';
import type { DockRails } from '@lv-studio/gemeinsam/dock';
import { fileDialog } from '@lv-studio/gemeinsam/design-plain';
import { betaCutOn, offeredDefaultWorkflows, phaseOffered } from '@lv-studio/workflow';
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { Handover, LayoutModule } from '../../studio/src/choice.js';
import { DENSITY_ROW, FRAME_DESIGN, FRAME_START, type FrameDensity, type FrameUi, say, setBrowserOrder, setDensity, setLegend, setStationsView, setTheme, useFrame, useInitials, warn } from './design.js';
import { Choice, DisplaySettings, FRAME_DOCK_WORDS, FrameMenu, InitialsSetting, loadLogo, LogoSetting, MenuWindowShell, Messages, RAIL_WORDS, RailLogo, resetLogo, SettingRow, ThemeButton, useThemeOnRoot } from './frame-core.js';
import {
  CloseSign,
  ConverterSign,
  FilesSign,
  HistorySign,
  InfoSign,
  KitSign,
  LockSign,
  NoticesSign,
  OpenItemsSign,
  OutlineSign,
  PdfToolSign,
  ProjectsSign,
  PropertiesSign,
  SettingsSign,
  RedoSign,
  SaveSign,
  SearchSign,
  TransitSign,
  UndoSign,
  WorkflowSign,
} from './icons.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { type CommandState, commandName, type FrameActions, type FrameWindow, orderedCommands } from './commands.js';
import { FRAME_KEYS, keyLabel } from './keys.js';
import { useShortTitle } from './middle-title.js';
import { DEMO_WINDOW_ID, DemoMark, demoDockWindow, demoWindow, useDemoFollows } from './demo-window.js';
import { BLOCK_TABS_WORDS, BROWSER_WORDS, COMMAND_WORDS, HINT_WORDS, LOADED_STANDS_WORDS, OUTLINE_WORDS, NOTICES_WORDS, STATUS_WORDS, T, TAB_WORDS, TOP_TABS_WORDS, WORKFLOW_PROPERTIES_WORDS } from './strings.js';

/* ---------- the windows ---------- */

/** Where the arrangement is remembered in this browser. */
export const DOCK_KEY = 'lvs.dock.frame';

/** The window „Workflow“: the Bausteine of the open Workflow (the id stays `stationen`). */
export const STATIONS_WINDOW_ID = 'stationen';

/** The window „Verlauf“: the LV's undo steps (the shared page `verlauf`), opened from the right rail. */
export const HISTORY_WINDOW_ID = 'verlauf';

/** The window „Gliederung“: the structure of what the middle shows (an LV: its titles and positions). */
export const OUTLINE_WINDOW_ID = 'gliederung';

/**
 * The windows of the left rail besides the Workflow: the Projekt-Browser, Dateien, Offene Punkte. The window „Projekte“
 * (`projekte`) went on 14 Dec 2026 (the maintainer): the list of projects is „Zuletzt geöffnet“ in ☰, the project's
 * facts stand in „Eigenschaften“ of the project; a stored arrangement that still has it reads without a word (`retired`).
 */
export const BROWSER_WINDOW_ID = 'projekt';
export const FILES_WINDOW_ID = 'dateien';
export const ITEMS_WINDOW_ID = 'offene-punkte';

/** The window „Einstellungen“: the gear in the top row of the right rail, and „Einstellungen“ in ☰. */
export const SETTINGS_WINDOW_ID = 'einstellungen';

/** A window of the left rail: left or floating; closed until the rail opens it. */
const leftWindow = (id: string) => ({ id, start: 'closed' as const, back: 'left' as const, places: ['left', 'float'] as const });

/**
 * The windows and the sides each may dock at, as the design's table of windows says: the windows of
 * the left rail (the window „Workflow“) left or floating — it stays a narrow column at half
 * width; „Eigenschaften“, „Gliederung“ and „Verlauf“ right, bottom or floating; the Fahrplan and the
 * Baukasten top, bottom or floating, and each may fill the middle (Vollbild). Opening a window from a rail or the top
 * bar never replaces another (14 Dec 2026): it stacks below the open windows of its side, and what she no longer
 * wants she closes; there is no lock. „Gliederung“ starts open, under „Eigenschaften“ (the maintainer's decision of
 * 7 Dec 2026); an arrangement remembered under `DOCK_KEY` keeps
 * its own, and „Layout zurücksetzen“ brings this start back.
 *
 * The Baukasten is a window again (NF2, 13 Dec 2026): its sign in the top bar opens it filling the middle, as
 * it stood there before, and it can dock at the top or the bottom or float like the Fahrplan; closed large it opens
 * large again (`startLarge`, `backLarge`). Fahrplan and Baukasten carry the signs of the other windows again (14 Dec
 * 2026): unten, oben, schwebend, Vollbild and ✕, but no ⧉ (`noPopOut`). Their switch closes them too, their head
 * carries them to an edge or into the middle, a double-click on the head or Escape changes Vollbild, and the commands
 * „Fahrplan: …“ and „Baukasten: …“ place them. The top zone starts high enough for a graph. A place a window may no
 * longer have is repaired to its start and said.
 */
export const FRAME_DOCK: DockConfig = {
  sizes: { top: 320 },
  retired: ['projekte'],
  windows: [
    leftWindow(BROWSER_WINDOW_ID),
    { id: STATIONS_WINDOW_ID, start: 'left', places: ['left', 'float'], narrowColumn: true },
    leftWindow(FILES_WINDOW_ID),
    leftWindow(ITEMS_WINDOW_ID),
    { id: TRANSIT_WINDOW_ID, start: 'bottom', canBeLarge: true, noPopOut: true, places: ['top', 'bottom', 'float'] },
    { id: KIT_WINDOW_ID, start: 'closed', back: 'top', canBeLarge: true, startLarge: true, noPopOut: true, places: ['top', 'bottom', 'float'] },
    { id: PROPERTIES_WINDOW_ID, start: 'right', places: ['right', 'bottom', 'float'], stacksWith: [OUTLINE_WINDOW_ID] },
    { id: OUTLINE_WINDOW_ID, start: 'right', places: ['right', 'bottom', 'float'], stacksWith: [PROPERTIES_WINDOW_ID] },
    { id: HISTORY_WINDOW_ID, start: 'closed', back: 'right', places: ['right', 'bottom', 'float'] },
    { id: SETTINGS_WINDOW_ID, start: 'closed', back: 'right', places: ['right', 'float'] },
    // NE5.4, NF4: the guided demo, floating, never among the windows of the right side.
    demoDockWindow(),
  ],
};

export { FRAME_DOCK_WORDS };

/**
 * A click on a Workflow's name in the window „Workflow“: the Workflow, chosen as such, is what
 * „Eigenschaften“ shows (NE1.3), and that window opens. It is not opened: Workflows are switched by the
 * tabs alone (NF1).
 */
function chooseStation(w: NavWorkflow): void {
  if (!w.track) return;
  select({ kind: 'workflow', track: w.track, node: w.node });
  dockNow?.show(PROPERTIES_WINDOW_ID);
}

/* ---------- „Eigenschaften“ follows the Workflow ---------- */

/**
 * Whether a selection belongs to the Workflow (track) now open: a Baustein of that track, or a
 * position of the LV the engine holds now. Anything else was left over from another Workflow.
 */
function selectionBelongs(track: string): boolean {
  const sel = selectionNow();
  if (!sel) return true;
  if (sel.kind === 'block' || sel.kind === 'blocks' || sel.kind === 'workflow' || sel.kind === 'ifc-element') return sel.track === track;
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
    // An element chosen in the IFC-Ansicht's drawing is shown in „Eigenschaften“, which opens.
    const offElement = followSelection(() => {
      if (selectionNow()?.kind === 'ifc-element') dockNow?.show(PROPERTIES_WINDOW_ID);
    });
    return () => {
      offTrack();
      offMissing();
      offElement();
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

/**
 * „Eigenschaften“ of the project: its name, its short facts (its VEs, its linked folder), then its phases (the shared
 * page, where Workflows are put into a phase). The one place of the project's facts (14 Dec 2026: the window „Projekte“
 * that showed them went): the name stands in the type row, the phases on their page, nothing is repeated beside them.
 */
function ProjectProperties() {
  const name = useStack((s) => s.stack?.name ?? null);
  const ves = useStack((s) => s.stack?.trades.map((g) => g.name).join(', ') ?? '');
  const folder = useProjectFolder((f) => (f.status === 'verbunden' ? f.name : null));
  if (name === null) return <Note>{T.properties.noProject}</Note>;
  return (
    <div data-properties="" data-properties-kind="project">
      <TypeRow kind={T.properties.project} name={<span data-properties-name="">{name}</span>} data={{ 'data-properties-head': '' }} />
      <Fields names="narrow" label={T.properties.facts} data={{ 'data-project-facts': '' }}>
        <Field name={T.properties.ves} set data={{ 'data-project-fact': 'ves' }}>
          {ves}
        </Field>
        <Field name={T.properties.folder} set data={{ 'data-project-fact': 'folder' }}>
          {folder ?? T.properties.noFolder}
        </Field>
      </Fields>
      <div data-properties-page="">
        <SharedPage id="phasen" title={T.properties.phases} table={frameGrid.table} toLv={backToTable} onClose={() => select(null)} />
      </div>
    </div>
  );
}

/**
 * „Eigenschaften“ of a VE: its name to edit (NF6: taken on Enter or leaving the field through the stack's
 * `tradeRename`; a refusal stands beside the field in the engine's words and the name typed stays), its
 * Kostengruppe set (nothing else of a VE can be set yet).
 */
function VeProperties({ trade }: { trade: string }) {
  const ve = useStack((s) => s.stack?.trades.find((g) => g.id === trade) ?? null);
  const [draft, setDraft] = useState<{ name: string; refusal: string | null } | null>(null);
  if (!ve) return <Note>{T.properties.veGone}</Note>;
  const take = () => {
    if (draft === null) return;
    const refusal = useStack.getState().tradeRename(trade, draft.name);
    setDraft(refusal ? { ...draft, refusal } : null);
  };
  return (
    <div data-properties="" data-properties-kind="ve">
      <TypeRow kind={T.properties.ve} name={<span data-properties-name="">{ve.name}</span>} data={{ 'data-properties-head': '' }} />
      <Fields>
        <FieldText
          name={T.properties.veName}
          value={draft?.name ?? ve.name}
          onChange={(name) => setDraft({ name, refusal: null })}
          onDone={take}
          after={
            draft?.refusal ? (
              <span role="alert" data-properties-ve-refusal="">
                {draft.refusal}
              </span>
            ) : null
          }
          data={{ 'data-properties-ve': 'name' }}
        />
        <Field name={T.properties.veCostGroup} set data={{ 'data-properties-ve': 'cost-group' }}>
          {ve.costGroup ?? '–'}
        </Field>
      </Fields>
    </div>
  );
}

/**
 * The window „Eigenschaften“: what is selected — the project or a VE (their lines in the
 * Projekt-Browser), a position, the table or a Baustein (the shared `LvGridProperties`); with nothing
 * selected the open Workflow itself (in the LV-Erstellung its open tab), with the way to the table's Gliederung; with an LV chosen that
 * lacks the open Workflow, that.
 */
function FrameProperties() {
  const plan = usePlanShown();
  const converter = useConverterShown();
  const sel = useSelection();
  const missing = useFrame((u) => u.missing);
  const station = useFrame((u) => u.station);
  const name = useStack((s) => (missing ? (s.stack?.trades.find((g) => g.id === missing.trade)?.name ?? missing.trade) : null));
  // While the PDF-Werkzeug is shown, „Eigenschaften“ shows its marking (or its document).
  if (plan) return <PlanStudioProperties />;
  // While the Wandler is shown, „Eigenschaften“ shows its conversion.
  if (converter) return <ConverterStudioProperties />;
  if (sel?.kind === 'project') return <ProjectProperties />;
  if (sel?.kind === 've') return <VeProperties key={sel.trade} trade={sel.trade} />;
  // An element chosen in the IFC-Ansicht's drawing: what the model says of it.
  if (sel?.kind === 'ifc-element') return <IfcElementProperties key={`${sel.block}|${sel.key}`} sel={sel} />;
  if (missing) return <p data-properties="" data-properties-kind="missing">{T.missing.line(missing.label, name ?? missing.trade)}</p>;
  if (!sel || sel.kind === 'workflow') {
    const outline = (
      <Field name={T.properties.tableOutline}>
        <Button kind="link" data={{ 'data-settings-table-link': '' }} onClick={showTableProperties}>
          {T.properties.tableOutlineLink}
        </Button>
      </Field>
    );
    // Nothing chosen: the open Workflow (in the LV-Erstellung its open tab); a Workflow chosen as such (its tab, its row,
    // its name in the Fahrplan; the LV-Erstellung itself from its line in the Projekt-Browser): that one.
    const of = sel?.kind === 'workflow' ? { track: sel.track, node: sel.node } : undefined;
    return <WorkflowProperties words={WORKFLOW_PROPERTIES_WORDS} station={station} lockSign={<LockSign />} more={outline} {...(of ? { of } : {})} />;
  }
  // A Baustein in tabs (Baustein · Zustand · Eingänge · Ausgang); a block with a table leads to its Gliederung.
  if (sel.kind === 'block') return <BlockTabs key={`${sel.track}|${sel.reportId}`} sel={sel} words={BLOCK_TABS_WORDS} onOutline={showTableProperties} />;
  // Two and more Bausteine chosen in the Baukasten (Umschalt-Klick): how many, „Zu einem Workflow zusammenfassen …“, „Löschen“.
  if (sel.kind === 'blocks') return <ChosenBlocksProperties key={`${sel.track}|${sel.ids.join(' ')}`} sel={sel} />;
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
  // A jump shows the middle: the Baukasten filling it closes (it opens large again, NF2), as the middle showed the
  // work again before; any other window made large gives the middle back. A page reached from the Baukasten that
  // filled the middle offers the way back to it in the middle's head (D5); any other jump forgets it.
  const toKit = target.kind === 'workflow' && target.kit === true;
  const fromKit = !toKit && dockNow?.arrangement.large === KIT_WINDOW_ID;
  dockNow?.act((a) => (a.large === KIT_WINDOW_ID ? (toKit ? a : closeWindow(a, KIT_WINDOW_ID, FRAME_DOCK)) : a.large ? { ...a, large: null } : a));
  if (useFrame.getState().kitBack !== fromKit) useFrame.getState().set({ kitBack: fromKit });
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
    // A page opened on „Eigene Einstellungen“ goes back there, not to the work.
    const from = useFrame.getState().page;
    useFrame.getState().set({ page: target.id, pageFrom: from === OWN_SETTINGS_PAGE && target.id !== from ? from : null });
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
  // A jump to the page already in the middle changes nothing to see — say so and flash it; not when the Baukasten
  // covered it: then the page comes into sight.
  const after = lvShownNow();
  if (target.kind === 'workflow' && !target.kit && !fromKit && before && after && before.key === after.key) shownAlready(after.name);
}

/**
 * Show the Baukasten (a jump to it, a Fahrplan stop, „zurück zum Baukasten“): its window opens where it was closed,
 * filling the middle when it was closed so; an open one stays where it is.
 */
export function showKit(): void {
  useFrame.getState().set({ kitBack: false });
  dockNow?.show(KIT_WINDOW_ID);
}

/** Place Fahrplan or Baukasten by a command (NF2; their heads carry the same signs since 14 Dec 2026): at the top, the bottom, floating, or filling the middle. */
function placeWindow(id: string, to: 'top' | 'bottom' | 'float' | 'large'): void {
  if (!dockNow) return;
  dockNow.setFull(false);
  if (to === 'large') {
    dockNow.show(id);
    dockNow.act((a) => (a.large === id ? a : toggleLarge(a, id, FRAME_DOCK)));
    return;
  }
  dockNow.act((a, v) => moveWindow(a.large === id ? { ...a, large: null } : a, id, to, v, undefined, FRAME_DOCK));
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

/** The page „Eigene Einstellungen“: a page opened from it (Preisdatenbank …) has its way back to it. */
const OWN_SETTINGS_PAGE = 'eigene-einstellungen';

/** The pages the top bar and the menu open; their way back is to the table, not to a Baustein. */
export const TOP_PAGES = ['ablage', 'oz-gliederung'] as const;

/** Open the page „Ablage“ or „Gliederung und Nummerierung“ in the middle, through the one navigation. */
export function openPageFromTop(id: (typeof TOP_PAGES)[number]): void {
  void navigate({ kind: 'werkzeug', id });
}

/**
 * The two tools of the right rail, each a shared page shown in the middle: the PDF-Werkzeug (the shared
 * plan viewer, `pdf-plan`) and the Wandler (the shared converter parts, `wandler`),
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

/**
 * „Zuletzt geöffnet“ in ☰: the list of projects (14 Dec 2026: the one, since the window „Projekte“ and its rail entry
 * went) — every project this browser knows (the storage's recent list, as the window showed it), set in under the word,
 * each opening on a click; the open one marked by ✓ and `aria-current` (a click on it only closes the menu: it is open,
 * and opening its stored copy again would drop unsaved work); when each was last edited is its tooltip. With none the
 * word alone stands greyed.
 */
function RecentInMenu({ run }: { run: (what: () => void) => () => void }) {
  const recent = useStore((s) => s.recent);
  const openName = useStack((s) => s.stack?.name ?? null);
  useEffect(() => {
    void useStore.getState().refreshRecent();
  }, []);
  return (
    <div role="group" aria-label={T.menu.recent} data-frame-menu-recent="" data-empty={recent.length === 0 ? '' : undefined}>
      <span className="fr-menu-kopf" aria-disabled={recent.length === 0 ? true : undefined}>
        {T.menu.recent}
      </span>
      {recent.map((r) => {
        const open = r.name === openName;
        return (
          <button
            key={r.id}
            type="button"
            role="menuitem"
            data-frame-menu-item="zuletzt"
            aria-current={open ? 'true' : undefined}
            title={open ? T.menu.recentOpen : T.menu.recentEdited(r.edited.slice(0, 10))}
            onClick={run(open ? () => undefined : () => void useStore.getState().openRecentProject(r.id))}
          >
            <span data-frame-menu-check="" aria-hidden="true">
              {open ? '✓' : ''}
            </span>
            {r.name}
          </button>
        );
      })}
    </div>
  );
}

/** „Neues Projekt“: an empty project with one VE (the menu ☰ and the command). */
function newProject(): void {
  emptyProject(T.empty.newName, T.empty.newTrade);
  say(T.message.created);
}

/** Open a project file from the disk (the one open path of the session). */
function openFromDisk(): void {
  fileDialog('.lvstudio,.lvprojekt,.gbn,.json', (f) =>
    void readProjectFile(f).then((r) => (r.ok ? say(T.message.opened(f.name)) : warn(T.message.notOpened(f.name, r.reason)))),
  );
}

/**
 * „Zur Startseite“ (14 Dec 2026): the name „LV-Studio“ in the top bar and the entry in ☰ lead home, as a website's
 * name does. With a project open it closes (`backToStart`); with unsaved work (`projectUnsavedNow`, the flag the
 * browser's question before a reload reads) the question „Speichern · Nicht speichern · Abbrechen“ stands first,
 * under the name (`LeaveSheet`). Without a project the start page is the middle already: a page or tool shown
 * there gives way to it. An open cell edit is taken first, so it counts as unsaved work.
 */
export async function goToStart(): Promise<void> {
  if (!useStore.getState().project || !useStack.getState().stack) {
    showStartPage();
    return;
  }
  if (!(await frameGrid.table.commitEdit())) return;
  if (projectUnsavedNow()) {
    useLeave.setState({ asking: true });
    return;
  }
  await leaveProject(false);
}

/** Whether the question before the project closes stands under the name. */
export const useLeave = create<{ asking: boolean }>(() => ({ asking: false }));

/** Close the project and show the start page; `discard`: its unsaved work was given up („Nicht speichern“). */
async function leaveProject(discard: boolean): Promise<void> {
  useLeave.setState({ asking: false });
  const name = useStack.getState().stack?.name ?? '';
  await backToStart({ discard });
  showStartPage();
  if (name) say(T.leave.closed(name));
}

/** The middle shows the start page: what stood in it (a page, a tool, the Baukasten filling it, an LV list) goes. */
function showStartPage(): void {
  useFrame.getState().set({ page: null, pageFrom: null, station: null, missing: null, kitBack: false, fahrplanWhole: false, palette: false });
  frameGrid.view.set({ editing: null, unlockAsk: null, sel: [], open: {} });
  useLvList.setState({ open: false });
  if (dockNow?.arrangement.large === KIT_WINDOW_ID) dockNow.toggle(KIT_WINDOW_ID);
}

/**
 * The question before a project with unsaved work closes: a small sheet under the name, as the one under a
 * Workflow's tab. „Speichern“ saves (the one save, `saveProject`) and closes only when it was saved; „Nicht
 * speichern“ closes and forgets the work's backup; „Abbrechen“, Escape or a press outside keep the project open.
 */
function LeaveSheet() {
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);
  back.current ??= document.querySelector<HTMLElement>('[data-frame-home]');
  const name = useStack((s) => s.stack?.name ?? '');
  const close = useCallback(() => {
    useLeave.setState({ asking: false });
    back.current?.focus();
  }, []);
  useAway(true, root, back, close);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('button')?.focus();
  }, []);
  const save = async () => {
    const r = await saveProject();
    if (!r || r.where === 'fehler') {
      if (r) warn(saveSentence(r, TEXTS.filing.save));
      close();
      return;
    }
    say(saveSentence(r, TEXTS.filing.save));
    await leaveProject(false);
  };
  return (
    <div ref={root} data-frame-leave="" role="alertdialog" aria-label={T.kit.toStart}>
      <p>{T.leave.ask(name)}</p>
      <div className="fr-reihe">
        <button type="button" className="fr-k fr-k-haupt" data-frame-leave-save="" onClick={() => void save()}>
          {T.leave.save}
        </button>
        <button type="button" className="fr-k" data-frame-leave-discard="" onClick={() => void leaveProject(true)}>
          {T.leave.discard}
        </button>
        <button type="button" className="fr-k fr-k-link" data-frame-leave-cancel="" onClick={close}>
          {T.leave.cancel}
        </button>
      </div>
    </div>
  );
}

/**
 * The name „LV-Studio“ beside ☰ („LV-Studio mit Texterkennung“ in that file, `studioProgramName()`): a button that leads
 * to the start page, drawn as the name it was.
 */
function HomeName() {
  const asking = useLeave((l) => l.asking);
  return (
    <>
      <button type="button" className="fr-name" data-frame-name="" data-frame-home="" title={T.kit.toStart} onClick={() => void goToStart()}>
        {studioProgramName()}
      </button>
      {asking ? <LeaveSheet /> : null}
    </>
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
      if (e.defaultPrevented) return;
      // The chords of `FRAME_KEYS`: the commands „LV: rückgängig machen“ and „LV: wiederholen“ show the same.
      const back = FRAME_KEYS.undo.matches(e);
      if (!back && !FRAME_KEYS.redo.matches(e)) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable || cellEditing()) return;
      if (useFrame.getState().palette) return;
      e.preventDefault();
      undoFromMenu(back ? 'zurueck' : 'vor');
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

/**
 * „Über LV-Studio“, the menu's entry and its window's title; in `lv-studio-texterkennung.html` „Über LV-Studio mit
 * Texterkennung“ (`studioProgramName()`), as the PDF tool's second file names its „Über“.
 */
function aboutTitle(): string {
  const name = studioProgramName();
  return name === T.top.name ? T.menu.about : T.tool.about(name);
}

/** One window of the menu („Über LV-Studio“): the shared shell, the fixed wording of the notice inside. */
function MenuWindowFrame({ which }: { which: MenuWindow }) {
  const close = () => closeMenuWindow(which);
  return (
    <MenuWindowShell which={which} id={MENU_WINDOW_IDS[which]} title={aboutTitle()} onClose={close}>
      {/* The fixed wording of the notice (AGPL § 7): not through the frame's words, not shortened. */}
      <AboutLvStudio name={studioProgramName()} />
    </MenuWindowShell>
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
export const useLvList = create<{ open: boolean; naming?: boolean }>(() => ({ open: false }));

/**
 * (14 Dec 2026: after „Zuletzt geöffnet“ a group of its own, „Zur Startseite“, greyed without a project.)
 * Left in the top bar: ☰, the menu: Neues Projekt · Projekt öffnen … | LV wechseln … |
 * Projektordner … · Gliederung und Nummerierung … | Über LV-Studio. No examples. Lines between the
 * groups, no headings. „LV wechseln …“ opens the LV list (until the Projekt-Browser); the two in the
 * third group open a page in the middle (`ablage`, `oz-gliederung`), the same the rail's „Dateien“ and
 * the table's „Gliederung“ open. Undo, redo and save are buttons of the top bar.
 * The arrows move between the entries, Escape closes and gives the focus back to the button.
 */
function ProjectMenu() {
  const hasProject = useStore((s) => s.project !== null);
  const folderName = useProjectFolder((f) => (f.status === 'verbunden' ? f.name : null));
  const hints = useHintsOn();
  return (
    <FrameMenu label={T.menu.name}>
      {(run) => (
        <>
          <button type="button" role="menuitem" data-frame-menu-item="neu" onClick={run(newProject)}>
            {T.menu.newProject}
          </button>
          <button type="button" role="menuitem" data-frame-menu-item="oeffnen" onClick={run(openFromDisk)}>
            {T.menu.open}
          </button>
          <RecentInMenu run={run} />
          <hr className="fr-menu-linie" />
          {/* „Zur Startseite“ (14 Dec 2026): the project closes, asking first with unsaved work; as a click on the name. */}
          <button
            type="button"
            role="menuitem"
            data-frame-menu-item="startseite"
            disabled={!hasProject}
            title={hasProject ? undefined : T.menu.noProject}
            onClick={run(() => void goToStart())}
          >
            {T.kit.toStart}
          </button>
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
              disabled={!hasProject}
              onClick={run(linkFolder)}
            >
              {T.menu.link}
            </button>
          )}
          <hr className="fr-menu-linie" />
          <button type="button" role="menuitem" data-frame-menu-item="einstellungen" onClick={run(() => dockNow?.show(SETTINGS_WINDOW_ID))}>
            {T.menu.settings}
          </button>
          {/* The switch „Hinweise“ (NF8a): the check mark says it is on. */}
          <button type="button" role="menuitemcheckbox" aria-checked={hints} data-frame-menu-item="hinweise" onClick={run(() => setHintsOn(!hints))}>
            <span data-frame-menu-check="" aria-hidden="true">
              {hints ? '✓' : ''}
            </span>
            {T.menu.hints}
          </button>
          <hr className="fr-menu-linie" />
          <button type="button" role="menuitem" data-frame-menu-item="ueber" onClick={run(() => openMenuWindow('ueber'))}>
            {aboutTitle()}
          </button>
        </>
      )}
    </FrameMenu>
  );
}

/**
 * „Ablage verknüpfen …“: the browser's folder dialog. A browser without one says so in a hint at ☰ when the entry
 * is chosen (NF8a), never before: the menu looks the same in every browser.
 */
function linkFolder(): void {
  if (folderSupported()) {
    void connectProjectFolder();
    return;
  }
  showHint('ablage.ordner-browser', document.querySelector('[data-frame-menu] > button'), T.menu.noFolder);
}

/* ---------- the LV and its Workflows ---------- */

/** The stack with the open track's live graph: what the navigation model reads too. */
function liveStack() {
  const sp = useStack.getState();
  return sp.stack ? withLiveGraph(sp.stack, sp.activeTrack, useStore.getState().workflow) : null;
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

/**
 * A Workflow tab (one per Workflow, NF1: the only way between Workflows): through the one navigation to its
 * Workflow node or track. Then the Workflow itself, chosen as such, is what „Eigenschaften“ shows (NE1.3),
 * wherever the planner is; `onShown` shows that window. The open tab again: the Baukasten and the Fahrplan
 * come back to its level from the one above, nothing else moves — the window „Workflow“ is not opened (NF1).
 */
function chooseTab(t: NavTab, onShown: () => void): void {
  leaveOuterSelection();
  if (t.active && !useFrame.getState().missing) {
    if (t.node && useStore.getState().kitPath[0] !== t.node) useStore.getState().kitJump([t.node]);
    select({ kind: 'workflow', track: t.track, node: t.node });
    onShown();
    return;
  }
  void navigateDone(t.target).then(() => {
    if (useStack.getState().activeTrack === t.track) select({ kind: 'workflow', track: t.track, node: t.node });
  });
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
    useLvList.setState({ open: false, naming: false });
    setNaming(null);
  }, []);
  useAway(open, root, button, close);
  // Each opening starts at the open LV, with an empty search.
  useEffect(() => {
    if (!open) return;
    // The focus goes back to the lens in the Projekt-Browser that opened it (else ☰).
    button.current = document.querySelector<HTMLElement>('[data-frame-lv-search-open]') ?? document.querySelector<HTMLElement>('[data-frame-menu] > button');
    setQuery('');
    // Opened by the command „Vergabeeinheit: neu anlegen …“: the name of the new VE is asked at once.
    setNaming(useLvList.getState().naming ? '' : null);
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
 * A Workflow into the LV-Erstellung of the LV the bar shows (NE6): its Spur opened first when another is
 * open, then `add` (a fertiger Workflow, an empty one) through the stack; the new Workflow opens. The
 * refusal is said in the status line.
 */
function addIntoLv(nav: NavModel, add: () => { ok: true; id: string } | { ok: false; reason: string }, said: (name: string) => string): void {
  const track = nav.workflows.find((w) => w.node !== null)?.track ?? null;
  if (!track) return;
  if (useStack.getState().activeTrack !== track) useStack.getState().openTrack(track);
  const r = add();
  if (!r.ok) {
    warn(r.reason);
    return;
  }
  const t = useStack.getState().stack?.tracks.find((x) => x.id === track);
  if (!t) return;
  const name = useStore.getState().workflow.blocks.find((b) => b.id === r.id)?.label ?? '';
  say(said(name));
  navigate({ kind: 'workflow', phase: t.phase, track: t.id, trade: t.trade ?? null, station: null, node: r.id });
}

/**
 * The plus behind the tabs. At any time, also in the Beta (NE6): the fertigen Workflows
 * (`offeredDefaultWorkflows`) and „Leerer Workflow …“ (a name, then `workflowAddEmpty`) go into the
 * LV-Erstellung of the LV the bar shows. Below a line: the Workflows this LV (and the project) does not
 * have yet, by their names; a choice opens it through the navigation with `track: null`, which creates it
 * (`openTarget`). Below a line: „Aus der Palette“, the palette's entries that hold whole
 * Workflows (kind `phase`; a Station, kind `workflow`, belongs in the Baukasten), and „Aus Datei laden …“.
 * Both go into the LV the bar shows.
 */
function AddWorkflow({ nav }: { nav: NavModel }) {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setNaming(null);
  }, []);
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
  // Into the LV-Erstellung of the LV shown: only when it has one.
  const lvThere = nav.workflows.some((w) => w.node !== null);
  const defaults = lvThere ? offeredDefaultWorkflows() : [];
  const nameEmpty = () => {
    if (naming === null) return;
    close();
    addIntoLv(nav, () => useStack.getState().workflowAddEmpty(naming), T.add.added);
  };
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
          {defaults.length > 0 ? (
            <div role="group" aria-label={T.add.defaults} className="fr-plus-gruppe" data-frame-add-workflow-default-group="">
              <div className="fr-plus-gruppe-wort" aria-hidden="true">
                {T.add.defaults}
              </div>
              {defaults.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  role="menuitem"
                  title={d.purpose}
                  data-frame-add-workflow-default={d.id}
                  onClick={() => {
                    close();
                    addIntoLv(nav, () => useStack.getState().workflowAddDefault(d.id), T.add.added);
                  }}
                >
                  {d.label}
                </button>
              ))}
            </div>
          ) : null}
          {lvThere && naming === null ? (
            <button type="button" role="menuitem" data-frame-add-workflow-empty="" title={T.add.emptyTip} onClick={() => setNaming('')}>
              {T.add.empty}
            </button>
          ) : null}
          {lvThere && naming !== null ? (
            <form
              className="fr-plus-name"
              data-frame-add-workflow-name=""
              onSubmit={(e) => {
                e.preventDefault();
                nameEmpty();
              }}
            >
              <input
                // biome-ignore lint/a11y/noAutofocus: the field just asked for, in a menu the planner opened
                autoFocus
                aria-label={T.add.emptyName}
                placeholder={T.add.emptyName}
                value={naming}
                onChange={(e) => setNaming(e.target.value)}
              />
              <button type="submit" className="fr-k" disabled={naming.trim() === ''} data-frame-add-workflow-name-ok="">
                {T.add.emptyCreate}
              </button>
            </form>
          ) : null}
          {lvThere ? <hr className="fr-plus-linie" data-frame-add-workflow-own-line="" /> : null}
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

/**
 * The tabs of the project and the Workflow tabs of the shown LV (the shared `TopTabs`, `barTabs`), the plus behind them.
 * A tab of a Workflow node of the open LV track has a cross, as a browser's tab: it asks first (the shared
 * `RemoveWorkflowConfirm`, under the tab), and is grey with the reason while the Workflow may not go
 * (`useRemoveWorkflowProblem`: the graph's lock, then `removeWorkflowNodeProblem`). A tab of another LV's Workflow
 * (after choosing an LV that lacks the open one, `missing`) and a tab without a node have none.
 */
function WorkflowTabsInBar({ nav, onShown }: { nav: NavModel; onShown: () => void }) {
  const stack = useStack((s) => s.stack);
  const activeTrack = useStack((s) => s.activeTrack);
  const missing = useFrame((u) => u.missing !== null);
  const documentsOpen = useFrame((u) => u.page === 'ablage');
  const tabs = useMemo(() => barTabs(workflowTabsOf(nav, stack), documentsOpen), [nav, stack, documentsOpen]);
  const removeProblem = useRemoveWorkflowProblem();
  const [asking, setAsking] = useState<NavTab | null>(null);
  const crossOf = (t: NavTab) => (t.node !== null && t.track === activeTrack && !missing ? { problem: removeProblem(t.node) } : null);
  useGiveWay(
    tabs,
    tabs.map((t) => crossOf(t) !== null),
  );
  useWorkflowTabsHint(tabs.some((t) => t.node !== null));
  return (
    <>
      <TopTabs
        tabs={tabs}
        words={TOP_TABS_WORDS}
        onTab={(t) => chooseTab(t, onShown)}
        after={<AddWorkflow nav={nav} />}
        close={{ sign: <CloseSign />, crossOf, onClose: setAsking }}
      />
      {asking?.node ? <RemoveWorkflowSheet tab={asking} tabs={tabs} onClose={() => setAsking(null)} /> : null}
    </>
  );
}

/**
 * The question before a Workflow goes: the shared `RemoveWorkflowConfirm` on a small sheet under its tab (Escape or a
 * press outside: „Behalten“). After it went, the Workflow that was open stays open; was it the open one, its neighbour
 * opens (right, else left), chosen as such for „Eigenschaften“, so nothing points at the Workflow that went.
 */
function RemoveWorkflowSheet({ tab, tabs, onClose }: { tab: NavTab; tabs: readonly NavTab[]; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const node = tab.node as string;
  const back = useRef<HTMLElement | null>(null);
  back.current ??= [...document.querySelectorAll<HTMLElement>('[data-top-tabs-list] [data-top-tab]')].find((e) => e.getAttribute('data-node') === node) ?? null;
  const close = useCallback(() => {
    onClose();
    back.current?.focus();
  }, [onClose]);
  useAway(true, root, back, close);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('button')?.focus();
  }, []);
  const left = Math.round(back.current?.getBoundingClientRect().left ?? 0);
  // Decided before the removal: the open Workflow, or the neighbour of the one that goes.
  const open = useStack.getState().activeNode;
  const others = tabs.filter((t) => t.node !== null && t.track === tab.track && t.node !== node);
  // By key: the tabs may be drawn anew while the question stands.
  const at = tabs.findIndex((t) => t.key === tab.key);
  const next =
    (open !== node ? others.find((t) => t.node === open) : undefined) ??
    tabs.slice(at + 1).find((t) => others.includes(t)) ??
    [...tabs.slice(0, Math.max(0, at))].reverse().find((t) => others.includes(t)) ??
    null;
  const removed = () => {
    // Nothing chosen may point at the Workflow that went.
    if (!next) {
      select(null);
      return;
    }
    leaveOuterSelection();
    void navigateDone(next.target).then(() => {
      if (useStack.getState().activeTrack === next.track) select({ kind: 'workflow', track: next.track, node: next.node });
    });
  };
  return (
    <div ref={root} data-frame-remove-workflow={node} style={{ left }}>
      <RemoveWorkflowConfirm node={node} onClose={close} onRemoved={removed} />
    </div>
  );
}

/** Whether the hint at the Workflow tabs was shown in this visit (once, at the first project that shows them). */
let workflowTabsHintSaid = false;

/**
 * „Jeder Tab ist ein Workflow …“: the floating hint at the Workflow tabs on the first arrival at a project whose bar
 * shows them (NF8a, a first arrival at a place), once in this visit; `showHint` keeps the switch „Hinweise“ and
 * „ausblenden“. Not while the guided demo runs (it points at its own places), and not before the row is laid out
 * (a hint needs its place on screen).
 */
function useWorkflowTabsHint(shown: boolean): void {
  // The guided demo starts a moment after its example's tabs are drawn: the hint that came by then gives way to it,
  // so the demo's box is the only one that talks (the maintainer, 14 Dec 2026).
  const demo = useDemo().example !== null;
  useEffect(() => {
    if (demo) {
      closeHint('leiste.workflows');
      return;
    }
    if (!shown || workflowTabsHintSaid) return;
    const row = document.querySelector<HTMLElement>('[data-dock-top] [data-top-tabs-list]');
    if (!row || row.getBoundingClientRect().width <= 0) return;
    if (showHint('leiste.workflows', row, T.top.tabsHint) || !hintsOn()) workflowTabsHintSaid = true;
  }, [shown, demo]);
}

/** For a test: the hint at the Workflow tabs may come again. */
export function resetWorkflowTabsHint(): void {
  workflowTabsHintSaid = false;
}

/** The attribute on the top bar that makes its right side give way before the tabs shrink (frame.css). */
export const GIVE_WAY_ATTR = 'data-frame-give';

/**
 * The right of the bar gives way before a tab is cut: Fahrplan and Baukasten keep only their sign
 * (step 1). The media queries of frame.css do this by the window's width; how wide the tabs are, CSS
 * cannot know, so here the step is chosen at which every tab fits at its full name (measured with the
 * tab's own font). Only then the tabs shrink and overflow (`TopTabs`).
 */
function useGiveWay(tabs: readonly NavTab[], crosses: readonly boolean[]): void {
  const key = tabs.map((t, i) => [t.label, t.active, t.needsWork, t.groupStart, crosses[i]].join('|')).join(';');
  const now = useRef({ tabs, crosses });
  now.current = { tabs, crosses };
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
      // A tab: its name, 2 × 12 px padding and its line, the sign of work with its 6 px gap, its cross
      // (`--top-tab-close`: the sign and its gap, less what it takes of the padding), 9 px before a new phase.
      const { tabs: list, crosses: withCross } = now.current;
      const cross = Number.parseFloat(getComputedStyle(row).getPropertyValue('--top-tab-close')) || 16;
      const need =
        list.reduce(
          (sum, t, i) => sum + width(t.label, t.active) + 25 + (t.needsWork ? width(TOP_TABS_WORDS.work.sign, true) + 6 : 0) + (withCross[i] ? cross : 0) + (t.groupStart ? 9 : 0),
          0,
        ) +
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
        aria-keyshortcuts={FRAME_KEYS.undo.aria}
        disabled={!canUndo || editing}
        title={editing && canUndo ? T.menu.cellOpen : `${T.menu.undo} (${keyLabel(FRAME_KEYS.undo)})`}
        onClick={() => undoFromMenu('zurueck')}
      >
        <UndoSign />
      </button>
      <button
        type="button"
        className="fr-zeichen-knopf"
        data-frame-action="wiederholen"
        aria-label={T.menu.redo}
        aria-keyshortcuts={FRAME_KEYS.redo.aria}
        disabled={!canRedo || editing}
        title={editing && canRedo ? T.menu.cellOpen : `${T.menu.redo} (${keyLabel(FRAME_KEYS.redo)})`}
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

/* ---------- the commands (Strg+K, NE17): what each calls, and what their reasons read ---------- */

/** Press a button of the frame that keeps its own state (a list, a question, a menu): the command does what the click does. */
function press(selector: string): void {
  const b = document.querySelector<HTMLButtonElement>(selector);
  if (b && !b.disabled) b.click();
}

/** Press a button once what was just shown (the plus's list, the Baukasten) is drawn. */
function pressSoon(selector: string): void {
  setTimeout(() => press(selector), 0);
}

/** The dock's window of each window a command shows. */
const COMMAND_WINDOWS: Record<Exclude<FrameWindow, 'ueber'>, string> = {
  projekt: BROWSER_WINDOW_ID,
  stationen: STATIONS_WINDOW_ID,
  dateien: FILES_WINDOW_ID,
  'offene-punkte': ITEMS_WINDOW_ID,
  fahrplan: TRANSIT_WINDOW_ID,
  eigenschaften: PROPERTIES_WINDOW_ID,
  gliederung: OUTLINE_WINDOW_ID,
  verlauf: HISTORY_WINDOW_ID,
  einstellungen: SETTINGS_WINDOW_ID,
  demo: DEMO_WINDOW_ID,
};

const MIDDLE = '[data-dock-middle]';

/**
 * The actions of the commands: each is the function the frame's button, menu item or key calls (or presses that
 * button, where the button keeps its own state). Nothing here does a command's work a second time.
 */
export const FRAME_ACTIONS: FrameActions = {
  showWindow: (w) => (w === 'ueber' ? openMenuWindow('ueber') : dockNow?.show(COMMAND_WINDOWS[w])),
  openLvList: (naming) => useLvList.setState({ open: true, naming }),
  chooseProject,
  chooseVe: () => {
    const trade = useStack.getState().activeTrade;
    if (!trade) return;
    chooseVe(trade);
    dockNow?.show(PROPERTIES_WINDOW_ID);
  },
  chooseWorkflow: () => {
    const { activeTrack: track, activeNode: node } = useStack.getState();
    if (!track) return;
    // The open Workflow: in the LV-Erstellung its open tab, never the LV-Erstellung around it (15 Dec 2026).
    select({ kind: 'workflow', track, node });
    dockNow?.show(PROPERTIES_WINDOW_ID);
  },
  newProject,
  openProject: openFromDisk,
  save: () => void saveFromMenu(),
  saveCopy,
  undo: () => undoFromMenu('zurueck'),
  redo: () => undoFromMenu('vor'),
  showFiles: () => openPageFromTop('ablage'),
  linkFolder: () => void connectProjectFolder(),
  outlineSettings: showTableProperties,
  refreshAll: () => void refreshAll().catch((error: unknown) => warn(error instanceof Error ? error.message : String(error))),
  // The command layer's „exportieren“ (the old palette's „Exportieren“): the store's export of the open LV, its Stand with it.
  exportLv: (format) => void aiHuman('exportieren', { format: format.trim().toLowerCase() }).then((r) => (r.ok ? say(r.text) : warn(r.grund))),
  showPosition: (oz) => {
    const p = useStore.getState().project?.positions.find((x) => x.oz === oz.trim());
    if (p) void navigate({ kind: 'position', key: p.key });
    else warn(COMMAND_WORDS.noPosition(oz.trim()));
  },
  saveStand: (name) => {
    const r = useStore.getState().lvStandSave(name);
    if (r.ok) say(r.text);
    else warn(r.reason);
  },
  gridView: (view) => frameGrid.setView(view),
  longColumn: () => frameGrid.setLongColumn(!frameGrid.surface().longColumn),
  allLongTexts: () => press(`${MIDDLE} [data-lv-grid-all-long]`),
  foldStep: () => press(`${MIDDLE} [data-lv-grid-fold-step]`),
  filter: () => frameGrid.setOutline({ filter: frameGrid.outline().filter !== true }),
  search: () => frameGrid.table.openSearch(),
  markAll: () => frameGrid.table.markAll(),
  checkMarks: () => frameGrid.setSurface((s) => ({ marks: !s.marks })),
  typing: () => press(`${MIDDLE} [data-lv-grid-typing-button]`),
  gone: () => press(`${MIDDLE} [data-lv-grid-gone]`),
  insertOutline: (kind) => insertAtCursor(frameGrid, kind),
  renameTitle: () => renameCursorTitle(frameGrid),
  deleteTitle: () => deleteCursorTitle(frameGrid),
  newPosition: () => frameGrid.table.newPositionHere(),
  copy: () => void frameGrid.table.copy(false),
  cut: () => void frameGrid.table.copy(true),
  duplicate: () => frameGrid.table.duplicate(),
  removeRows: () => frameGrid.table.remove(),
  positionWindow: () => showCursorInWindow(frameGrid),
  editCell: () => frameGrid.table.enterCell(),
  markCell: () => void markCurrentCell(frameGrid),
  textAt: (side) => insertTextAtCursor(frameGrid, side),
  textAtStart: () => insertTextAt(frameGrid, { kind: 'start' }),
  textBeside: () => insertTextBesideCursorTitle(frameGrid),
  openText: () => openCursorText(frameGrid),
  addWorkflow: () => press('[data-frame-add-workflow-button]'),
  addEmptyWorkflow: () => {
    press('[data-frame-add-workflow-button]');
    pressSoon('[data-frame-add-workflow-empty]');
  },
  loadWorkflowFile: () => {
    const trade = useStack.getState().activeTrade;
    if (trade) loadFromFile(trade);
  },
  kit: () => dockNow?.toggle(KIT_WINDOW_ID),
  placeWindow: (w, to) => placeWindow(w === 'fahrplan' ? TRANSIT_WINDOW_ID : KIT_WINDOW_ID, to),
  insertBlock: () => {
    showKit();
    pressSoon('[data-frame-kit] [data-level-head] > [data-bk-hinzufuegen]');
  },
  legend: () => setLegend(!useFrame.getState().legend),
  fitFahrplan: () => useFrame.getState().set({ fahrplanWhole: !useFrame.getState().fahrplanWhole }),
  levelUp,
  stationsView: setStationsView,
  browserOrder: () => setBrowserOrder(useFrame.getState().browserOrder === 'ava' ? 've' : 'ava'),
  itemsTable: openItemsTable,
  notices: () => press('[data-rail="right"] [data-notices-button]'),
  theme: () => press('[data-frame-theme-button]'),
  fullscreen: () => press('[data-dock-fullscreen]'),
  rails: () => press('[data-rail="left"] [data-rail-expand]'),
  density: () => chooseDensity(useFrame.getState().density === 'kompakt' ? 'komfort' : 'kompakt'),
  hints: () => setHintsOn(!hintsOn()),
  ownSettings: () => void navigate({ kind: 'werkzeug', id: OWN_SETTINGS_PAGE }),
  loadLogo,
  resetLogo,
  resetLayout,
  tool: (which) => toggleTool(which === 'pdf' ? TOOL_PAGES.pdfTool : TOOL_PAGES.converter, false),
  back: () => press('[data-frame-page-back]'),
  examples: () => press('[data-frame-empty] [data-frame-example-load]'),
  // NF4b: the same as the button, which does the step if it is open.
  demoNext: () => press('[data-demo-next]'),
  demoShow: () => press('[data-demo-show]'),
  demoEnd: endDemo,
};

/** What the commands' reasons read, taken when the palette opens. */
export function commandStateNow(): CommandState {
  const st = useStore.getState();
  const sp = useStack.getState();
  const u = useFrame.getState();
  const project = st.project !== null && sp.stack !== null;
  // The Baukasten filling the middle covers the work.
  const work = !u.kitLarge;
  const lvGrid = project && work && u.page === null && !u.missing && document.querySelector(`${MIDDLE} [data-lv-grid-table]`) !== null;
  const demo = demoNow();
  const show = document.querySelector<HTMLButtonElement>('[data-demo-show]');
  return {
    project,
    ve: sp.activeTrade !== null,
    workflow: sp.activeTrack !== null,
    lvWorkflow: navigationNow()?.workflows.some((w) => w.node !== null) ?? false,
    lvGrid,
    row: lvGrid && cursorRow(frameGrid) !== undefined,
    rowIsText: lvGrid && cursorIsText(frameGrid),
    titles: (st.project?.titles.length ?? 0) > 0,
    view: frameGrid.surface().view,
    canUndo: st.canUndoLv(),
    canRedo: st.canRedoLv(),
    editing: cellEditing(),
    running: useRunProgress.getState().progress !== null,
    typing: st.typing !== null,
    gone: st.project ? st.gonePositionCount() : 0,
    kit: u.kitLarge,
    page: document.querySelector('[data-frame-page-back]') !== null,
    pdfTool: work && u.page === TOOL_PAGES.pdfTool,
    converter: work && u.page === TOOL_PAGES.converter,
    stationsView: u.stationsView,
    upper: shownLevelNow()?.upper ?? false,
    ownLogo: u.logo !== null,
    folderSupported: folderSupported(),
    folderLinked: useProjectFolder.getState().status === 'verbunden',
    fullscreenPossible: typeof document !== 'undefined' && document.fullscreenEnabled === true,
    beta: betaCutOn(),
    demo: demo.example !== null,
    demoLast: demo.example !== null && (document.querySelector<HTMLButtonElement>('[data-demo-next]')?.disabled ?? demo.at >= demoSteps(demo.example).length - 1),
    demoShow: show !== null && !show.disabled,
    examples: !project && examplesOffered(BEISPIEL_DATEIEN, betaCutOn()).length > 0,
  };
}

/** The frame's commands as the palette shows them: in their order, each with its name, its key and why it cannot run now. */
export function paletteCommands(state: CommandState = commandStateNow(), actions: FrameActions = FRAME_ACTIONS): PaletteCommand[] {
  return orderedCommands().map((c) => {
    const why = c.why(state);
    return {
      id: c.id,
      name: commandName(c.id),
      ...(c.key ? { key: keyLabel(c.key) } : {}),
      why: why ? COMMAND_WORDS.why[why] : null,
      ...(c.ask ? { ask: COMMAND_WORDS.ask[c.ask] } : {}),
      run: (input: string) => c.run(actions, input),
    };
  });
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
        <CommandPalette commands={paletteCommands()} onClose={close} />
      </div>
    </div>
  );
}

/** Strg+K opens and closes the palette (as in Stapel's keyboard); Escape closes the palette, else the Fahrplan's legend. */
function useFrameKeys(): void {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const u = useFrame.getState();
      if (FRAME_KEYS.palette.matches(e)) {
        e.preventDefault();
        u.set({ palette: !u.palette });
        return;
      }
      if (!FRAME_KEYS.escape.matches(e) || e.defaultPrevented) return;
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
 * The sorting of the window „Workflow“, a switch filling the row under its head: Ablauf · Art · Zustand
 * (9 Dec 2026: „Datenart“ is gone; „Zustand“ NE16.8, Q49, Q51), the pressed one by weight and ground (not colour alone);
 * remembered in this browser.
 */
function StationsViewButtons() {
  const view = useFrame((u) => u.stationsView);
  return (
    <Bar>
      <Segments
        label={T.stationsView.group}
        value={view}
        options={(['ablauf', 'art', 'zustand'] as const).map((v) => [v, T.stationsView[v]] as const)}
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
  // „Eigene Einstellungen“ is opened from the window „Einstellungen“, not from a Baustein: back to the table too.
  const fromTop = (TOP_PAGES as readonly string[]).includes(id) || id === OWN_SETTINGS_PAGE;
  // Opened on „Eigene Einstellungen“: back there (the Preisdatenbank and its kin belong to no Baustein).
  const fromOwn = useFrame((u) => u.pageFrom) === OWN_SETTINGS_PAGE;
  const toOwn = () => void navigate({ kind: 'werkzeug', id: OWN_SETTINGS_PAGE });
  return (
    <div data-frame-page={id}>
      {isToolPage(id) ? null : (
        <button type="button" className="fr-k fr-k-link" data-frame-page-back="" onClick={fromOwn ? toOwn : fromTop ? backToTable : onBack}>
          {fromOwn ? T.backToOwnSettings : fromTop ? T.backToTable : T.back}
        </button>
      )}
      <SharedPage id={id} title={title} table={frameGrid.table} toLv={onBack} onClose={onBack} />
    </div>
  );
}

/**
 * The window „Baukasten“ (NF2): opened by its sign in the top bar, filling the middle, docked at the top or the
 * bottom, or floating. A Baustein chosen is shown in „Eigenschaften“, which opens if it is closed: the one place for
 * its settings; a double-click opens its page. Fixed columns in „Baustein hinzufügen“, a click on a port opens it
 * filtered, „Baustein hinzufügen“ at the top right of the Baukasten's own area (NE1.2). Without a project it says that
 * one must be open first and leads to the start page.
 */
function KitInWindow() {
  const project = useStore((s) => s.project !== null);
  const stack = useStack((s) => s.stack !== null);
  if (!project || !stack) {
    return (
      <div className="fr-leer" data-frame-kit-empty="">
        <p>{T.kit.noProject}</p>
        <div className="fr-reihe">
          <button type="button" className="fr-k" onClick={() => dockNow?.toggle(KIT_WINDOW_ID)}>
            {T.kit.toStart}
          </button>
        </div>
      </div>
    );
  }
  return (
    // The scope of the shared node-mark rules (kit-window.css); it draws nothing itself.
    <div data-kit-window="" data-frame-kit="">
      <KitGraph onPage={(id) => navigate({ kind: 'werkzeug', id })} onSelect={() => dockNow?.show(PROPERTIES_WINDOW_ID)} columns portOpensDialog addButton />
    </div>
  );
}

/**
 * The window „Gliederung“: the structure of what the middle shows. For the LV grid its Gliederungspunkte
 * and positions (the shared `LvOutline`; a click shows the row in the table or opens a text's page, a drag
 * or Alt with the arrows moves them, said in the status line); anything else in the middle
 * has no structure the frame can show yet, and the window says so in words.
 */
function FrameOutline() {
  const gridShown = useLvGridShown();
  const kitLarge = useFrame((u) => u.kitLarge);
  const page = useFrame((u) => u.page);
  const missing = useFrame((u) => u.missing);
  const project = useStore((s) => s.project !== null);
  const plan = usePlanShown();
  // While the PDF-Werkzeug is shown, „Gliederung“ shows the layers of its PDF and of its markings.
  if (plan) return <PlanStudioLayers />;
  if (!project) return <Note data={{ 'data-frame-outline-none': '' }}>{T.outline.noProject}</Note>;
  if (!kitLarge && !page && !missing && gridShown) {
    return (
      <LvOutline
        words={OUTLINE_WORDS}
        onPosition={(key) => void navigate({ kind: 'position', key })}
        onTitle={(key) => showTitleRow(frameGrid, key)}
        onText={(id) => openTextDocument(frameGrid, { kind: 'text', id })}
        say={say}
      />
    );
  }
  return <Note data={{ 'data-frame-outline-none': '' }}>{T.outline.none}</Note>;
}

/** Open a Workflow by its track, through the one navigation (the Projekt-Browser's click); „Eigenschaften“ shows it. */
function openTrack(id: string): void {
  leaveOuterSelection();
  const t = useStack.getState().stack?.tracks.find((x) => x.id === id);
  if (t) void navigate({ kind: 'workflow', phase: t.phase, track: t.id, trade: t.trade ?? null, station: null });
}

/**
 * The line of a VE's LV-Erstellung in the Projekt-Browser: it opens as any Workflow's line, and „Eigenschaften“,
 * which opens, shows the LV-Erstellung itself, chosen as such after the jump (15 Dec 2026: the one way there;
 * with nothing chosen the window shows the open tab).
 */
function chooseLvTrack(id: string): void {
  leaveOuterSelection();
  const t = useStack.getState().stack?.tracks.find((x) => x.id === id);
  if (!t) return;
  void navigateDone({ kind: 'workflow', phase: t.phase, track: t.id, trade: t.trade ?? null, station: null }).then(() => {
    if (useStack.getState().activeTrack === t.id) select({ kind: 'workflow', track: t.id, node: null });
  });
  dockNow?.show(PROPERTIES_WINDOW_ID);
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
        onLvTrack={chooseLvTrack}
        onVe={chooseVe}
        onAddVe={() => setAdding(true)}
        onRenameVe={(id, n) => useStack.getState().tradeRename(id, n)}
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
 * second list „Im Projekt“ went (08.12.2026).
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

/**
 * The window „Einstellungen“: only what holds for every project, the program's settings — Darstellung
 * (the skin, the density; row height and text size of the table are in the table's properties), Layout (reset the layout;
 * „Fenster links“ went on 14 Dec 2026: windows at the left always stand beside the middle), Benutzerdefiniert („Eigenes Logo“ for the foot of the left rail and its text, the person's Kürzel: `LogoSetting` and `InitialsSetting`, shared with the tools), the keys. The settings of the project, a VE and a Workflow are in „Eigenschaften“
 * (select it). Only what exists; nothing pretends. Built of the kit: fields with the names right and
 * the values left, a group's heading.
 */
function Settings() {
  const S = T.settings;
  const hints = useHintsOn();
  const project = useStore((st) => st.project !== null);
  return (
    <div data-frame-settings="">
      <Fields names="wide">
        <DisplaySettings onDensity={chooseDensity} />
        <SettingRow name={S.hints}>
          <Choice name={S.hints} value={hints ? 'an' : 'aus'} options={[['an', S.onOff.an], ['aus', S.onOff.aus]]} onChoose={(v) => setHintsOn(v === 'an')} />
        </SettingRow>
        <FieldGroup>{S.layout}</FieldGroup>
        <SettingRow name="">
          <Button small data={{ 'data-settings-reset': '' }} onClick={resetLayout}>
            {S.reset}
          </Button>
        </SettingRow>
        <FieldGroup>{S.ownSettings}</FieldGroup>
        <SettingRow name="">
          <Button small disabled={!project} tip={S.ownSettingsTip} data={{ 'data-settings-own': '' }} onClick={() => void navigate({ kind: 'werkzeug', id: 'eigene-einstellungen' })}>
            {S.ownSettingsOpen}
          </Button>
        </SettingRow>
        <FieldGroup>{S.own}</FieldGroup>
        <LogoSetting />
        <InitialsSetting />
        <FieldGroup>{S.keys}</FieldGroup>
        {(
          [
            [FRAME_KEYS.palette, S.keyWords.palette],
            [LV_KEYS.search, S.keyWords.search],
            [FRAME_KEYS.undo, S.keyWords.undo],
            [FRAME_KEYS.redo, S.keyWords.redo],
            [LV_KEYS.mark, S.keyWords.mark],
            [FRAME_KEYS.escape, S.keyWords.escape],
          ] as const
        ).map(([k, what]) => (
          <SettingRow key={k.aria} name={keyLabel(k)} set>
            {what}
          </SettingRow>
        ))}
      </Fields>
    </div>
  );
}

/** „Layout zurücksetzen“: the windows at their start, and the steps of the block surfaces and their divisions too (KA6.5a). */
function resetLayout(): void {
  dockNow?.act((_a, v) => resetArrangement(FRAME_DOCK, v));
  resetBlockSteps();
  say(T.settings.resetDone);
}

/** Kompakt or Komfort: remembered, and the LV grid's rows follow (20 or 26 px; finer steps stay possible). */
function chooseDensity(d: FrameDensity): void {
  setDensity(d);
  frameGrid.setSurface({ rowHeight: DENSITY_ROW[d] });
}

function Middle() {
  const nav = useNavigation();
  const page = useFrame((u) => u.page);
  const station = useFrame((u) => u.station);
  const missing = useFrame((u) => u.missing);
  // While the Baukasten fills the middle the work is not drawn under it, as when the Baukasten was the middle: a tool
  // or page under it does not take „Eigenschaften“ and „Gliederung“.
  const kitLarge = useFrame((u) => u.kitLarge);
  const back = () => useFrame.getState().set({ page: null });
  if (kitLarge) return null;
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
    return (
      <p className="fr-hinweis" title={T.notYet.trackTip}>
        {T.notYet.track}
      </p>
    );
  }
  return <LvStationPage lvGrid={lvGridOf()} table={frameGrid.table} toLv={back} />;
}


/**
 * The start page. No „Beispiel Lindenhof“ (`loadDemo`, a demo state without Workflows; `?demo=1`
 * stays for tests); only the examples this build bundles, in the Beta only those not marked
 * `beta: false`. „Beispiel laden“ beside „Neues Projekt“ and „Projekt öffnen …“ opens their list; each
 * offers two ways (NE5.1): „Demo starten“ (the project with its files in the Ablage, nothing run, the
 * window „Demo“ leads through it: `startDemoFiles`) where the example has a guided demo, and „Fertiges
 * Beispiel ansehen“ (finished, through `loadExampleFiles`, the path of `?beispiel=`).
 */
function Empty() {
  const examples = examplesOffered(BEISPIEL_DATEIEN, betaCutOn());
  const [listOpen, setListOpen] = useState(false);
  return (
    <div className="fr-leer" data-frame-empty="">
      {/* After a reload with unsaved work: the backup is offered once, before anything else (NB2). */}
      <RecoveryOffer />
      <h2>{T.empty.title}</h2>
      <div className="fr-reihe">
        <button type="button" className="fr-k fr-k-haupt" onClick={() => emptyProject(T.empty.newName, T.empty.newTrade)}>
          {T.empty.create}
        </button>
        <button type="button" className="fr-k" onClick={openFromDisk}>
          {T.empty.open}
        </button>
        {examples.length > 0 ? (
          <button type="button" className="fr-k" data-frame-example-load="" aria-expanded={listOpen} onClick={() => setListOpen((o) => !o)}>
            {T.empty.example}
          </button>
        ) : null}
      </div>
      {listOpen ? (
        <ul className="fr-beispiele">
          {examples.map((b) => (
            <li key={b.id} data-frame-example-entry={b.id} title={T.empty.exampleTip(b.name, b.shows)}>
              <strong>{b.name}</strong>{' '}
              {EXAMPLES_WITHOUT_RUN.includes(b.id) ? (
                <button type="button" className="fr-k fr-k-link" data-frame-example-demo="" title={T.empty.demoStartTip(b.name)} onClick={() => void startDemoFiles(b.id, BEISPIEL_DATEIEN)}>
                  {T.empty.demoStart}
                </button>
              ) : null}{' '}
              <button type="button" className="fr-k fr-k-link" data-frame-example-finished="" title={T.empty.finishedTip(b.name)} onClick={() => void loadExampleFiles(b.id, BEISPIEL_DATEIEN)}>
                {T.empty.finished}
              </button>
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

/* ---------- the start from the address ---------- */

/** `?demo=1` or `?demo=<example>`, `?beispiel=<example>` (review links, the smoke run). */
export function startOptions(search: string): { demo: boolean; example: ExampleId | null } {
  const p = new URLSearchParams(search);
  const named = (x: string | null) => (x && EXAMPLE_PROJECTS.some((b) => b.id === x) ? (x as ExampleId) : null);
  const demo = p.get('demo');
  return { demo: p.has('demo') && demo !== '0' && named(demo) === null, example: named(p.get('beispiel')) ?? named(demo) };
}

/**
 * The two side rails. Left, each a window of the left side: the Projekt-Browser (14 Dec 2026: named as its window, with
 * the sign the entry „Projekte“ had; „Projekte“ went, its list is „Zuletzt geöffnet“ in ☰),
 * Workflow (the Workflow-Gliederung), Dateien and Offene Punkte. Right, the windows of the right
 * column: „Eigenschaften“, „Gliederung“ and „Einstellungen“ (the gear); then the search (the palette,
 * Strg+K), „Verlauf“, „Hinweise“ (its list opens beside the rail) and „Info“ (the window „Über
 * LV-Studio“); then the two tools, PDF-Werkzeug and Wandler, each opened in the middle
 * (`TOOL_PAGES`). At the foot of the left rail the logo.
 */
function useRails(): DockRails {
  const palette = useFrame((u) => u.palette);
  const about = useMenuWindows((m) => m.open.includes('ueber'));
  // A tool under the Baukasten filling the middle is not shown: its sign is not pressed, a press shows it.
  const page = useFrame((u) => (u.kitLarge ? null : u.page));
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
    left: [{ window: BROWSER_WINDOW_ID }, { window: STATIONS_WINDOW_ID }, { window: FILES_WINDOW_ID }, { window: ITEMS_WINDOW_ID }],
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
        keys: FRAME_KEYS.palette.aria,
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
  const page = useFrame((u) => u.page);
  const missing = useFrame((u) => u.missing);
  const station = useFrame((u) => u.station);
  const lvView = useLvStationView();
  const project = useStore((s) => s.project !== null);
  const stack = useStack((s) => s.stack !== null);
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

/**
 * The name of the Workflow whose work the middle shows (NF1: Fahrplan and Baukasten may be closed, so the
 * middle says which Workflow it is): its tab's name — a Workflow node's own name, else the track's. None
 * in the Baukasten (its crumbs name it), on a page or tool, without a project or with an LV chosen that
 * lacks the open Workflow.
 */
function useMiddleName(): string | null {
  const nav = useNavigation();
  const stack = useStack((s) => s.stack);
  const shown = useFrame((u) => u.page === null && !u.missing);
  const project = useStore((s) => s.project !== null);
  const active = nav?.active ?? null;
  if (!shown || !project || !active?.track) return null;
  return active.node ? active.label : (stack?.tracks.find((t) => t.id === active.track)?.name ?? active.label);
}

/**
 * The middle's head, top left: the name of the open Workflow (NF1), then what the middle shows as a fixed
 * word for the kind of view, „zurück zum Baukasten“ while the page shown was opened from the Baukasten that
 * filled the middle (D5), then the slot of the grid's head. In a narrow middle the title's second part gives
 * way, the whole title stays its tooltip (NF5i, `middle-title.ts`).
 */
function MiddleHead() {
  const subject = useMiddleSubject();
  const name = useMiddleName();
  const kitBack = useFrame((u) => u.kitBack);
  useShortTitle(useMiddleHead((h) => h.el), [name, subject].filter(Boolean).join(' '));
  return (
    <>
      <WindowHead {...(name ? { name } : {})} {...(subject ? { subject } : {})} />
      {kitBack ? (
        <button type="button" className="fr-k fr-k-link" data-frame-back-kit="" onClick={showKit}>
          {T.kit.back}
        </button>
      ) : null}
      <span data-frame-middle-slot="" ref={setMiddleHead} />
    </>
  );
}

/**
 * The frame's mirror of the dock (NF2): whether the Baukasten fills the middle (`kitLarge`), for what follows the
 * middle; „zurück zum Baukasten“ goes once the Baukasten is open again, wherever it stands.
 */
function useKitMirror(dock: Dock): void {
  const large = dock.arrangement.large === KIT_WINDOW_ID;
  const open = dock.arrangement.windows[KIT_WINDOW_ID]?.place !== 'closed';
  useEffect(() => {
    const u = useFrame.getState();
    if (u.kitLarge !== large) u.set({ kitLarge: large });
    if (open && u.kitBack) u.set({ kitBack: false });
  }, [large, open]);
}

/** The windows a demo step names, by the frame's ids (NF4). */
const DEMO_IDS = { projekt: BROWSER_WINDOW_ID, workflow: STATIONS_WINDOW_ID, dateien: FILES_WINDOW_ID, eigenschaften: PROPERTIES_WINDOW_ID, baukasten: KIT_WINDOW_ID };

/** The windows of the left side, closed when a demo starts: its first steps open them (NF4). */
const DEMO_LEFT = [BROWSER_WINDOW_ID, STATIONS_WINDOW_ID, FILES_WINDOW_ID, ITEMS_WINDOW_ID];

function Frame() {
  const project = useStore((s) => s.project);
  const stack = useStack((s) => s.stack);
  const said = useFrame((u) => u.said);
  const legend = useFrame((u) => u.legend);
  const fahrplanWhole = useFrame((u) => u.fahrplanWhole);
  const stationsView = useFrame((u) => u.stationsView);
  const dock = useDock({ storageKey: DOCK_KEY, config: FRAME_DOCK, words: FRAME_DOCK_WORDS });
  dockNow = dock;
  useCursorSelects(frameGrid.table);
  useFrameKeys();
  useUndoKeys();
  useSelectionFollowsWorkflow();
  useDemoFollows(dock, DEMO_LEFT);
  useKitMirror(dock);
  const station = useFrame((u) => u.station);
  const open = project !== null && stack !== null;
  // A tool of the right rail is shown in the middle with or without a project.
  const toolShown = useFrame((u) => isToolPage(u.page));
  const shownNav = useShownNavigation();
  const planShown = usePlanShown();
  // A stamp of the PDF-Werkzeug carries the person's Kürzel (Einstellungen → Benutzerdefiniert).
  const initials = useInitials();
  useEffect(() => studioPlanDesk.setInitials(initials), [initials]);
  const rails = useRails();
  const windows = [
    {
      id: STATIONS_WINDOW_ID,
      // The head says „Workflow“, the kind of view; its first row names the open Workflow (NF1).
      title: T.windows.workflow,
      switchLabel: T.rails.workflow,
      switchAt: 'rail' as const,
      icon: <WorkflowSign />,
      // The sorting under the head, then the list; without a project the list says „Kein LV geöffnet“ (TAB_WORDS.noWorkflows).
      content: (
        <>
          <StationsViewButtons />
          <TabStrip
            words={TAB_WORDS}
            narrow={dock.narrow}
            orientation="column"
            view={stationsView}
            currentStep={station}
            onWorkflow={chooseStation}
            onBlock={() => dock.show(PROPERTIES_WINDOW_ID)}
          />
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
          />
        </>
      ),
    },
    // NF2: the Baukasten is a window again, its switch beside the Fahrplan's.
    { id: KIT_WINDOW_ID, title: T.windows.baukasten, icon: <KitSign />, content: <KitInWindow /> },
    {
      id: BROWSER_WINDOW_ID,
      // The head says what the window is; the project's name stands above its tree. Its rail entry and tooltip say
      // the same name (14 Dec 2026), with the sign the entry „Projekte“ had (the three lines were Eigenschaften's sliders' twin).
      title: T.windows.projektBrowser,
      switchAt: 'rail' as const,
      icon: <ProjectsSign />,
      bar: <LvSearchButton />,
      content: <FrameBrowser />,
    },
    { id: FILES_WINDOW_ID, title: T.windows.dateien, switchAt: 'rail' as const, icon: <FilesSign />, content: <FilesWindow /> },
    { id: ITEMS_WINDOW_ID, title: T.windows.offenePunkte, switchAt: 'rail' as const, icon: <OpenItemsSign />, content: <ItemPanel toLv={backToTable} onTable={openItemsTable} /> },
    // The head says only „Eigenschaften“; a position's kind and OZ stand in the window's first line, above its tabs.
    { id: PROPERTIES_WINDOW_ID, title: T.windows.eigenschaften, switchAt: 'rail' as const, icon: <PropertiesSign />, content: <FrameProperties /> },
    // While the PDF-Werkzeug is shown, the Gliederung says „Ebenen“ and has no way to the table's outline.
    {
      id: OUTLINE_WINDOW_ID,
      title: T.windows.gliederung,
      switchAt: 'rail' as const,
      icon: <OutlineSign />,
      ...(planShown ? { subject: T.outline.layers } : { bar: <TableLink /> }),
      content: <FrameOutline />,
    },
    { id: SETTINGS_WINDOW_ID, title: T.settings.title, switchAt: 'rail' as const, icon: <SettingsSign />, content: <Settings /> },
    {
      id: HISTORY_WINDOW_ID,
      title: T.windows.verlauf,
      switchAt: 'rail' as const,
      icon: <HistorySign />,
      content: <SharedPage id="verlauf" title={T.windows.verlauf} table={frameGrid.table} toLv={backToTable} onClose={() => dock.toggle(HISTORY_WINDOW_ID)} />,
    },
    demoWindow(dock, DEMO_IDS),
  ];
  return (
    <>
      <DockFrame
        dock={dock}
        windows={windows}
        brand={
          <>
            <ProjectMenu />
            <HomeName />
            {open && shownNav ? <LvSwitch nav={shownNav} /> : null}
            {open && shownNav ? <WorkflowTabsInBar nav={shownNav} onShown={() => dock.show(PROPERTIES_WINDOW_ID)} /> : null}
          </>
        }
        tail={
          <>
            <TopActions />
            <ThemeButton />
          </>
        }
        rails={rails}
        middleHead={<MiddleHead />}
        middle={open || toolShown ? <Middle /> : <Empty />}
        status={<StatusLine words={STATUS_WORDS} narrow={dock.narrow} message={said} end={<StatusEnd />} shown={open ? shownNav : null} />}
        onMessage={say}
        // Inside the frame (fixed, a layer of its own): so ☰, the other menus and the floating windows lie over the demo's box.
        over={<DemoMark dock={dock} ids={DEMO_IDS} />}
      />
      <Messages />
      <FloatingHint words={HINT_WORDS} />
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
  // While the Baukasten fills the whole work area (large, the middle full), „Oberfläche öffnen“ opens a large floating window over it.
  useEffect(() => setSurfaceInWindow(() => dockNow?.arrangement.large === KIT_WINDOW_ID && dockNow?.full === true), []);
  const [started] = useState(() => ({ done: false }));
  useEffect(() => {
    if (started.done) return;
    started.done = true;
    const o = startOptions(search);
    if (o.example) void loadExampleFiles(o.example, BEISPIEL_DATEIEN);
    else if (o.demo) void loadDemo(T.occasion);
    // Without a project: is there a backup of unsaved work from before the reload (NB2)?
    else if (!useStore.getState().project) void checkBackup();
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
