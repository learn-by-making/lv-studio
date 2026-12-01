#!/usr/bin/env node
/**
 * Smoke test: opens the app in a real browser, visits every place once and writes down what it saw.
 *
 * It answers one question per place: does it open, or does it crash, stay empty, or log an error?
 * It does not judge whether a number is right or a page is understandable; that is a person's job.
 * The places are read from the page (tabs, stations, panels), not from a list in this file, so a
 * new workflow or tool is visited without a change here.
 *
 *   npm run dev:studio                 (in a second terminal)
 *   npm run smoke                      the frame, example Lindenhof (the studio shows only the frame)
 *   npm run smoke -- --layout stapel --url <address>   Stapel from its own dev server (npm run dev --workspace @lv-studio/layout-stapel; Reiter the same): LV-Erstellung, Baukasten, chain, export, Stapel-Schalter, tools
 *   npm run smoke -- --layout frame    the new frame (A, T): the window „Stationen“ (docked left and top, both views „Stationen“ and „Kategorie“), stations in their groups, the LV grid (Tabelle and Baum with its position window), a Prüfmarke set with „!“, the top bar with „Hinweise“ and light/dark, the LV list (search, „Neues LV“, a change of LV that keeps the Workflow or says it is missing), every Workflow tab and the plus (its list with „Aus der Palette“, a palette file loaded, a palette entry put into the LV shown), a Baukasten node shown in „Eigenschaften“, the four windows docked where each may, and the top bar measured at four widths: no two of its pieces overlap
 *   npm run smoke -- --beispiel kranhafen
 *   npm run smoke -- --file apps/studio/dist-single/lv-studio.html   (the built single file)
 *   npm run smoke -- --headed          (watch it)
 *
 * Result: test-results/smoke/<run>/report.md, report.json, one screenshot per place, and the files
 * the app offered for download. Exit code 1 when a place is broken.
 *
 * At the end it walks the path of „aktualisieren von Hand“: a newer room list is
 * dropped on the window, the Bausteine behind it must read „nicht aktuell“, the export must ask, ↻
 * in the line above the LV must update it; then an empty project, where loading makes no LV and
 * „LV erzeugen“ does. With the dev server it then connects the browser's own folder as the project
 * folder: the loaded room list must be filed, a deleted copy must read „fehlt“ after „erneut prüfen“,
 * and loading the same file must put it back.
 *
 * Needs Edge or Chrome on the machine (playwright-core downloads no browser).
 */
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function options(argv) {
  const o = { layout: 'frame', beispiel: 'lindenhof', url: 'http://localhost:5190/', file: '', out: '', headed: false, browser: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--headed') o.headed = true;
    else if (a.startsWith('--') && a.slice(2) in o) {
      o[a.slice(2)] = argv[i + 1] ?? '';
      i += 1;
    } else throw new Error(`Unknown option ${a}. See the head of scripts/smoke.mjs.`);
  }
  return o;
}

const opt = options(process.argv.slice(2));
/** The Beta's cut is on in the app: read from the frame's top bar on the way. */
let beta = false;
const base = opt.file ? pathToFileURL(resolve(root, opt.file)).href : opt.url;
// How a layout takes the example's name from the address: Reiter reads `beispiel`, Stapel `demo`
// (its `startOptions`; `ohnePopup` keeps its first-visit tips away). The frame reads `beispiel` like Reiter.
const EXAMPLE_PARAM = { reiter: (name) => `beispiel=${name}`, stapel: (name) => `demo=${name}&ohnePopup=1`, frame: (name) => `beispiel=${name}` };
const startUrl = `${base}?layout=${opt.layout}&theme=light&${(EXAMPLE_PARAM[opt.layout] ?? EXAMPLE_PARAM.reiter)(opt.beispiel)}`;
const run = `${opt.layout}-${opt.beispiel}${opt.file ? '-file' : ''}`;
const out = resolve(root, opt.out || `test-results/smoke/${run}`);
rmSync(out, { recursive: true, force: true }); // a run's folder holds that run only
mkdirSync(resolve(out, 'downloads'), { recursive: true });

/**
 * Where each layout keeps its places. Shared parts (workflow tabs, stations, windows, the view
 * toggle) carry the same attributes in every layout and are not listed per layout.
 */
const LAYOUT = {
  reiter: {
    ready: '[data-tab]',
    main: '.sbody .main',
    dismiss: ['.erstbesuch button.lk.m'],
    phaseTabs: '[data-tab]',
    phaseTabAttr: 'data-tab',
    steps: '.stations [data-step]',
    stepAttr: 'data-step',
    panelButtons: '.topline button[aria-pressed]:not([data-view-toggle-to])',
    panel: '.side-panel',
    panelTabs: '.side-panel [role="tab"]',
    // Words on buttons that carry no attribute of their own yet.
    kitViews: ['graph', 'liste', 'übersicht'],
    exportButton: 'Exportieren',
    override: 'Trotzdem',
    // An empty project: the start page without an example, „neues projekt“, then „anlegen“.
    emptyUrl: '',
    emptyOpen: ['.start button:has-text("neues projekt")', '.actions .btn'],
    switchButton: '',
    switchItems: '',
    menuButton: '',
    toolOpen: '',
    toolTabs: '',
    toolClose: '',
  },
  stapel: {
    ready: '[data-workflow-tab], [data-view-toggle]',
    main: 'main.sheet',
    dismiss: [],
    // The Stapel-Schalter (the other Spuren: Vergabe, Bau, project-wide) and the tools of the menu
    // are walked at the end (7, 8); the phase map below stays empty: Stapel has no phase tabs.
    phaseTabs: '',
    phaseTabAttr: '',
    steps: '',
    stepAttr: '',
    panelButtons: '',
    panel: '',
    panelTabs: '',
    kitViews: ['graph', 'liste', 'übersicht'],
    exportButton: 'Exportieren',
    override: 'Trotzdem',
    emptyUrl: 'neu=1&ohnePopup=1',
    emptyOpen: ['section.sheetpanel form.page button[type="submit"]'],
    switchButton: '.schalter-wrap > button.schalter',
    switchItems: '.stack-menu [role="menuitem"]',
    menuButton: '.menu-btn',
    // The first tool's „öffnen“ in the menu (its row names it); then the tool panel's own tabs.
    toolOpen: '.menu .mi:has-text("Terminplan") button',
    toolTabs: 'section.sheetpanel.wz .sp-head .tabs button',
    toolClose: 'section.sheetpanel.wz .sp-head > button.lk.m',
  },
  // The new frame: no phase tabs, no panels; the menu „LV-Studio ▾“, the window switches at the
  // right of the top bar and the Fahrplan at the bottom; its windows are walked at the end (12).
  frame: {
    ready: '[data-dock-frame] [data-workflow-tab]',
    main: '[data-dock-middle]',
    dismiss: [],
    phaseTabs: '',
    phaseTabAttr: '',
    steps: '',
    stepAttr: '',
    panelButtons: '',
    panel: '',
    panelTabs: '',
    kitViews: [],
    exportButton: 'Exportieren',
    override: 'Trotzdem',
    emptyUrl: '',
    emptyOpen: [],
    switchButton: '',
    switchItems: '',
    menuButton: '',
    toolOpen: '',
    toolTabs: '',
    toolClose: '',
    windows: ['stationen', 'fahrplan', 'baukasten', 'eigenschaften'],
    // Where each window stands at the start and goes back to before the second screen (the Fahrplan at the bottom; „Stationen“ at the left).
    windowHome: { stationen: 'left', fahrplan: 'bottom', baukasten: 'bottom', eigenschaften: 'right' },
    // The shared LV grid in the middle at the main LV's station.
    lvGrid: '[data-dock-middle] [data-lv-grid]',
    // The tab „Unterlagen“ (Grundlagen and Ablage on one page), and the menu's „Gliederung und Nummerierung …“.
    filingTab: '[data-top-tabs-list] [data-top-tab="grundlagen"]',
    documents: '[data-frame-documents]',
  },
};
const L = LAYOUT[opt.layout];
if (!L) throw new Error(`No smoke-test map for layout ${opt.layout} yet (known: ${Object.keys(LAYOUT).join(', ')}).`);

/** Sentences by which the app itself says that something is not there yet. Reported, not judged. */
const SAYS = /[^.|\n]*(in Vorbereitung|nicht gebaut|kann nicht laufen|kann noch nicht|noch nicht verfügbar|noch nicht umgesetzt|noch nicht angelegt|folgt später|gesperrt|geplant)[^.|\n]*/gi;
/** The Baukasten's legend uses the same words about its grey tiles; that is not a statement about the place. */
const LEGEND = /Grau: geplant|^geplant$/i;

const launch = { headless: !opt.headed };
let browser;
for (const channel of opt.browser ? [opt.browser] : ['msedge', 'chrome']) {
  try {
    browser = await chromium.launch({ ...launch, channel });
    break;
  } catch {
    /* try the next browser */
  }
}
if (!browser) throw new Error('Neither Edge nor Chrome could be started. Install one, or pass --browser.');

const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true, locale: 'de-DE' });
const page = await context.newPage();

/** Everything the page complained about, in order; a step takes what arrived while it ran. */
const complaints = [];
page.on('pageerror', (e) => complaints.push({ kind: 'crash', text: String(e).slice(0, 400) }));
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const text = m.text().slice(0, 400);
  if (/favicon/.test(text) || /Failed to load resource/.test(text)) return; // counted as a request below, with its address
  complaints.push({ kind: 'error', text });
});
page.on('response', (r) => {
  if (r.status() >= 400 && !/favicon/.test(r.url())) complaints.push({ kind: 'error', text: `HTTP ${r.status()} ${r.url()}` });
});
/** No runtime network (invariant): anything but the app's own origin, file:, data: and blob: is a complaint. */
const ownOrigin = opt.file ? null : new URL(opt.url).origin;
const outside = [];
page.on('request', (r) => {
  const url = r.url();
  if (/^(file|data|blob|about):/.test(url) || (ownOrigin && url.startsWith(ownOrigin))) return;
  outside.push(url);
  complaints.push({ kind: 'error', text: `Netzanfrage nach außen: ${url.slice(0, 200)}` });
});
process.on('exit', () => process.stdout.write(`       ↳ requests outside the app: ${outside.length}\n`));
const downloads = [];
/** Does the file begin the way its ending promises? Says nothing about whether the content is right. */
function looksLike(name, bytes) {
  if (bytes.length === 0) return 'EMPTY FILE';
  const head = bytes.subarray(0, 600).toString('latin1');
  const ending = (name.split('.').pop() ?? '').toLowerCase();
  if (/^x8\d$/.test(ending)) return /<GAEB[\s>]/.test(bytes.subarray(0, 2000).toString('latin1')) ? 'GAEB XML' : 'NOT A GAEB FILE';
  if (ending === 'pdf') return head.startsWith('%PDF-') ? 'PDF' : 'NOT A PDF';
  if (ending === 'zip' || ending === 'xlsx' || ending === 'lvstudio') return head.startsWith('PK') ? 'ZIP container' : 'NOT A ZIP';
  if (ending === 'json') return /^\s*[[{]/.test(head) ? 'JSON' : 'NOT JSON';
  return 'text';
}
page.on('download', async (d) => {
  const name = d.suggestedFilename();
  const target = resolve(out, 'downloads', name);
  try {
    await d.saveAs(target);
    downloads.push({ name, bytes: statSync(target).size, looks: looksLike(name, readFileSync(target)) });
  } catch (e) {
    downloads.push({ name, bytes: null, error: String(e).slice(0, 200) });
  }
});
page.on('dialog', (d) => void d.dismiss().catch(() => {}));

/** Wait until the page stops changing (at most 6 s): a click's result may arrive in several renders. */
async function settle() {
  await page.waitForTimeout(150);
  await page
    .evaluate(
      () =>
        new Promise((done) => {
          let timer = setTimeout(finish, 300);
          const stop = setTimeout(finish, 6000);
          const seen = new MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(finish, 300);
          });
          function finish() {
            clearTimeout(timer);
            clearTimeout(stop);
            seen.disconnect();
            done(null);
          }
          seen.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
        }),
    )
    .catch(() => {});
}

