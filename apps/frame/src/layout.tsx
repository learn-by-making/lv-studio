/**
 * The layout "frame" (the new frame), hosted by `apps/studio` like the other layouts and
 * reached by `?layout=frame`; not offered in the first-start question yet.
 *
 * Thin on purpose: this file arranges shared parts. The dock and its windows (`DockFrame`, `useDock`),
 * the block in the middle (`LvStationPage`, `StationView`, `SharedPage`, the LV grid `LvGrid`), the
 * windows' contents (`TabStrip` in „Stationen“, `NetMapView`, `KitGraph`, `LvGridProperties`), the
 * status line (`StatusLine`) and the command palette (`CommandPalette`) are all in
 * `@lv-studio/gemeinsam`. What is here: which windows there are and where each may dock,
 * the top bar (the menu „LV-Studio ▾“; the LV with its list, the
 * Workflow tabs (the shared `TopTabs`) and the plus behind them at the left (it also loads whole
 * Workflows from the palette or a palette file); at the right „Hinweise“ (the shared `Notices`), the
 * search, the four window
 * switches, light/dark and the full-screen sign; one row that never overlaps, frame.css says in which
 * order its pieces give way), „Stationen | Kategorie“ in the title line of „Stationen“,
 * „Beispiel-Oberfläche“ at the right end of the status line, how a jump is shown (the navigator), the start
 * without a project, and the CSS (`frame.css`, the skin „Bogen“ by day and in the evening, and
 * `lv-grid.css`, the grid's Excel look).
 *
 * The words on screen: the track is the Workflow („LV-Erstellung“), a Workflow node is a
 * Station, a block inside is a Baustein, the station groups are `input`, `data`, `work`, `output`, a
 * Gewerk is an LV. Only visible text: no code name, stored value or id changes.
 *
 * The host's fixed switch carries only the layout choice here (`ownScreenButtons`): full screen and
 * light/dark are the frame's own (light/dark: `data-frame-theme` on `<html>`, remembered under
 * `lvs.frame.theme`, `?theme=dark` for a review link).
 */
import './frame.css';
import './lv-grid.css';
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
  tradeSwitch,
  usePalette,
  useStack,
  useStore,
  withLiveGraph,
  workflowTabsOf,
} from '@lv-studio/app-state';
import {
  AboutLvStudio,
  activeLvWorkflow,
  currentStation,
  navigationNow,
  FilePreviewWindows,
  LV_STUDIO_VERSION,
  CommandPalette,
  createTrade,
  DesignFrame,
  type Dock,
  type DockConfig,
  DockFrame,
  emptyProject,
  KIT_WINDOW_ID,
  KitGraph,
  LvGrid,
  LoadedStands,
  LvGridProperties,
  LvStationPage,
  loadDemo,
  loadExampleFiles,
  lvGrid,
  navigate,
  Notices,
  openTarget,
  openWorkflow,
  PAGES,
  PROPERTIES_WINDOW_ID,
  pageForStation,
  readProjectFile,
  repeat,
  SharedPage,
  StatusLine,
  saveProject,
  saveSentence,
  select,
  selectionNow,
  setNavigator,
  showLvGrid,
  showWindow,
  standAt,
  TabStrip,
  TEXTS,
  TopTabs,
  TRANSIT_WINDOW_ID,
  NetMapView,
  undo,
  useCursorSelects,
  useDock,
  useLists,
  useNavigation,
  useSelection,
  useSession,
  insertWholeWorkflow,
  loadWholeWorkflowFile,
  WHOLE_WORKFLOW_FILES,
  type WholeWorkflowAnswer,
  WindowFrame,
  wholeWorkflowEntries,
  WorkflowProperties,
} from '@lv-studio/gemeinsam';
import { fileDialog } from '@lv-studio/gemeinsam/design-plain';
import { betaCutOn, phaseOffered } from '@lv-studio/workflow';
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { Handover, LayoutModule } from '../../studio/src/choice.js';
import { addressTheme, FRAME_DESIGN, FRAME_START, type FrameUi, say, setLegend, setStationsView, setTheme, THEME_ATTR, useFrame, warn } from './design.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { DOCK_WORDS, LOADED_STANDS_WORDS, NOTICES_WORDS, STATUS_WORDS, T, TAB_WORDS, TOP_TABS_WORDS, WORKFLOW_PROPERTIES_WORDS } from './strings.js';

