/**
 * What a layout needs from the files shared by every folder: the session, the page catalogue, the
 * words, the motor and the whole Workflows. Only what an app imports today is listed.
 */
export { type MotorServices, useLists } from './motor.js';
export { PAGES, pageForStation, SharedPage } from './pages.js';
export {
  closeProject,
  createTrade,
  emptyProject,
  loadDemo,
  loadExampleFiles,
  openTarget,
  openWorkflow,
  projectEnsure,
  readProjectFile,
  recalculate,
  repeat,
  saveProject,
  saveSentence,
  undo,
  useSession,
} from './session.js';
export { type StationGroupWords, TEXTS } from './texts.js';
export {
  insertWholeWorkflow,
  loadWholeWorkflowFile,
  WHOLE_WORKFLOW_FILES,
  type WholeWorkflowAnswer,
  wholeWorkflowEntries,
} from './whole-workflows.js';