/** What stands on the page now, as plain facts. */
async function look(area) {
  return page.evaluate(
    ({ area, main }) => {
      const shown = (e) => {
        if (!e) return false;
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const pick = (sel) => (sel ? [...document.querySelectorAll(sel)].find(shown) : null);
      const windows = [...document.querySelectorAll('[data-window]')].filter((w) => shown(w) && !['min', 'docked'].includes(w.getAttribute('data-window-mode') ?? ''));
      const el = pick(area) ?? windows.at(-1) ?? pick(main) ?? document.getElementById('root');
      const text = (el?.innerText ?? '').replace(/[ \t]+/g, ' ').trim();
      const rootEl = document.getElementById('root');
      return {
        alive: !!rootEl && rootEl.childElementCount > 0 && (rootEl.innerText ?? '').trim().length > 0,
        areaFound: !!pick(area),
        text,
        whole: document.body.innerText.length,
        windows: windows.map((w) => w.getAttribute('data-window')),
        page: (pick('[data-seite]') ?? null)?.getAttribute('data-seite') ?? null,
        headline: (pick('.headline, h1, h2') ?? null)?.textContent?.trim().slice(0, 60) ?? null,
      };
    },
    { area: area ?? '', main: L.main },
  );
}

const rows = [];
let before = '';

/**
 * One place: do `action`, wait, look, take a screenshot, write a row.
 * `area` is where the result is expected (a panel, a window); without it the layout's main area.
 */
async function visit(place, action, { area, need = false } = {}) {
  const from = complaints.length;
  let failed = null;
  try {
    await action();
  } catch (e) {
    failed = String(e).split('\n')[0].slice(0, 200);
  }
  await settle();
  let seen;
  try {
    seen = await look(area);
  } catch (e) {
    seen = { alive: false, areaFound: false, text: '', whole: 0, windows: [], page: null, headline: null };
    failed = failed ?? String(e).split('\n')[0].slice(0, 200);
  }
  const mine = complaints.slice(from);
  // Same text, same headline, same windows as the place before: reported, because two places that
  // show the same thing are either one place or a click that did nothing.
  const print = `${seen.text}|${seen.headline}|${seen.windows.join(',')}`;
  const same = rows.length > 0 && print === before;
  before = print;
  const says = [...new Set((seen.text.match(SAYS) ?? []).map((s) => s.trim().slice(0, 140)))].filter((s) => !LEGEND.test(s)).slice(0, 3);
  const crash = mine.filter((c) => c.kind === 'crash');
  const errors = mine.filter((c) => c.kind === 'error');
  let status = 'opens';
  let why = '';
  if (!seen.alive) [status, why] = ['broken', 'the app is gone (empty page)'];
  else if (crash.length) [status, why] = ['broken', crash[0].text];
  else if (failed) [status, why] = ['broken', `could not be opened: ${failed}`];
  else if (errors.length) [status, why] = ['error', errors[0].text];
  else if (seen.text.length < 15) [status, why] = ['empty', 'almost no text in the area'];
  else if (need && !seen.areaFound && seen.windows.length === 0) [status, why] = ['no change', 'nothing opened: no panel and no window appeared'];
  const n = String(rows.length + 1).padStart(3, '0');
  const shot = `${n}-${place.replace(/[^a-z0-9äöüß]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60)}.png`;
  await page.screenshot({ path: resolve(out, shot) }).catch(() => {});
  rows.push({
    n: rows.length + 1,
    place,
    status,
    why,
    says,
    page: seen.page,
    headline: seen.headline,
    chars: seen.text.length,
    windows: seen.windows,
    errors: [...crash, ...errors].map((c) => c.text),
    same,
    note: '',
    shot,
  });
  process.stdout.write(`${status === 'opens' ? ' ok ' : `[${status}]`} ${place}${why ? `  — ${why.slice(0, 110)}` : ''}${same ? '  (same as before)' : ''}\n`);
  if (!seen.alive) await start(false);
  return seen;
}

/** The values of `attr` on everything `sel` matches and that is visible, in page order, once each. */
async function values(sel, attr) {
  if (!sel) return [];
  return page.evaluate(
    ({ sel, attr }) => [
      ...new Set(
        [...document.querySelectorAll(sel)]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })
          .map((e) => e.getAttribute(attr) ?? ''),
      ),
    ],
    { sel, attr },
  );
}