/* ---------- the windows ---------- */

/** Where the arrangement is remembered in this browser. */
export const DOCK_KEY = 'lvs.dock.frame';

/** The window „Stationen“: the Workflow's Stationen and the Bausteine of the open one. */
export const STATIONS_WINDOW_ID = 'stationen';

/**
 * The four windows, each with the places it may have: „Stationen“ at the left (top,
 * bottom, left, right, floating; it stays a narrow column at half width, and alone at the top or the
 * bottom its zone is as high as its two rows, `fitsRow`), the Fahrplan at the bottom,
 * the Baukasten closed (it opens at the bottom beside the Fahrplan), „Eigenschaften“ at the right (not
 * at the top). An arrangement remembered under `DOCK_KEY` still loads as it was: this is only the start;
 * a window it does not know yet („Stationen“) gets its start place by the repair path.
 */
export const FRAME_DOCK: DockConfig = {
  windows: [
    { id: STATIONS_WINDOW_ID, start: 'left', places: ['top', 'bottom', 'left', 'right', 'float'], narrowColumn: true, fitsRow: true },
    { id: TRANSIT_WINDOW_ID, start: 'bottom', canBeLarge: true, places: ['left', 'right', 'bottom', 'float'] },
    { id: KIT_WINDOW_ID, start: 'closed', back: 'bottom', canBeLarge: true, places: ['left', 'right', 'bottom', 'float'] },
    { id: PROPERTIES_WINDOW_ID, start: 'right', places: ['bottom', 'left', 'right', 'float'] },
  ],
};

/** The name of the open track (the Workflow, „LV-Erstellung“), read from the model; null without one. */
function useWorkflowName(): string | null {
  return useStack((s) => s.stack?.tracks.find((t) => t.id === s.activeTrack)?.name ?? null);
}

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

/**
 * The window „Eigenschaften“: the selected position or Baustein (the shared `LvGridProperties`); with
 * nothing selected the open Workflow itself; with an LV chosen that lacks the open Workflow, that.
 */
