/**
 * The frame's commands (Strg+K, NE17): every function of the app that a planner can call is exactly one
 * command here, named „Gegenstand: Tätigkeit“ in the words of `GLOSSARY.md` (the names are in
 * `COMMAND_WORDS` of `strings.ts`). Each points to its entry of the function inventory (`inventory.ts`,
 * whose field `nature` says which entries are functions) and to the action it calls: a method of
 * `FrameActions`, which `layout.tsx` implements with the frame's and the store's existing functions — a
 * command calls, it never does the work itself.
 *
 * A command that does nothing in the current state stays in the list and says why in a word (`why`,
 * read from `CommandState` when the palette opens); it never runs silently and never disappears. The key
 * shown beside a command is the chord that binds it (`FRAME_KEYS` in `keys.ts`, the grid's `LV_KEYS`),
 * so it is the real one. `commands.test.ts` holds the rule, `commands-run.test.tsx` runs the commands and
 * presses their keys in the frame.
 */
import { type KeyChord, LV_KEYS } from '@lv-studio/gemeinsam/lv';
import { FRAME_KEYS } from './keys.js';
import { COMMAND_WORDS } from './strings.js';

export type CommandId = keyof typeof COMMAND_WORDS.names;
export type Why = keyof typeof COMMAND_WORDS.why;
export type Ask = keyof typeof COMMAND_WORDS.ask;

/** What the commands' reasons read, taken once when the palette opens (it is modal: nothing changes while it is open). */
export interface CommandState {
  /** A project is open. */
  project: boolean;
  /** A Vergabeeinheit is the one shown. */
  ve: boolean;
  /** A Workflow is open. */
  workflow: boolean;
  /** The shown Vergabeeinheit has an LV-Erstellung the plus can add into. */
  lvWorkflow: boolean;
  /** The LV grid stands in the middle. */
  lvGrid: boolean;
  /** A row stands under the grid's cursor. */
  row: boolean;
  /** That row is a text between positions. */
  rowIsText: boolean;
  /** The open LV has Gliederungspunkte. */
  titles: boolean;
  /** The grid's view. */
  view: 'tabelle' | 'baum';
  canUndo: boolean;
  canRedo: boolean;
  /** A cell of the grid is being edited: its field has Strg+Z. */
  editing: boolean;
  /** A run goes on. */
  running: boolean;
  /** The Eingabemodus runs. */
  typing: boolean;
  /** Positions „entfallen“ in the open LV. */
  gone: number;
  /** The Baukasten fills the middle. */
  kit: boolean;
  /** A page with a way back stands in the middle. */
  page: boolean;
  pdfTool: boolean;
  converter: boolean;
  stationsView: 'ablauf' | 'art' | 'zustand';
  /** Fahrplan and Baukasten stand one level up (the Workflows of the VE). */
  upper: boolean;
  ownLogo: boolean;
  folderSupported: boolean;
  folderLinked: boolean;
  fullscreenPossible: boolean;
  /** The Beta's cut is on (Vergabe, Abrechnung and palette files are not offered). */
  beta: boolean;
  /** A guided demo runs; its step is the last; its window shows „Zeig mir, wo“ that can act. */
  demo: boolean;
  demoLast: boolean;
  demoShow: boolean;
  /** The start page offers examples (no project open). */
  examples: boolean;
}