const click = (sel) => page.click(sel, { timeout: 4000 });
/** The last place did not fail: the app refused on purpose and said why. */
function blocked(reason) {
  const last = rows.at(-1);
  if (last.status !== 'opens') return;
  [last.status, last.why] = ['blocked', reason];
  process.stdout.write(`       ↳ blocked by the app: ${reason.slice(0, 120)}
`);
}
/** The last place opened, but what it was pressed for did not happen. */
function flag(reason) {
  const last = rows.at(-1);
  if (last.status !== 'opens') return;
  [last.status, last.why] = ['no result', reason];
  process.stdout.write(`       ↳ NO RESULT: ${reason}
`);
}
/** The files the app offered since `had`, as one sentence; empty when there were none. */
const offered = (had) => (downloads.length > had ? `file offered: ${downloads.slice(had).map((d) => `${d.name}, ${d.bytes} bytes, ${d.looks ?? d.error}`).join('; ')}` : '');
const q = (s) => s.replace(/"/g, '\\"');

async function start(record = true) {
  const go = async () => {
    await page.goto(startUrl, { waitUntil: 'load' });
    await page.waitForSelector(L.ready, { timeout: 45000 });
    await settle();
    for (const sel of L.dismiss) await page.click(sel, { timeout: 1500 }).catch(() => {});
  };
  if (record) await visit(`Start: ${opt.layout}, Beispiel ${opt.beispiel}`, go);
  else await go().catch(() => {});
}

/** Put the page back to the plain view: no floating Baukasten, no open panel. */
async function calm() {
  const toView = '[data-view-toggle-to="view"][aria-pressed="false"]';
  if (await page.$(toView)) await page.click(toView, { timeout: 2000 }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await settle();
}

// ───────────────────────────── the walk ─────────────────────────────

await start();

// 1. Phase tabs (project-wide tabs and phases of the Gewerk) and their steps.
for (const tab of await values(L.phaseTabs, L.phaseTabAttr)) {
  await visit(`Reiter „${tab}“`, () => click(`[${L.phaseTabAttr}="${q(tab)}"]`));
  for (const step of await values(L.steps, L.stepAttr)) {
    await visit(`Reiter „${tab}“ › Schritt „${step}“`, () => click(`${L.steps}[${L.stepAttr}="${q(step)}"]`));
  }
}

// 2. The workflows of the LV-Erstellung and their stations.
for (const node of await values('[data-workflow-tab]', 'data-workflow-tab')) {
  const label = await page.$eval(`[data-workflow-tab="${q(node)}"]`, (e) => (e.textContent ?? '').replace('●', '').trim()).catch(() => node);
  await visit(`Workflow „${label}“`, () => click(`[data-workflow-tab="${q(node)}"]`));
  for (const station of await values('[data-lv-station]', 'data-lv-station')) {
    const sel = `[data-lv-station="${q(station)}"]`;
    const title = await page.$eval(sel, (e) => e.getAttribute('title') ?? '').catch(() => '');
    const seen = await visit(`Workflow „${label}“ › Station „${station}“`, () => click(sel));
    const last = rows.at(-1);
    last.note = seen.windows.length ? `no page of its own, opens in the window „${seen.windows.join(', ')}“` : '';
    last.stationTitle = title;
    if (seen.windows.length) {
      await calm();
      await page.click(`[data-workflow-tab="${q(node)}"]`, { timeout: 3000 }).catch(() => {});
      await settle();
    }
  }
}
await calm();

// 2a. The frame: the station of the main LV draws the shared LV grid in the middle, with rows.
// The first station whose middle shows the grid is the one; a part LV shows its own page instead.
if (L.lvGrid) {
  let found = null;
  for (const node of await values('[data-workflow-tab]', 'data-workflow-tab')) {
    await page.click(`[data-workflow-tab="${q(node)}"]`, { timeout: 3000 }).catch(() => {});
    await settle();
    for (const station of await values('[data-lv-station]', 'data-lv-station')) {
      await page.click(`[data-lv-station="${q(station)}"]`, { timeout: 3000 }).catch(() => {});
      await settle();
      if (await page.$(L.lvGrid)) {
        found = { node, station };
        break;
      }
    }
    if (found) break;
  }
  const at = found ? `${found.node} › ${found.station}` : '';
  await visit(
    `LV-Tabelle an der LV-Station${at ? ` (${at})` : ''}`,
    async () => {
      if (!found) throw new Error('no station shows the LV grid');
      await page.waitForSelector(`${L.lvGrid} tr[data-lv-grid-row="position"]`, { timeout: 30000 });
    },
    { area: L.lvGrid, need: true },
  );
  const counted = await page.$$eval(`${L.lvGrid} tr[data-lv-grid-row="position"]`, (list) => list.length).catch(() => 0);
  const missing = await page.$$eval(`${L.lvGrid} td[data-lv-grid-cell="qty"][data-missing]`, (list) => list.length).catch(() => 0);
  rows.at(-1).note = `grid drawn with ${counted} position rows, ${missing} quantities „fehlt“; the general station view ${(await page.$(`${L.main} [data-station-view]`)) ? 'is there too' : 'is not there'}`;
  if (counted === 0) flag('the LV grid has no position rows');
  await calm();
}

// 2b. The frame's top bar and the grid's toolbar: the window switches stand at the right
// (after the search), the Fahrplan starts at the bottom, the menu has its seven entries and opens „Über LV-Studio“, the search opens
// the command palette, „Prüfmarken“ marks the grid, and a missing value is the dash named „fehlt“.
if (L.windowHome) {
  await visit('Obere Leiste: Schalter rechts, Fahrplan unten', async () => {
    const facts = await page.evaluate(() => {
      const x = (sel) => document.querySelector(sel)?.getBoundingClientRect().left ?? null;
      return {
        menu: x('[data-frame-menu] > button'),
        search: x('[data-frame-search]'),
        toggle: x('[data-dock-toggle="fahrplan"]'),
        full: x('[data-dock-fullscreen]'),
        width: window.innerWidth,
        fahrplan: document.querySelector('[data-window="fahrplan"]')?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone') ?? null,
      };
    });
    if (facts.menu === null || facts.search === null || facts.toggle === null || facts.full === null) throw new Error(`top bar incomplete: ${JSON.stringify(facts)}`);
    if (!(facts.menu < facts.search && facts.search < facts.toggle && facts.toggle < facts.full && facts.toggle > facts.width / 2)) throw new Error(`top bar out of order: ${JSON.stringify(facts)}`);
    if (facts.fahrplan !== 'bottom') throw new Error(`the Fahrplan starts at ${facts.fahrplan}, not at the bottom`);
  }, { area: '[data-dock-top]' });
  await visit('Menü „LV-Studio ▾“', () => click('[data-frame-menu] > button'), { area: '[data-frame-menu] [role="menu"]', need: true });
  const entries = await page.$$eval('[data-frame-menu] [role="menuitem"]', (list) => list.map((b) => (b.textContent ?? '').trim())).catch(() => []);
  rows.at(-1).note = `entries: ${entries.join(', ')}`;
  if (entries.join('|') !== 'Neues Projekt|Projekt öffnen …|Speichern|Rückgängig|Wiederholen|Projektordner …|Gliederung und Nummerierung …|Über LV-Studio') flag(`the menu has other entries: ${entries.join(', ')}`);
  await calm();
  // „Über LV-Studio“ opens the info view in a window of its own; Escape closes it.
  await visit('Menü › Über LV-Studio', async () => {
    await click('[data-frame-menu] > button');
    await click('[data-frame-menu-item="ueber"]');
  }, { area: '[data-frame-menu-window="ueber"]', need: true });
  {
    const text = await page.textContent('[data-frame-menu-window="ueber"] [data-ueber]').catch(() => '');
    if (!text?.includes('Beruht auf LV-Studio von learnbymaking (learnbymaking.com)')) flag('the info view lacks its notice');
  }
  await calm();
  if (await page.$('[data-frame-menu-window="ueber"]')) flag('Escape did not close „Über LV-Studio“');
  // 2b''. The LV and its Workflows (step 2 of 23 Nov 2026): the LV list with its search, a new LV, a
  // change of LV that keeps the Workflow, every Workflow tab, the plus's list, and the line of a Workflow
  // the other LV does not have (nothing created). All in this browser only; a fresh start puts it back.
  const lvNow = () => page.textContent('[data-frame-lv-name]').catch(() => null);
  const openTabNow = () => page.textContent('[data-top-tabs-list] [data-top-tab][aria-selected="true"] [data-top-tab-label]', { timeout: 1500 }).catch(() => null);
  await visit('Obere Leiste › LV-Liste', () => click('[data-frame-lv-button]'), { area: '[data-frame-lv-list]', need: true });
  {
    const facts = await page.evaluate(() => ({
      focus: document.activeElement?.hasAttribute('data-frame-lv-search') ?? false,
      options: [...document.querySelectorAll('[data-frame-lv-option]')].map((o) => `${o.querySelector('[data-frame-lv-option-name]')?.textContent}${o.getAttribute('aria-current') === 'true' ? ' (offen)' : ''}`),
      add: !!document.querySelector('[data-frame-lv-new]'),
    }));
    rows.at(-1).note = `LVs: ${facts.options.join(', ')}; search focused: ${facts.focus}; „Neues LV“: ${facts.add}`;
    if (!facts.focus) flag('the search of the LV list is not focused');
    if (!facts.options.some((o) => o.endsWith('(offen)'))) flag('the open LV is not marked in the list');
  }
  await visit('LV-Liste › suchen „xyz“ und „boden“', async () => {
    await page.fill('[data-frame-lv-search]', 'xyz');
    if (!(await page.$('[data-frame-lv-none]'))) throw new Error('„xyz“ finds an LV');
    await page.fill('[data-frame-lv-search]', 'boden');
    const n = await page.$$eval('[data-frame-lv-option]', (l) => l.length);
    if (n !== 1) throw new Error(`„boden“ finds ${n} LVs`);
  }, { area: '[data-frame-lv-list]', need: true });
  await page.keyboard.press('Escape').catch(() => {});
  if (await page.$('[data-frame-lv-list]')) flag('Escape does not close the LV list');
  const tabCount = await page.$$eval('[data-top-tabs-list] [data-top-tab]', (l) => l.length).catch(() => 0);
  for (let i = 0; i < tabCount; i += 1) {
    const name = ((await page.locator('[data-top-tabs-list] [data-top-tab] [data-top-tab-label]').nth(i).textContent().catch(() => '')) ?? '').trim() || `Reiter ${i + 1}`;
    await visit(`Workflow-Reiter „${name}“`, () => page.locator('[data-top-tabs-list] [data-top-tab]').nth(i).click({ timeout: 4000 }), { need: false });
    const open = await openTabNow();
    rows.at(-1).note = `open tab: ${open}`;
    if (open !== name) flag(`a click on „${name}“ opened „${open}“`);
  }
  await page.locator('[data-top-tabs-list] [data-top-tab]', { hasText: 'LV-Erstellung' }).first().click({ timeout: 4000 }).catch(() => {});
  await settle();
  // In the Beta („Beta 0.1.0“ in the bar) the plus offers no Vergabe, no Abrechnung and nothing
  // from the palette; the steps that need them are left out and the plus is checked for that instead.
  beta = (await page.$('[data-frame-beta]')) !== null;
  await visit('Plus › Liste der Workflows', () => click('[data-frame-add-workflow-button]'), { area: '[data-frame-add-workflow] [role="menu"]', need: true });
  {
    const items = await page.$$eval('[data-frame-add-workflow-item]', (l) => l.map((b) => (b.textContent ?? '').trim())).catch(() => []);
    const file = ((await page.textContent('[data-frame-add-workflow-file]').catch(() => '')) ?? '').trim();
    const none = ((await page.textContent('[data-frame-add-workflow-none]').catch(() => '')) ?? '').trim();
    rows.at(-1).note = beta ? `Beta: offered: ${items.join(', ') || 'nichts'}; „${none}“; palette ${(await page.$('[data-frame-add-workflow-palette-group]')) ? 'shown' : 'not shown'}` : `offered: ${items.join(', ')}; then „${file}“`;
    if (beta) {
      if (items.some((i) => i === 'Vergabe' || i === 'Abrechnung')) flag('the Beta offers Vergabe or Abrechnung');
      if (file || (await page.$('[data-frame-add-workflow-palette-group]'))) flag('the Beta offers the palette');
      if (items.length === 0 && none !== 'Eigene Workflows und weitere Workflow-Vorlagen kommen nach der Beta.') flag(`the empty plus says „${none}“`);
    } else {
      if (items.length === 0) flag('the plus offers nothing');
      if (file !== 'Aus Datei laden …') flag('the plus has no „Aus Datei laden …“');
    }
  }
  await page.keyboard.press('Escape').catch(() => {});
  if (!beta) {
  // 2b'''. The plus loads whole Workflows (step 3 of 23 Nov 2026): a palette file with one phase
  // („Vergabe (Probe)“) and one Station; the phase becomes Bodenbelag's Vergabe, the Station is named.
  const probe = {
    format: 'lvstudio-palette/1',
    eintraege: [
      {
        id: 'probe-vergabe',
        name: 'Vergabe (Probe)',
        art: 'phase',
        datum: '2026-11-25',
        bausteine: [],
        inhalt: { phase: { id: 'vergabe', name: 'Vergabe' }, workflows: [{ art: 'vergabe', name: 'Vergabe', workflow: { id: 'workflow', name: 'Vergabe', blocks: [], connections: [] } }] },
      },
      { id: 'probe-station', name: 'Station (Probe)', art: 'workflow', datum: '2026-11-25', bausteine: [], inhalt: { workflow: { id: 'workflow', name: 'Station (Probe)', blocks: [], connections: [] } } },
    ],
  };
  await visit('Plus › Aus Datei laden … (Vergabe und eine Station)', async () => {
    await click('[data-frame-add-workflow-button]');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), click('[data-frame-add-workflow-file]')]);
    await chooser.setFiles({ name: 'probe.lvpalette.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(probe)) });
    await page.waitForFunction(() => document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.getAttribute('data-top-tab') === 'vergabe', null, { timeout: 15000 });
  });
  {
    const notes = ((await page.textContent('[data-frame-messages]').catch(() => '')) ?? '').trim();
    rows.at(-1).note = `LV ${await lvNow()}, tab ${await openTabNow()}; note: „${notes.slice(0, 160)}“`;
    if (!notes.includes('„Station (Probe)“ ist eine Station')) flag('the Station of the file is not named');
  }
  await visit('Plus › Liste mit „Aus der Palette“', () => click('[data-frame-add-workflow-button]'), { area: '[data-frame-add-workflow] [role="menu"]', need: true });
  {
    const palette = await page.$$eval('[data-frame-add-workflow-palette]', (l) => l.map((b) => (b.textContent ?? '').trim())).catch(() => []);
    rows.at(-1).note = `Aus der Palette: ${palette.join(', ')}`;
    if (!palette.includes('Vergabe (Probe)')) flag('the palette part does not list the loaded phase');
    if (palette.includes('Station (Probe)')) flag('the palette part lists a Station');
  }
  await page.keyboard.press('Escape').catch(() => {});
  }
  await page.locator('[data-top-tabs-list] [data-top-tab]', { hasText: 'LV-Erstellung' }).first().click({ timeout: 4000 }).catch(() => {});
  await settle();
  await visit('LV-Liste › Neues LV „Maler“ (die LV-Erstellung bleibt)', async () => {
    await click('[data-frame-lv-button]');
    await click('[data-frame-lv-new]');
    await page.fill('[data-frame-lv-new-name]', 'Maler');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-frame-lv-name]')?.textContent === 'Maler', null, { timeout: 15000 });
  });
  rows.at(-1).note = `LV ${await lvNow()}, tab ${await openTabNow()}`;
  if ((await openTabNow()) !== 'LV-Erstellung') flag('the new LV did not open on its LV-Erstellung');
  if (!beta) {
  await visit('Plus › aus der Palette „Vergabe (Probe)“ in Maler', async () => {
    await click('[data-frame-add-workflow-button]');
    await click('[data-frame-add-workflow-palette="probe-vergabe"]');
    await page.waitForFunction(() => document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.getAttribute('data-top-tab') === 'vergabe', null, { timeout: 15000 });
  });
  rows.at(-1).note = `LV ${await lvNow()}, tab ${await openTabNow()}`;
  if ((await lvNow()) !== 'Maler') flag('the palette entry did not go into the LV shown');
  await visit('Plus › Abrechnung für Maler anlegen', async () => {
    await click('[data-frame-add-workflow-button]');
    await click('[data-frame-add-workflow-item="bau"]');
    await page.waitForFunction(() => document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.getAttribute('data-top-tab') === 'bau', null, { timeout: 15000 });
  });
  await visit('LV wechseln › Bodenbelag hat keine Abrechnung', async () => {
    await click('[data-frame-lv-button]');
    await click('[data-frame-lv-option="bodenbelag"]');
    await page.waitForSelector('[data-frame-missing]', { timeout: 8000 });
  }, { area: '[data-frame-missing]', need: true });
  {
    const line = ((await page.textContent('[data-frame-missing]').catch(() => '')) ?? '').trim();
    rows.at(-1).note = `„${line}“; LV ${await lvNow()}; open tab ${(await openTabNow()) ?? 'keiner'}`;
    if (!/^Abrechnung gibt es in Bodenbelag noch nicht\./.test(line)) flag(`the middle says „${line}“`);
  }
  await visit('LV wechseln › zurück zu Maler (Abrechnung bleibt)', async () => {
    await click('[data-frame-lv-button]');
    await click('[data-frame-lv-option="maler"]');
    await page.waitForFunction(() => !document.querySelector('[data-frame-missing]') && document.querySelector('[data-frame-lv-name]')?.textContent === 'Maler', null, { timeout: 8000 });
  });
  rows.at(-1).note = `LV ${await lvNow()}, tab ${await openTabNow()}`;
  if ((await openTabNow()) !== 'Abrechnung') flag('the change back did not keep the Abrechnung');
  }
  await start(false);
  await visit('Suchen und Befehle (Strg K)', () => click('[data-frame-search]'), { area: '[data-frame-palette]', need: true });
  await calm();
  if (await page.$('[data-frame-palette]')) flag('Escape does not close the command palette');
  if (L.lvGrid && (await page.$(L.lvGrid))) {
    await visit('LV-Tabelle › Prüfmarken', () => click(`${L.lvGrid} [data-lv-grid-marks-button]`), { area: L.lvGrid, need: true });
    const marks = await page.$eval(L.lvGrid, (e) => e.getAttribute('data-lv-grid-marks')).catch(() => null);
    const dash = await page.$$eval(`${L.lvGrid} td[data-missing] [data-lv-grid-missing]`, (list) => list.map((e) => `${e.textContent}|${e.getAttribute('aria-label')}`)).catch(() => []);
    rows.at(-1).note = `marks ${marks}; ${dash.length} missing values drawn as ${[...new Set(dash)].join(', ')}`;
    if (marks !== 'on') flag('„Prüfmarken“ does not mark the grid');
    if (dash.some((d) => d !== '–|fehlt')) flag('a missing value is not the dash named „fehlt“');
    await page.click(`${L.lvGrid} [data-lv-grid-marks-button]`, { timeout: 2000 }).catch(() => {});
    await calm();
    // 2b. Baum: the classic LV; a double-click on a position opens the position window,
    // Escape closes it; then back to Tabelle.
    await visit(
      'LV-Tabelle › Baum › Positionsfenster',
      async () => {
        await page.click(`${L.lvGrid} [data-lv-grid-view-button="baum"]`, { timeout: 2000 });
        await page.dblclick(`${L.lvGrid} tr[data-lv-grid-row="position"] td[data-lv-grid-cell="short"]`, { timeout: 3000 });
        await page.waitForSelector(`${L.lvGrid} [data-lv-grid-window]`, { timeout: 3000 });
      },
      { area: `${L.lvGrid} [data-lv-grid-window]`, need: true },
    );
    const cols = await page.$$eval(`${L.lvGrid} thead th`, (list) => list.map((e) => e.getAttribute('data-lv-grid-col'))).catch(() => []);
    const fields = await page.$$eval(`${L.lvGrid} [data-lv-grid-window] [data-lv-grid-window-field]`, (list) => list.map((e) => e.getAttribute('data-lv-grid-window-field'))).catch(() => []);
    rows.at(-1).note = `columns ${cols.join(', ')}; window fields ${fields.join(', ') || 'none'}`;
    if (cols.join(',') !== 'oz,short,qty,unit,ep,gp') flag('Baum does not show OZ, Kurztext, Menge, Einheit, EP, GP');
    if (fields.length === 0) flag('a double-click in Baum opens no position window');
    await page.keyboard.press('Escape');
    if (await page.$(`${L.lvGrid} [data-lv-grid-window]`)) flag('Escape does not close the position window');
    await page.click(`${L.lvGrid} [data-lv-grid-view-button="tabelle"]`, { timeout: 2000 }).catch(() => {});
    await calm();
    // 2b'. A Prüfmarke by hand: „!“ on the grid's current cell sets one without a dialog,
    // „Prüfmarken“ on highlights the marked cell, and „Hinweise“ lists it („1 Prüfmarke erledigen“).
    await visit(
      'LV-Tabelle › Prüfmarke mit „!“',
      async () => {
        await page.click(`${L.lvGrid} tr[data-lv-grid-row="position"] td[data-lv-grid-cell="qty"]`, { timeout: 3000 });
        await page.keyboard.press('!');
        await page.waitForSelector(`${L.lvGrid} td[data-lv-grid-cell="qty"] [data-check-mark]`, { timeout: 3000 });
        await page.click(`${L.lvGrid} [data-lv-grid-marks-button]`, { timeout: 2000 });
      },
      { area: L.lvGrid, need: true },
    );
    const sign = await page.$$eval(`${L.lvGrid} [data-check-mark]`, (list) => list.map((e) => `${e.textContent}|${e.getAttribute('aria-label')}`)).catch(() => []);
    const lit = await page.$$eval(`${L.lvGrid}[data-lv-grid-marks="on"] td[data-check-marked]`, (list) => list.length).catch(() => 0);
    rows.at(-1).note = `${sign.length} mark(s) drawn as ${[...new Set(sign)].join(', ') || 'nothing'}; ${lit} highlighted with „Prüfmarken“ on`;
    if (sign.length === 0 || sign.some((x) => x !== '!|Prüfmarke')) flag('„!“ did not set a mark drawn as „!“ named „Prüfmarke“');
    else if (lit === 0) flag('„Prüfmarken“ does not highlight the marked cell');
    await visit('Hinweise › Prüfmarke', () => click('[data-notices-button]'), { area: '[data-notices-list]', need: true });
    const markNotice = ((await page.textContent('[data-notices-list] [data-notice][data-kind="pruefmarken"]').catch(() => '')) ?? '').trim();
    rows.at(-1).note = markNotice ? `„${markNotice.slice(0, 80)}“` : 'no notice of the kind pruefmarken';
    if (!/Prüfmarken? erledigen/.test(markNotice)) flag('„Hinweise“ does not list the Prüfmarke');
    await page.keyboard.press('Escape').catch(() => {});
    await page.click(`${L.lvGrid} [data-lv-grid-marks-button]`, { timeout: 2000 }).catch(() => {});
  }
  await calm();
  // 2c. „Hinweise“ and light/dark: the list opens under its button and names each notice
  // by its kind; Escape closes it. The sign switches the frame to dark (the attribute on <html>, the
  // ground no longer light) and back.
  await visit('Hinweise', () => click('[data-notices-button]'), { area: '[data-notices-list]', need: true });
  const notices = await page.$$eval('[data-notices-list] [data-notice]', (list) => list.map((e) => e.getAttribute('data-kind'))).catch(() => []);
  const noticesWord = ((await page.textContent('[data-notices-button]').catch(() => '')) ?? '').trim();
  rows.at(-1).note = `button „${noticesWord}“; ${notices.length} notices: ${[...new Set(notices)].join(', ') || 'none'}`;
  if (notices.length === 0 && !(await page.$('[data-notices-list] [data-notices-none]'))) flag('the list of notices is empty and does not say so');
  await page.keyboard.press('Escape').catch(() => {});
  if (await page.$('[data-notices-list]')) flag('Escape does not close the list of notices');
  await calm();
  const ground = () => page.evaluate(() => ({ theme: document.documentElement.getAttribute('data-frame-theme'), bg: getComputedStyle(document.body).backgroundColor }));
  const light = (rgb) => (rgb.match(/\d+/g) ?? []).slice(0, 3).reduce((s, v) => s + Number(v), 0) / 3 > 128;
  await visit('Hell und dunkel › dunkel', () => click('[data-frame-theme-button]'), { area: '[data-dock-frame]' });
  await page.waitForTimeout(300);
  const dark = await ground();
  rows.at(-1).note = `theme ${dark.theme}, ground ${dark.bg}`;
  if (dark.theme !== 'dunkel' || light(dark.bg)) flag(`the sign did not switch to dark: ${JSON.stringify(dark)}`);
  // The Baukasten's drawing in the evening (wires, nodes, marks): seen in its screenshot.
  await visit('Hell und dunkel › Baukasten dunkel', () => click('[data-dock-toggle="baukasten"]'), { area: '[data-window="baukasten"]', need: true });
  await page.click('[data-dock-toggle="baukasten"]', { timeout: 2000 }).catch(() => {});
  await visit('Hell und dunkel › hell', () => click('[data-frame-theme-button]'), { area: '[data-dock-frame]' });
  await page.waitForTimeout(300);
  const back = await ground();
  rows.at(-1).note = `theme ${back.theme}, ground ${back.bg}`;
  if (back.theme !== 'hell' || !light(back.bg)) flag(`the sign did not switch back to light: ${JSON.stringify(back)}`);
  await calm();
  // 2d. The window „Stationen“: at the left a vertical list under the Workflow's name, docked
  // at the top two rows; back at the left. Then a node clicked in the Baukasten is shown in „Eigenschaften“,
  // and no parameter window opens over the graph.
  if (await page.$('[data-window="stationen"]')) {
    const shape = () =>
      page.evaluate(() => {
        const w = document.querySelector('[data-window="stationen"]');
        return {
          zone: w?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone') ?? null,
          orientation: w?.querySelector('[data-tab-strip]')?.getAttribute('data-tab-orientation') ?? null,
          title: (w?.querySelector('[data-window-title]')?.textContent ?? '').trim(),
          stations: w?.querySelectorAll('[data-workflow-tab]').length ?? 0,
          blocks: w?.querySelectorAll('[data-lv-station]').length ?? 0,
        };
      });
    await visit('Stationen › links', async () => {
      const f = await shape();
      if (f.zone !== 'left' || f.orientation !== 'column') throw new Error(`„Stationen“ is not a list at the left: ${JSON.stringify(f)}`);
    }, { area: '[data-window="stationen"]', need: true });
    const left = await shape();
    rows.at(-1).note = `title „${left.title}“, ${left.stations} Stationen, ${left.blocks} Bausteine of the open one`;
    if (left.title !== 'LV-Erstellung') flag(`the window's title is „${left.title}“, not the Workflow's name`);
    await visit('Stationen › oben andocken', () => click('[data-window="stationen"] [data-dock-to="top"]'), { area: '[data-window="stationen"]', need: true });
    const top = await shape();
    rows.at(-1).note = `zone ${top.zone}, ${top.orientation}`;
    if (top.zone !== 'top' || top.orientation !== 'row') flag(`„Stationen“ docked at the top is not two rows: ${JSON.stringify(top)}`);
    await page.click('[data-window="stationen"] [data-dock-to="left"]', { timeout: 3000 }).catch(() => {});
    await settle();
    if ((await shape()).zone !== 'left') flag('„Stationen“ does not go back to the left');
    await calm();
    // 2d'. The view „Kategorie“: at the left every Baustein under input, data, work, output with its
    // Station's name behind it; one click on a Baustein of another Station opens it (the same path as in
    // „Stationen“); docked at the top the four words are the first row. Back to „Stationen“ at the left.
    const category = () =>
      page.evaluate(() => {
        const w = document.querySelector('[data-window="stationen"]');
        const strip = w?.querySelector('[data-tab-strip]');
        return {
          view: strip?.getAttribute('data-tab-view') ?? 'stationen',
          zone: w?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone') ?? null,
          groups: [...(strip?.querySelectorAll('[data-category-group]') ?? [])].map((g) => `${g.getAttribute('data-category-group')} ${g.querySelectorAll('[data-lv-station]').length}`),
          words: [...(strip?.querySelectorAll('[data-category-tab]') ?? [])].map((b) => `${b.textContent}${b.getAttribute('aria-selected') === 'true' ? '*' : ''}`),
          current: (strip?.querySelector('[data-lv-station][aria-current="true"] [data-tab-label]')?.textContent ?? '').trim(),
          stored: localStorage.getItem('lvs.frame.stationsView'),
        };
      });
    await visit('Stationen › Kategorie (links)', () => click('[data-window="stationen"] [data-frame-stations-view-button="kategorie"]'), { area: '[data-window="stationen"]', need: true });
    const catLeft = await category();
    rows.at(-1).note = `groups ${catLeft.groups.join(', ')}; current „${catLeft.current}“; remembered ${catLeft.stored}`;
    if (catLeft.view !== 'kategorie' || catLeft.zone !== 'left') flag(`„Kategorie“ is not shown at the left: ${JSON.stringify(catLeft)}`);
    else if (catLeft.groups.slice(0, 4).map((g) => g.split(' ')[0]).join(',') !== 'eingang,uebersetzt,arbeit,ausgabe') flag(`the four groups are not there in order: ${catLeft.groups.join(', ')}`);
    else if (catLeft.stored !== 'kategorie') flag('the view „Kategorie“ is not remembered');
    const pick = await page
      .evaluate(() => {
        const list = [...document.querySelectorAll('[data-window="stationen"] [data-tab-view="kategorie"] [data-lv-station]')];
        const here = document.querySelector('[data-window="stationen"] [data-lv-station][aria-current="true"] [data-tab-where]')?.textContent;
        const i = list.findIndex((b) => b.querySelector('[data-tab-where]')?.textContent !== here);
        return i < 0 ? null : { i, label: (list[i].querySelector('[data-tab-label]')?.textContent ?? '').trim() };
      })
      .catch(() => null);
    await visit(
      `Stationen › Kategorie › Baustein „${pick?.label ?? '?'}“`,
      async () => {
        if (!pick) throw new Error('no Baustein of another Station in „Kategorie“');
        await page.locator('[data-window="stationen"] [data-tab-view="kategorie"] [data-lv-station]').nth(pick.i).click({ timeout: 4000 });
      },
      { area: L.main },
    );
    const afterPick = await category();
    rows.at(-1).note = `current now „${afterPick.current}“`;
    if (pick && afterPick.current !== pick.label) flag(`the click did not open „${pick.label}“ (current: „${afterPick.current}“)`);
    await visit('Stationen › Kategorie oben', () => click('[data-window="stationen"] [data-dock-to="top"]'), { area: '[data-window="stationen"]', need: true });
    const catTop = await category();
    rows.at(-1).note = `zone ${catTop.zone}; first row ${catTop.words.join(', ')}; current „${catTop.current}“`;
    if (catTop.zone !== 'top' || catTop.words.length < 4) flag(`„Kategorie“ at the top has not the four words as its first row: ${JSON.stringify(catTop)}`);
    await page.click('[data-window="stationen"] [data-dock-to="left"]', { timeout: 3000 }).catch(() => {});
    await page.click('[data-window="stationen"] [data-frame-stations-view-button="stationen"]', { timeout: 3000 }).catch(() => {});
    await settle();
    if ((await category()).view !== 'stationen') flag('„Stationen“ does not come back');
    await calm();
    await visit(
      'Baukasten › Knoten in „Eigenschaften“',
      async () => {
        if (!(await page.$('[data-window="baukasten"]'))) await click('[data-dock-toggle="baukasten"]');
        await page.waitForSelector('[data-window="baukasten"] [data-node]', { timeout: 15000 });
        await click('[data-window="baukasten"] [data-node] [data-node-code]');
        await page.waitForSelector('[data-window="eigenschaften"] [data-properties-kind="block"] [data-properties-name]', { timeout: 5000 });
      },
      { area: '[data-window="eigenschaften"]', need: true },
    );
    const shown = await page.evaluate(() => ({
      name: (document.querySelector('[data-window="eigenschaften"] [data-properties-name]')?.textContent ?? '').trim(),
      parameter: !!document.querySelector('[data-knoten-parameter]'),
      general: !!document.querySelector('[data-window="eigenschaften"] [data-properties-general]'),
    }));
    rows.at(-1).note = `„Eigenschaften“ shows „${shown.name}“; general part ${shown.general ? 'there' : 'missing'}; parameter window ${shown.parameter ? 'open' : 'not open'}`;
    if (shown.parameter) flag('a parameter window opened over the Baukasten');
    if (!shown.general) flag('„Eigenschaften“ lacks the general part of the node');
    await page.click('[data-dock-toggle="baukasten"]', { timeout: 2000 }).catch(() => {});
    await calm();
  }
  // 2e. The top bar never overlaps: at 1,600, 1,280, 960 and 720 px wide, once with
  // Lindenhof as it is (one LV, three Workflow tabs) and once with a project of four LVs with long names
  // (three made here through „Neues LV“, in this browser only), the open one with five tabs (Vergabe and
  // Abrechnung made through the plus): the boxes of the bar's pieces — and of the host's layout switch,
  // which stands over its right end — must not intersect, none may lie outside the bar, a cut LV name
  // must end in „…“, and the open tab must stand in the row.
  const LONG_LVS = [
    'Estrich- und Bodenbelagsarbeiten Haus A, 1. Bauabschnitt',
    'Maler- und Lackiererarbeiten Treppenhäuser und Flure',
    'Ausführungsplanung und Ausschreibung Bodenbelag Haus B, 2. Bauabschnitt',
  ];
  const measured = [];
  await visit('Obere Leiste › keine Überlappung (1600, 1280, 960, 720 px; Lindenhof, vier LV mit langen Namen)', async () => {
    const problems = [];
    for (const long of [false, true]) {
      if (long) {
        await page.setViewportSize({ width: 1600, height: 1000 });
        for (const name of LONG_LVS) {
          await click('[data-frame-lv-button]');
          await click('[data-frame-lv-new]');
          await page.fill('[data-frame-lv-new-name]', name);
          await page.keyboard.press('Enter');
          await page.waitForFunction((n) => document.querySelector('[data-frame-lv-name]')?.textContent === n, name, { timeout: 15000 });
        }
        for (const kind of beta ? [] : ['vergabe', 'bau']) {
          await click('[data-frame-add-workflow-button]');
          await click(`[data-frame-add-workflow-item="${kind}"]`);
          await page.waitForFunction((k) => document.querySelector('[data-top-tabs] [data-top-tab][aria-selected="true"]')?.getAttribute('data-top-tab') === k, kind, { timeout: 15000 });
        }
      }
      for (const width of [1600, 1280, 960, 720]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.waitForTimeout(250);
        const m = await page.evaluate(
          () => {
            const bar = document.querySelector('[data-dock-top]');
            const label = document.querySelector('[data-frame-lv-name]');
            const b = bar.getBoundingClientRect();
            const pieces = [...bar.querySelectorAll('button, [data-frame-beta]')].filter((e) => e.getBoundingClientRect().width > 0);
            const host = document.querySelector('.studio-schalter');
            if (host) pieces.push(host);
            const nameOf = (e) => (e === host ? 'Layout-Schalter' : (e.getAttribute('data-dock-toggle') ?? e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24));
            // Where the bar scrolls sideways (narrow windows), it is cut off before the layout switch
            // (frame.css, clip-path): only the part of a piece left of that edge is on screen.
            const scrolls = bar.scrollWidth > bar.clientWidth + 1;
            const edge = scrolls ? b.right - (Number.parseFloat(getComputedStyle(bar).getPropertyValue('--studio-schalter-breite')) || 0) - 10 : Number.POSITIVE_INFINITY;
            const seen = (e) => {
              const r = e.getBoundingClientRect();
              if (e === host) return r;
              const right = Math.min(r.right, edge);
              const left = Math.max(r.left, b.left);
              return right - left < 1 ? null : { left, right, top: r.top, bottom: r.bottom };
            };
            const all = pieces.map((e) => ({ n: nameOf(e), r: seen(e) }));
            const scrolledAway = all.filter((x) => x.r === null).length;
            const boxes = all.filter((x) => x.r !== null);
            const over = [];
            for (let i = 0; i < boxes.length; i += 1)
              for (let j = i + 1; j < boxes.length; j += 1) {
                const [x, y] = [boxes[i].r, boxes[j].r];
                if (x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5) over.push(`${boxes[i].n} × ${boxes[j].n}`);
              }
            const outside = boxes.filter(({ r }) => r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5).map((x) => x.n);
            const cut = label ? label.scrollWidth > label.clientWidth + 0.5 : false;
            const ellipsis = label ? getComputedStyle(label).textOverflow === 'ellipsis' : true;
            const free = Math.round(document.querySelector('[data-dock-space]')?.getBoundingClientRect().width ?? 0);
            const nameWidth = Math.round(document.querySelector('[data-frame-lv]')?.getBoundingClientRect().width ?? 0);
            const tabs = [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab]')];
            const openShown = tabs.some((t) => t.getAttribute('aria-selected') === 'true');
            const tabWidths = tabs.map((t) => Math.round(t.getBoundingClientRect().width));
            const hidden = Number.parseInt(document.querySelector('[data-top-tabs-more-button]')?.textContent ?? '0', 10) || 0;
            const row = Math.round(document.querySelector('[data-top-tabs]')?.getBoundingClientRect().width ?? 0);
            const give = bar.getAttribute('data-frame-give') ?? '0';
            const short = {
              search: getComputedStyle(document.querySelector('[data-frame-search] kbd') ?? document.body).display === 'none',
              switches: !!document.querySelector('[data-dock-toggle-short]') && getComputedStyle(document.querySelector('[data-dock-toggle-short]')).display !== 'none',
              notices: !!document.querySelector('[data-notices-short]') && getComputedStyle(document.querySelector('[data-notices-short]')).display !== 'none',
            };
            return { pieces: boxes.length, scrolledAway, over, outside, cut, ellipsis, free, nameWidth, short, rows: Math.round(b.height), openShown, tabWidths, hidden, row, give };
          },
        );
        measured.push({ width, long, ...m });
        if (m.over.length) problems.push(`${width} px${long ? ', long name' : ''}: ${m.over.join(', ')}`);
        if (m.outside.length) problems.push(`${width} px${long ? ', long name' : ''}: outside the bar ${m.outside.join(', ')}`);
        if (m.cut && !m.ellipsis) problems.push(`${width} px${long ? ', long name' : ''}: the name is cut without „…“`);
        if (!m.openShown) problems.push(`${width} px${long ? ', four LVs' : ''}: the open tab is not in the row`);
      }
    }
    await page.setViewportSize({ width: 1600, height: 1000 });
    if (problems.length) throw new Error(problems.join('; '));
  }, { area: '[data-dock-top]' });
  const says = (m) =>
    `${m.width}${m.long ? ' vier LV' : ''}: ${m.pieces} Teile, Reiter ${m.tabWidths.join('/')} px in ${m.row} px${m.hidden ? `, ${m.hidden} in der Liste` : ''}, LV-Name ${m.nameWidth} px${m.cut ? ' (gekürzt)' : ''}, Stufe ${m.give}${m.scrolledAway ? `, ${m.scrolledAway} nur seitlich gescrollt erreichbar` : ''}, kurz: ${[m.short.search ? 'Suche' : '', m.short.switches ? 'Schalter' : '', m.short.notices ? 'Hinweise/Punkte' : ''].filter(Boolean).join('+') || '–'}`;
  rows.at(-1).note = measured.map(says).join(' · ');
  process.stdout.write(`       ↳ ${measured.map(says).join('\n       ↳ ')}\n`);
  // The four LVs were made in this browser only: a fresh start puts the page back as it was.
  await start(false);
}

