/**
 * The frame's function inventory: every function a planner can reach in the frame today, where it is
 * reachable now (`today`), where it is to stand (`target`), and the step of the rebuild that moves it
 * (`step`, null when it stays where it is).
 *
 * `inventory.test.tsx` renders the frame with the Lindenhof example and finds every entry at its
 * `today` place, so a rebuild cannot lose a function silently. The rule:
 *
 * - An entry may change its place: then its `today` (and `target` or `step`, if they change) change
 *   in the same commit as the code that moves it.
 * - An entry is removed only with the maintainer's word, recorded beside the entry's removal in the
 *   commit message.
 * - A new function gets a new entry. The list may grow; its length is not tested.
 *
 * Plain data. Names are German, as the planner sees them; ids are stable kebab-case.
 */

/** Where a function is reachable in the frame today. */
export type Region =
  | 'top-bar'
  | 'rail-left'
  | 'rail-right'
  | 'window-title'
  | 'stations'
  | 'fahrplan'
  | 'baukasten'
  | 'eigenschaften'
  | 'lv-toolbar'
  | 'lv-grid'
  | 'status-line'
  | 'menu'
  | 'palette'
  | 'keys'
  | 'page'
  | 'start'
  | 'preview';

/** Where the function is to stand after the rebuild. */
export type TargetRegion =
  | 'top-bar'
  | 'rail-left'
  | 'rail-right'
  | 'window-head'
  | 'middle'
  | 'table-head'
  | 'eigenschaften'
  | 'einstellungen'
  | 'menu-burger'
  | 'context-menu'
  | 'status-bar'
  | 'palette'
  | 'keys'
  | 'left-window'
  | 'baukasten'
  | 'fahrplan';

/**
 * The step of the rebuild that moves a function: `look` the look (tokens, type), `frame` the top bar,
 * the two side rails and the status bar, `windows` the window heads, docking and the middle, `left`
 * the windows of the left rail, `table` the LV table, its head, the Eigenschaften and the settings,
 * `kit` the Baukasten and the file previews, `skins` the skins.
 */
export type Step = 'look' | 'frame' | 'windows' | 'left' | 'table' | 'kit' | 'skins';

/**
 * What the frame must show before an entry can be found, in the order the test goes through them:
 * `empty` no project open; `start` the Lindenhof example loaded; `lv` the main LV's grid in the
 * middle; `row` a position under the cursor (its details in „Eigenschaften“); `baum` the grid in the
 * view „Baum“; `kit` the Baukasten window open; `node` a Baustein chosen in the Baukasten.
 */
export type Stage = 'empty' | 'start' | 'lv' | 'row' | 'baum' | 'kit' | 'node';

/** A step before looking: a click (a selector), or a double-click. */
export type Opener = string | { dblclick: string };

/** An element in the rendered frame, after the stage and the openers (clicked in order). */
export interface ElementFinder {
  stage: Stage;
  selector: string;
  open?: readonly Opener[];
}

/**
 * A key. `scope` is the element that takes it (found at `stage`); `checkedIn` the test file (from
 * the repository root) that presses it and checks its effect, `probe` a line of that file that does.
 */
export interface KeyFinder {
  keys: string;
  stage: Stage;
  scope: string;
  checkedIn: string;
  probe: string;
}

/**
 * A function this test cannot reach in its one setup (another state, a narrow window), checked by
 * another test file: `checkedIn` (from the repository root) contains `probe`.
 */
export interface ElsewhereFinder {
  checkedIn: string;
  probe: string;
}

export type Finder = ElementFinder | KeyFinder | ElsewhereFinder;

export interface InventoryEntry {
  /** kebab-case, stable. */
  id: string;
  /** German, as the planner sees it. */
  name: string;
  /** Where it is reachable now, or why the frame cannot show it in this test. */
  today: { region: Region; find: Finder } | { gap: string };
  /** Where it is to stand. */
  target: TargetRegion;
  /** The step that moves it; null: it stays. */
  step: Step | null;
}

const MENU = '[data-frame-menu] > button';
const PLUS = '[data-frame-add-workflow-button]';
const NOTICES = '[data-rail="right"] [data-notices-button]';
const RAIL = (id: string) => `[data-rail-item="${id}"]`;
const GRID = '[data-dock-middle] [data-lv-grid]';
/** The table's head: in the head of the middle. */
const BAR = '[data-dock-middle-head] [data-lv-grid-bar]';
const ELSE = (checkedIn: string, probe: string) => ({ checkedIn, probe });
const KIT = '[data-dock-middle] [data-frame-kit]';
const PROPS = '[data-window="eigenschaften"]';
const STATIONS = '[data-window="stationen"]';
const FAHRPLAN = '[data-window="fahrplan"]';
const TABLE = `${GRID} [data-lv-grid-table]`;

const at = (stage: Stage, selector: string, open?: readonly Opener[]): ElementFinder =>
  open ? { stage, selector, open } : { stage, selector };

