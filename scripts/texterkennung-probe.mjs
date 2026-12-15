#!/usr/bin/env node
/**
 * End-to-end check of the text recognition (PW15) on the BUILT second files, outside vitest, in the installed browsers:
 * `pdf-werkzeug-texterkennung.html` and (since 15 Dec 2026) `lv-studio-texterkennung.html`, whose PDF-Werkzeug (the
 * page `pdf-plan`) has the same recognition.
 *
 *   npm run build:texterkennung
 *   node scripts/texterkennung-probe.mjs              Edge, Chrome and Firefox (each one that is installed), both files
 *   PROBE_BROWSER=chrome node scripts/texterkennung-probe.mjs      one of msedge | chrome | firefox
 *   PROBE_DATEI=studio node scripts/texterkennung-probe.mjs        one of pdf | studio
 *
 * Before a release `npm run pruefen:texterkennung` runs it after building every file and `einzeldatei-probe`.
 *
 * 1. An invented scanned PDF is made: two A4 pages, each one JPEG of fictional text drawn by the browser (page 2 the
 *    same text turned by 90°), no text of their own.
 * 2. The file opens from `file://` with the network dead (a proxy that does not answer, every host name unresolvable)
 *    and every request recorded; one that is not `file:`, `data:` or `blob:` fails the check. Its title names it („PDF-
 *    Werkzeug mit Texterkennung“, „LV-Studio mit Texterkennung“). LV-Studio's PDF-Werkzeug is opened from the right rail.
 * 3. „Alle Seiten ohne Text“ is clicked in „Seiten“; the result line, the time and the recognised words are read; the
 *    search finds a recognised word and marks it „erkannt, nicht geprüft“.
 *
 * playwright-core downloads no browser: Edge and Chrome are driven as installed, Firefox (since 14 Dec 2026) as installed
 * through WebDriver BiDi (playwright-core's channel `moz-firefox`), its network dead through its proxy settings. Over
 * BiDi Firefox reports requests to the network and `blob:` workers, not the page's own `file:` loads, so its count of
 * requests is smaller.
 * Exit code 1 when anything fails.
 */
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, firefox } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/**
 * The files with text recognition, and how each opens a PDF and shows „Seiten“ and the search: the PDF tool in its empty
 * middle and its bar; LV-Studio on its page `pdf-plan` (right rail), whose column beside the plan shows either.
 */
const TARGETS = {
  pdf: {
    name: 'PDF-Werkzeug mit Texterkennung',
    file: resolve(root, 'apps/pdf-werkzeug/dist-single/pdf-werkzeug-texterkennung.html'),
    open: (page) => page.locator('[data-pw-leer]').getByRole('button', { name: 'PDF öffnen …' }).click(),
    pages: async () => {},
    search: (page) => page.locator('[data-pw-search]').click(),
  },
  studio: {
    name: 'LV-Studio mit Texterkennung',
    file: resolve(root, 'apps/studio/dist-single/lv-studio-texterkennung.html'),
    open: async (page) => {
      await page.locator('[data-rail-item="pdf-werkzeug"]').click({ timeout: 30000 });
      await page.locator('[data-plan-page="leer"] [data-plan-open]').click({ timeout: 15000 });
    },
    pages: async (page) => {
      const sw = page.locator('[data-plan-column-switch="seiten"]');
      await sw.waitFor({ timeout: 30000 });
      if ((await sw.getAttribute('aria-pressed')) !== 'true') await sw.click();
    },
    search: (page) => page.locator('[data-plan-column-switch="suche"]').click(),
  },
};
/** The invented text of the scan (fictional; „×“, „²“ and „·“ are characters the model cannot return). */
export const SCAN_LINES = ['Raumbuch Haus Grünwiese (fiktiv)', 'Büro 0.12 Fläche 15,08 m²', 'Tür 88,5 × 213,5 cm', 'Maßstab 1:50 · Plan A-101'];

const failures = [];
const fail = (what) => {
  failures.push(what);
  console.log(`  FEHLER  ${what}`);
};
const ok = (what) => console.log(`  ok      ${what}`);

