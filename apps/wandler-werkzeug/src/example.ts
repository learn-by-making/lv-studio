/**
 * „Beispiel öffnen“ of the standalone Wandler: three fictional files of the repository's examples (`beispiele/`),
 * each a tab with a target that shows what the Wandler does — a room list as CSV to Excel, a door list as CSV to PDF,
 * a GAEB LV (X83) to Excel. Vite folds the three texts into the page (`?raw`; together about 13 KB), so the example
 * works from `file://` without the demo bundle of LV-Studio (`beispiele-daten.gen.ts`, 1.6 MB). All three are UTF-8
 * text, so the bytes the Wandler reads are the files' own.
 */
import type { ConverterDesk, RestoredConversion } from '@lv-studio/drehscheibe';
import gaebLv from '../../../beispiele/feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83?raw';
import raumliste from '../../../beispiele/Raumliste_Lindenhof.csv?raw';
import tuerliste from '../../../beispiele/Tuerliste_Sonnenhof_EG.csv?raw';

const file = (name: string, text: string) => ({ name, bytes: new TextEncoder().encode(text) });

/** The example's conversions: source, target, no name of their own (the tabs follow their automatic names). */
export function exampleConversions(): RestoredConversion[] {
  return [
    { name: null, source: 'Raumliste_Lindenhof.csv', target: 'xlsx', phase: null, file: file('Raumliste_Lindenhof.csv', raumliste) },
    { name: null, source: 'Tuerliste_Sonnenhof_EG.csv', target: 'pdf', phase: null, file: file('Tuerliste_Sonnenhof_EG.csv', tuerliste) },
    { name: null, source: '01_LV_Trockenbau_Nordtor.X83', target: 'xlsx', phase: null, file: file('01_LV_Trockenbau_Nordtor.X83', gaebLv) },
  ];
}

/**
 * Open the example beside the open tabs (an untouched empty tab goes); the first of it is shown. When nothing was
 * unsaved before, the example counts as saved: only looking at it is no work to lose. How many tabs it opened.
 */
export async function openExample(desk: ConverterDesk): Promise<number> {
  const before = desk.get().unsaved;
  const ids = await desk.restore(exampleConversions(), { replace: false });
  if (!before) desk.saved();
  return ids.length;
}
