#!/usr/bin/env node
/**
 * Probe of the built single files, as a user opens them: from `file://`, without a server.
 *
 *   npm run build:single --workspace @lv-studio/wandler-werkzeug
 *   npm run build:single --workspace @lv-studio/pdf-werkzeug
 *   npm run build:single --workspace @lv-studio/studio
 *   node scripts/einzeldatei-probe.mjs
 *
 * The second files „mit Texterkennung“ of the PDF tool and of LV-Studio are built only on request
 * (`npm run build:texterkennung`). When one is not there, the probe says so in one line and skips its size and trace
 * checks; with `--mit-texterkennung` or `LVS_TEXTERKENNUNG=1` both are required (`npm run pruefen:texterkennung` passes
 * the flag).
 *
 * 1. Size: the PDF tool, lv-studio.html and their second files „mit Texterkennung“ stay under their limit, a little
 *    over their real size, so growth is a decision. The Wandler has no limit; its size is only printed. The normal PDF
 *    tool and lv-studio.html hold nothing of the text recognition (PW15), the two OCR files all of it; the recognition
 *    itself is probed by `scripts/texterkennung-probe.mjs`.
 * 2. Wandler: a CSV LV table (Lindenhof) is dropped, converted to GAEB, and the file it offers is GAEB XML.
 * 3. PDF tool: a PDF (LV Lindenhof) opens in a tab, one text marking is set on the page in „Markieren“, and
 *    one note in „Kommentieren“.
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
/** The OCR file must be there (release check); otherwise it is checked only when it was built. */
const mitTexterkennung = process.argv.includes('--mit-texterkennung') || process.env.LVS_TEXTERKENNUNG === '1';
const MB = 1024 * 1024;
const FILES = {
  wandler: { path: 'apps/wandler-werkzeug/dist-single/wandler.html' },
  // 8 Dec 2026: 2.66 → about 3.06 MB, since the tool wears LV-Studio's frame (frame.css, the four skins, IBM Plex
  // for the skin „Architekt“, the frame's Inter weights) and gained the comment view; the limit keeps ~5 % headroom.
  // PW (9/10 Dec 2026) brought the file to about 4.16 MB (@cantoo/pdf-lib, the new parts); the maintainer raised the
  // limit to 4.5 MB on 13 Dec 2026 (~8 % headroom).
  pdf: { path: 'apps/pdf-werkzeug/dist-single/pdf-werkzeug.html', limit: 4.5 * MB },
  // PW15, 10 Dec 2026: the second file „PDF-Werkzeug mit Texterkennung“, measured 7.75 MB (the normal file and the packed
  // engine with the German data); the limit keeps ~8 % headroom.
  pdfOcr: { path: 'apps/pdf-werkzeug/dist-single/pdf-werkzeug-texterkennung.html', limit: 8.4 * MB, aufWunsch: true },
  studio: { path: 'apps/studio/dist-single/lv-studio.html', limit: 9.25 * MB },
  // 15 Dec 2026: LV-Studio's second file „LV-Studio mit Texterkennung“, measured 10.85 MB (lv-studio.html and the
  // packed engine with the German data); the limit keeps the PDF OCR file's ~8 % headroom.
  studioOcr: { path: 'apps/studio/dist-single/lv-studio-texterkennung.html', limit: 11.7 * MB, aufWunsch: true },
};
/** The files with text recognition (each holds all of its traces). */
const OCR_FILES = ['pdfOcr', 'studioOcr'];

const failures = [];
const fail = (what) => {
  failures.push(what);
  console.log(`  FEHLER  ${what}`);
};
const ok = (what) => console.log(`  ok      ${what}`);