/** The actions a command calls: `layout.tsx` gives each the frame's or the store's function that the button, menu item or key calls. */
export interface FrameActions {
  showWindow(id: FrameWindow): void;
  openLvList(naming: boolean): void;
  chooseProject(): void;
  chooseVe(): void;
  chooseWorkflow(): void;
  newProject(): void;
  openProject(): void;
  save(): void;
  saveCopy(): void;
  undo(): void;
  redo(): void;
  showFiles(): void;
  linkFolder(): void;
  outlineSettings(): void;
  refreshAll(): void;
  exportLv(format: string): void;
  showPosition(oz: string): void;
  saveStand(name: string): void;
  gridView(view: 'tabelle' | 'baum'): void;
  longColumn(): void;
  allLongTexts(): void;
  foldStep(): void;
  filter(): void;
  search(): void;
  markAll(): void;
  checkMarks(): void;
  typing(): void;
  gone(): void;
  insertOutline(kind: 'before' | 'after' | 'sub'): void;
  renameTitle(): void;
  deleteTitle(): void;
  newPosition(): void;
  copy(): void;
  cut(): void;
  duplicate(): void;
  removeRows(): void;
  positionWindow(): void;
  editCell(): void;
  markCell(): void;
  textAt(side: 'before' | 'after'): void;
  textAtStart(): void;
  textBeside(): void;
  openText(): void;
  addWorkflow(): void;
  addEmptyWorkflow(): void;
  loadWorkflowFile(): void;
  kit(): void;
  /** Place Fahrplan or Baukasten (NF2), as the signs of their heads do. */
  placeWindow(window: 'fahrplan' | 'baukasten', to: 'top' | 'bottom' | 'float' | 'large'): void;
  insertBlock(): void;
  legend(): void;
  fitFahrplan(): void;
  levelUp(): void;
  stationsView(view: 'ablauf' | 'art' | 'zustand'): void;
  browserOrder(): void;
  itemsTable(): void;
  notices(): void;
  theme(): void;
  fullscreen(): void;
  rails(): void;
  density(): void;
  /** The switch „Hinweise“ (NF8a): every explaining text and the floating hints, on or off. */
  hints(): void;
  ownSettings(): void;
  loadLogo(): void;
  resetLogo(): void;
  resetLayout(): void;
  tool(which: 'pdf' | 'wandler'): void;
  back(): void;
  examples(): void;
  demoNext(): void;
  demoShow(): void;
  demoEnd(): void;
}

/** The windows a command shows (the dock's ids in `layout.tsx`). */
export type FrameWindow =
  | 'projekt'
  | 'stationen'
  | 'dateien'
  | 'offene-punkte'
  | 'fahrplan'
  | 'eigenschaften'
  | 'gliederung'
  | 'verlauf'
  | 'einstellungen'
  | 'ueber'
  | 'demo';

export interface FrameCommand {
  id: CommandId;
  /** The inventory entry this command is the function of. */
  inventory: string;
  /** The key that runs it too: the chord its binding reads. */
  key?: KeyChord;
  /** The one input it asks for first. */
  ask?: Ask;
  /** Why it cannot run now, as a word of `COMMAND_WORDS.why`; null: it can. */
  why(s: CommandState): Why | null;
  /** The action it calls (`input`: the answer to `ask`, else ''). */
  run(a: FrameActions, input: string): void;
}

const always = (): null => null;
const needsProject = (s: CommandState): Why | null => (s.project ? null : 'noProject');
const needsLv = (s: CommandState): Why | null =>
  !s.project ? 'noProject' : s.lvGrid ? null : 'noLv';
const needsRow = (s: CommandState): Why | null => needsLv(s) ?? (s.row ? null : 'noRow');
const needsDemo = (s: CommandState): Why | null => (s.demo ? null : 'noDemo');

/** A window shown by its command „Fenster …: zeigen“. */
const windowCommand = (
  id: CommandId,
  inventory: string,
  window: FrameWindow,
  why: FrameCommand['why'] = always,
): FrameCommand => ({
  id,
  inventory,
  why,
  run: (a) => a.showWindow(window),
});

/** „Fahrplan: oben andocken“ … „Baukasten: Vollbild“: the four places of Fahrplan and Baukasten (NF2), beside the signs of their heads. */
function placeCommands(window: 'fahrplan' | 'baukasten'): FrameCommand[] {
  return (
    [
      ['oben', 'top'],
      ['unten', 'bottom'],
      ['schwebend', 'float'],
      ['vollbild', 'large'],
    ] as const
  ).map(([word, to]) => ({ id: `${window}-${word}` as CommandId, inventory: `${window}-${word}`, why: always, run: (a: FrameActions) => a.placeWindow(window, to) }));
}

