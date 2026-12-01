/**
 * Write the sample LVs as PDF into `beispiele/`: blank, priced, and priced with
 * the cover sheet from the demo project's master data (`LV_mit_Deckblatt.pdf`).
 *
 * Run with `npx vite-node beispiele/_pdf_erzeugen.ts`.
 *
 * From the demo room list through the real generator and the real renderer, so
 * the sample cannot drift from what the app produces.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateInto } from '@lv-studio/core';
import {
  DEMO_MAPPING,
  DEMO_PROJECT_NAME,
  defaultPrices,
  defaultRules,
  defaultTemplates,
  defaultUnits,
  demoTableV1,
  generate,
  parseRooms,
} from '@lv-studio/flaechen';
import { buildLvPdf } from '@lv-studio/pdf';
import { coverSheet, demoProjectInfo, projectTitle } from '@lv-studio/projekt';

const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const result = generate({
  rooms,
  rules: defaultRules(),
  prices: defaultPrices(),
  templates: defaultTemplates(),
  units: defaultUnits(),
});
const lv = generateInto(result, { moduleKey: 'flaechen' });
const titles = lv.titles.map((title) => ({ oz: title.key, name: title.name }));

for (const priced of [false, true]) {
  const pdf = buildLvPdf(titles, lv.positions, {
    projectName: DEMO_PROJECT_NAME,
    withPrices: priced,
    vat: 19,
    // Fixed, so re-running does not churn the file for no reason.
    date: new Date('2026-10-06T12:00:00.000Z'),
    producer: 'LV-Studio Beispiel',
  });
  const name = `LV_Lindenhof_${priced ? 'bepreist' : 'blanko'}.pdf`;
  writeFileSync(join(here, name), pdf.bytes);
  console.log(`${name} · ${pdf.pages} Seiten · ${pdf.bytes.length} Bytes`);
}

// The cover sheet the app prints from the project's master data, the same way
// the PDF export in `packages/app-state` builds it. All of it is fictional.
const info = demoProjectInfo();
const withCover = buildLvPdf(titles, lv.positions, {
  projectName: projectTitle(info, DEMO_PROJECT_NAME),
  cover: { ...coverSheet(info), beschreibung: info.beschreibung },
  withPrices: true,
  vat: 19,
  date: new Date('2026-10-06T12:00:00.000Z'),
  producer: 'LV-Studio Beispiel',
});
writeFileSync(join(here, 'LV_mit_Deckblatt.pdf'), withCover.bytes);
console.log(`LV_mit_Deckblatt.pdf · ${withCover.pages} Seiten · ${withCover.bytes.length} Bytes`);
