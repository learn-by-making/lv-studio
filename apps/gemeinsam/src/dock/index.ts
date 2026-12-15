/**
 * The dock, its windows and the graph parts the frame uses. Only what an app imports today is
 * listed, so a new name here is a deliberate widening of what the folder offers.
 */
// The frame scopes the shared node-mark rules with `data-kit-window` on its Baukasten, so their
// stylesheet is loaded here.
import './kit-window.css';
export { type Dock, DockFrame, type DockRailSlot, type DockRails, type DockWords, useDock } from './dock-frame.js';
export { Rail, type RailEntry, type RailItem, type RailWords } from './rail.js';
export { closeWindow, type DockConfig, type DockRepair, type DockSpot, type DockZone, moveWindow, resetArrangement, toggleLarge } from './dock.js';
export { FilePreviewWindows } from './file-preview.js';
export { navigate, navigateDone, navigationNow, setNavigator, useNavigation } from './frame.js';
export { type CableShape, cablePath, KitGraph } from './graph.js';
export { BLOCK_TABS, type BlockTab, BlockTabs, type BlockTabsWords } from './block-tabs.js';
export { resetBlockSteps } from './block-steps.js';
export { showKitSidebar } from './kit-sidebar.js';
export { ChosenBlocksProperties } from './kit-menu.js';
export { levelUp, NetMapLevel, NetMapView } from './net-map.js';
export { Notices, type NoticesWords } from './notices.js';
export { PROPERTIES_WINDOW_ID, useCursorSelects } from './properties.js';
export { followSelection, select, selectionNow, useSelection } from './selection.js';
export { StatusLine, type StatusLineWords } from './status-line.js';
export { TabStrip, type TabStripView, type TabStripWords } from './tab-strip.js';
export { TopTabs, type TopTabsWords } from './top-tabs.js';
export { KIT_WINDOW_ID, showWindow, TRANSIT_WINDOW_ID, WindowFrame } from './window-frame.js';
export { WorkflowProperties, type WorkflowPropertiesWords } from './workflow-properties.js';
export {
  activeLvWorkflow,
  currentStation,
  LvStationPage,
  RemoveWorkflowConfirm,
  showLvGrid,
  type LvStationView,
  useLvGridShown,
  useLvStationView,
  useRemoveWorkflowProblem,
  standAt,
} from './workflow-tabs.js';
export { setSurfaceInWindow } from './level.js';
export { shownLevelNow } from './shown-level.js';
export { PageWindows } from './page-window.js';
export { ProjectBrowser, type ProjectBrowserWords } from './project-browser.js';
export { closeDemoBox, DemoPointer, DemoWindow, type DemoWindowIds, type DemoWindowName, type DemoWords, demoGo, demoNow, endDemo, moveDemoBox, showDemoBox, startGuidedDemo, useDemo } from './demo.js';
