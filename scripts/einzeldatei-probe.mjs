#!/usr/bin/env node
/**
 * Probe of the built single files, as a user opens them: from `file://`, without a server.
 *
 *   npm run build:single --workspace @lv-studio/wandler-werkzeug
 *   npm run build:single --workspace @lv-studio/pdf-werkzeug
 *   npm run build:single --workspace @lv-studio/studio
 *   node scripts/einzeldatei-probe.mjs
 *
 * 1. Size: the PDF tool and lv-studio.html stay under their limit, their size of 1 Dec 2026 plus about
 *    ten percent, so growth is a decision. The Wandler has no limit; its size is only printed.
 * 2. Wandler: a CSV LV table (Lindenhof) is dropped, converted to GAEB, and the file it offers is GAEB XML.
 * 3. PDF tool: a PDF (LV Lindenhof) opens, one text markup is set on the page.
 * Every request that leaves the file (anything but file:, data:, blob:) fails the probe, and so does
 * every uncaught error on the page.
 *
 * Needs Edge or Chrome (playwright-core downloads no browser); PROBE_BROWSER=chrome|msedge picks one.
 * Exit code 1 when anything fails. CI runs it after the builds.
 */
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MB = 1024 * 1024;
const FILES = {
  wandler: { path: 'apps/wandler-werkzeug/dist-single/lv-studio-wandler.html' },
  pdf: { path: 'apps/pdf-werkzeug/dist-single/lv-studio-pdf.html', limit: 2.75 * MB },
  studio: { path: 'apps/studio/dist-single/lv-studio.html', limit: 9.25 * MB },
};

const failures = [];
const fail = (what) => {
  failures.push(what);
  console.log(`  FEHLER  ${what}`);
};
const ok = (what) => console.log(`  ok      ${what}`);

console.log('Größe');
for (const [name, f] of Object.entries(FILES)) {
  const p = resolve(root, f.path);
  if (!existsSync(p)) {
    fail(`${f.path} fehlt (erst build:single)`);
    continue;
  }
  const size = statSync(p).size;
  if (f.limit === undefined) {
    ok(`${name} ${(size / MB).toFixed(2)} MB (ohne Grenze)`);
    continue;
  }
  const text = `${name} ${(size / MB).toFixed(2)} MB (Grenze ${(f.limit / MB).toFixed(2)} MB)`;
  if (size < f.limit) ok(text);
  else fail(text);
}

async function launch() {
  const wanted = process.env.PROBE_BROWSER;
  for (const channel of wanted ? [wanted] : ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {}
  }
  throw new Error('Kein Edge oder Chrome gefunden (PROBE_BROWSER=chrome|msedge).');
}

/** A page that records requests leaving the file and errors. */
async function openFile(browser, rel) {
  const page = await browser.newPage({ acceptDownloads: true });
  const problems = [];
  page.on('pageerror', (e) => problems.push(`Fehler auf der Seite: ${e.message}`));
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) problems.push(`Netz: ${r.url()}`);
  });
  await page.goto(pathToFileURL(resolve(root, rel)).href);
  return { page, problems };
}

async function probeWandler(browser) {
  console.log('Wandler: CSV → GAEB');
  const { page, problems } = await openFile(browser, FILES.wandler.path);
  const csv = 'OZ;Kurztext;Menge;Einheit\n01.0010;Bodenbelag Linoleum;286,4;m²\n01.0020;Sockelleiste;12,5;m\n';
  await page.locator('[data-wandler-ablage]').waitFor({ timeout: 15000 });
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'Lindenhof_Boden.csv', { type: 'text/csv' }));
    document.querySelector('[data-wandler-ablage]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, csv);
  await page.getByText('Lindenhof_Boden.csv').first().waitFor({ timeout: 10000 });
  await page.getByRole('combobox', { name: 'nach', exact: true }).selectOption('gaeb');
  await page.getByRole('button', { name: 'wandeln', exact: true }).click();
  const button = page.locator('[data-wandlererg]').getByRole('button', { name: /\.X8\d herunterladen$/ });
  await button.waitFor({ timeout: 20000 });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const target = join(mkdtempSync(join(tmpdir(), 'lv-probe-')), download.suggestedFilename());
  await download.saveAs(target);
  const xml = readFileSync(target, 'utf8');
  if (/<GAEB[\s>]/.test(xml) && xml.includes('Bodenbelag Linoleum')) ok(`${download.suggestedFilename()} ist GAEB und trägt die Position`);
  else fail(`${download.suggestedFilename()} ist kein GAEB mit der Position`);
  for (const p of problems) fail(`Wandler: ${p}`);
  await page.close();
}

async function probePdf(browser) {
  console.log('PDF-Werkzeug: öffnen und markieren');
  const { page, problems } = await openFile(browser, FILES.pdf.path);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'PDF öffnen …' }).click();
  await (await chooser).setFiles(resolve(root, 'beispiele/LV_Lindenhof_blanko.pdf'));
  const surface = page.locator('[data-pv-flaeche]');
  await surface.waitFor({ timeout: 20000 });
  ok('LV_Lindenhof_blanko.pdf geöffnet');
  await page.locator('[data-pv-werkzeug="text"]').click();
  // the page's vector model is read asynchronously; a click before it is there sets nothing
  let marks = 0;
  for (let i = 0; i < 40 && marks === 0; i += 1) {
    await surface.click({ position: { x: 120, y: 120 } });
    marks = await page.locator('[data-pv-markup]').count();
    if (marks === 0) await page.waitForTimeout(500);
  }
  if (marks > 0) ok('eine Markierung gesetzt');
  else fail('keine Markierung gesetzt');
  for (const p of problems) fail(`PDF-Werkzeug: ${p}`);
  await page.close();
}

if (existsSync(resolve(root, FILES.wandler.path)) && existsSync(resolve(root, FILES.pdf.path))) {
  const browser = await launch();
  try {
    await probeWandler(browser).catch((e) => fail(`Wandler: ${e.message.split('\n')[0]}`));
    await probePdf(browser).catch((e) => fail(`PDF-Werkzeug: ${e.message.split('\n')[0]}`));
  } finally {
    await browser.close();
  }
}

console.log(failures.length ? `\n${failures.length} Fehler.` : '\nAlles in Ordnung.');
process.exit(failures.length ? 1 : 0);
