/**
 * The PDF tool's plan and comment view as shared parts, without the engine: the session and its desk,
 * the work area (bar, strip, canvas), and the parts the hosts arrange in their windows — pages,
 * bookmarks, the list „Markierungen“, the window „Kommentare“, „Eigenschaften“, the layers, the search, the „Werkzeugkasten“,
 * the tip box („Tipps“) — and the marking file's two steps.
 * Served as `@lv-studio/gemeinsam/plan`: the standalone `pdf-werkzeug.html` and LV-Studio's page
 * `pdf-plan` (`../plan-page.tsx`) show the same parts. It lists only what the standalone tool imports.
 */
export { PlanComments, PlanCommentsCount } from './comments.js';
export { EXAMPLE_PAGES_COUNT, type ExampleOpened, openExample, openPagesExample } from './example.js';
export { Explain, useWarn } from './explain.js';
export { loadMarkings, type MarkingFileWords, saveMarkings } from './file.js';
export { PlanLayers } from './layers.js';
export { PlanMarkings, PlanMarkingsCount, PlanMarkingsFilterButton } from './markings.js';
export { PlanBookmarks, PlanPages, PlanSearch } from './pages.js';
export { PlanTipBox, type PlanTipBoxProps } from './plan-tip-box.js';
export { PlanProperties, type PlanPropertiesProps } from './properties.js';
export { type PagePictures, PlanDesk, type PlanMode, PlanSession, type PlanState, type PlanTool, useDesk, usePlan } from './session.js';
/** The text recognition a host may hand to its desk PDF-Werkzeug„PDF-Werkzeug mit Texterkennung“ does). */
export type { TextRecognition } from '@lv-studio/plaene';
export { BookmarkSign, CommentsSign, FolderSign, ListSign, PagesSign, SearchSign, ToolboxSign } from './signs.js';
export { PlanToolbox, type PlanToolboxProps } from './toolbox.js';
export type { ToolChestStore } from './toolbox-store.js';
export { PlanWorkspace, type PlanWorkspaceProps } from './workspace.js';
