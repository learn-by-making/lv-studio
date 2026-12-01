/**
 * „Projekt als Datei sichern“ on the error boundary: after a render error the stores still hold
 * the project, so it is written out as a plain download. Deliberately not `saveProjectFile`: a project
 * folder may be what is broken, and a file in the downloads is the one way out that needs nothing else.
 */
import { download, projectDownloadName, useStack } from '@lv-studio/app-state';
import { T } from './strings.js';

export function saveAfterCrash(): string {
  const sp = useStack.getState();
  if (!sp.stack) return T.crash.noProject;
  const name = projectDownloadName(sp.stack);
  download(name, sp.saveStack(), 'application/json');
  return T.crash.saved(name);
}