function FrameProperties() {
  const sel = useSelection();
  const missing = useFrame((u) => u.missing);
  const station = useFrame((u) => u.station);
  const name = useStack((s) => (missing ? (s.stack?.trades.find((g) => g.id === missing.trade)?.name ?? missing.trade) : null));
  if (missing) return <p data-properties="" data-properties-kind="missing">{T.missing.line(missing.label, name ?? missing.trade)}</p>;
  if (!sel) return <WorkflowProperties words={WORKFLOW_PROPERTIES_WORDS} station={station} />;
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
  if (standAt(target) && target.kit) dockNow?.show(KIT_WINDOW_ID);
  // A jump to the page already in the middle changes nothing to see — say so and flash it.
  const after = lvShownNow();
  if (target.kind === 'workflow' && !target.kit && before && after && before.key === after.key) shownAlready(after.name);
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

/** „zurück zur Tabelle“: the page closes and the LV grid of the open LV is shown (as a jump to a position does). */
function backToTable(): void {
  useFrame.getState().set({ page: null });
  showLvGrid();
}

/** The key of the tab „Unterlagen“ when the project has no Grundlagen to stand behind it. */
export const DOCUMENTS_TAB = 'unterlagen';

/**
 * The tabs of the top bar: „Unterlagen“ (the Grundlagen, which shows the page
 * „Unterlagen“: what is loaded and the Ablage), the other project-wide tabs („Offene Punkte“), and last
 * the Workflows, which frame.css draws as index cards. Without a Grundlagen track the tab still stands
 * and opens the page. While the page is open from the menu, only „Unterlagen“ is marked.
 */
export function barTabs(list: readonly NavTab[], documentsOpen: boolean): NavTab[] {
  const base = list.find((t) => t.phase === 'grundlagen');
  const documents: NavTab = base
    ? { ...base, label: T.documents.tab }
    : {
        key: DOCUMENTS_TAB,
        track: DOCUMENTS_TAB,
        phase: 'grundlagen',
        label: T.documents.tab,
        projektweit: true,
        ablaufphaseId: '',
        groupStart: false,
        active: false,
        needsWork: false,
        state: 'fertig',
        workflows: [],
        target: { kind: 'werkzeug', id: 'ablage' },
      };
  const project = list.filter((t) => t.projektweit && t !== base);
  const workflows = list.filter((t) => !t.projektweit && t !== base);
  return [
    ...[documents, ...project].map((t) => ({ ...t, groupStart: false })),
    ...workflows.map((t, i) => ({ ...t, groupStart: i === 0 || t.ablaufphaseId !== workflows[i - 1]?.ablaufphaseId })),
  ].map((t) => (documentsOpen ? { ...t, active: t === documents || t.key === documents.key } : t));
}

/**
 * The page „Unterlagen“: Grundlagen and Ablage on one page — what the LVs have
 * loaded (the shared `LoadedStands`), then the project folder, its files, the folder plan and the
 * backups (the shared `FilingTool` of the page „Ablage“). Shown by the tab „Unterlagen“ (the Grundlagen)
 * and by „Projektordner …“ in the menu.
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

/** „Projektordner …“ opens the page „Ablage“, no longer a window of its own. */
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

/**
 * Left in the top bar: „LV-Studio ▾“: Neues Projekt · Projekt öffnen … · Speichern | Rückgängig ·
 * Wiederholen | Projektordner … · Gliederung und Nummerierung … | Über LV-Studio. No examples. Lines
 * between the groups, no headings. The two in the third group open a page in the middle (`ablage`,
 * `oz-gliederung`), the same the tab „Ablage“ and the table's „Gliederung“ open.
 * The arrows move between the entries, Escape closes and gives the focus back to the button.
 */
function ProjectMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hasProject = useStore((s) => s.project !== null);
  const canUndo = useStore((s) => s.canUndoLv());
  const canRedo = useStore((s) => s.canRedoLv());
  const editing = useSyncExternalStore(frameGrid.view.subscribe, () => frameGrid.view.getState().editing !== null);
  useUndoKeys();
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
      <button ref={button} type="button" className="fr-menu-knopf" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {T.menu.button} <span aria-hidden="true">▾</span>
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
          <button
            type="button"
            role="menuitem"
            data-frame-menu-item="speichern"
            disabled={!hasProject}
            title={hasProject ? undefined : T.menu.noProject}
            onClick={run(() => void saveFromMenu())}
          >
            {T.menu.save}
          </button>
          <hr className="fr-menu-linie" />
          <button
            type="button"
            role="menuitem"
            data-frame-menu-item="rueckgaengig"
            aria-keyshortcuts="Control+Z"
            disabled={!canUndo || editing}
            title={editing && canUndo ? T.menu.cellOpen : T.menu.undoKey}
            onClick={run(() => undoFromMenu('zurueck'))}
          >
            {T.menu.undo}
          </button>
          <button
            type="button"
            role="menuitem"
            data-frame-menu-item="wiederholen"
            aria-keyshortcuts="Control+Y Control+Shift+Z"
            disabled={!canRedo || editing}
            title={editing && canRedo ? T.menu.cellOpen : T.menu.redoKey}
            onClick={run(() => undoFromMenu('vor'))}
          >
            {T.menu.redo}
          </button>
          <hr className="fr-menu-linie" />
          <button
            type="button"
            role="menuitem"
            data-frame-menu-item="projektordner"
            disabled={!hasProject}
            title={hasProject ? undefined : T.menu.noProject}
            onClick={run(() => openPageFromTop('ablage'))}
          >
            {T.menu.folder}
          </button>
          <button
            type="button"
            role="menuitem"
            data-frame-menu-item="gliederung"
            disabled={!hasProject}
            title={hasProject ? undefined : T.menu.noProject}
            onClick={run(() => openPageFromTop('oz-gliederung'))}
          >
            {T.menu.structure}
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
 * LV has none, nothing is opened: the bar shows its Workflows and the middle offers to add it.
 */
export function chooseTrade(trade: string): void {
  const stack = liveStack();
  if (!stack) return;
  const sp = useStack.getState();
  const r = tradeSwitch(stack, trade, { track: sp.activeTrack, node: sp.activeNode });
  if (r.kind === 'open') {
    navigate(r.target);
    return;
  }
  useFrame.getState().set({ missing: { trade, label: r.label, target: r.target, offered: phaseOffered(r.phase) } });
}

/** A Workflow tab: through the one navigation; the LV-Erstellung goes back to the node open last there. */
function chooseTab(t: NavTab, onShown: () => void): void {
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
 * The open LV's name with „▾“ (for a project-wide Workflow the LV last looked at, as `switches`
 * decides). The list: a search field (focused), every LV of the project in its order, the open one
 * `aria-current` and marked by a tick, an LV whose Workflows need work with its count; at the end
 * „Neues LV“ (`createTrade`, the session's one way to add a Gewerk). Arrows move, Enter opens, Escape
 * closes and gives the focus back.
 */
function LvSwitch({ nav }: { nav: NavModel }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [naming, setNaming] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setNaming(null);
  }, []);
  useAway(open, root, button, close);
  const current = nav.trade;
  if (!current) return null;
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
    if (!g.active || useFrame.getState().missing) chooseTrade(g.id);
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
    if (made) chooseTrade(made.id);
  };
  const toggle = () => {
    setQuery('');
    setAt(Math.max(0, nav.trades.findIndex((g) => g.active)));
    setNaming(null);
    setOpen(!open);
  };
  return (
    <div className="fr-lv" ref={root} data-frame-lv="">
      <button ref={button} type="button" className="fr-oben-knopf" data-frame-lv-button="" aria-haspopup="listbox" aria-expanded={open} title={T.lv.tip(current.name)} onClick={toggle}>
        <span data-frame-lv-name="">{current.name}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open ? (
        <div className="fr-lv-liste" data-frame-lv-list="" style={{ left: Math.round(button.current?.getBoundingClientRect().left ?? 14) }}>
          {naming === null ? (
            <input
              // biome-ignore lint/a11y/noAutofocus: the list was opened on purpose; the search is its first step
              autoFocus
              type="search"
              data-frame-lv-search=""
              aria-label={T.lv.search}
              placeholder={T.lv.search}
              aria-controls="fr-lv-optionen"
              aria-activedescendant={`fr-lv-${at}`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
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
          {missing.length === 0 ? (
            <button type="button" role="menuitem" disabled data-frame-add-workflow-none="">
              {held ? T.beta.plusNone : T.add.none}
            </button>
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
 * The order of giving way: the right of the bar gives way before a tab is cut — 1. the
 * search keeps its sign, 2. the switches their letter, 3. „Hinweise“ its short form (step 3: the button
 * „Offene Punkte“ is gone, its tab is the one place). The media queries of frame.css do this by the
 * window's width; how wide the tabs are, CSS cannot know, so here the smallest step is chosen at which every tab fits at its full name (measured with the
 * tab's own font). Only then the tabs shrink and overflow
 * (`TopTabs`), and last the LV's name is cut.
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
      // A tab: its name, 2 × 10 px padding, the sign of work with its 5 px gap, 9 px before a new phase; 2 px between tabs.
      // A Workflow is an index card: 6 px more padding and its two edges.
      const list = now.current;
      const need =
        list.reduce(
          (sum, t) =>
            sum + width(t.label, t.active) + 20 + (t.projektweit ? 0 : 8) + (t.needsWork ? width(TOP_TABS_WORDS.work.sign, true) + 5 : 0) + (t.groupStart ? 9 : 0),
          0,
        ) +
        2 * Math.max(0, list.length - 1) +
        plus +
        4;
      for (const step of ['0', '1', '2', '3']) {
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

/** The right of the top bar: „Hinweise“ and the search („Offene Punkte“ is a tab). */
function TopEnd() {
  return (
    <>
      {/* „Beta“ with the version, a word in the bar, not a colour. */}
      {betaCutOn() ? (
        <span className="fr-beta" data-frame-beta="" title={T.beta.markTip}>
          {T.beta.mark(LV_STUDIO_VERSION)}
        </span>
      ) : null}
      <Notices words={NOTICES_WORDS} />
      <button
        type="button"
        className="fr-suche"
        data-frame-search=""
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K"
        title={T.top.searchTip}
        onClick={() => useFrame.getState().set({ palette: true })}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <circle cx="7" cy="7" r="4.25" />
          <path d="M10.2 10.2 13.5 13.5" />
        </svg>
        <span data-frame-search-word="">{T.top.search}</span>
        <kbd>{T.top.searchKey}</kbd>
      </button>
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
    <button type="button" data-frame-theme-button="" aria-pressed={dark} aria-label={T.top.toDark} title={dark ? T.top.toLight : T.top.toDark} onClick={press}>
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

/** Light or dark on `<html>`, where the frame's custom properties live; taken away when the frame goes. */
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
 * „Stationen | Kategorie“ in the title line of „Stationen“: two buttons, the pressed one by weight and
 * a line (not colour alone); the choice is remembered in this browser.
 */
function StationsViewButtons() {
  const view = useFrame((u) => u.stationsView);
  return (
    <span role="group" aria-label={T.stationsView.group} data-frame-stations-view="">
      {(['stationen', 'kategorie'] as const).map((v) => (
        <button key={v} type="button" data-frame-stations-view-button={v} aria-pressed={view === v} onClick={() => setStationsView(v)}>
          {T.stationsView[v]}
        </button>
      ))}
    </span>
  );
}

/* ---------- the middle ---------- */

/** The LV grid of a station whose page is the LV (`LvStationPage` puts it there). */
function lvGridOf(): ReactNode {
  return <LvGrid grid={frameGrid} />;
}

/** A tool page, or a station of a track that is not the LV track. */
function PageInMiddle({ id, onBack }: { id: string; onBack: () => void }) {
  const title = PAGES.find((p) => p.id === id)?.text ?? id;
  // A page opened from the top bar or the menu goes back to the table.
  const fromTop = (TOP_PAGES as readonly string[]).includes(id);
  return (
    <div data-frame-page={id}>
      <button type="button" className="fr-k fr-k-link" data-frame-page-back="" onClick={fromTop ? backToTable : onBack}>
        {fromTop ? T.backToTable : T.back}
      </button>
      <SharedPage id={id} title={title} table={frameGrid.table} toLv={onBack} onClose={onBack} />
    </div>
  );
}

function Middle() {
  const nav = useNavigation();
  const page = useFrame((u) => u.page);
  const station = useFrame((u) => u.station);
  const missing = useFrame((u) => u.missing);
  const back = () => useFrame.getState().set({ page: null });
  if (missing) return <MissingWorkflow missing={missing} />;
  if (page === 'ablage') return <Documents page />;
  if (page) return <PageInMiddle id={page} onBack={back} />;
  const active = nav?.active ?? null;
  // A Spur that is not the LV-Erstellung (Vergabe, Bau, project-wide): its page, if it has one.
  if (active && !active.node && active.phase !== 'lv-erstellung') {
    const other = pageForStation(active.phase, station);
    // Grundlagen is project-wide: what is loaded are the LVs' inputs, not its own track's
    // sources — so its room-list station, and a station without a page, show the page „Unterlagen“.
    if (active.phase === 'grundlagen' && (other === 'quellen' || !other)) return <Documents />;
    if (other) return <PageInMiddle id={other} onBack={back} />;
    return <p className="fr-hinweis">{T.notYet.track}</p>;
  }
  return <LvStationPage lvGrid={lvGridOf()} table={frameGrid.table} toLv={back} />;
}

/** Without a project: new, open, the examples. The full start page comes later. */
/**
 * The start page. No „Beispiel Lindenhof“ (`loadDemo`, an old state without Workflows; `?demo=1`
 * stays for tests); only the examples this build bundles, in the Beta only those not marked
 * `beta: false`.
 */
function Empty() {
  const examples = examplesOffered(BEISPIEL_DATEIEN, betaCutOn());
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
      </div>
      <ul className="fr-beispiele">
        {examples.map((b) => (
          <li key={b.id}>
            <button type="button" className="fr-k fr-k-link" onClick={() => void loadExampleFiles(b.id, BEISPIEL_DATEIEN)}>
              {b.name}
            </button>{' '}
            <span className="fr-leise">{b.shows}</span>
          </li>
        ))}
      </ul>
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

function Frame() {
  const project = useStore((s) => s.project);
  const stack = useStack((s) => s.stack);
  const said = useFrame((u) => u.said);
  const legend = useFrame((u) => u.legend);
  const stationsView = useFrame((u) => u.stationsView);
  const dock = useDock({ storageKey: DOCK_KEY, config: FRAME_DOCK, words: DOCK_WORDS });
  dockNow = dock;
  useCursorSelects(frameGrid.table);
  useFrameKeys();
  useSelectionFollowsWorkflow();
  const station = useFrame((u) => u.station);
  const open = project !== null && stack !== null;
  const workflowName = useWorkflowName();
  const shownNav = useShownNavigation();
  useLastNode();
  // Docked at the top or the bottom: two rows; at a side or floating: one vertical list.
  const stationsAt = dock.arrangement.windows[STATIONS_WINDOW_ID]?.place;
  const orientation = stationsAt === 'top' || stationsAt === 'bottom' ? 'row' : 'column';
  const windows = [
    {
      id: STATIONS_WINDOW_ID,
      // The window's title is the Workflow's name; its switch in the top bar says „Stationen“.
      title: (open ? workflowName : null) ?? T.windows.stationen,
      switchLabel: T.windows.stationen,
      switchShort: T.windowsShort.stationen,
      bar: <StationsViewButtons />,
      // Without a project the list says „Kein LV geöffnet“ (TAB_WORDS.noWorkflows).
      content: <TabStrip words={TAB_WORDS} narrow={dock.narrow} orientation={orientation} view={stationsView} currentStep={station} onWorkflow={(w) => void chooseStation(w)} />,
    },
    {
      id: TRANSIT_WINDOW_ID,
      title: T.windows.fahrplan,
      switchShort: T.windowsShort.fahrplan,
      bar: <LegendButton />,
      content: (
        <NetMapView legend={legend} onStation={(track) => void openWorkflow(track, T.occasion).then(() => dock.show(KIT_WINDOW_ID))} />
      ),
    },
    {
      id: KIT_WINDOW_ID,
      title: T.windows.baukasten,
      switchShort: T.windowsShort.baukasten,
      content: (
        // The scope of the shared node-mark rules (kit-window.css); it draws nothing itself.
        <div data-kit-window="">
          {/* A node clicked is shown in „Eigenschaften“, which opens if it is closed: the one place for its settings.
              B5: fixed columns in „Baustein hinzufügen“, a click on a port opens it filtered, „+ Baustein“, and the
              docked bar „Eigenschaften im Baukasten“ (while it is open, a click here stays here). */}
          <KitGraph onPage={(id) => navigate({ kind: 'werkzeug', id })} onSelect={() => dock.show(PROPERTIES_WINDOW_ID)} columns portOpensDialog addButton sidebar />
        </div>
      ),
    },
    { id: PROPERTIES_WINDOW_ID, title: T.windows.eigenschaften, switchShort: T.windowsShort.eigenschaften, content: <FrameProperties /> },
  ];
  return (
    <>
      <DockFrame
        dock={dock}
        windows={windows}
        brand={
          <>
            <ProjectMenu />
            {open && shownNav ? <LvSwitch nav={shownNav} /> : null}
            {open && shownNav ? <WorkflowTabsInBar nav={shownNav} onShown={() => dock.show(STATIONS_WINDOW_ID)} /> : null}
          </>
        }
        end={<TopEnd />}
        tail={<ThemeButton />}
        middle={open ? <Middle /> : <Empty />}
        status={<StatusLine table={frameGrid.table} words={STATUS_WORDS} narrow={dock.narrow} message={said} end={<ExampleWord />} />}
        onMessage={say}
      />
      <Messages />
      <Palette />
      <MenuWindows />
      <FilePreviewWindows />
    </>
  );
}

export function FrameLayout({ search = '' }: { search?: string }) {
  useSession();
  useThemeOnRoot(search);
  useEffect(() => setNavigator(frameNavigator), []);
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