// 3. The panels of the top line, and the tools inside the tools panel.
const panelCount = L.panelButtons ? await page.$$eval(L.panelButtons, (list) => list.length) : 0;
for (let i = 0; i < panelCount; i += 1) {
  const button = page.locator(L.panelButtons).nth(i);
  const name = ((await button.textContent().catch(() => '')) ?? '').trim() || `Knopf ${i + 1}`;
  await visit(`Leiste „${name}“`, () => button.click({ timeout: 4000 }), { area: L.panel, need: true });
  const tabs = await page.$$eval(L.panelTabs || 'none-such', (list) => list.filter((e) => e.getBoundingClientRect().width > 0).map((e) => (e.textContent ?? '').trim()));
  for (let t = 0; t < tabs.length; t += 1) {
    await visit(`Leiste „${name}“ › „${tabs[t]}“`, () => page.locator(L.panelTabs).nth(t).click({ timeout: 4000 }), { area: L.panel, need: true });
  }
  if ((await button.getAttribute('aria-pressed').catch(() => null)) === 'true') await button.click({ timeout: 3000 }).catch(() => {});
  await calm();
}

// 4. The Baukasten and its views.
if (await page.$('[data-view-toggle-to="kit"]')) {
  await visit('Baukasten', () => click('[data-view-toggle-to="kit"]'));
  const kitButton = (word) => page.locator('[data-window] button[aria-pressed]', { hasText: new RegExp(`^${word}$`, 'i') }).first();
  for (const view of L.kitViews) {
    await visit(`Baukasten › Ansicht „${view}“`, () => kitButton(view).click({ timeout: 4000 }), { need: true });
  }
  if (L.kitViews.length) await kitButton(L.kitViews[0]).click({ timeout: 3000 }).catch(() => {});

  // 5. The chain itself: refresh every block, then say in which state each node is.
  if (await page.$('[data-refresh-all-button]')) {
    await visit(
      'Kette: „alle aktualisieren“',
      async () => {
        await click('[data-refresh-all-button]');
        await page.waitForTimeout(1500);
      },
      { need: true },
    );
    const states = await page.$$eval('[data-window] [data-node]', (list) => list.map((e) => `${e.getAttribute('data-node')}: ${e.getAttribute('data-zustand') ?? '?'}`));
    const tally = {};
    for (const st of states) tally[st.split(': ')[1]] = (tally[st.split(': ')[1]] ?? 0) + 1;
    rows.at(-1).note = `nodes on this level after the run: ${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(', ') || 'none found'}`;
    rows.at(-1).nodes = states;
  }
  if (await page.$('[data-result-download-all]')) {
    const had = downloads.length;
    await visit(
      'Kette: „alles herunterladen“',
      async () => {
        await click('[data-result-download-all]');
        await page.waitForTimeout(2500);
      },
      { need: true },
    );
    const ask = L.override ? page.locator('button', { hasText: new RegExp(`^${L.override}`) }).first() : null;
    if (!offered(had) && ask && (await ask.isVisible().catch(() => false))) {
      blocked('the app asks before it writes the files');
      await visit(`Kette: „alles herunterladen“ › „${L.override} …“`, async () => {
        await ask.click({ timeout: 4000 });
        await page.waitForTimeout(3000);
      });
    }
    rows.at(-1).note = offered(had) || 'no file was offered';
    if (!offered(had)) flag('no file was offered');
  }
  await calm();
}