/** The frame's commands, in the order of their Gegenstand and Tätigkeit as the palette shows them (`orderedCommands`). */
export const FRAME_COMMANDS: readonly FrameCommand[] = [
  /* ---------- Projekt, Vergabeeinheit, Workflow ---------- */
  { id: 'projekt-neu', inventory: 'neues-projekt', why: always, run: (a) => a.newProject() },
  { id: 'projekt-oeffnen', inventory: 'projekt-oeffnen', why: always, run: (a) => a.openProject() },
  { id: 'projekt-speichern', inventory: 'speichern', why: needsProject, run: (a) => a.save() },
  {
    id: 'projekt-speichern-unter',
    inventory: 'speichern-unter',
    why: needsProject,
    run: (a) => a.saveCopy(),
  },
  {
    id: 'projekt-eigenschaften',
    inventory: 'projekt-phasen',
    why: needsProject,
    run: (a) => a.chooseProject(),
  },
  { id: 've-waehlen', inventory: 'lv-switch', why: needsProject, run: (a) => a.openLvList(false) },
  { id: 've-anlegen', inventory: 'lv-new', why: needsProject, run: (a) => a.openLvList(true) },
  {
    id: 've-eigenschaften',
    inventory: 've-eigenschaften',
    why: (s) => needsProject(s) ?? (s.ve ? null : 'noVe'),
    run: (a) => a.chooseVe(),
  },
  {
    id: 'workflow-hinzufuegen',
    inventory: 'workflow-add',
    why: needsProject,
    run: (a) => a.addWorkflow(),
  },
  {
    id: 'workflow-leer',
    inventory: 'workflow-add-empty',
    why: (s) => needsProject(s) ?? (s.lvWorkflow ? null : 'noLvWorkflow'),
    run: (a) => a.addEmptyWorkflow(),
  },
  {
    id: 'workflow-aus-datei',
    inventory: 'workflow-add-file',
    why: (s) => needsProject(s) ?? (s.beta ? 'notInBeta' : s.ve ? null : 'noVe'),
    run: (a) => a.loadWorkflowFile(),
  },
  {
    id: 'workflow-eigenschaften',
    inventory: 'eigenschaften-workflow',
    why: (s) => needsProject(s) ?? (s.workflow ? null : 'noWorkflow'),
    run: (a) => a.chooseWorkflow(),
  },

  /* ---------- LV ---------- */
  {
    id: 'lv-aktualisieren',
    inventory: 'lv-aktualisieren',
    why: (s) => needsProject(s) ?? (s.running ? 'running' : null),
    run: (a) => a.refreshAll(),
  },
  {
    id: 'lv-ausgeben',
    inventory: 'lv-ausgeben',
    ask: 'format',
    why: needsProject,
    run: (a, format) => a.exportLv(format),
  },
  {
    id: 'lv-rueckgaengig',
    inventory: 'rueckgaengig',
    key: FRAME_KEYS.undo,
    why: (s) => (s.editing ? 'cellOpen' : s.canUndo ? null : 'nothingToUndo'),
    run: (a) => a.undo(),
  },
  {
    id: 'lv-wiederholen',
    inventory: 'wiederholen',
    key: FRAME_KEYS.redo,
    why: (s) => (s.editing ? 'cellOpen' : s.canRedo ? null : 'nothingToRedo'),
    run: (a) => a.redo(),
  },
  {
    id: 'lv-tabelle',
    inventory: 'ansicht-tabelle',
    why: (s) => needsLv(s) ?? (s.view === 'tabelle' ? 'already' : null),
    run: (a) => a.gridView('tabelle'),
  },
  {
    id: 'lv-baum',
    inventory: 'ansicht-baum',
    why: (s) => needsLv(s) ?? (s.view === 'baum' ? 'already' : null),
    run: (a) => a.gridView('baum'),
  },
  {
    id: 'lv-langtext-spalte',
    inventory: 'langtext-spalte',
    why: (s) => needsLv(s) ?? (s.view === 'tabelle' ? null : 'onlyTable'),
    run: (a) => a.longColumn(),
  },
  { id: 'lv-langtexte', inventory: 'langtexte-auf', why: needsLv, run: (a) => a.allLongTexts() },
  {
    id: 'lv-stufen',
    inventory: 'titelansicht',
    why: (s) => needsLv(s) ?? (s.titles ? null : 'noTitles'),
    run: (a) => a.foldStep(),
  },
  { id: 'lv-filter', inventory: 'tabelle-filter', why: needsLv, run: (a) => a.filter() },
  {
    id: 'lv-suchen',
    inventory: 'tabelle-suche',
    key: LV_KEYS.search,
    why: needsLv,
    run: (a) => a.search(),
  },
  {
    id: 'lv-alles-markieren',
    inventory: 'lv-alles-markieren',
    key: LV_KEYS.markAll,
    why: needsLv,
    run: (a) => a.markAll(),
  },
  {
    id: 'pruefmarken-hervorheben',
    inventory: 'pruefmarken',
    why: needsLv,
    run: (a) => a.checkMarks(),
  },
  {
    id: 'eingabemodus',
    inventory: 'eingabemodus-beginnen',
    why: (s) => needsLv(s) ?? (s.typing ? 'typingRuns' : null),
    run: (a) => a.typing(),
  },
  {
    id: 'entfallene-entfernen',
    inventory: 'entfallene-entfernen',
    why: (s) => needsLv(s) ?? (s.gone > 0 ? null : 'noGone'),
    run: (a) => a.gone(),
  },
  {
    id: 'stand-sichern',
    inventory: 'lv-stand-sichern',
    ask: 'standName',
    why: needsProject,
    run: (a, name) => a.saveStand(name),
  },

  /* ---------- Gliederung, Gliederungspunkt, Position, Text ---------- */
  {
    id: 'gliederung-nummerierung',
    inventory: 'gliederung-nummerierung',
    why: needsProject,
    run: (a) => a.outlineSettings(),
  },
  {
    id: 'gliederungspunkt-davor',
    inventory: 'titel-davor',
    why: needsLv,
    run: (a) => a.insertOutline('before'),
  },
  {
    id: 'gliederungspunkt-danach',
    inventory: 'titel-danach',
    why: needsLv,
    run: (a) => a.insertOutline('after'),
  },
  {
    id: 'gliederungspunkt-darunter',
    inventory: 'untertitel',
    why: needsLv,
    run: (a) => a.insertOutline('sub'),
  },
  {
    id: 'gliederungspunkt-umbenennen',
    inventory: 'gliederungspunkt-umbenennen',
    why: needsRow,
    run: (a) => a.renameTitle(),
  },
  {
    id: 'gliederungspunkt-loeschen',
    inventory: 'gliederungspunkt-loeschen',
    why: needsRow,
    run: (a) => a.deleteTitle(),
  },
  {
    id: 'position-zeigen',
    inventory: 'gliederung-sprung',
    ask: 'oz',
    why: needsProject,
    run: (a, oz) => a.showPosition(oz),
  },
  {
    id: 'position-neu',
    inventory: 'position-neu',
    key: LV_KEYS.newPosition,
    why: needsLv,
    run: (a) => a.newPosition(),
  },
  {
    id: 'position-kopieren',
    inventory: 'position-kopieren',
    key: LV_KEYS.copy,
    why: needsRow,
    run: (a) => a.copy(),
  },
  {
    id: 'position-ausschneiden',
    inventory: 'position-ausschneiden',
    key: LV_KEYS.cut,
    why: needsRow,
    run: (a) => a.cut(),
  },
  {
    id: 'position-duplizieren',
    inventory: 'position-duplizieren',
    key: LV_KEYS.duplicate,
    why: needsRow,
    run: (a) => a.duplicate(),
  },
  {
    id: 'position-loeschen',
    inventory: 'position-loeschen',
    key: LV_KEYS.remove,
    why: needsRow,
    run: (a) => a.removeRows(),
  },
  {
    id: 'position-fenster',
    inventory: 'positionsfenster',
    why: needsRow,
    run: (a) => a.positionWindow(),
  },
  {
    id: 'zelle-bearbeiten',
    inventory: 'zelle-bearbeiten',
    key: LV_KEYS.edit,
    why: needsRow,
    run: (a) => a.editCell(),
  },
  {
    id: 'pruefmarke-setzen',
    inventory: 'pruefmarke-setzen',
    key: LV_KEYS.mark,
    why: needsRow,
    run: (a) => a.markCell(),
  },
  { id: 'text-davor', inventory: 'text-davor', why: needsRow, run: (a) => a.textAt('before') },
  { id: 'text-danach', inventory: 'text-danach', why: needsRow, run: (a) => a.textAt('after') },
  { id: 'text-anfang', inventory: 'text-anfang', why: needsLv, run: (a) => a.textAtStart() },
  {
    id: 'text-neben-gliederungspunkt',
    inventory: 'text-neben-gliederungspunkt',
    why: needsRow,
    run: (a) => a.textBeside(),
  },
  {
    id: 'text-oeffnen',
    inventory: 'text-oeffnen',
    why: (s) => needsRow(s) ?? (s.rowIsText ? null : 'notText'),
    run: (a) => a.openText(),
  },

  /* ---------- Baukasten, Baustein, Fahrplan ---------- */
  { id: 'baukasten', inventory: 'fenster-baukasten', why: always, run: (a) => a.kit() },
  // NF2: Fahrplan and Baukasten have no signs in their heads; they are placed here, by their head or by a double-click on it.
  ...placeCommands('baukasten'),
  {
    id: 'baustein-einfuegen',
    inventory: 'baustein-hinzufuegen',
    why: needsProject,
    run: (a) => a.insertBlock(),
  },
  ...placeCommands('fahrplan'),
  { id: 'fahrplan-legende', inventory: 'fahrplan-legende', why: always, run: (a) => a.legend() },
  {
    id: 'fahrplan-einpassen',
    inventory: 'fahrplan-einpassen',
    why: always,
    run: (a) => a.fitFahrplan(),
  },
  {
    id: 'fahrplan-hoeher',
    inventory: 'fahrplan-ebene-hoeher',
    why: (s) => needsProject(s) ?? (s.upper ? 'alreadyUp' : s.lvWorkflow ? null : 'noLvWorkflow'),
    run: (a) => a.levelUp(),
  },

  /* ---------- the windows ---------- */
  windowCommand('fenster-projekt-browser', 'fenster-projekt', 'projekt'),
  windowCommand('fenster-workflow', 'fenster-stationen', 'stationen'),
  windowCommand('fenster-dateien', 'tab-dateien', 'dateien'),
  windowCommand('fenster-offene-punkte', 'tab-offene-punkte', 'offene-punkte'),
  windowCommand('fenster-fahrplan', 'fenster-fahrplan', 'fahrplan'),
  windowCommand('fenster-eigenschaften', 'fenster-eigenschaften', 'eigenschaften'),
  windowCommand('fenster-gliederung', 'fenster-gliederung', 'gliederung'),
  windowCommand('fenster-verlauf', 'fenster-verlauf', 'verlauf'),
  windowCommand('fenster-einstellungen', 'einstellungen', 'einstellungen'),
  windowCommand('fenster-ueber', 'ueber', 'ueber'),
  windowCommand('fenster-demo', 'demo-fenster', 'demo', needsDemo),
  {
    id: 'workflow-nach-ablauf',
    inventory: 'stationen-ansicht',
    why: (s) => (s.stationsView === 'ablauf' ? 'already' : null),
    run: (a) => a.stationsView('ablauf'),
  },
  {
    id: 'workflow-nach-art',
    inventory: 'stationen-kategorie',
    why: (s) => (s.stationsView === 'art' ? 'already' : null),
    run: (a) => a.stationsView('art'),
  },
  {
    id: 'workflow-nach-zustand',
    inventory: 'stationen-zustand',
    why: (s) => (s.stationsView === 'zustand' ? 'already' : null),
    run: (a) => a.stationsView('zustand'),
  },
  {
    id: 'projekt-browser-ordnung',
    inventory: 'browser-ordnung',
    why: always,
    run: (a) => a.browserOrder(),
  },

  /* ---------- Ablage, Offene Punkte, Hinweise ---------- */
  { id: 'ablage-zeigen', inventory: 'projektordner', why: needsProject, run: (a) => a.showFiles() },
  {
    id: 'ablage-verknuepfen',
    inventory: 'ablage-verknuepfen',
    why: (s) =>
      needsProject(s) ??
      (!s.folderSupported ? 'noFolderSupport' : s.folderLinked ? 'linked' : null),
    run: (a) => a.linkFolder(),
  },
  {
    id: 'offene-punkte-tabelle',
    inventory: 'offene-punkte-tabelle',
    why: needsProject,
    run: (a) => a.itemsTable(),
  },
  { id: 'hinweise-zeigen', inventory: 'hinweise', why: always, run: (a) => a.notices() },

  /* ---------- Darstellung and Einstellungen ---------- */
  { id: 'darstellung-hell-dunkel', inventory: 'hell-dunkel', why: always, run: (a) => a.theme() },
  {
    id: 'vollbild',
    inventory: 'vollbild',
    why: (s) => (s.fullscreenPossible ? null : 'noFullscreen'),
    run: (a) => a.fullscreen(),
  },
  { id: 'leisten', inventory: 'leiste-ausklappen', why: always, run: (a) => a.rails() },
  { id: 'dichte', inventory: 'dichte', why: always, run: (a) => a.density() },
  {
    id: 'hinweise-an-aus',
    inventory: 'einfuegen-erklaerung',
    why: always,
    run: (a) => a.hints(),
  },
  {
    id: 'eigene-einstellungen',
    inventory: 'eigene-einstellungen',
    why: needsProject,
    run: (a) => a.ownSettings(),
  },
  { id: 'logo-laden', inventory: 'logo-eigenes', why: always, run: (a) => a.loadLogo() },
  {
    id: 'logo-standard',
    inventory: 'logo-standard',
    why: (s) => (s.ownLogo ? null : 'noOwnLogo'),
    run: (a) => a.resetLogo(),
  },
  {
    id: 'layout-zuruecksetzen',
    inventory: 'layout-zuruecksetzen',
    why: always,
    run: (a) => a.resetLayout(),
  },

  /* ---------- the tools, a page, examples and the demo ---------- */
  {
    id: 'pdf-werkzeug',
    inventory: 'pdf-werkzeug',
    why: (s) => (s.pdfTool ? 'alreadyOpen' : null),
    run: (a) => a.tool('pdf'),
  },
  {
    id: 'wandler',
    inventory: 'wandler',
    why: (s) => (s.converter ? 'alreadyOpen' : null),
    run: (a) => a.tool('wandler'),
  },
  {
    id: 'seite-zurueck',
    inventory: 'seite-zurueck',
    why: (s) => (s.page ? null : 'noPage'),
    run: (a) => a.back(),
  },
  {
    id: 'beispiel-laden',
    inventory: 'start-beispiele',
    why: (s) => (s.project ? 'projectOpen' : s.examples ? null : 'noExamples'),
    run: (a) => a.examples(),
  },
  {
    id: 'demo-weiter',
    inventory: 'demo-weiter-zurueck',
    why: (s) => needsDemo(s) ?? (s.demoLast ? 'lastStep' : null),
    run: (a) => a.demoNext(),
  },
  {
    id: 'demo-zeigen',
    inventory: 'demo-zeig-mir-wo',
    why: (s) => needsDemo(s) ?? (s.demoShow ? null : 'demoWindowClosed'),
    run: (a) => a.demoShow(),
  },
  { id: 'demo-beenden', inventory: 'demo-beenden', why: needsDemo, run: (a) => a.demoEnd() },
];

/** A command's name as the palette shows it: „Gegenstand: Tätigkeit“. */
export function commandName(id: CommandId): string {
  const [subject, action] = COMMAND_WORDS.names[id];
  return `${subject}: ${action}`;
}

/**
 * The palette's order: by Gegenstand, then by Tätigkeit (German collation). A command that cannot run now
 * keeps its place among its Gegenstand's (NE17.2: grouping those that can run first would tear a
 * Gegenstand apart; the list does not jump while typing either way, since the palette is modal).
 */
export function orderedCommands(list: readonly FrameCommand[] = FRAME_COMMANDS): FrameCommand[] {
  const collate = new Intl.Collator('de');
  return [...list].sort((x, y) => {
    const [sx, ax] = COMMAND_WORDS.names[x.id];
    const [sy, ay] = COMMAND_WORDS.names[y.id];
    return collate.compare(sx, sy) || collate.compare(ax, ay);
  });
}
