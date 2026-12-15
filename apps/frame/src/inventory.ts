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
 * - Its `nature` says whether it is a function a planner calls by name: then it is exactly one command of the
 *   palette (`commands.ts`, NE17), and `commands.test.ts` holds that.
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
  /** What the entry is for the commands (NE17): only a `function` is a command of the palette. */
  nature: Nature;
}

/**
 * What an entry is for the commands of the palette (NE17, `commands.ts`), decided once per entry:
 *
 * - `function`: a planner can call it by name; it is exactly one command (`commands.test.ts` holds it).
 * - `gesture`: done by hand on one place among many (a drag, a click on one row, node or file, a window's own
 *   button): no command can do it without that place.
 * - `part`: a part of another entry's function: a choice inside it, its key, a second way to the same.
 * - `display`: a place, a view or a list that shows something.
 * - `state`: a state shown (the status line's parts).
 * - `planned`: a function the frame does not have yet (its entry is a gap); it gets its command with it.
 */
export type Nature = 'function' | 'gesture' | 'part' | 'display' | 'state' | 'planned';

const MENU = '[data-frame-menu] > button';
const PLUS = '[data-frame-add-workflow-button]';
const NOTICES = '[data-rail="right"] [data-notices-button]';
const RAIL = (id: string) => `[data-rail-item="${id}"]`;
const GRID = '[data-dock-middle] [data-lv-grid]';
/** The table's head: in the head of the middle. */
const BAR = '[data-dock-middle-head] [data-lv-grid-bar]';
const ELSE = (checkedIn: string, probe: string) => ({ checkedIn, probe });
const KIT = '[data-window="baukasten"] [data-frame-kit]';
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
    nature: 'display',
  },
  {
    // 14 Dec 2026: the name „LV-Studio“ is a button to the start page, as on a website; the second way of „Zur
    // Startseite“ in ☰ (`zur-startseite`).
    id: 'name-zur-startseite',
    name: 'Name „LV-Studio“: zur Startseite',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] button[data-frame-home]') },
    target: 'top-bar',
    step: null,
    nature: 'part',
  },
  {
    id: 'lv-switch',
    name: 'LV (VE) wählen',
    // In the Projekt-Browser; the LV list in ☰ stays until the slim menu.
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-browser-ve="' } },
    target: 'left-window',
    step: 'left',
    nature: 'function',
  },
  {
    id: 'lv-search',
    name: 'LV suchen',
    // The LV list with its search: from the lens in the head of the Projekt-Browser.
    today: { region: 'rail-left', find: ELSE('apps/frame/src/functions.test.tsx', 'data-frame-lv-search-open') },
    target: 'left-window',
    step: 'left',
    nature: 'part',
  },
  {
    id: 'lv-new',
    name: 'Neues LV (+ VE)',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-browser-add-ve]' } },
    target: 'left-window',
    step: 'left',
    nature: 'function',
  },
  {
    id: 'workflow-tab',
    name: 'Workflow-Tab',
    today: { region: 'top-bar', find: at('start', '[data-top-tabs-list] [data-top-tab="lv-erstellung"]') },
    target: 'top-bar',
    step: null,
    nature: 'display',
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
    nature: 'display',
  },
  {
    // The cross right of a Workflow tab's name, as a browser's tab: it asks first; grey with the reason while the
    // Workflow may not go (the only LV, the graph locked).
    id: 'workflow-entfernen',
    name: 'Workflow löschen (× im Tab, mit Rückfrage)',
    today: { region: 'top-bar', find: at('start', '[data-top-tabs-list] [data-top-tab] > [data-top-tab-close]') },
    target: 'top-bar',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'taste-workflow-entfernen',
    name: 'Entf auf einem Workflow-Tab: Workflow löschen (mit Rückfrage)',
    today: { region: 'keys', find: ELSE('apps/frame/src/workflow-remove.test.tsx', "key: 'Delete'") },
    target: 'keys',
    step: null,
    nature: 'part',
  },
  {
    id: 'tab-dateien',
    name: 'Fenster „Dateien“ ein/aus',
    today: { region: 'rail-left', find: at('start', RAIL('dateien')) },
    target: 'rail-left',
    step: 'frame',
    nature: 'function',
  },
  {
    id: 'dateien-reiter',
    // KA3: one list, the Ablage; the tab „Im Projekt“ went.
    name: 'Dateien: Ablage',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-frame-files] [data-loaded-stands]' } },
    target: 'left-window',
    step: 'left',
    nature: 'display',
  },
  // „Fenster „Projekte“ ein/aus“ (`fenster-projekte`) went with the window (the maintainer, 14 Dec 2026): the list of
  // projects is „Zuletzt geöffnet“ in ☰ (`zuletzt-geoeffnet`), the project's facts stand in „Eigenschaften“.
  {
    id: 'projekt-kurzinfos',
    name: 'Kurzinfos des Projekts (Eigenschaften des Projekts: VEs, Ablage-Ordner)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/menu.test.tsx', '[data-project-fact="folder"]') },
    target: 'eigenschaften',
    step: null,
    nature: 'display',
  },
  {
    id: 'fenster-projekt',
    name: 'Projekt-Browser ein/aus',
    today: { region: 'rail-left', find: at('start', RAIL('projekt')) },
    target: 'rail-left',
    step: 'left',
    nature: 'function',
  },
  {
    id: 'browser-ordnung',
    name: 'Projekt-Browser nach VE | nach AVA',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-browser-order-switch] > button' } },
    target: 'left-window',
    step: 'left',
    nature: 'function',
  },
  {
    id: 'browser-workflow',
    name: 'Workflow aus dem Projekt-Browser öffnen',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-browser-workflow="grundlagen"]' } },
    target: 'left-window',
    step: 'left',
    nature: 'gesture',
  },
  {
    id: 'browser-phase',
    name: 'Workflow einer Phase zuordnen (Eigenschaften → Phase)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/workflow-change.test.tsx', 'data-properties-workflow="phase"') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'workflow-phase-sperren',
    name: 'Phase eines Workflows sperren / entsperren (Schloss)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/workflow-change.test.tsx', 'data-properties-phase-lock') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'tab-offene-punkte',
    name: 'Fenster „Offene Punkte“ ein/aus',
    today: { region: 'rail-left', find: at('start', RAIL('offene-punkte')) },
    target: 'rail-left',
    step: 'frame',
    nature: 'function',
  },
  {
    id: 'offene-punkte-tabelle',
    name: 'Offene Punkte als Tabelle (in der Mitte)',
    today: { region: 'rail-left', find: { checkedIn: 'apps/frame/src/functions.test.tsx', probe: '[data-item-panel-table]' } },
    target: 'left-window',
    step: 'left',
    nature: 'function',
  },
  {
    id: 'workflow-add',
    name: 'Workflow hinzufügen (+)',
    today: { region: 'top-bar', find: at('start', PLUS) },
    target: 'top-bar',
    step: null,
    nature: 'function',
  },
  {
    id: 'workflow-add-kind',
    name: 'Workflow hinzufügen: Vergabe, Abrechnung',
    today: { region: 'menu', find: at('start', '[data-frame-add-workflow-item]', [PLUS]) },
    target: 'top-bar',
    step: null,
    nature: 'part',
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
    nature: 'part',
  },
  {
    id: 'workflow-add-default',
    name: 'Workflow hinzufügen: fertiger Workflow (Räume → Bodenbelag-LV, Türliste → Positionen, Preise schätzen, Prüfen vor dem Versand, Lese-LV einarbeiten)',
    today: { region: 'menu', find: at('start', '[data-frame-add-workflow-default]', [PLUS]) },
    target: 'top-bar',
    step: null,
    nature: 'part',
  },
  {
    id: 'workflow-add-empty',
    name: 'Workflow hinzufügen: Leerer Workflow … (mit Namen)',
    today: { region: 'menu', find: at('start', '[data-frame-add-workflow-empty]', [PLUS]) },
    target: 'top-bar',
    step: null,
    nature: 'function',
  },
  {
    id: 'workflow-add-file',
    name: 'Workflow hinzufügen: aus Datei laden …',
    today: { region: 'menu', find: at('start', '[data-frame-add-workflow-file]', [PLUS]) },
    target: 'top-bar',
    step: null,
    nature: 'function',
  },
  {
    id: 'hinweise',
    name: 'Hinweise',
    today: { region: 'rail-right', find: at('start', NOTICES) },
    target: 'rail-right',
    step: 'frame',
    nature: 'function',
  },
  {
    id: 'hinweis-oeffnen',
    name: 'Hinweis öffnen (zur Stelle springen)',
    today: { region: 'rail-right', find: at('start', '[data-notices-list] [data-notice] button', [NOTICES]) },
    target: 'rail-right',
    step: 'frame',
    nature: 'gesture',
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
    nature: 'display',
  },
  {
    id: 'suche',
    name: 'Suchen und Befehle',
    today: { region: 'rail-right', find: at('start', RAIL('suche')) },
    target: 'rail-right',
    step: 'frame',
    nature: 'part',
  },
  {
    id: 'fenster-stationen',
    name: 'Fenster „Workflow“ (Bausteine) ein/aus',
    today: { region: 'rail-left', find: at('start', '[data-rail="left"] [data-dock-toggle="stationen"]') },
    target: 'rail-left',
    step: 'frame',
    nature: 'function',
  },
  {
    id: 'fenster-fahrplan',
    name: 'Fahrplan ein/aus',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-dock-toggle="fahrplan"]') },
    target: 'top-bar',
    step: null,
    nature: 'function',
  },
  {
    id: 'fenster-baukasten',
    name: 'Baukasten ein/aus (beim ersten Mal füllt er die Mitte)',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-dock-toggle="baukasten"]') },
    target: 'top-bar',
    step: null,
    nature: 'function',
  },
  {
    id: 'fenster-eigenschaften',
    name: 'Fenster „Eigenschaften“ ein/aus',
    today: { region: 'rail-right', find: at('start', '[data-rail="right"] [data-dock-toggle="eigenschaften"]') },
    target: 'rail-right',
    step: 'frame',
    nature: 'function',
  },
  {
    id: 'fenster-gliederung',
    name: 'Fenster „Gliederung“ ein/aus',
    today: { region: 'rail-right', find: at('start', '[data-rail="right"] [data-dock-toggle="gliederung"]') },
    target: 'rail-right',
    step: 'windows',
    nature: 'function',
  },
  {
    id: 'gliederung-sprung',
    name: 'Gliederung: Gliederungspunkt oder Position in der Tabelle zeigen',
    today: { region: 'window-title', find: at('lv', '[data-window="gliederung"] [data-lv-outline-jump]') },
    target: 'rail-right',
    step: 'windows',
    nature: 'function',
  },
  {
    id: 'gliederung-verschieben',
    name: 'Gliederung: Gliederungspunkte und Positionen ziehen oder mit Alt + Pfeil verschieben',
    today: { region: 'window-title', find: at('lv', '[data-window="gliederung"] [data-lv-outline-row="gliederungspunkt"]') },
    target: 'rail-right',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'hell-dunkel',
    name: 'Hell / Dunkel',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-frame-theme-button]') },
    target: 'top-bar',
    step: null,
    nature: 'function',
  },
  {
    id: 'vollbild',
    name: 'Vollbild',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-dock-fullscreen]') },
    target: 'top-bar',
    step: null,
    nature: 'function',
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
    nature: 'display',
  },

  /* ---------- the two side rails ---------- */
  {
    id: 'leiste-ausklappen',
    name: 'Leisten ausklappen / einklappen',
    today: { region: 'rail-left', find: at('start', '[data-rail="left"] [data-rail-expand]') },
    target: 'rail-left',
    step: null,
    nature: 'function',
  },
  {
    id: 'fenster-verlauf',
    name: 'Fenster „Verlauf“ (Rückgängig-Schritte) ein/aus',
    today: { region: 'rail-right', find: at('start', '[data-rail="right"] [data-dock-toggle="verlauf"]') },
    target: 'rail-right',
    step: null,
    nature: 'function',
  },
  {
    id: 'info',
    name: 'Info (Über LV-Studio)',
    today: { region: 'rail-right', find: at('start', RAIL('info')) },
    target: 'rail-right',
    step: null,
    nature: 'part',
  },
  {
    id: 'pdf-werkzeug',
    name: 'PDF-Werkzeug in der Mitte (ansehen, markieren, messen, kommentieren; Markierungsdatei speichern und laden)',
    today: { region: 'rail-right', find: at('start', RAIL('pdf-werkzeug')) },
    target: 'rail-right',
    step: null,
    nature: 'function',
  },
  {
    // WZ2 (8 Dec 2026): while the PDF-Werkzeug is shown, „Eigenschaften“ shows the chosen marking (or the document).
    id: 'pdf-eigenschaften',
    name: 'Eigenschaften der Markierung (solange das PDF-Werkzeug offen ist)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/tools.test.tsx', "querySelector('[data-plan-properties=\"dokument\"]')") },
    target: 'eigenschaften',
    step: null,
    nature: 'display',
  },
  {
    // WZ2 (8 Dec 2026): while the PDF-Werkzeug is shown, „Gliederung“ shows the layers of the PDF and the markings.
    id: 'pdf-ebenen',
    name: 'Gliederung „Ebenen“ der PDF und der Markierungen (solange das PDF-Werkzeug offen ist)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/tools.test.tsx', "querySelector('[data-plan-layers]')") },
    target: 'rail-right',
    step: null,
    nature: 'display',
  },
  {
    id: 'wandler',
    name: 'Wandler in der Mitte (Quelle → Ziel mit Vorschau, Übersicht, Einzelne Wandler)',
    today: { region: 'rail-right', find: at('start', RAIL('wandler')) },
    target: 'rail-right',
    step: null,
    nature: 'function',
  },
  {
    // WZ4 (8 Dec 2026): while the Wandler is shown, „Eigenschaften“ shows the conversion (read only).
    id: 'wandler-eigenschaften',
    name: 'Eigenschaften der Umwandlung (solange der Wandler offen ist)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/tools.test.tsx', "querySelector('[data-converter-properties=\"leer\"]')") },
    target: 'eigenschaften',
    step: null,
    nature: 'display',
  },

  /* ---------- the menu ☰ ---------- */
  {
    id: 'neues-projekt',
    name: 'Neues Projekt',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="neu"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'projekt-oeffnen',
    name: 'Projekt öffnen …',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="oeffnen"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
    nature: 'function',
  },
  {
    // 14 Dec 2026: the open project closes (with unsaved work „Speichern · Nicht speichern · Abbrechen“ first). No
    // command of the palette, by the maintainer's word of the same day (used rarely, mainly to start another demo):
    // so it is no `function` for the rule of NE17, but the menu's way of the name's click.
    id: 'zur-startseite',
    name: 'Zur Startseite (Projekt schließen)',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="startseite"]', [MENU]) },
    target: 'menu-burger',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'speichern',
    name: 'Speichern',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-frame-action="speichern"]') },
    target: 'top-bar',
    step: 'frame',
    nature: 'function',
  },
  {
    id: 'rueckgaengig',
    name: 'Rückgängig',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-frame-action="rueckgaengig"]') },
    target: 'top-bar',
    step: 'frame',
    nature: 'function',
  },
  {
    id: 'wiederholen',
    name: 'Wiederholen',
    today: { region: 'top-bar', find: at('start', '[data-dock-top] [data-frame-action="wiederholen"]') },
    target: 'top-bar',
    step: 'frame',
    nature: 'function',
  },
  {
    id: 'projektordner',
    name: 'Projektordner (Dateien → Ablage)',
    today: { region: 'rail-left', find: ELSE('apps/frame/src/functions.test.tsx', '[data-frame-files] [data-ablage]') },
    target: 'rail-left',
    step: 'left',
    nature: 'function',
  },
  {
    id: 'gliederung-nummerierung',
    name: 'Gliederung und Nummerierung (Eigenschaften der Tabelle)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/menu.test.tsx', '[data-properties-kind="table"] [data-gliederung]') },
    target: 'eigenschaften',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'ueber',
    name: 'Über LV-Studio',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="ueber"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
    nature: 'function',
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
    nature: 'display',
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
    nature: 'part',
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
    nature: 'part',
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
    nature: 'part',
  },

  /* ---------- window title lines (the dock) ---------- */
  {
    // Fahrplan and Baukasten, the windows that may be large: Vollbild in their heads again (14 Dec 2026; NF2 had only the
    // double-click on the head, which stays).
    id: 'fenster-gross',
    name: 'Fenster groß (Vollbild im Kopf von Fahrplan oder Baukasten, auch Doppelklick auf den Kopf)',
    today: { region: 'window-title', find: at('start', `${FAHRPLAN} [data-window-buttons] [data-dock-large]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
  },
  {
    id: 'fahrplan-oben',
    name: 'Fahrplan: oben andocken',
    today: { region: 'palette', find: ELSE('apps/frame/src/kit-window.test.tsx', "'fahrplan-oben'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'fahrplan-unten',
    name: 'Fahrplan: unten andocken',
    today: { region: 'palette', find: ELSE('apps/frame/src/kit-window.test.tsx', "'fahrplan-unten'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'fahrplan-schwebend',
    name: 'Fahrplan: schwebend zeigen',
    today: { region: 'palette', find: ELSE('apps/frame/src/kit-window.test.tsx', "'fahrplan-schwebend'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'fahrplan-vollbild',
    name: 'Fahrplan: Vollbild (füllt die Mitte)',
    today: { region: 'palette', find: ELSE('apps/frame/src/kit-window.test.tsx', "'fahrplan-vollbild'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'baukasten-oben',
    name: 'Baukasten: oben andocken',
    today: { region: 'palette', find: ELSE('apps/frame/src/kit-window.test.tsx', "'baukasten-oben'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'baukasten-unten',
    name: 'Baukasten: unten andocken',
    today: { region: 'palette', find: ELSE('apps/frame/src/kit-window.test.tsx', "'baukasten-unten'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'baukasten-schwebend',
    name: 'Baukasten: schwebend zeigen',
    today: { region: 'palette', find: ELSE('apps/frame/src/kit-window.test.tsx', "'baukasten-schwebend'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'baukasten-vollbild',
    name: 'Baukasten: Vollbild (füllt die Mitte)',
    today: { region: 'palette', find: ELSE('apps/frame/src/kit-window.test.tsx', "'baukasten-vollbild'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'andocken-links',
    name: 'Links andocken',
    today: { region: 'window-title', find: at('start', `${STATIONS} [data-dock-to="left"]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
  },
  {
    // 14 Dec 2026: Fahrplan and Baukasten have their place signs again (unten, oben, schwebend).
    id: 'andocken-oben',
    name: 'Oben andocken',
    today: { region: 'window-title', find: at('start', `${FAHRPLAN} [data-dock-to="top"]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
  },
  {
    id: 'andocken-unten',
    name: 'Unten andocken',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-dock-to="bottom"]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
  },
  {
    id: 'andocken-rechts',
    name: 'Rechts andocken',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-dock-to="right"]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
  },
  {
    id: 'schwebend',
    name: 'Schwebend',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-dock-to="float"]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
  },
  {
    id: 'eigenes-fenster',
    name: 'In eigenem Fenster (⧉)',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-window-popout]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
  },
  {
    id: 'mitte-vollbild',
    name: 'Vollbild der Mitte (Tabelle, Seite)',
    today: { region: 'window-title', find: at('start', '[data-dock-middle-head] [data-dock-middle-full]') },
    target: 'middle',
    step: 'windows',
    nature: 'gesture',
  },
  {
    id: 'fenster-schliessen',
    name: 'Fenster schließen',
    today: { region: 'window-title', find: at('start', `${PROPS} [data-window-close]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
  },
  {
    id: 'fuge-ziehen',
    name: 'Fensterbreite ziehen',
    today: { region: 'window-title', find: at('start', '[data-dock-grip="left"]') },
    target: 'window-head',
    step: 'windows',
    nature: 'gesture',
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
    nature: 'gesture',
  },
  {
    id: 'fenster-zuklappen',
    name: 'Fenster einer Seitenspalte auf- und zuklappen (Pfeil im Kopf)',
    today: { region: 'window-title', find: at('start', `${STATIONS} [data-window-bar] > [data-window-fold]`) },
    target: 'window-head',
    step: null,
    nature: 'gesture',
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
    nature: 'function',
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
    nature: 'function',
  },

  /* ---------- the window „Workflow“ (once „Stationen“) ---------- */
  {
    id: 'stationen-ansicht',
    name: 'Sortierung Ablauf | Art | Zustand',
    today: { region: 'stations', find: at('start', `${STATIONS} [data-frame-stations-view]`) },
    target: 'left-window',
    step: 'left',
    nature: 'function',
  },
  {
    id: 'station-oeffnen',
    name: 'Baustein öffnen',
    today: {
      region: 'stations',
      find: at('start', `${STATIONS} [data-workflow-item] [data-workflow-tab]`),
    },
    target: 'left-window',
    step: 'left',
    nature: 'gesture',
  },
  {
    id: 'baustein-oeffnen',
    name: 'Baustein darin öffnen',
    today: {
      region: 'stations',
      find: at('start', `${STATIONS} [data-workflow-item][data-open] [data-lv-station]`),
    },
    target: 'left-window',
    step: 'left',
    nature: 'gesture',
  },
  {
    id: 'stationen-kategorie',
    name: 'Bausteine nach Art',
    today: {
      region: 'stations',
      find: at('start', `${STATIONS} [data-tab-view="art"] [data-lv-station]`, [
        `${STATIONS} [data-frame-stations-view-button="art"]`,
      ]),
    },
    target: 'left-window',
    step: 'left',
    nature: 'function',
  },
  {
    id: 'stationen-zustand',
    name: 'Bausteine nach Zustand',
    today: {
      region: 'stations',
      find: at('start', `${STATIONS} [data-tab-view="zustand"] [data-lv-station]`, [
        `${STATIONS} [data-frame-stations-view-button="zustand"]`,
      ]),
    },
    target: 'left-window',
    step: 'left',
    nature: 'function',
  },

  /* ---------- the Fahrplan ---------- */
  {
    id: 'fahrplan-station',
    name: 'Fahrplan: Baustein öffnen (die Bausteine des Baukastens; eine Ebene höher: Workflow öffnen)',
    today: { region: 'fahrplan', find: at('start', `${FAHRPLAN} [data-transit-map] [data-stop]`) },
    target: 'fahrplan',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'fahrplan-ebene',
    name: 'Fahrplan: Ebene (Projekt › VE › Workflow), dieselbe wie im Baukasten',
    today: { region: 'fahrplan', find: at('start', `${FAHRPLAN} [data-net-level] [data-net-level-step="workflow"]`) },
    target: 'fahrplan',
    step: null,
    nature: 'display',
  },
  {
    id: 'fahrplan-ebene-hoeher',
    name: 'Fahrplan und Baukasten: eine Ebene höher (alle Workflows der VE)',
    today: { region: 'fahrplan', find: at('start', `${FAHRPLAN} [data-net-level] [data-net-level-up]`) },
    target: 'fahrplan',
    step: null,
    nature: 'function',
  },

  /* ---------- the status line ---------- */
  {
    id: 'status-ort',
    name: 'Ort (VE · LP; Projekt › LV › Baustein als Tooltip)',
    today: {
      region: 'status-line',
      find: at('start', '[data-status-line] [data-status-part="ort"]'),
    },
    target: 'status-bar',
    step: 'frame',
    nature: 'state',
  },
  {
    id: 'status-zustand',
    name: 'Zustand des Bausteins',
    today: {
      region: 'status-line',
      find: at('lv', '[data-status-line] [data-status-part="zustand"]'),
    },
    target: 'eigenschaften',
    step: 'table',
    nature: 'state',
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
    nature: 'state',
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
    nature: 'state',
  },
  {
    id: 'status-meldung',
    name: 'Meldung der letzten Aktion',
    today: { region: 'status-line', find: at('start', '[data-status-line] [data-status-said]') },
    target: 'status-bar',
    step: 'frame',
    nature: 'state',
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
    nature: 'display',
  },
  {
    id: 'status-mehr',
    name: 'Statuszeile: mehr',
    today: {
      gap: 'only in a narrow window (the status line folds its parts behind „mehr“); jsdom draws the wide line here',
    },
    target: 'status-bar',
    step: 'frame',
    nature: 'display',
  },

  /* ---------- the LV table's toolbar ---------- */
  {
    id: 'ansicht-tabelle',
    name: 'Ansicht Tabelle',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-view-button="tabelle"]`) },
    target: 'table-head',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'ansicht-baum',
    name: 'Ansicht Baum',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-view-button="baum"]`) },
    target: 'table-head',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'langtext-spalte',
    name: 'Langtext (Spalte)',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-long-column]`) },
    target: 'table-head',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'langtexte-auf',
    name: 'Langtexte auf / zu',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-all-long]`) },
    target: 'table-head',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'titelansicht',
    name: 'Ein- und Ausklappen in Stufen (statt der drei Titelansichten)',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-fold-step]`) },
    target: 'table-head',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'gliederung-symbol',
    name: 'Gliederung (Ebenen, OZ-Maske, neu nummerieren): Eigenschaften der Tabelle',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "toEqual({ kind: 'table' })") },
    target: 'eigenschaften',
    step: 'table',
    nature: 'part',
  },
  {
    id: 'titel-davor',
    name: 'Gliederungspunkt davor',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-insert-button="before"]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'context-menu',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'titel-danach',
    name: 'Gliederungspunkt danach',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-insert-button="after"]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'context-menu',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'untertitel',
    name: 'Gliederungspunkt darunter',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-insert-button="sub"]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'context-menu',
    step: 'table',
    nature: 'function',
  },
  {
    // Was „Feiner einstellen“ in Einstellungen → Darstellung, in pixels with − and + (07.12.2026: a setting of the table).
    id: 'zeilenhoehe',
    name: 'Zeilenhöhe kompakt / normal / weit (Eigenschaften der Tabelle → Darstellung)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "steps('row').map((b) => b.textContent)") },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'schriftgroesse',
    name: 'Schriftgröße klein / normal / groß (Eigenschaften der Tabelle → Darstellung)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "steps('text').map((b) => b.textContent)") },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'eingabemodus',
    name: 'Eingabemodus',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-typing-button]`) },
    target: 'table-head',
    step: null,
    nature: 'part',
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
    nature: 'function',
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
    nature: 'function',
  },
  {
    id: 'ansicht-liste',
    name: 'Ansicht Liste',
    today: { gap: 'Die Tabelle hat noch keine Ansicht „Liste“; der Kopf zeigt nur Tabelle und Baum, bis es sie gibt.' },
    target: 'table-head',
    step: 'table',
    nature: 'planned',
  },
  {
    id: 'ansicht-inhalt',
    name: 'Ansicht Inhalt',
    today: { gap: 'Die Tabelle hat noch keine Ansicht „Inhalt“; der Kopf zeigt nur Tabelle und Baum, bis es sie gibt.' },
    target: 'table-head',
    step: 'table',
    nature: 'planned',
  },
  {
    id: 'tabelle-filter',
    name: 'Filter der Tabelle',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-filter-button]`) },
    target: 'table-head',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'tabelle-suche',
    name: 'In der Tabelle suchen (Feld mit Lupe, Strg+F)',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-search] input`) },
    target: 'table-head',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'tabelle-spalte',
    name: 'Spalte einblenden (+ → Spalte …)',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-plus-column]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'table-head',
    step: 'table',
    nature: 'part',
  },
  {
    id: 'tabelle-spalten-eigenschaften',
    name: 'Spalten zeigen oder ausblenden (Eigenschaften der Tabelle)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "propTab('spalten')") },
    target: 'eigenschaften',
    step: 'table',
    nature: 'part',
  },
  {
    id: 'eigenschaften-reiter',
    name: 'Eigenschaften der Position in Tabs (Position, Menge, Preis, Text)',
    today: { region: 'eigenschaften', find: at('row', '[data-window="eigenschaften"] [data-properties-tab="menge"]') },
    target: 'eigenschaften',
    step: 'table',
    nature: 'display',
  },
  {
    id: 'einstellungen',
    name: 'Einstellungen (Programm)',
    today: { region: 'rail-right', find: at('start', RAIL('einstellungen')) },
    target: 'rail-right',
    step: 'table',
    nature: 'function',
  },
  {
    // Was the tab „Projekt“ of Einstellungen: the project's name above the Projekt-Browser selects it.
    id: 'projekt-phasen',
    name: 'Phasen des Projekts (Eigenschaften des Projekts)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/menu.test.tsx', '[data-properties-kind="project"] [data-properties-page]') },
    target: 'eigenschaften',
    step: null,
    nature: 'function',
  },
  {
    // Was the tab „Vergabeeinheit“ of Einstellungen: a VE's line in the Projekt-Browser selects it.
    id: 've-eigenschaften',
    name: 'Name (änderbar) und Kostengruppe der VE (Eigenschaften der VE)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/menu.test.tsx', '[data-properties-ve="name"]') },
    target: 'eigenschaften',
    step: null,
    nature: 'function',
  },
  {
    // NF6 (13 Dec 2026): a VE renamed in place by a double-click on its name in the Projekt-Browser.
    id: 've-umbenennen-doppelklick',
    name: 'VE umbenennen: Doppelklick auf ihren Namen im Projekt-Browser',
    today: { region: 'rail-left', find: ELSE('apps/frame/src/functions.test.tsx', '[data-browser-ve-name-field="') },
    target: 'rail-left',
    step: null,
    nature: 'gesture',
  },
  {
    // Was the tab „Workflow“ of Einstellungen: with nothing selected „Eigenschaften“ shows the open Workflow.
    id: 'workflow-tabellen-gliederung',
    name: 'Gliederung der Tabelle aus den Eigenschaften des Workflows',
    today: { region: 'eigenschaften', find: at('start', `${PROPS} [data-settings-table-link]`) },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'skin',
    name: 'Aussehen wählen: Standard, System OS, System MS, Architekt (Einstellungen → Darstellung)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/skins.test.tsx', "querySelector('[data-settings-skin] select')") },
    target: 'einstellungen',
    step: null,
    nature: 'part',
  },
  {
    id: 'dichte',
    name: 'Dichte Kompakt / Komfort',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/menu.test.tsx', "lvs.frame.density") },
    target: 'einstellungen',
    step: 'table',
    nature: 'function',
  },
  {
    // NF8a: the switch „Erklärungen zu den Bausteinen“ became „Hinweise“, for every explaining text and the floating hints.
    id: 'einfuegen-erklaerung',
    name: 'Hinweise an / aus: die schwebenden Hinweise und jede Erklärung (☰ → Hinweise zeigen, Einstellungen → Darstellung)',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="hinweise"]', [MENU]) },
    target: 'menu-burger',
    step: null,
    nature: 'function',
  },
  {
    // NF8a: a hint at the place where something happened, with „ausblenden“ (this one) and „alle ausblenden“ (the switch off).
    id: 'hinweis-am-ort',
    name: 'Hinweis am Ort: ausblenden, alle ausblenden',
    today: { region: 'page', find: ELSE('apps/frame/src/hints.test.tsx', '[data-hint-hide-all]') },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    id: 'logo',
    name: 'Logo unten in der linken Leiste (learnbymaking oder eigenes)',
    today: { region: 'rail-left', find: at('start', '[data-rail="left"] [data-rail-foot] [data-frame-logo]') },
    target: 'rail-left',
    step: null,
    nature: 'display',
  },
  {
    // KA2.7: Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben and Preisdatenbank left the catalogue.
    id: 'eigene-einstellungen',
    name: 'Eigene Einstellungen öffnen: Vorlagenbibliothek, eigener Regelsatz, Bauteilvorgaben, Preisdatenbank (Einstellungen)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/menu.test.tsx', '[data-settings-own]') },
    target: 'einstellungen',
    step: null,
    nature: 'function',
  },
  {
    // 14 Dec 2026: „Eigenes Logo“, one shared piece (`LogoSetting`) in LV-Studio, Wandler and PDF-Werkzeug.
    id: 'logo-eigenes',
    name: 'Eigenes Logo: Logo laden, Text daneben (Einstellungen → Benutzerdefiniert, auch in Wandler und PDF-Werkzeug)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/logo.test.tsx', '[data-settings-logo-text] input') },
    target: 'einstellungen',
    step: null,
    nature: 'function',
  },
  {
    // WZ3 (8 Dec 2026): the person's Kürzel for the PDF-Werkzeug's stamps, comments and replies.
    id: 'kuerzel',
    name: 'Kürzel der Person (Einstellungen → Benutzerdefiniert)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/logo.test.tsx', '[data-settings-initials] input') },
    target: 'einstellungen',
    step: null,
    nature: 'part',
  },
  {
    id: 'logo-standard',
    name: 'Eigenes Logo zurücksetzen (Logo und Text von learnbymaking)',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/logo.test.tsx', '[data-settings-logo-reset]') },
    target: 'einstellungen',
    step: null,
    nature: 'function',
  },
  {
    id: 'layout-zuruecksetzen',
    name: 'Layout zurücksetzen',
    today: { region: 'rail-right', find: ELSE('apps/frame/src/menu.test.tsx', 'data-settings-reset') },
    target: 'einstellungen',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'speichern-unter',
    name: 'Speichern unter …',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="speichern-unter"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'ablage-verknuepfen',
    name: 'Ablage verknüpfen …',
    today: { region: 'menu', find: at('start', '[data-frame-menu-item="ablage"]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
    nature: 'function',
  },
  {
    id: 'zuletzt-geoeffnet',
    // 14 Dec 2026: the one list of projects (the window „Projekte“ went): all this browser knows, the open one marked.
    name: 'Zuletzt geöffnet (die Projekte dieses Browsers, das offene markiert)',
    today: { region: 'menu', find: at('start', '[data-frame-menu-recent]', [MENU]) },
    target: 'menu-burger',
    step: 'table',
    nature: 'display',
  },
  {
    // NE9.4 (10 Dec 2026): the Stände of the LV (decision 0071). NF5f (13 Dec 2026): in the bar of the table.
    id: 'lv-stand-sichern',
    name: 'LV: Stand sichern (mit Namen; ein Stand wird nie geändert)',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-stands-bar] [data-lv-stands-save-open]`) },
    target: 'table-head',
    step: null,
    nature: 'function',
  },
  {
    // NE9.4 (10 Dec 2026): the words against the last Stand and the list of Stände; NF5f: in the bar of the
    // table, „Stände (n)“ once the LV has a Stand.
    id: 'lv-staende-liste',
    name: 'LV: Stände (Name, Zeitpunkt, von Hand oder LV ausgeben) und was seit dem letzten Stand neu, geändert, nicht mehr im LV ist',
    today: { region: 'lv-toolbar', find: ELSE('apps/gemeinsam/src/dock/lv-stands.test.tsx', 'data-lv-stands-against') },
    target: 'table-head',
    step: null,
    nature: 'display',
  },
  {
    // NF5i (14 Dec 2026): in a narrow middle Langtext, Langtexte auf, Eingabemodus and Prüfmarken stand as signs, all four together.
    id: 'lv-kopf-zeichen',
    name: 'Kopf der LV-Ansicht in schmaler Mitte: die vier Schalter als Zeichen, alle zusammen, das Wort als Name und Tooltip',
    today: { region: 'lv-toolbar', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', 'the four toggles of the head stand as words or') },
    target: 'table-head',
    step: null,
    nature: 'display',
  },
  {
    // NF5i (14 Dec 2026): the title of the middle drops its second part („LV-Ansicht“) when the head would not fit.
    id: 'mitte-titel-kurz',
    name: 'Titel der Mitte in schmaler Mitte: der zweite Teil („LV-Ansicht“) fällt weg, der ganze Titel im Tooltip',
    today: { region: 'window-title', find: ELSE('apps/frame/src/middle-head.test.ts', 'in a narrow middle the title drops its second part') },
    target: 'window-head',
    step: null,
    nature: 'display',
  },
  {
    // NE9.4 (10 Dec 2026): one Stand read only in place of the LV.
    id: 'lv-stand-ansehen',
    name: 'LV: einen Stand ansehen (nur lesen)',
    today: { region: 'page', find: ELSE('apps/gemeinsam/src/dock/lv-stands.test.tsx', 'data-lv-stand-view') },
    target: 'middle',
    step: null,
    nature: 'gesture',
  },
  {
    // NE9.4 (10 Dec 2026): two Stände compared by the position's key.
    id: 'lv-staende-vergleichen',
    name: 'LV: zwei Stände vergleichen (je Position neu, geändert mit welchen Werten, nicht im Stand)',
    today: { region: 'page', find: ELSE('apps/gemeinsam/src/dock/lv-stands.test.tsx', 'data-lv-stand-compare') },
    target: 'middle',
    step: null,
    nature: 'gesture',
  },
  {
    // NE9.5 (10 Dec 2026): the grid's column against the last Stand, only while there is one.
    id: 'lv-spalte-seit-stand',
    name: 'Spalte „Seit Stand“: neu oder geändert (welche Werte) gegen den letzten Stand',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/stand-column.test.ts', 'standChangeFor(') },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NE10.4 (10 Dec 2026, decision 0072): above a Teil-LV's grid, which LV it is. NF5f (13 Dec 2026): the main LV
    // begins with its table, the line „Haupt-LV …“ is gone.
    id: 'lv-haupt-oder-teil',
    name: 'Teil-LV: in Worten, welches LV es ist und wo es im Haupt-LV steht',
    today: { region: 'page', find: ELSE('apps/gemeinsam/src/dock/part-lv.test.tsx', 'data-lv-role="teil"') },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NE10.4 (10 Dec 2026): a Teil-LV is worked on its page, with its own manual layer and Stände.
    id: 'teil-lv-bearbeiten',
    name: 'Teil-LV: auf seiner Bausteinseite bearbeiten (eigene Werte von Hand, Rückgängig, Konflikte, Stände)',
    today: { region: 'page', find: ELSE('apps/gemeinsam/src/dock/part-lv.test.tsx', 'data-teil-lv=') },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NE10.4 (10 Dec 2026): in a joined LV, a position's „Quelle“ names its Teil-LV.
    id: 'position-aus-teil-lv',
    name: 'Position: aus welchem Teil-LV sie im Haupt-LV kommt (Zeile „Quelle“)',
    today: { region: 'lv-grid', find: ELSE('packages/app-state/src/teil-lvs.test.ts', 'teilLvForPosition(') },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    id: 'pruefmarken',
    name: 'Prüfmarken hervorheben',
    today: { region: 'lv-toolbar', find: at('lv', `${BAR} [data-lv-grid-marks-button]`) },
    target: 'table-head',
    step: null,
    nature: 'function',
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
    nature: 'function',
  },
  {
    id: 'titel-auf-zu',
    name: 'Gliederungspunkte auf- und zuklappen',
    today: {
      region: 'lv-grid',
      find: at('lv', `${GRID} tr[data-lv-grid-row="titel"] [data-lv-grid-toggle]`),
    },
    target: 'middle',
    step: null,
    nature: 'gesture',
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
    nature: 'gesture',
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
    nature: 'gesture',
  },
  {
    id: 'zeile-griff',
    name: 'Zeile am Griff verschieben, auch in einen anderen Gliederungspunkt (Alt kopiert)',
    today: {
      region: 'lv-grid',
      find: at('lv', `${GRID} tr[data-lv-grid-row="position"] [data-lv-grid-grip]`),
    },
    target: 'middle',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'kontextmenue-titel',
    name: 'Rechtsklick: Gliederungspunkt einfügen, umbenennen, löschen, verschieben',
    today: {
      region: 'lv-grid',
      find: { checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx', probe: 'contextMenu' },
    },
    target: 'context-menu',
    step: null,
    nature: 'display',
  },
  // GL.4 (9 Dec 2026): Gliederungspunkte renamed, deleted and moved in the LV view and the window „Gliederung“.
  {
    id: 'gliederungspunkt-umbenennen',
    name: 'Gliederungspunkt umbenennen (in der Zeile)',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "name: 'Umbenennen'") },
    target: 'context-menu',
    step: null,
    nature: 'function',
  },
  {
    id: 'gliederungspunkt-loeschen',
    name: 'Gliederungspunkt löschen',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "name: 'Löschen'") },
    target: 'context-menu',
    step: null,
    nature: 'function',
  },
  {
    id: 'gliederungspunkt-ziehen',
    name: 'Gliederungspunkt ziehen, auch auf eine andere Ebene (Ziel vorher geprüft)',
    today: { region: 'lv-grid', find: at('lv', `${GRID} tr[data-lv-grid-row="titel"][draggable="true"]`) },
    target: 'middle',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'gliederungspunkt-schritte',
    name: 'Gliederungspunkt nach oben, nach unten, eine Ebene höher oder tiefer (Menü)',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "name: 'Nach oben'") },
    target: 'context-menu',
    step: null,
    nature: 'part',
  },
  {
    id: 'text-danach',
    name: 'Text danach (an einer Position: zwischen Positionen nach ihr)',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "name: 'Text danach'") },
    target: 'context-menu',
    step: null,
    nature: 'function',
  },
  // NE1.5 (10 Dec 2026): „Text davor“ on a position row too, beside „Text danach“.
  {
    id: 'text-davor',
    name: 'Text davor (an einer Position: zwischen Positionen vor ihr)',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "name: 'Text davor'") },
    target: 'context-menu',
    step: null,
    nature: 'function',
  },
  // GL.5 (9 Dec 2026): texts beside Gliederungspunkte and at the start of the LV; a text opens as a page.
  {
    id: 'text-anfang',
    name: 'Text am Anfang des LV (ohne OZ)',
    today: { region: 'lv-toolbar', find: at('lv', '[data-lv-grid-plus-menu] [data-lv-grid-plus-text]', [`${BAR} [data-lv-grid-plus-button]`]) },
    target: 'table-head',
    step: null,
    nature: 'function',
  },
  {
    id: 'text-neben-gliederungspunkt',
    name: 'Text davor / danach neben einem Gliederungspunkt (ohne OZ)',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', 'menu puts a text before or after it') },
    target: 'context-menu',
    step: null,
    nature: 'function',
  },
  {
    id: 'text-oeffnen',
    name: 'Text als Seite öffnen und bearbeiten, neben Gliederungspunkten und zwischen Positionen (Doppelklick, Enter, Menü „Öffnen“)',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', '[data-lv-text-document] [data-rt-editor]') },
    target: 'middle',
    step: null,
    nature: 'function',
  },
  {
    id: 'text-ziehen',
    name: 'Text ziehen, auch zwischen Positionen und von dort zurück neben Gliederungspunkte',
    today: { region: 'lv-grid', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "fireEvent.dragStart(textRow('t1'))") },
    target: 'middle',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'taste-text',
    name: 'Auf einem Text: Enter öffnet, Alt + Pfeil verschiebt, Entf löscht, Menütaste öffnet sein Menü',
    today: { region: 'keys', find: ELSE('apps/gemeinsam/src/lv/lv-grid.test.tsx', "fireEvent.keyDown(textCell('t1'), { key: 'ArrowDown', altKey: true })") },
    target: 'keys',
    step: null,
    nature: 'part',
  },
  {
    id: 'gliederung-text',
    name: 'Gliederung: Texte ziehen, mit Alt + Pfeil verschieben, mit einem Klick öffnen',
    today: { region: 'window-title', find: ELSE('apps/gemeinsam/src/lv/outline.test.tsx', "row('text-t1')") },
    target: 'rail-right',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'lv-summe',
    name: 'Summenzeile',
    today: { region: 'lv-grid', find: at('lv', `${GRID} tr[data-lv-grid-row="summe"]`) },
    target: 'middle',
    step: null,
    nature: 'display',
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
    nature: 'function',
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
    nature: 'function',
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
    nature: 'part',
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
    nature: 'part',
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
    nature: 'part',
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
    nature: 'part',
  },
  {
    id: 'taste-zeile-verschieben',
    name: 'Alt + Pfeil: Positionen verschieben, auch in den Gliederungspunkt davor oder danach',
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
    nature: 'part',
  },
  {
    id: 'taste-gliederungspunkt-verschieben',
    name: 'Alt + Umschalt + Pfeil: Gliederungspunkt nach oben, unten, eine Ebene höher oder tiefer',
    today: {
      region: 'keys',
      find: {
        keys: 'Alt+Shift+ArrowUp Alt+Shift+ArrowDown Alt+Shift+ArrowLeft Alt+Shift+ArrowRight',
        stage: 'lv',
        scope: TABLE,
        checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx',
        probe: "key: 'ArrowLeft', altKey: true, shiftKey: true",
      },
    },
    target: 'keys',
    step: null,
    nature: 'part',
  },
  {
    id: 'taste-zeilenmenue',
    name: 'Menütaste oder Umschalt + F10: Menü der Zeile',
    today: {
      region: 'keys',
      find: {
        keys: 'ContextMenu Shift+F10',
        stage: 'lv',
        scope: TABLE,
        checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx',
        probe: "key: 'F10', shiftKey: true",
      },
    },
    target: 'keys',
    step: null,
    nature: 'part',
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
    nature: 'part',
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
    nature: 'function',
  },
  {
    // 15 Dec 2026: the LV-Erstellung of a VE itself, never called „Workflow“: from its line in the Projekt-Browser.
    id: 'eigenschaften-lv-erstellung',
    name: 'Eigenschaften der LV-Erstellung einer VE: ihre Zeile im Projekt-Browser zeigt sie (Phase, Workflows, der offene)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/workflow-chosen.test.tsx', 'data-properties-lv-track') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'workflow-eingang-waehlen',
    name: 'Workflow: Eingänge wählen — je Stecker von IN eine Datei der Ablage oder der Ausgang eines anderen Workflows (in „Eigenschaften“ des gewählten Workflows)',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/plus-defaults.test.tsx', 'data-workflow-input') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'workflow-waehlen',
    name: 'Workflow wählen: Tab, Zeile im Fenster „Workflow“ oder Name im Fahrplan zeigt ihn in „Eigenschaften“',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/workflow-chosen.test.tsx', 'data-net-level-choose') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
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
    nature: 'display',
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
    nature: 'display',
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
    nature: 'display',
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
    nature: 'function',
  },
  {
    id: 'baustein-einstellungen',
    name: 'Baustein: Einstellungen',
    today: { region: 'eigenschaften', find: at('node', `${PROPS} [data-properties-settings]`) },
    target: 'eigenschaften',
    step: 'table',
    nature: 'part',
  },
  {
    id: 'baustein-reiter',
    name: 'Baustein: Tabs Baustein, Zustand, Eingänge, Ausgang',
    today: { region: 'eigenschaften', find: at('node', `${PROPS} [data-properties-tab="eingaenge"]`) },
    target: 'eigenschaften',
    step: null,
    nature: 'display',
  },
  {
    id: 'baustein-gliederung',
    name: 'Baustein mit Tabelle: zur Gliederung der Tabelle',
    today: { region: 'eigenschaften', find: ELSE('apps/frame/src/kit.test.tsx', 'data-properties-outline-link') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'baustein-allgemein',
    name: 'Baustein: Angaben, Löschen',
    today: { region: 'eigenschaften', find: at('node', `${PROPS} [data-properties-general]`) },
    target: 'eigenschaften',
    step: 'table',
    nature: 'part',
  },

  /* ---------- the Baukasten ---------- */
  {
    id: 'baustein-hinzufuegen',
    name: 'Baustein hinzufügen (oben rechts im Baukasten)',
    today: { region: 'baukasten', find: at('kit', `${KIT} [data-level-head] > [data-bk-hinzufuegen]`) },
    target: 'baukasten',
    step: 'kit',
    nature: 'function',
  },
  {
    // NF2: a block dragged out of „Baustein einfügen“ is set on the plane where it is let go, wired to nothing.
    id: 'baustein-auf-flaeche',
    name: 'Baustein auf die Fläche ziehen (aus „Baustein einfügen“)',
    today: { region: 'baukasten', find: ELSE('apps/frame/src/kit-window.test.tsx', 'fireEvent.dragStart(entry') },
    target: 'baukasten',
    step: null,
    nature: 'gesture',
  },
  {
    // NF2: on the level of the Workflows „Baustein einfügen“ offers „Workflow“: a second way to an empty Workflow.
    id: 'baukasten-workflow',
    name: 'Workflow im Baukasten einfügen (Ebene der Workflows)',
    today: { region: 'baukasten', find: ELSE('apps/frame/src/kit-window.test.tsx', '[data-create-column="struktur"]') },
    target: 'baukasten',
    step: null,
    nature: 'part',
  },
  {
    // D5 (NF2): the page of a Baustein opened from the Baukasten that filled the middle leads back to it.
    id: 'zurueck-zum-baukasten',
    name: 'zurück zum Baukasten (im Kopf der Seite)',
    today: { region: 'page', find: ELSE('apps/frame/src/kit-window.test.tsx', '[data-frame-back-kit]') },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    id: 'baustein-dialog',
    name: 'Baustein einfügen (Familien, Suche)',
    today: {
      region: 'baukasten',
      find: at('kit', `${KIT} [data-erstelldialog] [data-kit-search] input`, [
        `${KIT} [data-level-head] > [data-bk-hinzufuegen]`,
      ]),
    },
    target: 'baukasten',
    step: 'kit',
    nature: 'part',
  },
  {
    id: 'baukasten-ebene',
    name: 'Ebene (Pfad im Baukasten)',
    today: { region: 'baukasten', find: at('kit', `${KIT} [data-level-crumbs]`) },
    target: 'window-head',
    step: 'windows',
    nature: 'display',
  },
  {
    id: 'knoten-waehlen',
    name: 'Baustein wählen',
    today: { region: 'baukasten', find: at('kit', `${KIT} [data-node] [data-kn-oeffnen]`) },
    target: 'baukasten',
    step: 'kit',
    nature: 'gesture',
  },
  {
    id: 'stecker-anhaengen',
    name: 'Stecker: anhängen / davorsetzen',
    today: { region: 'baukasten', find: at('kit', `${KIT} [data-node] [data-port-out]`) },
    target: 'baukasten',
    step: 'kit',
    nature: 'gesture',
  },
  {
    id: 'workflow-knoten-betreten',
    name: 'Workflow öffnen (Doppelklick)',
    today: {
      region: 'baukasten',
      find: {
        checkedIn: 'apps/frame/src/kit-workflow-doubleclick.test.tsx',
        probe: 'fireEvent.doubleClick(',
      },
    },
    target: 'baukasten',
    step: 'kit',
    nature: 'gesture',
  },
  // 14 Dec 2026: the row of the choice went; chosen Bausteine are folded into a Workflow from their right-click
  // menu or from „Eigenschaften“ of several, the name asked only then.
  {
    id: 'auswahl-zusammenklappen',
    name: 'Auswahl zu einem neuen Workflow zusammenfassen (Umschalt-Klick, dann Rechtsklick oder „Eigenschaften“)',
    today: { region: 'baukasten', find: ELSE('apps/gemeinsam/src/dock/kit-menu.test.tsx', "act(() => void fireEvent.click(item('collapse')));") },
    target: 'context-menu',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'auswahl-loeschen',
    name: 'Mehrere gewählte Bausteine löschen („Eigenschaften“ oder Rechtsklick, mit Rückfrage)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/dock/kit-menu.test.tsx', '[data-properties-blocks-remove]') },
    target: 'eigenschaften',
    step: null,
    nature: 'gesture',
  },
  {
    // 14 Dec 2026: everything in it also stands at a visible place („Eigenschaften“, the node, the tabs).
    id: 'baukasten-kontextmenue',
    name: 'Rechtsklick auf Baustein, Workflow, Auswahl oder Verbindung: Menü',
    today: { region: 'baukasten', find: ELSE('apps/gemeinsam/src/dock/kit-menu.test.tsx', "rightClick('flaechengewerke');") },
    target: 'context-menu',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'taste-baukasten-menue',
    name: 'Menütaste oder Umschalt + F10 im Baukasten: Menü des gewählten Bausteins',
    today: { region: 'keys', find: ELSE('apps/gemeinsam/src/dock/kit-menu.test.tsx', "key: 'F10', shiftKey: true") },
    target: 'keys',
    step: null,
    nature: 'part',
  },
  {
    id: 'taste-bausteine-loeschen',
    name: 'Entf im Baukasten: gewählte Bausteine löschen (mit Rückfrage)',
    today: { region: 'keys', find: ELSE('apps/gemeinsam/src/dock/kit-menu.test.tsx', "{ key: 'Delete' }") },
    target: 'keys',
    step: null,
    nature: 'part',
  },
  {
    id: 'baustein-seite-oeffnen',
    name: 'Seite des gewählten Bausteins öffnen, auch im eigenen Fenster',
    today: { region: 'eigenschaften', find: { checkedIn: 'apps/gemeinsam/src/dock/level.test.tsx', probe: '[data-seite-oeffnen="lv"]' } },
    target: 'eigenschaften',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'workflow-aufklappen',
    name: 'Gewählten Workflow aufklappen',
    today: { region: 'eigenschaften', find: { checkedIn: 'apps/gemeinsam/src/dock/level.test.tsx', probe: '[data-kp-aufklappen="workflow"]' } },
    target: 'eigenschaften',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'kabel-loesen',
    name: 'Kabel lösen',
    today: {
      gap: 'a cable is drawn from measured node positions; jsdom measures none, so no cable can be clicked here',
    },
    target: 'baukasten',
    step: 'kit',
    nature: 'gesture',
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
    nature: 'gesture',
  },
  {
    // 14 Dec 2026: the pin toggle directly beside ↻ in „Eigenschaften“, in every view, and in the Baukasten's
    // menu (was the switch „einfrieren“ with a lock tick).
    id: 'ergebnis-festhalten',
    name: 'Ergebnis festhalten / Festhalten lösen (Stecknadel neben ↻ in Eigenschaften, Menü des Bausteins)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/dock/refresh.test.tsx', 'data-node-hold') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    // 14 Dec 2026: an area of its own in „Eigenschaften“, a real switch wherever the block is chosen.
    id: 'pruefpunkt-setzen',
    name: 'Prüfpunkt setzen / entfernen und bestätigen (Bereich „Prüfpunkt“ in Eigenschaften, in jeder Ansicht)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/dock/refresh.test.tsx', 'data-node-checkpoint-settings') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'oberflaeche-oeffnen',
    name: 'Oberfläche öffnen (Baustein mit Oberfläche)',
    today: {
      region: 'baukasten',
      find: { checkedIn: 'apps/gemeinsam/src/dock/work-block.test.tsx', probe: 'data-work-open' },
    },
    target: 'baukasten',
    step: 'kit',
    nature: 'gesture',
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
    nature: 'gesture',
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
    nature: 'display',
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
    nature: 'part',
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
    nature: 'function',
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
    nature: 'part',
  },
  {
    id: 'station-dateien',
    name: 'Baustein: Datei ansehen',
    today: {
      region: 'page',
      find: {
        checkedIn: 'apps/gemeinsam/src/dock/station-view.test.tsx',
        probe: 'data-station-file-preview',
      },
    },
    target: 'middle',
    step: null,
    nature: 'gesture',
  },
  {
    id: 'station-neu-berechnen',
    name: 'Baustein: neu berechnen',
    today: {
      region: 'page',
      find: {
        checkedIn: 'apps/gemeinsam/src/dock/station-view.test.tsx',
        probe: 'data-station-refresh',
      },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NB4.4 (9 Dec 2026): the Preisdatenbank is in the Beta, opened from „Eigene Einstellungen“.
    id: 'preisdatenbank',
    name: 'Preisdatenbank öffnen: Beispiel ansehen, suchen, Preise aufnehmen (Eigene Einstellungen)',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/frame/src/menu.test.tsx', probe: 'data-eigene-einstellung-oeffnen="preisdatenbank"' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NB4.5 (9 Dec 2026): the confirmed Schätzpreise into the LV as EPs by hand, on the block's page.
    id: 'schaetzpreise-uebernehmen',
    name: 'Baustein „Schätzpreise“: Schätzpreise übernehmen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/dock/estimates.test.tsx', probe: 'data-estimate-adopt' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NB4.6 (9 Dec 2026): the block's price basis on its page — Preisdatenbank, the age of a price,
    // positions with a price too („nur beauftragte Preise“ went, NF6, 13 Dec 2026).
    id: 'schaetzpreise-preisbasis',
    name: 'Baustein „Schätzpreise“: Preisbasis (Preisdatenbank, Alter, auch Positionen mit Preis)',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/price-database.test.tsx', probe: 'data-schaetz-db' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // KA6.5a (9 Dec 2026): the steps of a block's surface as tabs, Tabs | nebeneinander | übereinander,
    // every division movable; one setting for all blocks, reset by „Layout zurücksetzen“.
    id: 'baustein-schritte',
    name: 'Bausteinfläche: Schritte als Tabs, nebeneinander oder übereinander; Grenzen verschieben',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/dock/block-steps.test.tsx', probe: 'data-block-steps-art' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE7 (10 Dec 2026): one rule for every block's page — left what arrived at each input, or in words
    // that nothing did, then the choice of the step.
    id: 'baustein-was-ankommt',
    name: 'Bausteinseite: was an jedem Eingang angekommen ist (oder dass nichts ankam), links vor der Wahl',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/block-rule.test.tsx', probe: 'data-block-arrived' },
    },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NE7 (10 Dec 2026): right what goes out, in the form the next block gets it (Liste a table,
    // Positionen with their source, LV the grid, Befunde a list), with the block's result files.
    id: 'baustein-was-hinausgeht',
    name: 'Bausteinseite: was hinausgeht, in der Form des nächsten Bausteins, mit den Ergebnisdateien',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/block-rule.test.tsx', probe: 'data-block-out' },
    },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NF5a (13 Dec 2026, Befund 19): right under the head of every block's page its state as a word,
    // ↻ (the node's action) and, while its Prüfpunkt is open, „bestätigen“: a second way to both.
    id: 'baustein-kopfzeile',
    name: 'Bausteinseite: oben der Zustand als Wort, ↻ aktualisieren und bei offenem Prüfpunkt „bestätigen“',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/dock/block-head.test.tsx', probe: 'data-block-head' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NF10 (13 Dec 2026, Befund 36): the table of Offene Punkte sorts by a click on a column's head.
    id: 'offene-punkte-sortieren',
    name: 'Offene Punkte: nach einer Spalte sortieren (Klick auf den Kopf: auf-, dann absteigend)',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/items.test.tsx', probe: 'data-xl-kopf' },
    },
    target: 'middle',
    step: null,
    nature: 'gesture',
  },
  {
    // NE8.1 (10 Dec 2026): the IFC-Ansicht's page — floor plan per storey and axonometry as SVG, zoom and move.
    id: 'ifc-ansicht-zeichnung',
    name: 'Baustein „IFC-Ansicht“: Grundriss je Geschoss und Axonometrie, zoomen, verschieben, einpassen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/ifc-view.test.tsx', probe: 'data-ifc-drawing' },
    },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NE8.1 (10 Dec 2026): a click on an element of the drawing chooses it; „Eigenschaften“ shows what the model says.
    id: 'ifc-ansicht-element',
    name: 'Baustein „IFC-Ansicht“: Element wählen, seine Werte in „Eigenschaften“',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/ifc-view.test.tsx', probe: 'data-ifc-chosen' },
    },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    // NE8.1 (10 Dec 2026): the colour of the elements by IFC class or by a column of a Liste, with the legend.
    id: 'ifc-ansicht-farbe',
    name: 'Baustein „IFC-Ansicht“: Farbe nach IFC-Klasse oder Spalte einer Liste, mit Legende',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/ifc-view.test.tsx', probe: 'data-ifc-legend-group' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE8.2 (10 Dec 2026): „Modell → Liste“ on its own page — the rows (Räume, Türen, Bauteile of an IFC class).
    id: 'modell-liste-zeilen',
    name: 'Baustein „Modell → Liste“: Zeilen wählen (Räume, Türen, Bauteile einer IFC-Klasse mit ihrer Zahl)',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/model-list.test.tsx', probe: 'data-model-list-rows' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE8.2 (10 Dec 2026): the columns of the Liste — every field of the class with its coverage, ticked or all.
    id: 'modell-liste-spalten',
    name: 'Baustein „Modell → Liste“: Spalten wählen, mit Abdeckung je Wert; alle Werte als Spalten',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/model-list.test.tsx', probe: 'data-model-list-field' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE8.3 (10 Dec 2026): „Übernehmen“ on its own page — every position of a template übernehmen, prüfen or verwerfen.
    id: 'uebernehmen-markieren',
    name: 'Baustein „Übernehmen“: Positionen einer Vorlage übernehmen, prüfen oder verwerfen; Zahl je Entscheidung',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/adopt.test.tsx', probe: 'data-adopt-choice' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE8.4 (10 Dec 2026): „LV-Vergleich“ on its own page — which LV left and right; the differences as Befunde.
    id: 'lv-vergleich-seiten',
    name: 'Baustein „LV-Vergleich“: LV links und rechts wählen; Unterschiede als Befunde mit OZ, Zahl je Art',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/lv-comparison.test.tsx', probe: 'data-lv-comparison-choice' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE11.3 (10 Dec 2026): „Bezugspositionen finden“ on its own page — which positions it compares and how alike.
    id: 'bezugspositionen-vorschlaege',
    name: 'Baustein „Bezugspositionen finden“: vergleichen im Gliederungspunkt oder im ganzen LV, wie ähnlich; Vorschläge „wie Pos. …, jedoch …“ als Befunde',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/reference-positions.test.tsx', probe: 'data-bezug-settings' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE11.4 (10 Dec 2026): the planner adopts each proposal herself; „Zurücknehmen“ and Strg+Z take it back.
    id: 'bezugsposition-uebernehmen',
    name: 'Bezugsposition übernehmen: der Langtext wird zum Verweis „wie Pos. …, jedoch …“ (von Hand, mit Grund), zurücknehmen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/reference-positions.test.tsx', probe: 'data-bezug-adopt' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE11.4 (10 Dec 2026): the wording of a Bezugsposition, an own setting of this browser, fields as chips.
    id: 'bezugsposition-wortlaut',
    name: 'Eigene Einstellungen: Wortlaut einer Bezugsposition mit den Feldern „OZ der Bezugsposition“ und „Unterschied“',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/reference-positions.test.tsx', probe: 'data-bezug-wording' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE11.1 (10 Dec 2026): a reference in a text shows the OZ its position has now; a gone one is said and checked.
    id: 'lv-text-bezug',
    name: 'LV: Verweis im Langtext auf eine andere Position zeigt deren OZ von jetzt; eine gelöschte heißt „Bezugsposition nicht mehr im LV“',
    today: {
      region: 'page',
      find: { checkedIn: 'packages/app-state/src/text-ref.test.ts', probe: 'TEXT_REF_MISSING' },
    },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NE12.3 (10 Dec 2026): a text that opens as a page is edited with the text editor.
    id: 'text-editor-formatierung',
    name: 'Text als Seite: Absätze, fett (Strg+B), Aufzählung und nummerierte Liste in drei Ebenen (Tab, Umschalt+Tab), Rückgängig im Text (Strg+Z, Strg+Y)',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/controls/text-editor.test.tsx', probe: 'data-rt-lead' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE12.3 (10 Dec 2026): a field of the project in a text, a chip with the value now; a missing one said.
    id: 'text-editor-feld',
    name: 'Text als Seite: „Feld einsetzen“ (Projektname, Auftraggeber, Termine, Werte des Projekts) als Chip mit dem Wert von jetzt; ohne Wert „… fehlt“',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/controls/text-editor.test.tsx', probe: 'data-pf-missing' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE12.3 (10 Dec 2026): a reference to a position in an LV text, set in the editor (NE11's link).
    id: 'text-editor-bezug',
    name: 'Text im LV als Seite: „Bezug einsetzen“ auf eine Position, als Chip mit deren OZ von jetzt',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/controls/text-editor.test.tsx', probe: 'Bezug einsetzen' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NF5c (13 Dec 2026): the outline of a text numbers at a depth the planner sets, and renumbers itself.
    id: 'text-gliederung',
    name: 'Text als Seite: „Gliederung“ 1 · 2 · 3 (wie viele Ebenen eine Nummer zeigt: 1., 1.1., 1.1.1.); nummeriert sich bei jeder Änderung neu',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/controls/text-editor.test.tsx', probe: 'data-rt-depth-choice' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NF5c (13 Dec 2026): a block's text as a file, Word, Text or Markdown, into the Ablage or downloaded.
    id: 'text-als-datei',
    name: 'Text eines Bausteins: „als Datei ausgeben“ als Word, Text oder Markdown, in die Ablage (verbundener Projektordner) oder als Download',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/block-text.test.tsx', probe: 'als Datei ausgeben' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NF5c (13 Dec 2026): a block's text as a Textbaustein of the own Vorlagenbibliothek.
    id: 'text-als-vorlage',
    name: 'Text eines Bausteins: „als Vorlage sichern“ als Textbaustein in die eigene Vorlagenbibliothek, Felder bleiben Felder',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/block-text.test.tsx', probe: 'als Vorlage sichern' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NF5h (14 Dec 2026): a text opened from the LV goes out as a file or into the library as well.
    id: 'lv-text-als-datei-vorlage',
    name: 'Text im LV, als Seite geöffnet: „als Datei ausgeben“ und „als Vorlage sichern“, benannt nach OZ oder Ort',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/lv/lv-grid.test.tsx', probe: 'a text opened from the LV has' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE12.5 (10 Dec 2026): the Vorbemerkungen are a Hauptbaustein; their page is their text.
    id: 'vorbemerkungen-text',
    name: 'Baustein „Vorbemerkungen“: sein Text im Texteditor; von Hand Geschriebenes überschreibt kein Lauf; geänderte Quelle: „Quelle übernehmen“ oder „Meinen Text behalten“',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/block-text.test.tsx', probe: 'Meinen Text behalten' },
    },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NE12.5 (10 Dec 2026): the Projektbeschreibung is a Hauptbaustein; its page is its text, the Projektangaben its source.
    id: 'projektbeschreibung-text',
    name: 'Baustein „Projektbeschreibung“: sein Text im Texteditor aus den Projektangaben; von Hand Geschriebenes überschreibt kein Lauf',
    today: {
      region: 'page',
      find: { checkedIn: 'packages/app-state/src/block-texts.test.ts', probe: 'projektbeschreibung' },
    },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NE8.5 (10 Dec 2026): „In Preisdatenbank übernehmen“ on its own page — the prices of an LV with their origin.
    id: 'preisdatenbank-uebernehmen-lv',
    name: 'Baustein „In Preisdatenbank übernehmen“: Preise eines LV mit Herkunft und Preisstand, nur auf Klick „Übernehmen“',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/preisuebernahme.test.tsx', probe: 'data-pdb-aufnahmen' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE8.6 (10 Dec 2026): „Vergabeterminplan“ on its own page — the dates of the tender per Los, a Stichtag.
    id: 'vergabeterminplan-termine',
    name: 'Baustein „Vergabeterminplan“: Termine je Los rückwärts vom Ausführungsbeginn, Puffer, Stichtag, Befunde',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/award-schedule.test.tsx', probe: 'data-vtp-plan' },
    },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // KA6.5 (9 Dec 2026): „Listen → Positionen“, step Gruppieren: a use per column, the Zulage's base
    // execution, the quantity, the live count with the positions.
    id: 'positionsfaecher-gruppieren',
    name: 'Baustein „Listen → Positionen“: je Spalte trennt, eigene, Zulage, im Text; Grundausführung; Menge; Zahl der Positionen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/beta-surfaces-2.test.tsx', probe: 'data-pf-use' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // KA6.5 (9 Dec 2026): step Text — the Positionsvorlage with „Feld einsetzen“, the text of one position.
    id: 'positionsfaecher-text',
    name: 'Baustein „Listen → Positionen“: Positionsvorlage mit Feldern schreiben, Text je Position ansehen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/beta-surfaces-2.test.tsx', probe: 'data-pf-editor' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // B5.24 (13 Dec 2026): the Mengenfächer's page in three windows, Eingang · Filter · Ausgang; a chosen
    // filter or position marks its cells in the table.
    id: 'mengenfaecher-fenster',
    name: 'Baustein „Mengenfächer“: Eingang, Filter, Ausgang; Filter oder Position wählen und die Zellen sehen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/mengenfaecher.test.tsx', probe: 'td[data-mf-hit]' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // B5.24: a value typed as a filter (its column found), a second filter column that combines.
    id: 'mengenfaecher-filter',
    name: 'Baustein „Mengenfächer“: Filter als Wert eingeben, Spalte finden; Filterspalte hinzufügen (kombiniert)',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/mengenfaecher.test.tsx', probe: '[data-mf-found]' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // B5.24: „+ Menge“, a quantity of the planner's own (a name, the column of the quantity).
    id: 'mengenfaecher-menge',
    name: 'Baustein „Mengenfächer“: eigene Menge anlegen und entfernen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/mengenfaecher.test.tsx', probe: '[data-mf-new-add]' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // B5.24: what no filter takes stands as „ohne Filter“, its values one click from being a filter.
    id: 'mengenfaecher-ohne-filter',
    name: 'Baustein „Mengenfächer“: „ohne Filter“ sehen, Wert mit einem Klick als Filter',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/mengenfaecher.test.tsx', probe: '[data-mf-quick]' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // KA6.5 (9 Dec 2026): a Positionsvorlage into the library and from it, on the step Text.
    id: 'positionsvorlage-bibliothek',
    name: 'Baustein „Listen → Positionen“: Positionsvorlage in die Bibliothek, aus der Bibliothek übernehmen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/positionsfaecher.test.tsx', probe: 'data-pf-save' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE13.3 (10 Dec 2026): the Legende of a column, filled on the page of „Liste“ beside the column's values.
    id: 'liste-legende',
    name: 'Baustein „Liste“: Legende einer Spalte füllen (Abkürzung mit Anzahl, das ganze Wort daneben, Werte ohne Eintrag genannt)',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/liste.test.tsx', probe: 'data-liste-legende-stand' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE13.3 (10 Dec 2026): a Legende into the library of the own settings and from it.
    id: 'liste-legende-bibliothek',
    name: 'Baustein „Liste“: Legende in die Bibliothek, aus der Bibliothek übernehmen',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/liste.test.tsx', probe: 'data-liste-legende-nehmen' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE13.4 (10 Dec 2026): the field „Wert, ausgeschrieben“ of a column with a Legende in the Positionsvorlage.
    id: 'positionsvorlage-ausgeschrieben',
    name: 'Baustein „Listen → Positionen“: Feld „ausgeschrieben“ einsetzen (das ganze Wort aus der Legende der Spalte; ein Wert ohne Eintrag gemeldet)',
    today: {
      region: 'page',
      find: { checkedIn: 'apps/gemeinsam/src/pages/positionsfaecher-legend.test.tsx', probe: 'data-pf-chip="written"' },
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    id: 'stecker-rolle-baukasten',
    name: 'Baukasten: die Verwendung jedes Steckers von IN in Worten unter seinen Anschlüssen („Datei: Angebot“)',
    today: { region: 'baukasten', find: ELSE('apps/gemeinsam/src/dock/plug-role.test.tsx', 'data-kn-rolle') },
    target: 'baukasten',
    step: 'kit',
    nature: 'display',
  },
  {
    id: 'stecker-rolle-waehlen',
    name: 'IN: die Verwendung eines Steckers wählen — Standard, Ausschreibungs-LV, Angebot, Vorlagen-LV oder Vergleichs-LV (in „Eigenschaften“ von IN, bei den Steckern)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/dock/plug-role.test.tsx', 'data-kp-stecker-rolle') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'flaechengewerke-gewerk',
    name: 'Baustein „Flächengewerke“: das Gewerk wählen, nach dem er rechnet — eines der mitgelieferten oder alle (in „Eigenschaften“)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/dock/gewerk-choice.test.tsx', 'data-kp-gewerk') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
  },
  {
    id: 'preisspiegel-angebote',
    name: 'Baustein „Preisspiegel“: die verglichenen Angebote mit ihrer Datei und dem Namen des Bieters (je Datei änderbar); die Angebote kommen nach ihrer Verwendung von IN',
    today: { region: 'page', find: ELSE('apps/gemeinsam/src/pages/bid-comparison-offers.test.tsx', 'data-ps-offers') },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    id: 'workflow-eingang-rolle',
    name: 'Workflow: die Verwendung eines Eingangs wählen, ohne Baukasten (je Stecker von IN; angeboten werden nur Dateien seiner Datenart)',
    today: { region: 'eigenschaften', find: ELSE('apps/gemeinsam/src/dock/workflow-inputs.test.tsx', 'data-workflow-input-role') },
    target: 'eigenschaften',
    step: null,
    nature: 'part',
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
    nature: 'gesture',
  },
  {
    id: 'start-neu',
    name: 'Start: Neues Projekt',
    today: { region: 'start', find: at('empty', '[data-frame-empty] .fr-k-haupt') },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE5.1 (10 Dec 2026): opens the list of the examples, each in two ways.
    id: 'start-beispiele',
    name: 'Start: Beispiel laden (Liste der Beispiele)',
    today: { region: 'start', find: at('empty', '[data-frame-empty] [data-frame-example-load]') },
    target: 'middle',
    step: null,
    nature: 'function',
  },
  {
    // NE5.1 (10 Dec 2026): an example with a guided demo opened without a run; the window „Demo“ leads.
    id: 'start-demo',
    name: 'Start: Demo starten (je Beispiel mit geführter Demo)',
    today: {
      region: 'start',
      find: at('empty', '[data-frame-empty] [data-frame-example-entry] [data-frame-example-demo]', ['[data-frame-empty] [data-frame-example-load]']),
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE5.1 (10 Dec 2026): what „Beispiel laden“ did before, per example.
    id: 'start-beispiel-fertig',
    name: 'Start: Fertiges Beispiel ansehen',
    today: {
      region: 'start',
      find: at('empty', '[data-frame-empty] [data-frame-example-entry] [data-frame-example-finished]', ['[data-frame-empty] [data-frame-example-load]']),
    },
    target: 'middle',
    step: null,
    nature: 'part',
  },
  {
    // NE5.4 (10 Dec 2026): the window „Demo“ while a demo runs: its steps, done by the state. NF4 (13 Dec 2026): it
    // floats, farbig gefasst, opened from the start page („Demo starten“), no longer in the right rail.
    id: 'demo-fenster',
    name: 'Fenster „Demo“ (schwebend, farbig gefasst): Schritte der geführten Demo, erledigt nach dem Stand des Projekts',
    today: { region: 'start', find: ELSE('apps/frame/src/demo-walk.test.tsx', "querySelector('[data-demo-steps]')") },
    target: 'rail-right',
    step: null,
    nature: 'function',
  },
  {
    id: 'demo-zeig-mir-wo',
    name: 'Demo: Zeig mir, wo (Zeichen, Seite oder Baustein des Schritts zeigen und markieren)',
    today: { region: 'start', find: ELSE('apps/frame/src/demo-walk.test.tsx', "querySelector('[data-demo-show]')") },
    target: 'rail-right',
    step: null,
    nature: 'function',
  },
  {
    // NF4b (13 Dec 2026): „weiter“ does an open step through the same actions as a click, then moves on.
    id: 'demo-weiter-zurueck',
    name: 'Demo: weiter (tut den offenen Schritt, dann zum nächsten) / zurück / einen Schritt wählen',
    today: { region: 'start', find: ELSE('apps/frame/src/demo-walk.test.tsx', "querySelector('[data-demo-next]')") },
    target: 'rail-right',
    step: null,
    nature: 'function',
  },
  {
    id: 'demo-beenden',
    name: 'Demo beenden (das Projekt bleibt, wie es ist)',
    today: { region: 'start', find: ELSE('apps/frame/src/demo-walk.test.tsx', "querySelector('[data-demo-end]')") },
    target: 'rail-right',
    step: null,
    nature: 'function',
  },
  {
    // NF4 (13 Dec 2026): the place to click is marked: a ring and the step's text in a box pointing at it.
    id: 'demo-markierung',
    name: 'Demo: die Stelle zum Klicken markiert, der Satz des Schritts im Kasten mit Pfeil daneben; der Kasten lässt sich verschieben und schließen',
    today: { region: 'start', find: ELSE('apps/gemeinsam/src/dock/demo-pointer.test.ts', 'demoMarkSelector') },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    // NF4b (13 Dec 2026): what „weiter“ cannot do is said at the box and in the window, in a few words.
    id: 'demo-weiter-grund',
    name: 'Demo: warum „weiter“ einen Schritt nicht tun kann',
    // B5.24: found on „Menge von Hand“ before any run (the Leistungsfächer's ↻ was the case until it was postponed).
    today: { region: 'start', find: ELSE('apps/frame/src/demo-walk.test.tsx', "querySelector('[data-demo-refused=\"keinePosition\"]')") },
    target: 'middle',
    step: null,
    nature: 'display',
  },
  {
    id: 'meldung-schliessen',
    name: 'Fehlermeldung schließen',
    today: {
      gap: 'a failure note stands at the foot only after something failed; none fails in the example',
    },
    target: 'status-bar',
    step: 'frame',
    nature: 'gesture',
  },
  /* ---------- NE17 (10 Dec 2026): functions that had no entry of their own, now commands ---------- */
  // The keys of the grid were one entry for several functions (taste-kopieren, taste-zellen, taste-alles-suchen):
  // each function is an entry and a command now, the key entries stay as their keys (nature part).
  {
    id: 'position-neu',
    name: 'Position: neu einfügen (+ in der Tabelle)',
    today: { region: 'palette', find: ELSE('apps/frame/src/commands-run.test.tsx', "'position-neu'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'position-kopieren',
    name: 'Position: kopieren (Strg+C)',
    today: { region: 'palette', find: ELSE('apps/frame/src/commands-run.test.tsx', "'position-kopieren'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'position-ausschneiden',
    name: 'Position: ausschneiden (Strg+X)',
    today: { region: 'palette', find: ELSE('apps/frame/src/commands-run.test.tsx', "'position-ausschneiden'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'position-duplizieren',
    name: 'Position: duplizieren (Strg+D)',
    today: { region: 'palette', find: ELSE('apps/frame/src/commands-run.test.tsx', "'position-duplizieren'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'position-loeschen',
    name: 'Position: löschen (Entf)',
    today: { region: 'palette', find: ELSE('apps/frame/src/commands-run.test.tsx', "'position-loeschen'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  {
    id: 'lv-alles-markieren',
    name: 'LV: alle Positionen markieren (Strg+A)',
    today: { region: 'palette', find: ELSE('apps/frame/src/commands-run.test.tsx', "'lv-alles-markieren'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
  // „Exportieren“ of the old palette (the command layer's exportieren): the LV in one format, a Stand with it.
  {
    id: 'lv-ausgeben',
    name: 'LV ausgeben in einem Format (X83, X82, X81, PDF, CSV)',
    today: { region: 'palette', find: ELSE('apps/frame/src/commands-run.test.tsx', "'lv-ausgeben'") },
    target: 'palette',
    step: null,
    nature: 'function',
  },
];