// 6. The export pages: every format the page offers, pressed once.
if (L.exportButton) {
  let formatsDone = false;
  for (const node of await values('[data-workflow-tab]', 'data-workflow-tab')) {
    await page.click(`[data-workflow-tab="${q(node)}"]`, { timeout: 3000 }).catch(() => {});
    await settle();
    for (const station of await values('[data-lv-station]', 'data-lv-station')) {
      await page.click(`[data-lv-station="${q(station)}"]`, { timeout: 3000 }).catch(() => {});
      await settle();
      await calm();
      const button = page.locator(`${L.main} button`, { hasText: new RegExp(`^${L.exportButton}$`) }).first();
      if (!(await button.count()) || !(await button.isVisible().catch(() => false))) continue;
      // The formats are the largest group of radio buttons on the page; a greyed one is the app's own „geplant“.
      const formats = formatsDone
        ? []
        : await page.$$eval(`${L.main} input[type="radio"]`, (list) => {
            const groups = {};
            list.forEach((e, i) => (groups[e.name] ??= []).push({ i, off: e.disabled, label: (e.closest('label')?.textContent ?? e.parentElement?.textContent ?? '').trim().slice(0, 60) }));
            return Object.values(groups).sort((a, b) => b.length - a.length)[0] ?? [];
          });
      formatsDone = formatsDone || formats.length > 0;
      for (const f of formats.length ? formats : [{ i: -1, off: false, label: 'wie eingestellt' }]) {
        const place = `Ausgabe: Station „${station}“ › ${f.label}`;
        if (f.off) {
          await visit(place, async () => {});
          blocked('greyed out by the app (planned, not built)');
          continue;
        }
        if (f.i >= 0) await page.locator(`${L.main} input[type="radio"]`).nth(f.i).check({ timeout: 3000 }).catch(() => {});
        await settle();
        if (!(await button.isEnabled().catch(() => false))) {
          await visit(place, async () => {});
          const reason = rows.at(-1).says.find((x) => /gesperrt/i.test(x)) ?? 'the export button is disabled';
          blocked(reason);
          // The app's own way round its rule: the tick under the warning (shared part, same in every layout).
          const box = page.locator('[data-missing-quantity] input[type="checkbox"]').first();
          if (!(await box.count())) continue;
          await box.check({ timeout: 3000 }).catch(() => {});
          await settle();
          const had = downloads.length;
          await visit(`${place} › „${L.override} …“`, async () => {
            await button.click({ timeout: 4000 });
            await page.waitForTimeout(2500);
          });
          rows.at(-1).note = offered(had) || 'no file was offered';
          if (!offered(had)) flag('no file was offered');
          await box.uncheck({ timeout: 3000 }).catch(() => {});
          continue;
        }
        const had = downloads.length;
        await visit(place, async () => {
          await button.click({ timeout: 4000 });
          await page.waitForTimeout(2500);
        });
        rows.at(-1).note = offered(had) || 'no file was offered';
        if (!offered(had)) flag('no file was offered');
      }
    }
  }
}

