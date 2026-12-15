/**
 * What a layout needs from the files shared by every folder: the session, the page catalogue, the
 * words, the motor and the whole Workflows. Only what an app imports today is listed.
 */
export { type MotorServices, useLists } from './motor.js';
export { PAGES, pageForStation, SharedPage } from './pages.js';
export {
  backToStart,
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
  startDemoFiles,
  undo,
  useSession,
} from './session.js';
export { RecoveryOffer } from './recovery.js';
export { TEXTS } from './texts.js';
export {
  insertWholeWorkflow,
  loadWholeWorkflowFile,
  WHOLE_WORKFLOW_FILES,
  type WholeWorkflowAnswer,
  wholeWorkflowEntries,
} from './whole-workflows.js';
