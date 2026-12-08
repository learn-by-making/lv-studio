import { pdfToLv } from '@lv-studio/drehscheibe';
import { bytesOf } from '../areas/plans-run.js';
import { fileOf, messageText } from '../runner-helpers.js';
import type { ReadLv } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

export const lvAusPdfBehaviour = defineBehaviour('lv-aus-pdf', {
  /**
   * „LV aus PDF lesen“: the LV of a printed LV (a PDF with text) on the `lv` wire, tagged as read
   * like the LV of „LV lesen“, so it never becomes the project's LV by itself. The Wandler's PDF
   * reader and its table → LV step (`pdfToLv` in `@lv-studio/drehscheibe`), never a second
   * reader. A missing quantity stays missing (`quantityMissing`). The reader's messages go along:
   * as lines (`bericht`, the node's report) and with their kind and line (`meldungen`, the page).
   */
  runner: (context) => async ({ instance }) => {
    const file = fileOf(context, instance.id);
    if (!/\.pdf$/i.test(file.name)) throw new Error(`„${file.name}“ ist keine PDF-Datei.`);
    const read = await pdfToLv(bytesOf(file), file.name);
    if (!read.ok) throw new Error(read.fehler);
    const { titel: titles, positionen: positions } = read.ergebnis;
    const order = { verworfen: 0, unklar: 1, info: 2 } as const;
    const lines = [...read.bericht].sort((a, b) => order[a.art] - order[b.art]).map(messageText);
    const payload: ReadLv = {
      kind: 'gaeb-lv',
      datei: file.name,
      titles,
      positions,
      bericht: [`${positions.length} Positionen und ${titles.length} Titel aus ${file.name} (PDF).`, ...lines],
      meldungen: read.bericht,
    };
    return { lv: [payload] };
  },
});