// 7. The Stapel-Schalter: every Spur it lists, opened once (Stapel).
if (L.switchButton && (await page.$(L.switchButton))) {
  await calm();
  await page.click(L.switchButton, { timeout: 3000 }).catch(() => {});
  await settle();
  const items = await page.$$eval(L.switchItems, (list) => list.map((e) => (e.querySelector('.lab')?.textContent ?? e.textContent ?? '').trim().slice(0, 60)));
  await page.click(L.switchButton, { timeout: 3000 }).catch(() => {});
  await settle();
  for (let i = 0; i < items.length; i += 1) {
    if (!(await page.$(L.switchItems))) {
      await page.click(L.switchButton, { timeout: 3000 }).catch(() => {});
      await settle();
    }
    await visit(`Stapel-Schalter › „${items[i]}“`, () => page.locator(L.switchItems).nth(i).click({ timeout: 4000 }));
  }
  await start(false);
}

// 8. The tools of the menu, each tab of the tool panel once (Stapel).
if (L.menuButton && L.toolOpen && (await page.$(L.menuButton))) {
  await page.click(L.menuButton, { timeout: 3000 }).catch(() => {});
  await settle();
  const first = page.locator(L.toolOpen).first();
  await visit('Werkzeuge: das erste aus dem Menü', () => first.click({ timeout: 4000 }), { area: 'section.sheetpanel.wz', need: true });
  const tabs = await page.$$eval(L.toolTabs, (list) => list.map((e) => (e.textContent ?? '').trim()));
  for (let t = 0; t < tabs.length; t += 1) {
    await visit(`Werkzeug „${tabs[t]}“`, () => page.locator(L.toolTabs).nth(t).click({ timeout: 4000 }), { area: 'section.sheetpanel.wz', need: true });
  }
  await page.click(L.toolClose, { timeout: 3000 }).catch(() => {});
  await calm();
}

