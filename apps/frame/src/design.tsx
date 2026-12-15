/**
 * How the layout "frame" draws the shared parts: the plain controls of `plainDesign` with the
 * class prefix `fr` (drawn in `frame.css`), the shared words (`TEXTS`, with the frame's station group
 * words), and the frame's services —
 * its messages (a plain one in the status line, a failure as a note at the foot), its recalculation,
 * the file dialog, the example files. The view state itself (`useFrame`, the skin, light or dark, the
 * density) is in `frame-state.ts`, which loads no engine; it is re-exported here.
 */
import { exampleFilesFromBase64 } from '@lv-studio/app-state';
import {
  type MotorServices,
  projectEnsure,
  readProjectFile,
  recalculate,
} from '@lv-studio/gemeinsam/app';
import type { Design } from '@lv-studio/gemeinsam/controls';
import { navigate } from '@lv-studio/gemeinsam/dock';
import { fileDialog, plainDesign } from '@lv-studio/gemeinsam/design-plain';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { FilesSign } from './icons.js';
import { say, unsay, warn } from './frame-state.js';
import { T } from './strings.js';

export * from './frame-state.js';

/* ---------- the Design ---------- */

let examples: Record<string, Uint8Array> | null = null;
const exampleFiles = () => {
  examples ??= exampleFilesFromBase64(BEISPIEL_DATEIEN);
  return examples;
};

export const MOTOR: MotorServices = {
  reportMessage: say,
  recalculate: () => recalculate(T.occasion),
  projectEnsure: () => projectEnsure(T.empty.newName, T.empty.newTrade),
  openProjectFile: async (f) => {
    const r = await readProjectFile(f);
    if (r.ok) say(T.message.opened(f.name));
    else warn(T.message.notOpened(f.name, r.reason));
  },
  lvChanged: () => void recalculate(T.occasion),
  // The frame has no question „Was soll daraus werden?“ yet; the file is named and left alone.
  fileQuestions: (f) => {
    if (f) warn(T.message.notOpened(f.name, T.notYet.page(f.name)));
  },
};

const plain = plainDesign('frame', 'fr');

export const FRAME_DESIGN: Design = {
  ...plain,
  // An empty project folder or Ablage (KB5): the folder of the rail's „Dateien“, then „…“.
  ui: {
    ...plain.ui,
    Empty: ({ sign, label, data }) => (
      <p role="status" aria-label={label} title={label} data-empty={sign} {...data}>
        <FilesSign />
        <span aria-hidden="true">…</span>
      </p>
    ),
  },
  texts: plain.texts,
  services: {
    reportMessage: say,
    reportWarning: warn,
    withdrawMessage: unsay,
    recalculate: () => recalculate(T.occasion),
    chooseFile: fileDialog,
    exampleFiles,
    toPosition: (key) => navigate({ kind: 'position', key }),
  },
  motor: MOTOR,
};
