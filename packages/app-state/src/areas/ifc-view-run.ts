import { highlight, type Scene } from '@lv-studio/bim-ansicht';
import type { ModuleFile } from '../module-results.js';
import type { IfcHighlightReport } from './ifc-view.js';

/*
 * What the runner of the IFC-Ansicht (`blocks/ifc-ansicht.ts`) shares with the store actions in
 * ifc-view.ts. In a file of its own, which the package's index does not export, so these helpers
 * stay out of its public API.
 */

export function textFrom(file: ModuleFile): string {
  if (typeof file.inhalt === 'string') return file.inhalt;
  return new TextDecoder('utf-8').decode(file.inhalt);
}

export function report(scene: Scene, source: string, ids: readonly string[]): IfcHighlightReport {
  const h = highlight(scene, ids);
  return {
    source,
    globalIds: new Set(ids).size,
    drawn: h.drawn,
    notDrawable: h.notDrawable,
    unknown: h.unknown,
  };
}