// 9. Aktualisieren von Hand: load, see „nicht aktuell“, the export asks, ↻ updates.
/** Drop a file from `beispiele/` on the window, as a person drags it in. */
async function dropFile(relative) {
  const bytes = readFileSync(resolve(root, 'beispiele', relative)).toString('base64');
  const name = relative.split('/').pop();
  await page.evaluate(
    ({ bytes, name }) => {
      const raw = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([raw], name));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    },
    { bytes, name },
  );
  await page.waitForTimeout(2500);
}
/** Walk the workflow tabs and their stations until `sel` is visible; true when found. */
async function findPlace(sel) {
  const visible = async () => page.$$eval(sel, (list) => list.some((e) => e.getBoundingClientRect().width > 0)).catch(() => false);
  if (await visible()) return true;
  for (const node of await values('[data-workflow-tab]', 'data-workflow-tab')) {
    await page.click(`[data-workflow-tab="${q(node)}"]`, { timeout: 3000 }).catch(() => {});
    await settle();
    if (await visible()) return true;
    for (const station of await values('[data-lv-station]', 'data-lv-station')) {
      await page.click(`[data-lv-station="${q(station)}"]`, { timeout: 3000 }).catch(() => {});
      await settle();
      await calm();
      if (await visible()) return true;
    }
  }
  return false;
}
const countOf = (sel) => page.$$eval(sel, (list) => list.filter((e) => e.getBoundingClientRect().width > 0).length).catch(() => 0);

if (opt.beispiel === 'lindenhof') {
  await start(false);
  await visit('Von Hand: neuere Raumliste geladen (03_Raumliste_…_2026-10-14.xlsx)', () => dropFile('lindenhof/03_Raumliste_Lindenhof_Stand-2026-10-14.xlsx'));
  const marks = await countOf('[data-node-stale]');
  rows.at(-1).note = `„nicht aktuell“ in tabs and stations: ${marks}`;
  if (marks === 0) flag('nothing reads „nicht aktuell“ after the load');
  // The export asks before a not-current LV goes out.
  const exportSel = `${L.main} button:text-is("${L.exportButton}"):visible`;
  const button = page.locator(exportSel).first();
  if (await findPlace(exportSel)) {
    // A GAEB file with positions without quantity is held back first: the app's own tick.
    if (!(await button.isEnabled().catch(() => false))) await page.locator('[data-missing-quantity] input[type="checkbox"]').first().check({ timeout: 3000 }).catch(() => {});
    await settle();
    await visit('Von Hand: Export eines nicht aktuellen LV', () => button.click({ timeout: 4000 }));
    const asked = await countOf('[data-stale-export]');
    rows.at(-1).note = asked ? 'the app asks „Trotzdem ausgeben?“' : 'no question';
    if (!asked) flag('the export did not ask');
    else await page.click('[data-stale-export-no]', { timeout: 3000 }).catch(() => {});
  }
  if (await findPlace('[data-lv-status]')) {
    await visit('Von Hand: LV-Seite mit „nicht aktuell“', async () => {});
    rows.at(-1).note = ((await page.textContent('[data-lv-status]').catch(() => '')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    await visit('Von Hand: ↻ über dem LV', async () => {
      await click('[data-lv-status-refresh]');
      await page.waitForTimeout(3000);
    });
    if (await countOf('[data-lv-status="stale"]')) flag('the line „nicht aktuell“ is still there after ↻');
    // Bausteine behind the LV may still be not current: one sentence and „alle aktualisieren“.
    if (await countOf('[data-lv-status="behind"]')) {
      await visit('Von Hand: „alle aktualisieren“ über dem LV', async () => {
        await click('[data-lv-status="behind"] [data-refresh-all-button]');
        await page.waitForTimeout(3000);
      });
      if (await countOf('[data-lv-status]')) flag('the line above the LV is still there after „alle aktualisieren“');
    }
  } else {
    await visit('Von Hand: LV-Seite mit „nicht aktuell“', async () => {});
    flag('no line „nicht aktuell“ above the LV');
  }
}

// 10. An empty project: loading a room list makes no LV; „LV erzeugen“ does.
if (L.emptyOpen?.length) {
  const emptyUrl = `${base}?layout=${opt.layout}&theme=light${L.emptyUrl ? `&${L.emptyUrl}` : ''}`;
  await visit('Leeres Projekt', async () => {
    await page.goto(emptyUrl, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    for (const sel of L.dismiss) await page.click(sel, { timeout: 1500 }).catch(() => {});
    for (const sel of L.emptyOpen) {
      await page.click(sel, { timeout: 5000 });
      await settle();
    }
  });
  await visit('Leeres Projekt: Raumliste geladen', () => dropFile('lindenhof/01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx'));
  if (await findPlace('[data-lv-create]')) {
    const disabled = await page.$eval('[data-lv-create-button]', (e) => e.disabled).catch(() => null);
    rows.at(-1).note = `„LV erzeugen“ shown${disabled ? ', but disabled' : ''}`;
    if (disabled) flag('„LV erzeugen“ is disabled although a room list is loaded');
    await visit('Leeres Projekt: „LV erzeugen“', async () => {
      await click('[data-lv-create-button]');
      await page.waitForTimeout(3000);
    });
    if (await countOf('[data-lv-create]')) flag('„LV erzeugen“ is still there: no LV was made');
  } else flag('no „LV erzeugen“ in the empty project');
}

// 11. The project folder against a real folder handle: the
// browser's private file system gives one without a picker. Connected through the app's own module
// as the dev server serves it (no hook in the app, so only with the dev server, not with --file):
// load, delete the copy, „erneut prüfen“ must say „fehlt“, loading the same file must put it back.
if (!opt.file && L.emptyOpen?.length) {
  const mod = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).find((n) => /app-state\/src\/project-folder\.ts/.test(n)) ?? null);
  if (!mod) process.stdout.write('       ↳ project folder: module not found on the page, step left out\n');
  else {
    const dirName = `smoke-${run}`;
    const folder = (fn, arg) => page.evaluate(fn, { mod, dirName, arg });
    await visit('Projektordner: verbunden (Ordner des Browsers), Raumliste geladen', async () => {
      const ok = await folder(async ({ mod, dirName }) => {
        const m = await import(mod);
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(dirName, { recursive: true }).catch(() => {});
        return m.connectProjectFolderWith(await root.getDirectoryHandle(dirName, { create: true }));
      });
      if (!ok) throw new Error('connectProjectFolderWith refused');
      await dropFile('lindenhof/01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx');
    });
    const linked = await folder(async ({ mod }) => {
      const m = await import(mod);
      await m.folderIdle();
      return m.folderFilesNow().find((f) => f.versions.length > 0 && f.state === 'vorhanden')?.path ?? null;
    });
    if (!linked) flag('the room list was not filed into the folder');
    else {
      rows.at(-1).note = `filed: ${linked}`;
      const stateOf = () => folder(async ({ mod, arg }) => (await import(mod)).folderFilesNow().find((f) => f.path === arg)?.state ?? null, linked);
      const onDisk = () =>
        folder(async ({ dirName, arg }) => {
          let d = await (await navigator.storage.getDirectory()).getDirectoryHandle(dirName);
          const parts = arg.split('/');
          try {
            for (const x of parts.slice(0, -1)) d = await d.getDirectoryHandle(x);
            await d.getFileHandle(parts.at(-1));
            return true;
          } catch {
            return false;
          }
        }, linked);
      await visit('Projektordner: Kopie gelöscht, „erneut prüfen“', async () => {
        await folder(async ({ mod, dirName, arg }) => {
          let d = await (await navigator.storage.getDirectory()).getDirectoryHandle(dirName);
          const parts = arg.split('/');
          for (const x of parts.slice(0, -1)) d = await d.getDirectoryHandle(x);
          await d.removeEntry(parts.at(-1));
          await (await import(mod)).checkLinked();
        }, linked);
      });
      const gone = await stateOf();
      rows.at(-1).note = `state: ${gone}; line: ${await countOf('[data-folder-line="hinweis"]')}`;
      if (gone !== 'fehlt') flag(`the check did not see the deleted file (state ${gone})`);
      await visit('Projektordner: dieselbe Datei wieder geladen', () => dropFile('lindenhof/01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx'));
      await folder(async ({ mod }) => (await import(mod)).folderIdle());
      const back = await stateOf();
      const there = await onDisk();
      rows.at(-1).note = `state: ${back}; file in the folder: ${there}`;
      if (back !== 'vorhanden' || !there) flag('the file was not put back into the folder');
    }
    // Leave nothing behind: forget the folder for this project and remove it.
    await folder(async ({ mod, dirName }) => {
      await (await import(mod)).disconnectProjectFolder();
      await (await navigator.storage.getDirectory()).removeEntry(dirName, { recursive: true }).catch(() => {});
    }).catch(() => {});
  }
}

// 11b. The frame: the tab „Unterlagen“ (Grundlagen and Ablage) with a real folder handle (the browser's private file system,
// connected through the app's own module as in 11, so only with the dev server): connect, load a file,
// see it in the Ablage, delete the copy and see „fehlt“ there; „Projektordner …“ in the menu leads to the
// same page; „Gliederung und Nummerierung …“ opens its page; a position chosen shows „Verlauf“ in „Eigenschaften“.
if (L.filingTab) {
  await start(false);
  const mod = opt.file ? null : await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).find((n) => /app-state\/src\/project-folder\.ts/.test(n)) ?? null);
  const dirName = `smoke-ablage-${run}`;
  const folder = (fn, arg) => page.evaluate(fn, { mod, dirName, arg });
  if (mod) {
    await visit('Rahmen › Projektordner verbunden (Ordner des Browsers), Raumliste geladen', async () => {
      const ok = await folder(async ({ mod, dirName }) => {
        const m = await import(mod);
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(dirName, { recursive: true }).catch(() => {});
        return m.connectProjectFolderWith(await root.getDirectoryHandle(dirName, { create: true }));
      });
      if (!ok) throw new Error('connectProjectFolderWith refused');
      await dropFile('lindenhof/03_Raumliste_Lindenhof_Stand-2026-10-14.xlsx');
      await folder(async ({ mod }) => (await import(mod)).folderIdle());
    });
  } else process.stdout.write('       ↳ Ablage: no dev-server module, the folder is not connected\n');
  await visit('Rahmen › Reiter „Unterlagen“ (mit der Ablage)', () => click(L.filingTab), { area: L.documents, need: true });
  {
    const facts = await page.evaluate(() => {
      const pg = document.querySelector('[data-frame-documents]');
      const marks = [...(pg?.querySelectorAll('[data-folder-mark]') ?? [])].map((e) => e.getAttribute('data-folder-mark'));
      return {
        filing: !!pg?.querySelector('[data-ablage]'),
        status: pg?.querySelector('[data-project-folder]')?.getAttribute('data-project-folder') ?? null,
        files: !!pg?.querySelector('[data-folder-files]'),
        marks,
        check: !!pg?.querySelector('[data-folder-check]'),
        loaded: !!pg?.querySelector('[data-loaded-stands]'),
        current: document.querySelector('[data-top-tabs-list] [data-top-tab="grundlagen"]')?.getAttribute('aria-selected') ?? null,
        buttons: [...(pg?.querySelectorAll('button') ?? [])].map((b) => (b.textContent ?? '').trim()).filter(Boolean),
      };
    });
    rows.at(-1).note = `folder ${facts.status}; marks ${facts.marks.join(', ') || 'none'}; buttons ${facts.buttons.slice(0, 12).join(', ')}`;
    if (!facts.filing) flag('the page „Unterlagen“ lacks the shared FilingTool');
    if (!facts.loaded) flag('the page „Unterlagen“ does not show what is loaded');
    if (facts.current !== 'true') flag('the tab „Unterlagen“ is not marked while its page is open');
    if (mod && facts.status !== 'verbunden') flag(`the folder reads „${facts.status}“ after connecting`);
    if (mod && !facts.files) flag('the Ablage shows no files of the folder');
    if (mod && !facts.check) flag('the Ablage has no „erneut prüfen“');
  }
  if (mod) {
    const linked = await folder(async ({ mod }) => (await import(mod)).folderFilesNow().find((f) => f.versions.length > 0 && f.state === 'vorhanden')?.path ?? null);
    if (linked) {
      await visit('Rahmen › Ablage: Kopie gelöscht, „erneut prüfen“', async () => {
        await folder(async ({ dirName, arg }) => {
          let d = await (await navigator.storage.getDirectory()).getDirectoryHandle(dirName);
          const parts = arg.split('/');
          for (const x of parts.slice(0, -1)) d = await d.getDirectoryHandle(x);
          await d.removeEntry(parts.at(-1));
        }, linked);
        await click('[data-frame-documents] [data-folder-check]');
      }, { area: L.documents, need: true });
      const missing = await countOf('[data-frame-documents] [data-folder-mark="fehlt"]');
      rows.at(-1).note = `„fehlt“ in the Ablage: ${missing} (${linked})`;
      if (missing === 0) flag('the Ablage does not show the deleted file as „fehlt“');
    } else flag('the room list was not filed into the folder');
  }
  await visit('Rahmen › Unterlagen › zurück zur LV-Erstellung', () => click('[data-top-tabs-list] [data-top-tab="lv-erstellung"]'), { area: L.lvGrid, need: true });
  await visit('Rahmen › Menü › Projektordner …', async () => {
    await click('[data-frame-menu] > button');
    await click('[data-frame-menu-item="projektordner"]');
  }, { area: '[data-frame-page="ablage"]', need: true });
  await visit('Rahmen › Menü › Gliederung und Nummerierung …', async () => {
    await click('[data-frame-menu] > button');
    await click('[data-frame-menu-item="gliederung"]');
  }, { area: '[data-frame-page="oz-gliederung"]', need: true });
  await visit('Rahmen › Position gewählt › Eigenschaften › Verlauf', async () => {
    await click('[data-frame-page="oz-gliederung"] [data-frame-page-back]');
    await page.waitForSelector(`${L.lvGrid} tr[data-lv-grid-row="position"]`, { timeout: 30000 });
    await page.click(`${L.lvGrid} tr[data-lv-grid-row="position"] td[data-lv-grid-cell="short"]`, { timeout: 3000 });
  }, { area: '[data-window="eigenschaften"]', need: true });
  {
    const history = await page.textContent('[data-window="eigenschaften"] [data-lv-part="verlauf"]', { timeout: 3000 }).catch(() => null);
    rows.at(-1).note = `Verlauf: ${(history ?? 'none').slice(0, 140)}`;
    if (history === null) flag('„Eigenschaften“ shows no „Verlauf“ for the chosen position');
  }
  if (mod)
    await folder(async ({ mod, dirName }) => {
      await (await import(mod)).disconnectProjectFolder();
      await (await navigator.storage.getDirectory()).removeEntry(dirName, { recursive: true }).catch(() => {});
    }).catch(() => {});
}