export const FRAME_INVENTORY: readonly InventoryEntry[] = [
  /* ---------- the top bar ---------- */
  {
    id: 'menu',
    name: 'Menü ☰',
    today: { region: 'top-bar', find: at('start', MENU) },
    target: 'top-bar',
    step: 'frame',
  },
  {
    id: 'lv-switch',
    name: 'LV (VE) wählen',
    // In the Projekt-Browser; the LV list in ☰ stays until the slim menu.
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-browser-ve="' } },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'lv-search',
    name: 'LV suchen',
    // The LV list with its search: from the lens in the head of the Projekt-Browser.
    today: { region: 'rail-left', find: ELSE('apps/frame/src/functions.test.tsx', 'data-frame-lv-search-open') },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'lv-new',
    name: 'Neues LV (+ VE)',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-browser-add-ve]' } },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'workflow-tab',
    name: 'Workflow-Reiter',
    today: { region: 'top-bar', find: at('start', '[data-top-tabs-list] [data-top-tab="lv-erstellung"]') },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'workflow-tabs-more',
    name: 'Weitere Workflows (»)',
    today: {
      region: 'top-bar',
      find: {
        checkedIn: 'apps/gemeinsam/src/dock/top-tabs.test.tsx',
        probe: 'data-top-tabs-more-button',
      },
    },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'tab-dateien',
    name: 'Fenster „Dateien“ ein/aus',
    today: { region: 'rail-left', find: at('start', RAIL('dateien')) },
    target: 'rail-left',
    step: 'frame',
  },
  {
    id: 'dateien-reiter',
    // KA3: one list, the Ablage; the tab „Im Projekt“ went.
    name: 'Dateien: Ablage',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-frame-files] [data-loaded-stands]' } },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'fenster-projekte',
    name: 'Fenster „Projekte“ ein/aus',
    today: { region: 'rail-left', find: at('start', RAIL('projekte')) },
    target: 'rail-left',
    step: 'left',
  },
  {
    id: 'projekt-kurzinfos',
    name: 'Kurzinfos des Projekts (Projekte)',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-project-fact="phases"]' } },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'fenster-projekt',
    name: 'Projekt-Browser ein/aus',
    today: { region: 'rail-left', find: at('start', RAIL('projekt')) },
    target: 'rail-left',
    step: 'left',
  },
  {
    id: 'browser-ordnung',
    name: 'Projekt-Browser nach AVA | nach VE',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-browser-order-switch] > button' } },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'browser-workflow',
    name: 'Workflow aus dem Projekt-Browser öffnen',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-browser-workflow="grundlagen"]' } },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'browser-phase',
    name: 'Workflow einer Phase zuordnen (Eigenschaften → Phase)',
    today: { region: 'eigenschaften', find: at('start', `${PROPS} [data-properties-workflow="phase"] select`) },
    target: 'eigenschaften',
    step: null,
  },
  {
    id: 'workflow-phase-sperren',
    name: 'Phase eines Workflows sperren / entsperren (Schloss)',
    today: { region: 'eigenschaften', find: at('start', `${PROPS} [data-properties-phase-lock]`) },
    target: 'eigenschaften',
    step: null,
  },
  {
    id: 'tab-offene-punkte',
    name: 'Fenster „Offene Punkte“ ein/aus',
    today: { region: 'rail-left', find: at('start', RAIL('offene-punkte')) },
    target: 'rail-left',
    step: 'frame',
  },
  {
    id: 'offene-punkte-tabelle',
    name: 'Offene Punkte als Tabelle (in der Mitte)',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-item-panel-table]' } },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'workflow-add',
    name: 'Workflow hinzufügen (+)',
    today: { region: 'top-bar', find: at('start', PLUS) },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'workflow-add-kind',
    name: 'Workflow hinzufügen: Vergabe, Abrechnung',
    today: { region: 'menu', find: at('start', '[data-frame-add-workflow-item]', [PLUS]) },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'workflow-add-palette',
    name: 'Workflow hinzufügen: aus der Palette',
    today: {
      region: 'menu',
      find: {
        checkedIn: 'apps/frame/src/plus-load.test.tsx',
        probe: 'data-frame-add-workflow-palette',
      },
    },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'workflow-add-file',
    name: 'Workflow hinzufügen: aus Datei laden …',
    today: { region: 'menu', find: at('start', '[data-frame-add-workflow-file]', [PLUS]) },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'hinweise',
    name: 'Hinweise',
    today: { region: 'rail-right', find: at('start', NOTICES) },
    target: 'rail-right',
    step: 'frame',
  },
  {
    id: 'hinweis-oeffnen',
    name: 'Hinweis öffnen (zur Stelle springen)',
    today: { region: 'rail-right', find: at('start', '[data-notices-list] [data-notice] button', [NOTICES]) },
    target: 'rail-right',
    step: 'frame',
  },
  {
    id: 'hinweise-andere-workflows',
    name: 'Hinweise anderer Workflows',
    today: {
      region: 'rail-right',
      find: { checkedIn: 'apps/frame/src/workflow-change.test.tsx', probe: 'data-notices-other' },
    },
    target: 'rail-right',
    step: 'frame',
  },
  {
    id: 'suche',
    name: 'Suchen und Befehle',
    today: { region: 'rail-right', find: at('start', RAIL('suche')) },
    target: 'rail-right',
    step: 'frame',
  },
  {
    id: 'fenster-stationen',
    name: 'Fenster „Workflow“ (Stationen) ein/aus',
    today: { region: 'rail-left', find: at('start', '[data-rail="left"] [data-dock-toggle="stationen"]') },
    target: 'rail-left',
    step: 'frame',
  },
  {
    id: 'fenster-fahrplan',
    name: 'Fahrplan ein/aus',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-dock-toggle="fahrplan"]') },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'fenster-baukasten',
    name: 'Baukasten in der Mitte ein/aus',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-dock-toggle="baukasten"]') },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'fenster-eigenschaften',
    name: 'Fenster „Eigenschaften“ ein/aus',
    today: { region: 'rail-right', find: at('start', '[data-rail="right"] [data-dock-toggle="eigenschaften"]') },
    target: 'rail-right',
    step: 'frame',
  },
  {
    id: 'fenster-gliederung',
    name: 'Fenster „Gliederung“ ein/aus',
    today: { region: 'rail-right', find: at('start', '[data-rail="right"] [data-dock-toggle="gliederung"]') },
    target: 'rail-right',
    step: 'windows',
  },
  {
    id: 'gliederung-sprung',
    name: 'Gliederung: Titel oder Position in der Tabelle zeigen',
    today: { region: 'window-title', find: at('lv', '[data-window="gliederung"] [data-lv-outline-jump]') },
    target: 'rail-right',
    step: 'windows',
  },
  {
    id: 'hell-dunkel',
    name: 'Hell / Dunkel',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-frame-theme-button]') },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'vollbild',
    name: 'Vollbild',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-dock-fullscreen]') },
    target: 'top-bar',
    step: null,
  },
  {
    id: 'beta-marke',
    name: 'Beta mit Version',
    today: {
      region: 'status-line',
      find: { checkedIn: 'apps/frame/src/beta.test.tsx', probe: 'data-frame-beta' },
    },
    target: 'status-bar',
    step: 'frame',
  },

  /* ---------- the two side rails ---------- */
  {
    id: 'leiste-ausklappen',
    name: 'Leisten ausklappen / einklappen',
    today: { region: 'rail-left', find: at('start', '[data-rail="left"] [data-rail-expand]') },
    target: 'rail-left',
    step: null,
  },
  {
    id: 'fenster-verlauf',
    name: 'Fenster „Verlauf“ (Rückgängig-Schritte) ein/aus',
    today: { region: 'rail-right', find: at('start', '[data-rail="right"] [data-dock-toggle="verlauf"]') },
    target: 'rail-right',
    step: null,
  },
  {
    id: 'info',
    name: 'Info (Über LV-Studio)',
    today: { region: 'rail-right', find: at('start', RAIL('info')) },
    target: 'rail-right',
    step: null,
  },
  {
    id: 'pdf-werkzeug',
    name: 'PDF-Werkzeug in der Mitte (ansehen, messen, markieren)',
    today: { region: 'rail-right', find: at('start', RAIL('pdf-werkzeug')) },
    target: 'rail-right',
    step: null,
  },
  {
    id: 'wandler',
    name: 'Wandler in der Mitte (Dateien umformen)',
    today: { region: 'rail-right', find: at('start', RAIL('wandler')) },
    target: 'rail-right',
    step: null,
  },

  /* ---------- the menu ☰ ---------- */
  {
    id: 'neues-projekt',
    name: 'Neues Projekt',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="neu"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
  },
  {
    id: 'projekt-oeffnen',
    name: 'Projekt öffnen …',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="oeffnen"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
  },
  {
    id: 'speichern',
    name: 'Speichern',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-frame-action="speichern"]') },
    target: 'top-bar',
    step: 'frame',
  },
  {
    id: 'rueckgaengig',
    name: 'Rückgängig',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-frame-action="rueckgaengig"]') },
    target: 'top-bar',
    step: 'frame',
  },
  {
    id: 'wiederholen',
    name: 'Wiederholen',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-frame-action="wiederholen"]') },
    target: 'top-bar',
    step: 'frame',
  },
  {
    id: 'projektordner',
    name: 'Projektordner (Dateien → Ablage)',
    today: { region: 'rail-left', find: ELSE('apps/frame/src/functions.test.tsx', '[data-frame-files] [data-ablage]') },
    target: 'rail-left',
    step: 'left',
  },
  {
    id: 'gliederung-nummerierung',
    name: 'Gliederung und Nummerierung (Eigenschaften der Tabelle)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/menu.test.tsx', '[data-properties-kind="table"] [data-gliederung]') },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'ueber',
    name: 'Über LV-Studio',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="ueber"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
  },

  /* ---------- the palette and the keys of the frame ---------- */
  {
    id: 'befehlspalette',
    name: 'Befehlspalette',
    today: {
      region: 'palette',
      find: at('start', '[data-frame-palette] [data-befehlspalette]', [RAIL('suche')]),
    },
    target: 'palette',
    step: null,
  },
  {
    id: 'taste-palette',
    name: 'Strg+K: Suchen und Befehle',
    today: {
      region: 'keys',
      find: {
        keys: 'Control+K',
        stage: 'start',
        scope: '[data-rail-item="suche"][aria-keyshortcuts="Control+K"]',
        checkedIn: 'apps/frame/src/functions.test.tsx',
        probe: "key: 'k', ctrlKey: true",
      },
    },
    target: 'keys',
    step: null,
  },
  {
    id: 'taste-rueckgaengig',
    name: 'Strg+Z / Strg+Y: Rückgängig, Wiederholen',
    today: {
      region: 'keys',
      find: {
        keys: 'Control+Z Control+Y',
        stage: 'start',
        scope: '[data-dock-frame]',
        checkedIn: 'apps/frame/src/menu.test.tsx',
        probe: "key: 'z', ctrlKey: true",
      },
    },
    target: 'keys',
    step: null,
  },
  {
    id: 'taste-escape',
    name: 'Esc schließt Palette, Listen und Legende',
    today: {
      region: 'keys',
      find: {
        keys: 'Escape',
        stage: 'start',
        scope: '[data-dock-frame]',
        checkedIn: 'apps/frame/src/functions.test.tsx',
        probe: "fireEvent.keyDown(document, { key: 'Escape' })",
      },
    },
    target: 'keys',
    step: null,
  },

  /* ---------- window title lines (the dock) ---------- */
  {
    id: 'fenster-gross',
    name: 'Fenster groß',
    today: { region: 'window-title', find: at('start', `${FAHRPLAN} [data-dock-large]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'andocken-links',
    name: 'Links andocken',
    today: { region: 'window-title', find: at('start', `${STATIONS} [data-dock-to="left"]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'andocken-unten',
    name: 'Unten andocken',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-dock-to="bottom"]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'andocken-rechts',
    name: 'Rechts andocken',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-dock-to="right"]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'schwebend',
    name: 'Schwebend',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-dock-to="float"]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'eigenes-fenster',
    name: 'In eigenem Fenster (⧉)',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-window-popout]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'fenster-sperre',
    name: 'Andocken sperren (das nächste Fenster stapelt sich darunter)',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-window-buttons] [data-dock-lock]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'mitte-vollbild',
    name: 'Vollbild der Mitte (Tabelle, Baukasten)',
    today: { region: 'window-title', find: at('start', '[data-dock-middle-head] [data-dock-middle-full]') },
    target: 'middle',
    step: 'windows',
  },
  {
    id: 'links-ueber-mitte',
    name: 'Fenster links über der Mitte oder daneben',
    today: { gap: 'Die Einstellung hat noch keinen Schalter: er kommt mit dem Fenster „Einstellungen“ (Programm, Layout).' },
    target: 'einstellungen',
    step: 'table',
  },
  {
    id: 'fenster-schliessen',
    name: 'Fenster schließen',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-window-close]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'fuge-ziehen',
    name: 'Fensterbreite ziehen',
    today: { region: 'window-title', find: at('start', '[data-dock-grip="left"]') },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'fuge-teilen',
    name: 'Fenster im Bereich teilen',
    today: {
      region: 'window-title',
      find: { checkedIn: 'apps/gemeinsam/src/dock/dock-frame.test.tsx', probe: 'data-dock-split' },
    },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'fenster-zuklappen',
    name: 'Fenster einer Seitenspalte auf- und zuklappen (Pfeil im Kopf)',
    today: { region: 'window-title', find: at('start', `${STATIONS} [data-window-bar] > [data-window-fold]`) },
    target: 'window-head',
    step: null,
  },
  {
    id: 'fahrplan-legende',
    name: 'Legende des Fahrplans',
    today: {
      region: 'window-title',
      find: at('start', `${FAHRPLAN} [data-window-tools] [data-frame-legend-button]`),
    },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'fahrplan-einpassen',
    name: 'Fahrplan einpassen (auch kleiner als 60 %)',
    today: {
      region: 'window-title',
      find: at('start', `${FAHRPLAN} [data-window-tools] [data-frame-fit-button]`),
    },
    target: 'window-head',
    step: null,
  },

  /* ---------- the window „Stationen“ ---------- */
  {
    id: 'stationen-ansicht',
    name: 'Sortierung Reihenfolge | Bausteinart | Datenart',
    today: { region: 'stations', find: at('start', `${STATIONS} [data-frame-stations-view]`) },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'station-oeffnen',
    name: 'Station öffnen',
    today: {
      region: 'stations',
      find: at('start', `${STATIONS} [data-workflow-item] [data-workflow-tab]`),
    },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'baustein-oeffnen',
    name: 'Baustein der Station öffnen',
    today: {
      region: 'stations',
      find: at('start', `${STATIONS} [data-workflow-item][data-open] [data-lv-station]`),
    },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'stationen-datenart',
    name: 'Bausteine nach Datenart',
    today: { region: 'stations', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-tab-view="datenart"]' } },
    target: 'left-window',
    step: 'left',
  },
  {
    id: 'stationen-kategorie',
    name: 'Bausteine nach Bausteinart',
    today: {
      region: 'stations',
      find: at('start', `${STATIONS} [data-tab-view="kategorie"] [data-lv-station]`, [
        `${STATIONS} [data-frame-stations-view-button="kategorie"]`,
      ]),
    },
    target: 'left-window',
    step: 'left',
  },

  /* ---------- the Fahrplan ---------- */
  {
    id: 'fahrplan-station',
    name: 'Fahrplan: Station öffnen',
    today: { region: 'fahrplan', find: at('start', `${FAHRPLAN} [data-transit-map] [data-stop]`) },
    target: 'fahrplan',
    step: null,
  },
  {
    id: 'fahrplan-ebene',
    name: 'Fahrplan: Ebene (Projekt › VE › Workflow)',
    today: { region: 'fahrplan', find: at('start', `${FAHRPLAN} [data-net-level] [data-net-level-step="workflow"]`) },
    target: 'fahrplan',
    step: null,
  },

  /* ---------- the status line ---------- */
  {
    id: 'status-ort',
    name: 'Ort (VE · LP; Projekt › LV › Station als Tooltip)',
    today: {
      region: 'status-line',
      find: at('start', '[data-status-line] [data-status-part="ort"]'),
    },
    target: 'status-bar',
    step: 'frame',
  },
  {
    id: 'status-zustand',
    name: 'Zustand der Station',
    today: {
      region: 'status-line',
      find: at('lv', '[data-status-line] [data-status-part="zustand"]'),
    },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'status-summe',
    name: 'Summe netto (Summenzeile der Tabelle)',
    today: {
      region: 'lv-grid',
      find: at('lv', `${GRID} tr[data-lv-grid-row="summe"] td[data-lv-grid-cell="summe"]`),
    },
    target: 'middle',
    step: 'table',
  },
  {
    id: 'status-offen',
    name: 'offen: ohne Menge, ohne Preis, Prüfmarken (Hinweise; Lücken in der Summenzeile)',
    today: {
      region: 'rail-right',
      find: at('lv', NOTICES),
    },
    target: 'left-window',
    step: 'table',
  },
  {
    id: 'status-meldung',
    name: 'Meldung der letzten Aktion',
    today: { region: 'status-line', find: at('start', '[data-status-line] [data-status-said]') },
    target: 'status-bar',
    step: 'frame',
  },
  {
    id: 'beispiel-oberflaeche',
    name: 'Beispiel-Oberfläche',
    today: {
      region: 'status-line',
      find: at('start', '[data-status-line] [data-status-part="ende"] [data-frame-example]'),
    },
    target: 'status-bar',
    step: 'frame',
  },
  {
    id: 'status-mehr',
    name: 'Statuszeile: mehr',
    today: {
      gap: 'only in a narrow window (the status line folds its parts behind „mehr“); jsdom draws the wide line here',
    },
    target: 'status-bar',
    step: 'frame',
  },

  /* ---------- the LV table's toolbar ---------- */
  {
    id: 'ansicht-tabelle',
    name: 'Ansicht Tabelle',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-view-button="tabelle"]`) },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'ansicht-baum',
    name: 'Ansicht Baum',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-view-button="baum"]`) },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'langtext-spalte',
    name: 'Langtext (Spalte)',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-long-column]`) },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'langtexte-auf',
    name: 'Langtexte auf / zu',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-all-long]`) },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'titelansicht',
    name: 'Ein- und Ausklappen in Stufen (statt der drei Titelansichten)',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-fold-step]`) },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'gliederung-symbol',
    name: 'Gliederung (Titel, OZ-Maske, neu nummerieren): Eigenschaften der Tabelle',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "toEqual({ kind: 'table' })") },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'titel-davor',
    name: 'Titel davor',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-insert-button="before"]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'context-menu',
    step: 'table',
  },
  {
    id: 'titel-danach',
    name: 'Titel danach',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-insert-button="after"]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'context-menu',
    step: 'table',
  },
  {
    id: 'untertitel',
    name: 'Untertitel',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-insert-button="sub"]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'context-menu',
    step: 'table',
  },
  {
    // Was „Feiner einstellen“ in Einstellungen → Darstellung, in pixels with − and + (07.12.2026: a setting of the table).
    id: 'zeilenhoehe',
    name: 'Zeilenhöhe kompakt / normal / weit (Eigenschaften der Tabelle → Darstellung)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "steps('row').map((b) => b.textContent)") },
    target: 'eigenschaften',
    step: null,
  },
  {
    id: 'schriftgroesse',
    name: 'Schriftgröße klein / normal / groß (Eigenschaften der Tabelle → Darstellung)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "steps('text').map((b) => b.textContent)") },
    target: 'eigenschaften',
    step: null,
  },
  {
    id: 'eingabemodus',
    name: 'Eingabemodus',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-typing-button]`) },
    target: 'table-head',
    step: null,
  },
  {
    id: 'eingabemodus-beginnen',
    name: 'Eingabemodus beginnen (Menge/EP, nur fehlende/alle)',
    today: {
      region: 'lv-toolbar',
      find: at('lv', `${GRID} [data-lv-grid-typing-start]`, [
        `${BAR} [data-lv-grid-typing-button]`,
      ]),
    },
    target: 'table-head',
    step: null,
  },
  {
    id: 'entfallene-entfernen',
    name: 'Entfallene entfernen',
    today: {
      region: 'lv-toolbar',
      find: { checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx', probe: 'data-lv-grid-gone' },
    },
    target: 'context-menu',
    step: 'table',
  },
  {
    id: 'ansicht-liste',
    name: 'Ansicht Liste',
    today: { gap: 'Die Tabelle hat noch keine Ansicht „Liste“; der Kopf zeigt nur Tabelle und Baum, bis es sie gibt.' },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'ansicht-inhalt',
    name: 'Ansicht Inhalt',
    today: { gap: 'Die Tabelle hat noch keine Ansicht „Inhalt“; der Kopf zeigt nur Tabelle und Baum, bis es sie gibt.' },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'tabelle-filter',
    name: 'Filter der Tabelle',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-filter-button]`) },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'tabelle-suche',
    name: 'In der Tabelle suchen (Feld mit Lupe, Strg+F)',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-search] input`) },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'tabelle-spalte',
    name: 'Spalte einblenden (+ → Spalte …)',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-plus-column]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'tabelle-spalten-eigenschaften',
    name: 'Spalten zeigen oder ausblenden (Eigenschaften der Tabelle)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "propTab('spalten')") },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'eigenschaften-reiter',
    name: 'Eigenschaften der Position in Reitern (Position, Menge, Preis, Text)',
    today: { region: 'eigenschaften', find: at('row', '[data-window="eigenschaften"] [data-properties-tab="menge"]') },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'einstellungen',
    name: 'Einstellungen (Programm)',
    today: { region: 'rail-right', find: at('start', RAIL('einstellungen')) },
    target: 'rail-right',
    step: 'table',
  },
  {
    // Was the tab „Projekt“ of Einstellungen: the project's name above the Projekt-Browser selects it.
    id: 'projekt-phasen',
    name: 'Phasen des Projekts (Eigenschaften des Projekts)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/menu.test.tsx', '[data-properties-kind="project"] [data-properties-page]') },
    target: 'eigenschaften',
    step: null,
  },
  {
    // Was the tab „Vergabeeinheit“ of Einstellungen: a VE's line in the Projekt-Browser selects it.
    id: 've-eigenschaften',
    name: 'Name und Kostengruppe der VE (Eigenschaften der VE)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/menu.test.tsx', '[data-properties-ve="name"]') },
    target: 'eigenschaften',
    step: null,
  },
  {
    // Was the tab „Workflow“ of Einstellungen: with nothing selected „Eigenschaften“ shows the open Workflow.
    id: 'workflow-tabellen-gliederung',
    name: 'Gliederung der Tabelle aus den Eigenschaften des Workflows',
    today: { region: 'eigenschaften', find: at('start', `${PROPS} [data-settings-table-link]`) },
    target: 'eigenschaften',
    step: null,
  },
  {
    id: 'skin',
    name: 'Skin wählen: Standard, System OS, System MS, Architekt (Einstellungen → Darstellung)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/skins.test.tsx', "querySelector('[data-settings-skin] select')") },
    target: 'einstellungen',
    step: null,
  },
  {
    id: 'dichte',
    name: 'Dichte Kompakt / Komfort',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/menu.test.tsx', "lvs.frame.density") },
    target: 'einstellungen',
    step: 'table',
  },
  {
    id: 'einfuegen-erklaerung',
    name: 'Erklärungen im Fenster „Baustein einfügen“ an / aus (Einstellungen → Darstellung)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/kit-b5.test.tsx', 'CREATE_EXPLANATION_KEY') },
    target: 'einstellungen',
    step: null,
  },
  {
    id: 'logo',
    name: 'Logo unten in der linken Leiste (Platzhalter oder eigenes)',
    today: { region: 'rail-left', find: at('start', '[data-rail="left"] [data-rail-foot] [data-frame-logo]') },
    target: 'rail-left',
    step: null,
  },
  {
    // KA2.7: Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben and Preisdatenbank left the catalogue.
    id: 'eigene-einstellungen',
    name: 'Eigene Einstellungen öffnen: Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben, Preisdatenbank (Einstellungen)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/menu.test.tsx', '[data-settings-own]') },
    target: 'einstellungen',
    step: null,
  },
  {
    id: 'logo-eigenes',
    name: 'Eigenes Logo laden, Text daneben (Einstellungen → Benutzerdefiniert)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/logo.test.tsx', '[data-settings-logo-text] input') },
    target: 'einstellungen',
    step: null,
  },
  {
    id: 'logo-standard',
    name: 'Standard-Logo wiederherstellen',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/logo.test.tsx', '[data-settings-logo-reset]') },
    target: 'einstellungen',
    step: null,
  },
  {
    id: 'layout-zuruecksetzen',
    name: 'Layout zurücksetzen',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/menu.test.tsx', 'data-settings-reset') },
    target: 'einstellungen',
    step: 'table',
  },
  {
    id: 'speichern-unter',
    name: 'Speichern unter …',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="speichern-unter"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
  },
  {
    id: 'ablage-verknuepfen',
    name: 'Ablage verknüpfen …',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="ablage"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
  },
  {
    id: 'zuletzt-geoeffnet',
    name: 'Zuletzt geöffnet',
    today: { region: 'menu', find: at('start', '[data-frame-menu-recent]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
  },
  {
    id: 'pruefmarken',
    name: 'Prüfmarken hervorheben',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-marks-button]`) },
    target: 'table-head',
    step: null,
  },

  /* ---------- the LV table itself ---------- */
  {
    id: 'zelle-bearbeiten',
    name: 'Zelle bearbeiten',
    today: {
      region: 'lv-grid',
      find: at('lv', `${GRID} tr[data-lv-grid-row="position"] td[data-lv-grid-cell="qty"]`),
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'titel-auf-zu',
    name: 'Titel auf- und zuklappen',
    today: {
      region: 'lv-grid',
      find: at('lv', `${GRID} tr[data-lv-grid-row="titel"] [data-lv-grid-toggle]`),
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'spaltenbreite',
    name: 'Spaltenbreite ziehen',
    today: {
      region: 'lv-grid',
      find: at('lv', `${GRID} th[data-lv-grid-col] [data-lv-grid-resize]`),
    },
    target: 'table-head',
    step: null,
  },
  {
    id: 'spalten-mehr',
    name: '+ n Spalten (ausgeblendete zeigen)',
    today: {
      region: 'lv-grid',
      find: { checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx', probe: 'data-lv-grid-more' },
    },
    target: 'table-head',
    step: 'table',
  },
  {
    id: 'zeile-griff',
    name: 'Zeile am Griff verschieben (Alt kopiert)',
    today: {
      region: 'lv-grid',
      find: at('lv', `${GRID} tr[data-lv-grid-row="position"] [data-lv-grid-grip]`),
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'kontextmenue-titel',
    name: 'Rechtsklick: Titel einfügen',
    today: {
      region: 'lv-grid',
      find: { checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx', probe: 'contextMenu' },
    },
    target: 'context-menu',
    step: null,
  },
  {
    id: 'lv-summe',
    name: 'Summenzeile',
    today: { region: 'lv-grid', find: at('lv', `${GRID} tr[data-lv-grid-row="summe"]`) },
    target: 'middle',
    step: null,
  },
  {
    id: 'positionsfenster',
    name: 'Position im Fenster (Baum: Doppelklick)',
    today: {
      region: 'lv-grid',
      find: at('baum', `${GRID} [data-lv-grid-window]`, [
        { dblclick: `${GRID} tr[data-lv-grid-row="position"] td[data-lv-grid-cell="short"]` },
      ]),
    },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'lv-aktualisieren',
    name: 'LV nicht aktuell: alle aktualisieren',
    today: {
      region: 'lv-grid',
      find: {
        checkedIn: 'apps/gemeinsam/src/dock/refresh-reach.test.tsx',
        probe: 'data-refresh-all',
      },
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'lv-erzeugen',
    name: 'LV erzeugen',
    today: {
      region: 'lv-grid',
      find: { checkedIn: 'apps/frame/src/workflow-change.test.tsx', probe: 'data-lv-create' },
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'taste-zellen',
    name: 'Pfeile, Enter, Tab, Entf, + (neue Position)',
    today: {
      region: 'keys',
      find: {
        keys: 'ArrowDown Enter Tab Delete +',
        stage: 'lv',
        scope: TABLE,
        checkedIn: 'apps/gemeinsam/src/lv/lv-table.test.tsx',
        probe: "t.keyCell(key('+'))",
      },
    },
    target: 'keys',
    step: null,
  },
  {
    id: 'taste-kopieren',
    name: 'Strg+C / X / V / D (kopieren, ausschneiden, einfügen, duplizieren)',
    today: {
      region: 'keys',
      find: {
        keys: 'Control+C Control+X Control+V Control+D',
        stage: 'lv',
        scope: TABLE,
        checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx',
        probe: "key: 'c', ctrlKey: true",
      },
    },
    target: 'keys',
    step: null,
  },
  {
    id: 'taste-alles-suchen',
    name: 'Strg+A (alles markieren), Strg+F (im LV suchen)',
    today: {
      region: 'keys',
      find: {
        keys: 'Control+A Control+F',
        stage: 'lv',
        scope: TABLE,
        checkedIn: 'apps/gemeinsam/src/lv/lv-table.test.tsx',
        probe: "t.keyCtrl(key('f', { ctrlKey: true }))",
      },
    },
    target: 'keys',
    step: null,
  },
  {
    id: 'taste-zeile-verschieben',
    name: 'Alt + Pfeil: Zeile im Titel verschieben',
    today: {
      region: 'keys',
      find: {
        keys: 'Alt+ArrowUp Alt+ArrowDown',
        stage: 'lv',
        scope: TABLE,
        checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx',
        probe: "key: 'ArrowDown', altKey: true",
      },
    },
    target: 'keys',
    step: null,
  },
  {
    id: 'taste-pruefmarke',
    name: '! setzt eine Prüfmarke',
    today: {
      region: 'keys',
      find: {
        keys: '!',
        stage: 'lv',
        scope: TABLE,
        checkedIn: 'apps/frame/src/functions.test.tsx',
        probe: "fireEvent.keyDown(table, { key: '!' })",
      },
    },
    target: 'keys',
    step: null,
  },

  /* ---------- „Eigenschaften“ ---------- */
  {
    id: 'eigenschaften-workflow',
    name: 'Eigenschaften des Workflows',
    today: {
      region: 'eigenschaften',
      find: at('start', `${PROPS} [data-properties-kind="workflow"]`),
    },
    target: 'eigenschaften',
    step: null,
  },
  {
    id: 'eigenschaften-text',
    name: 'Position: Text',
    today: {
      region: 'eigenschaften',
      find: at('row', `${PROPS} [data-lv-row-details] [data-lv-part="text"]`, [`${PROPS} [data-properties-tab="text"]`]),
    },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'eigenschaften-werte',
    name: 'Position: Werte',
    today: {
      region: 'eigenschaften',
      find: at('row', `${PROPS} [data-lv-row-details] [data-lv-part="werte"]`, [`${PROPS} [data-properties-tab="position"]`]),
    },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'eigenschaften-quelle',
    name: 'Position: Quelle',
    today: {
      region: 'eigenschaften',
      find: at('row', `${PROPS} [data-lv-row-details] [data-lv-part="quelle"]`, [`${PROPS} [data-properties-tab="menge"]`]),
    },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'pruefmarke-setzen',
    name: 'Prüfmarke setzen (mit Notiz)',
    today: {
      region: 'eigenschaften',
      find: at('row', `${PROPS} [data-lv-part="pruefmarken"] [data-check-mark-new]`, [`${PROPS} [data-properties-tab="position"]`]),
    },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'baustein-einstellungen',
    name: 'Baustein: Einstellungen',
    today: { region: 'eigenschaften', find: at('node', `${PROPS} [data-properties-settings]`) },
    target: 'eigenschaften',
    step: 'table',
  },
  {
    id: 'baustein-reiter',
    name: 'Baustein: Reiter Baustein, Zustand, Eingänge, Ausgang',
    today: { region: 'eigenschaften', find: at('node', `${PROPS} [data-properties-tab="eingaenge"]`) },
    target: 'eigenschaften',
    step: null,
  },
  {
    id: 'baustein-gliederung',
    name: 'Baustein mit Tabelle: zur Gliederung der Tabelle',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/kit.test.tsx', 'data-properties-outline-link') },
    target: 'eigenschaften',
    step: null,
  },
  {
    id: 'baustein-allgemein',
    name: 'Baustein: Angaben, Aus dem Workflow nehmen',
    today: { region: 'eigenschaften', find: at('node', `${PROPS} [data-properties-general]`) },
    target: 'eigenschaften',
    step: 'table',
  },

  /* ---------- the Baukasten ---------- */
  {
    id: 'baustein-hinzufuegen',
    name: '+ Baustein',
    today: { region: 'baukasten', find: at('kit', `[data-dock-middle-head] [data-bk-hinzufuegen]`) },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'baustein-dialog',
    name: 'Baustein einfügen (Familien, Suche)',
    today: {
      region: 'baukasten',
      find: at('kit', `${KIT} [data-erstelldialog] [data-kit-search] input`, [
        `[data-dock-middle-head] [data-bk-hinzufuegen]`,
      ]),
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'baukasten-ebene',
    name: 'Ebene (Pfad im Baukasten)',
    today: { region: 'baukasten', find: at('kit', `${KIT} [data-level-crumbs]`) },
    target: 'window-head',
    step: 'windows',
  },
  {
    id: 'knoten-waehlen',
    name: 'Baustein wählen',
    today: { region: 'baukasten', find: at('kit', `${KIT} [data-node] [data-kn-oeffnen]`) },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'stecker-anhaengen',
    name: 'Stecker: anhängen / davorsetzen',
    today: { region: 'baukasten', find: at('kit', `${KIT} [data-node] [data-port-out]`) },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'workflow-knoten-betreten',
    name: 'Workflow-Knoten öffnen (Doppelklick)',
    today: {
      region: 'baukasten',
      find: {
        checkedIn: 'apps/frame/src/kit-workflow-doubleclick.test.tsx',
        probe: 'fireEvent.doubleClick(',
      },
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'kabel-loesen',
    name: 'Kabel lösen',
    today: {
      gap: 'a cable is drawn from measured node positions; jsdom measures none, so no cable can be clicked here',
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'knoten-aktualisieren',
    name: '↻ Baustein aktualisieren',
    today: {
      region: 'baukasten',
      find: { checkedIn: 'apps/gemeinsam/src/dock/refresh.test.tsx', probe: 'data-node-refresh' },
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'oberflaeche-oeffnen',
    name: 'Oberfläche öffnen (Arbeitsbaustein)',
    today: {
      region: 'baukasten',
      find: { checkedIn: 'apps/gemeinsam/src/dock/work-block.test.tsx', probe: 'data-work-open' },
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'ergebnis-herunterladen',
    name: 'Ergebnis herunterladen (⤓)',
    today: {
      region: 'baukasten',
      find: {
        checkedIn: 'apps/gemeinsam/src/dock/results.test.tsx',
        probe: 'data-result-download',
      },
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'ergebnis-kachel',
    name: 'Ergebnisdatei am Baustein (Vorschau)',
    today: {
      region: 'baukasten',
      find: { checkedIn: 'apps/frame/src/file-preview.test.tsx', probe: 'data-kn-datei' },
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'baustein-suche',
    name: 'Baustein suchen (in verschachtelten Workflows)',
    today: {
      region: 'baukasten',
      find: { checkedIn: 'apps/gemeinsam/src/dock/level.test.tsx', probe: 'data-treffer' },
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'baukasten-zoom',
    name: 'Strg + Mausrad: Baukasten zoomen',
    today: {
      region: 'keys',
      find: {
        keys: 'Control+Wheel',
        stage: 'kit',
        scope: `${KIT} [data-bk-flaeche]`,
        checkedIn: 'apps/gemeinsam/src/dock/graph-zoom.test.tsx',
        probe: 'ctrlKey: true',
      },
    },
    target: 'keys',
    step: null,
  },

  /* ---------- pages in the middle, previews, the start ---------- */
  {
    id: 'seite-zurueck',
    name: 'zurück zur Tabelle / zum Baustein',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/frame/src/menu.test.tsx', probe: 'data-frame-page-back' },
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'workflow-fehlt-anlegen',
    name: 'Workflow im anderen LV anlegen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: 'data-frame-missing-create' },
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'station-dateien',
    name: 'Station: Datei ansehen',
    today: {
      region: 'page',
      find: {
        checkedIn: 'apps/gemeinsam/src/dock/station-view.test.tsx',
        probe: 'data-station-file-preview',
      },
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'station-neu-berechnen',
    name: 'Station: neu berechnen',
    today: {
      region: 'page',
      find: {
        checkedIn: 'apps/gemeinsam/src/dock/station-view.test.tsx',
        probe: 'data-station-refresh',
      },
    },
    target: 'middle',
    step: null,
  },
  {
    id: 'vorschau-herunterladen',
    name: 'Datei-Vorschau: herunterladen',
    today: {
      region: 'preview',
      find: {
        checkedIn: 'apps/gemeinsam/src/dock/file-preview.test.tsx',
        probe: 'data-preview-download',
      },
    },
    target: 'baukasten',
    step: 'kit',
  },
  {
    id: 'start-neu',
    name: 'Start: Neues Projekt',
    today: { region: 'start', find: at('empty', '[data-frame-empty] .fr-k-haupt') },
    target: 'middle',
    step: null,
  },
  {
    id: 'start-beispiele',
    name: 'Start: Beispiel laden',
    today: { region: 'start', find: at('empty', '[data-frame-empty] [data-frame-example-load]') },
    target: 'middle',
    step: null,
  },
  {
    id: 'meldung-schliessen',
    name: 'Fehlermeldung schließen',
    today: {
      gap: 'a failure note stands at the foot only after something failed; none fails in the example',
    },
    target: 'status-bar',
    step: 'frame',
  },
];