/** A PDF of one JPEG per page (A4, the picture over the whole page), written by hand. */
export function scanPdf(jpegs) {
  const W = 595.28;
  const H = 841.89;
  const parts = [];
  const offsets = [];
  let size = 0;
  const add = (b) => {
    const buf = typeof b === 'string' ? Buffer.from(b, 'latin1') : b;
    parts.push(buf);
    size += buf.length;
  };
  const obj = (n, body, stream) => {
    offsets[n] = size;
    add(`${n} 0 obj\n${body}\n`);
    if (stream) {
      add('stream\n');
      add(stream);
      add('\nendstream\n');
    }
    add('endobj\n');
  };
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const kids = jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${jpegs.length} >>`);
  jpegs.forEach((j, i) => {
    const p = 3 + i * 3;
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im1 Do Q`;
    obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im1 ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>`);
    obj(p + 1, `<< /Type /XObject /Subtype /Image /Width ${j.width} /Height ${j.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.bytes.length} >>`, j.bytes);
    obj(p + 2, `<< /Length ${content.length} >>`, Buffer.from(content, 'latin1'));
  });
  const count = 3 + jpegs.length * 3;
  const xref = size;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n += 1) add(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** The scan's pages as JPEGs, drawn in the browser (200 dpi; page 2 turned by 90°). Runs in the page. */
export const DRAW_SCAN = (lines) => {
  const page = (turned) => {
    const c = document.createElement('canvas');
    c.width = 1654;
    c.height = 2339;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111';
    g.font = '40px Arial, "Segoe UI", sans-serif';
    g.textBaseline = 'top';
    if (turned) {
      g.translate(c.width - 200, 200);
      g.rotate(Math.PI / 2);
    } else g.translate(200, 200);
    lines.forEach((l, i) => g.fillText(l, 0, i * 70));
    const url = c.toDataURL('image/jpeg', 0.92);
    return { width: c.width, height: c.height, b64: url.slice(url.indexOf(',') + 1) };
  };
  return [page(false), page(true)];
};

/** The browsers the probe knows; `PROBE_BROWSER` names one. */
const BROWSERS = ['msedge', 'chrome', 'firefox'];

async function launch(channel) {
  if (channel === 'firefox') {
    // every request, loopback included, to a proxy that does not answer
    return firefox.launch({
      channel: 'moz-firefox',
      headless: true,
      firefoxUserPrefs: {
        'network.proxy.type': 1,
        'network.proxy.http': '127.0.0.1',
        'network.proxy.http_port': 9,
        'network.proxy.ssl': '127.0.0.1',
        'network.proxy.ssl_port': 9,
        'network.proxy.share_proxy_settings': true,
        'network.proxy.no_proxies_on': '',
        'network.proxy.allow_hijacking_localhost': true,
      },
    });
  }
  return chromium.launch({
    channel,
    headless: true,
    args: ['--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking', '--disable-component-update'],
  });
}

async function probe(channel, targets) {
  const browser = await launch(channel).catch(() => null);
  if (!browser) {
    console.log(`  (${channel} nicht installiert)`);
    return false;
  }
  const version = browser.version();
  for (const target of targets) {
    console.log(`\n${channel} ${version}: ${target.name}`);
    await probeFile(browser, channel, target);
  }
  await browser.close();
  return true;
}

async function probeFile(browser, channel, target) {
  const context = await browser.newContext({ acceptDownloads: false });
  const requests = [];
  const problems = [];
  context.on('request', (r) => requests.push(r.url().slice(0, 100)));
  try {
    // 1. the invented scan
    const blank = await context.newPage();
    const drawn = await blank.evaluate(DRAW_SCAN, SCAN_LINES);
    await blank.close();
    const pdfPath = join(mkdtempSync(join(tmpdir(), 'lvs-scan-')), 'Raumbuch_Scan_fiktiv.pdf');
    writeFileSync(pdfPath, scanPdf(drawn.map((d) => ({ width: d.width, height: d.height, bytes: Buffer.from(d.b64, 'base64') }))));
    // 2. the file with text recognition
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`Fehler auf der Seite: ${e.message}`));
    // the recognition's worker comes from a Blob URL (recorded; a worker from anywhere else fails below)
    page.on('worker', (w) => requests.push(w.url().slice(0, 100)));
    await page.goto(pathToFileURL(target.file).href);
    const title = await page.title();
    if (title === target.name) ok(`der Titel nennt „${title}“`);
    else fail(`der Titel ist „${title}“, nicht „${target.name}“`);
    const chooser = page.waitForEvent('filechooser');
    await target.open(page);
    await (await chooser).setFiles(pdfPath);
    await target.pages(page);
    await page.locator('[data-plan-recognition-start="ohne-text"]').waitFor({ timeout: 30000 });
    await page.locator('[data-plan-recognition-textless]').waitFor({ timeout: 30000 });
    // 3. read every page without text
    const t0 = Date.now();
    await page.locator('[data-plan-recognition-start="ohne-text"]').click();
    const said = page.locator('[data-plan-recognition-said]');
    await said.waitFor({ timeout: 300000 });
    const ms = Date.now() - t0;
    const sentence = (await said.textContent()) ?? '';
    const state = await said.getAttribute('data-plan-recognition-said');
    console.log(`  „${sentence}“ (${(ms / 1000).toFixed(1)} s)`);
    if (state === 'erkannt') ok('beide Seiten erkannt');
    else fail(`nicht erkannt: ${sentence}`);
    const wordsOn = async () => page.locator('[data-plan-recognised-word] > title').allTextContents();
    const p1 = (await wordsOn()).map((t) => t.split(' · ')[0]);
    console.log(`  Seite 1: ${p1.join(' ')}`);
    await page.locator('[data-plan-page-step="vor"]').click();
    await page.waitForTimeout(500);
    const p2 = (await wordsOn()).map((t) => t.split(' · ')[0]);
    console.log(`  Seite 2 (um 90° gedreht gescannt): ${p2.join(' ')}`);
    for (const [n, words] of [
      [1, p1],
      [2, p2],
    ]) {
      const text = words.join(' ');
      if (/Grünwiese/.test(text) && /Maßstab/.test(text) && /15,08/.test(text)) ok(`Seite ${n}: Umlaute, ß und Zahlen gelesen`);
      else fail(`Seite ${n}: erwartete Wörter fehlen`);
    }
    if (/Drehung 90°|Drehung 270°/.test(sentence)) ok('die gedrehte Seite gedreht gelesen');
    else fail('die Drehung der Seite 2 ist nicht genannt');
    // the search finds the recognised word, marked as such
    await target.search(page);
    // typed key by key: in Firefox (WebDriver BiDi) playwright's `fill` sets the value without the input event React reads
    const box = page.getByRole('searchbox').or(page.locator('[data-plan-search] input')).first();
    await box.click();
    await box.pressSequentially('Grünwiese');
    const hit = page.locator('[data-plan-hit-recognised]').first();
    await hit.waitFor({ timeout: 30000 });
    if (((await hit.textContent()) ?? '').includes('erkannt, nicht geprüft')) ok('die Suche findet „Grünwiese“, als „erkannt, nicht geprüft“');
    else fail('der Treffer sagt nicht „erkannt, nicht geprüft“');
    await page.close();
  } catch (e) {
    fail(`${channel}, ${target.name}: ${String(e.message ?? e).split('\n')[0]}`);
  }
  const outside = requests.filter((u) => !/^(file|data|blob|about):/.test(u));
  console.log(`  Anfragen: ${requests.length} (${[...new Set(requests.map((u) => u.split(':')[0]))].join(', ')})`);
  if (outside.length === 0) ok('keine Anfrage ins Netz');
  else for (const u of outside) fail(`Netz: ${u}`);
  for (const p of problems) fail(p);
  await context.close();
}

// run when called, not when another script takes `scanPdf` and `DRAW_SCAN` from here
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const wantedFile = process.env.PROBE_DATEI;
  const targets = (wantedFile ? [TARGETS[wantedFile]] : Object.values(TARGETS)).filter(Boolean);
  const missing = targets.filter((t) => !existsSync(t.file));
  for (const t of missing) fail(`${t.file} fehlt (erst npm run build:texterkennung)`);
  if (targets.length === 0) fail(`PROBE_DATEI=${wantedFile}: unbekannt (pdf | studio)`);
  else if (missing.length === 0) {
    const wanted = process.env.PROBE_BROWSER;
    let any = false;
    for (const channel of wanted ? [wanted] : BROWSERS) any = (await probe(channel, targets)) || any;
    if (!any) fail('Kein Edge, Chrome oder Firefox gefunden.');
  }
  console.log(failures.length ? `\n${failures.length} Fehler.` : '\nAlles in Ordnung.');
  process.exit(failures.length ? 1 : 0);
}