// 12. The frame's windows: each opened, docked at each side by the buttons of its title
// line, floating, large and back; one taken into a browser window of its own (second screen).
if (L.windows?.length) {
  await start(false);
  const where = (sel) => page.$eval(sel, (e) => e.closest('[data-dock-zone]')?.getAttribute('data-dock-zone') ?? e.getAttribute('data-window-mode')).catch(() => null);
  for (const id of L.windows) {
    const sel = `[data-window="${id}"]`;
    if (!(await page.$(sel))) await visit(`Fenster „${id}“ öffnen`, () => click(`[data-dock-toggle="${id}"]`), { area: sel, need: true });
    // Only the places the window offers („Stationen“ also at the top, „Eigenschaften“ never there).
    for (const side of ['top', 'left', 'bottom', 'right']) {
      if (!(await page.$(`${sel} [data-dock-to="${side}"]`))) continue;
      await visit(`Fenster „${id}“ › andocken ${side}`, () => click(`${sel} [data-dock-to="${side}"]`), { area: sel, need: true });
      const at = await where(sel);
      rows.at(-1).note = `docked: ${at ?? 'nowhere'}`;
      if (at !== side) flag(`the window is not docked ${side} (${at})`);
    }
    await visit(`Fenster „${id}“ › frei schwebend`, () => click(`${sel} [data-dock-to="float"]`), { area: sel, need: true });
    if ((await where(sel)) !== 'float') flag('the window does not float');
    if (await page.$(`${sel} [data-dock-large]`)) {
      await visit(`Fenster „${id}“ › groß`, () => click(`${sel} [data-dock-large]`), { area: sel, need: true });
      if ((await where(sel)) !== 'large') flag('the window is not large');
      await page.keyboard.press('Escape');
      await settle();
      if ((await where(sel)) !== 'float') flag('Escape does not bring the large window back');
    }
  }
  // A second screen: the window's content in a browser window of its own (from file:// as well).
  // Each window back in a zone first, so none lies over the button pressed next.
  for (const [w, side] of Object.entries(L.windowHome ?? { baukasten: 'bottom', eigenschaften: 'right', fahrplan: 'left' })) {
    await page.$eval(`[data-window="${w}"] [data-dock-to="${side}"]`, (b) => b.click()).catch(() => {});
    await settle();
  }
  const id = L.windows[0];
  let said = '';
  await visit(`Fenster „${id}“ › in eigenem Browserfenster (zweiter Bildschirm)`, async () => {
    const [own] = await Promise.all([context.waitForEvent('page', { timeout: 8000 }), click(`[data-window="${id}"] [data-window-popout]`)]);
    await page.waitForTimeout(1200);
    const chars = await own.evaluate(() => document.body.innerText.trim().length).catch(() => 0);
    said = `browser window opened at ${own.url() || '(no address)'} with ${chars} characters drawn in it`;
    if (chars < 15) throw new Error('the browser window stays empty');
    await own.close().catch(() => {});
  }, { area: `[data-window="${id}"]` });
  rows.at(-1).note = said;
}

// A file that does not begin like its ending says is a fault of the place that wrote it.
for (const d of downloads) if (/^(NOT|EMPTY)/.test(d.looks ?? 'NOT saved')) rows.push({ n: rows.length + 1, place: `Datei ${d.name}`, status: 'broken', why: d.looks ?? d.error ?? '', says: [], errors: [], same: false, note: '', shot: '' });

await context.close();
await browser.close();

// ───────────────────────────── the report ─────────────────────────────

const count = (s) => rows.filter((r) => r.status === s).length;
const summary = {
  run,
  url: startUrl,
  places: rows.length,
  opens: count('opens'),
  blocked: count('blocked'),
  noResult: count('no result') + count('no change'),
  error: count('error'),
  empty: count('empty'),
  broken: count('broken'),
  downloads,
};
const line = `${summary.places} places: ${summary.opens} open, ${summary.blocked} blocked by the app on purpose, ${summary.noResult} without the expected result, ${summary.error} with an error message, ${summary.empty} empty, ${summary.broken} broken`;
writeFileSync(resolve(out, 'report.json'), JSON.stringify({ summary, rows }, null, 2));

const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ');
const md = [
  `# Smoke test: ${run}`,
  '',
  `Address: \`${startUrl}\``,
  '',
  `${line}.`,
  '',
  '“opens” means: the place appeared, with text, and the browser reported no error. It does not mean the content is right.',
  '“blocked” means: the app refused on purpose and said why (a planned function, or a rule such as “no export with missing quantities”).',
  '',
  'A note “same as the place before” means the click showed nothing new.',
  '',
  '| # | Place | Result | Note | The app says | Screenshot |',
  '|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.n} | ${cell(r.place)} | ${r.status} | ${cell([r.why, r.note, r.same ? 'same as the place before' : ''].filter(Boolean).join('; ')).slice(0, 220)} | ${cell(r.says.join(' · ')).slice(0, 200)} | ${r.shot} |`),
  '',
  '## Files the app wrote',
  '',
  ...(downloads.length ? ['| File | Bytes | Begins like |', '|---|---|---|', ...downloads.map((d) => `| ${d.name} | ${d.bytes ?? ''} | ${d.looks ?? d.error ?? ''} |`)] : ['None.']),
  '',
].join('\n');
writeFileSync(resolve(out, 'report.md'), md);

process.stdout.write(`\n${line}\n${downloads.length} files written by the app, in ${resolve(out, 'downloads')}\nReport: ${resolve(out, 'report.md')}\n`);
process.exit(summary.broken > 0 ? 1 : 0);