console.log('Größe');
for (const [name, f] of Object.entries(FILES)) {
  const p = resolve(root, f.path);
  if (!existsSync(p) && f.aufWunsch && !mitTexterkennung) {
    console.log(`  –       ${name} nicht gebaut, übersprungen (nur auf Wunsch: npm run build:texterkennung)`);
    continue;
  }
  if (!existsSync(p)) {
    fail(`${f.path} fehlt (erst ${f.aufWunsch ? 'build:texterkennung' : 'build:single'})`);
    continue;
  }
  const size = statSync(p).size;
  if (f.limit === undefined) {
    ok(`${name} ${(size / MB).toFixed(2)} MB (ohne Grenze)`);
    continue;
  }
  const text = `${name} ${(size / MB).toFixed(2)} MB (Grenze ${(f.limit / MB).toFixed(2)} MB)`;
  if (size < f.limit) ok(text);
  else fail(f.note ? `${text} — ${f.note}` : text);
}

// PW15: the normal PDF tool and LV-Studio hold nothing of the text recognition (its packed data, its engine's words)
console.log('Ohne Texterkennung');
{
  const { texterkennungSpuren } = await import('../packages/texterkennung/bundling/vite-daten.mjs');
  const spuren = texterkennungSpuren();
  for (const name of ['pdf', 'studio']) {
    const p = resolve(root, FILES[name].path);
    if (!existsSync(p)) continue;
    const html = readFileSync(p, 'utf8');
    if (spuren.some((s) => html.includes(s))) fail(`${name} enthält Teile der Texterkennung`);
    else ok(`${name} ohne Texterkennung`);
  }
  for (const name of OCR_FILES) {
    const ocr = resolve(root, FILES[name].path);
    if (!existsSync(ocr)) continue;
    const html = readFileSync(ocr, 'utf8');
    if (spuren.every((s) => html.includes(s))) ok(`${name} enthält die Texterkennung`);
    else fail(`${name} enthält die Texterkennung nicht ganz`);
  }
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
  await page.locator('[data-converter]').waitFor({ timeout: 15000 });
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'Lindenhof_Boden.csv', { type: 'text/csv' }));
    document.querySelector('[data-converter]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, csv);
  await page.locator('[data-converter-source] [data-converter-name]', { hasText: 'Lindenhof_Boden.csv' }).waitFor({ timeout: 10000 });
  await page.locator('[data-converter-format="gaeb"]:not([disabled])').click({ timeout: 10000 });
  const button = page.locator('[data-converter-convert]');
  await page.locator('[data-converter-preview="ziel"]').waitFor({ timeout: 20000 });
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
  console.log('PDF-Werkzeug: öffnen, markieren, kommentieren');
  const { page, problems } = await openFile(browser, FILES.pdf.path);
  const chooser = page.waitForEvent('filechooser');
  // the button of the empty middle („+“ behind the tabs has the same name)
  await page.locator('[data-pw-leer]').getByRole('button', { name: 'PDF öffnen …' }).click();
  await (await chooser).setFiles(resolve(root, 'beispiele/LV_Lindenhof_blanko.pdf'));
  const surface = page.locator('[data-plan-canvas]');
  await surface.waitFor({ timeout: 20000 });
  await page.locator('[data-tool-tab]', { hasText: 'LV_Lindenhof_blanko.pdf' }).waitFor({ timeout: 5000 });
  ok('LV_Lindenhof_blanko.pdf geöffnet, als Tab');
  /** Click the plan until a mark appears: the page's vector model is read asynchronously, a click before it is there sets nothing. */
  const setOne = async (selector, at) => {
    let n = 0;
    for (let i = 0; i < 40 && n === 0; i += 1) {
      await surface.click({ position: at });
      n = await page.locator(selector).count();
      if (n === 0) await page.waitForTimeout(500);
    }
    return n;
  };
  await page.locator('[data-plan-mode="markieren"]').click();
  await page.locator('[data-plan-tool="text"]').click();
  if ((await setOne('[data-plan-marking]', { x: 120, y: 120 })) > 0) ok('eine Markierung gesetzt');
  else fail('keine Markierung gesetzt');
  await page.locator('[data-plan-mode="kommentieren"]').click();
  await page.locator('[data-plan-tool="notiz"]').click();
  if ((await setOne('[data-plan-comment="notiz"]', { x: 200, y: 200 })) > 0) ok('eine Notiz gesetzt');
  else fail('keine Notiz gesetzt');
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
