#!/usr/bin/env node
/**
 * Skin probe: photographs the frame at fixed places, so a change of the stylesheets can be shown
 * to leave every pixel where it was.
 *
 *   node scripts/skin-probe.mjs --write test-results/skin-probe/baseline
 *   node scripts/skin-probe.mjs --compare test-results/skin-probe/baseline
 *   … --file <path to lv-studio.html>   (default: apps/studio/dist-single/lv-studio.html)
 *   … --only <part of a place name>     (only the places whose name contains it)
 *   … --browser msedge|chrome  … --headed
 *   node scripts/skin-probe.mjs --skin apps/frame/src/test/skin-probe.css --write test-results/skin-probe/probe-skin
 *   node scripts/skin-probe.mjs --skin architekt --write test-results/skin-probe/architekt
 *
 * Each place is taken in a fresh browser context (nothing remembered from the place before), at
 * 1440×900 and 1024×768, by day („hell“) and in the evening („dunkel“, from the address, so nothing
 * is stored). Per theme and size it also writes every custom property on `<html>` with its computed
 * value. `--write` writes the pictures and the JSON files into the folder; `--compare` takes them
 * again into `<folder>-compare` beside it and compares pixel by pixel: exit 1 and the list of places
 * that differ, exit 0 when nothing does. Everything stays under `test-results/` (not in git).
 *
 * `--skin <css file>` shows the frame in another skin without building it in: the file is injected as a
 * style element after the app has started, and `data-skin` on `<html>` is set to the name in the
 * file's `:root[data-skin='<name>']` selector. `--skin <name>` (no path: standard, system-os,
 * system-ms, architekt) wears a skin that is built in, as the planner chooses it in Einstellungen: the
 * name is stored under `lvs.frame.skin` before the app starts. A comparison goes with a built-in skin
 * against a baseline taken in the same skin; an injected file goes with `--write` only (it differs
 * from any baseline).
 *
 * Steady by design: the clock is fixed, animations, transitions and the caret are off, fonts are
 * awaited, the mouse rests in the frame's margin, and a picture is taken until two in a row agree.
 *
 * Needs Edge or Chrome on the machine (playwright-core downloads no browser).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function options(argv) {
  const o = { write: '', compare: '', skin: '', file: 'apps/studio/dist-single/lv-studio.html', only: '', browser: '', headed: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--headed') o.headed = true;
    else if (a.startsWith('--') && a.slice(2) in o) {
      o[a.slice(2)] = argv[i + 1] ?? '';
      i += 1;
    } else throw new Error(`Unknown option ${a}. See the head of scripts/skin-probe.mjs.`);
  }
  if (!o.write === !o.compare) throw new Error('Give exactly one of --write <folder> and --compare <folder>.');
  if (o.skin && o.compare && o.skin.endsWith('.css')) throw new Error('--skin <css file> goes with --write only: another skin differs from any baseline.');
  return o;
}

const opt = options(process.argv.slice(2));
const results = resolve(root, 'test-results');

/**
 * The skin to wear: a built-in one by its name (`css` null), or an injected file with the name its
 * selector carries; null without `--skin`.
 */
function skinOf(file) {
  if (!file) return null;
  if (/^[\w-]+$/.test(file)) {
    if (file !== 'standard' && !existsSync(resolve(root, `apps/frame/src/skin-${file}.css`))) throw new Error(`No skin „${file}“ in apps/frame/src.`);
    return { css: null, name: file };
  }
  const path = resolve(root, file);
  if (!existsSync(path)) throw new Error(`No skin file at ${file}.`);
  const css = readFileSync(path, 'utf8');
  const name = /:root\[data-skin=['"]([\w-]+)['"]\]/.exec(css)?.[1];
  if (!name) throw new Error(`${file} has no :root[data-skin='<name>'] selector.`);
  return { css, name };
}
const skin = skinOf(opt.skin);

/** A folder of this probe; refused outside `test-results/`, which git ignores. */
function inResults(folder) {
  const abs = resolve(root, folder);
  if (!abs.startsWith(results + sep)) throw new Error(`The folder must lie under test-results/: ${folder}`);
  return abs;
}

const target = inResults(opt.write || opt.compare);
const out = opt.write ? target : inResults(`${relative(root, target)}-compare`);
const htmlFile = resolve(root, opt.file);
if (!existsSync(htmlFile)) throw new Error(`No build at ${opt.file}. Run npm run build:single --workspace @lv-studio/studio first.`);
const base = pathToFileURL(htmlFile).href;

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
];
/** The frame's theme name and the address word that sets it for one visit without storing it. */
const THEMES = [
  { name: 'hell', address: 'light' },
  { name: 'dunkel', address: 'dark' },
];
/** Any fixed moment: a date or a „vor … Minuten“ on screen must not move between runs. */
const FIXED_TIME = new Date('2026-11-20T10:00:00+01:00');
/**
 * The graphics card's rasterizer shades a rounded edge one step differently from run to run; drawn in
 * software with one colour profile, the same page gives the same bytes.
 */
const STEADY_RENDERING = ['--disable-gpu', '--force-color-profile=srgb', '--disable-partial-raster', '--disable-skia-runtime-opts', '--disable-lcd-text', '--font-render-hinting=none'];
const QUIET ='*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';

const GRID = '[data-dock-middle] [data-lv-grid]';
/**
 * The example behind „Beispiel laden“ (Kita Lerchenbühl). Lindenhof and the others are cut from the Beta
 * (`beta: false` in packages/app-state/src/examples.ts), so `?beispiel=lindenhof` opens nothing in this build.
 */
const EXAMPLE = 'beispiel=lerchenbuehl';

/** Wait until the page stops changing (at most 6 s): a click's result may arrive in several renders. */
async function settle(page) {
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

const click = (page, sel) => page.click(sel, { timeout: 5000 });
const waitFor = (page, sel) => page.waitForSelector(sel, { timeout: 15000 });

/** The example loaded, its Workflows listed in the window „Workflow“ and its LV drawn in the middle. */
async function example(page) {
  await waitFor(page, '[data-window="stationen"] [data-workflow-tab]');
  await page.waitForSelector(`${GRID} tr[data-lv-grid-row="position"]`, { timeout: 30000 });
}

/** A Workflow node of the example's LV-Erstellung, by its id in the window „Stationen“. */
function workflow(id) {
  return async (page) => {
    await example(page);
    await click(page, `[data-workflow-tab="${id}"]`);
  };
}

/**
 * The places, each from a fresh start. `query` is what the address adds to the layout and the
 * theme; `tokens` marks the place whose custom properties are written.
 */
const PLACES = [
  {
    name: 'start-ohne-projekt',
    query: '',
    go: (page) => waitFor(page, '[data-frame-empty]'),
  },
  { name: 'lv-tabelle', query: EXAMPLE, tokens: true, go: example },
  {
    name: 'lv-baum-positionsfenster',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-dock-middle-head] [data-lv-grid-view-button="baum"]');
      await page.dblclick(`${GRID} tr[data-lv-grid-row="position"] td[data-lv-grid-cell="short"]`, { timeout: 5000 });
      await waitFor(page, `${GRID} [data-lv-grid-window]`);
    },
  },
  {
    // The view „Stationen“ at the left is in lv-tabelle; here docked at the top, as two rows.
    name: 'gliederung-rechts',
    query: EXAMPLE,
    go: async (page) => {
      // Open from the start, below Eigenschaften; below 1100 px the side windows lie over the middle, one at a
      // time, and „Gliederung“ is opened from its rail entry.
      await example(page);
      if (!(await page.$('[data-window="gliederung"] [data-lv-outline-title]'))) await click(page, '[data-rail="right"] [data-dock-toggle="gliederung"]');
      await waitFor(page, '[data-window="gliederung"] [data-lv-outline-title]');
    },
  },
  {
    name: 'stationen-kategorie',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-window="stationen"] [data-frame-stations-view-button="kategorie"]');
      await waitFor(page, '[data-window="stationen"] [data-tab-view="kategorie"]');
    },
  },
  {
    // The Fahrplan is docked at the bottom in lv-tabelle; large, its whole drawing is seen.
    name: 'fahrplan-gross',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-window="fahrplan"] [data-dock-large]');
    },
  },
  {
    name: 'baukasten',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-dock-toggle="baukasten"]');
      await waitFor(page, '[data-frame-kit] [data-node]');
    },
  },
  {
    name: 'eigenschaften-knoten',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-dock-toggle="baukasten"]');
      await waitFor(page, '[data-frame-kit] [data-node]');
      await click(page, '[data-frame-kit] [data-node] [data-node-code]');
      await waitFor(page, '[data-window="eigenschaften"] [data-properties-kind="block"] [data-properties-name]');
    },
  },
  {
    name: 'projektmenue',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-frame-menu] > button');
      await waitFor(page, '[data-frame-menu] [role="menu"]');
    },
  },
  {
    name: 'lv-liste',
    query: EXAMPLE,
    go: async (page) => {
      // The LV list opens from the lens in the head of the Projekt-Browser (no longer from ☰).
      await example(page);
      if (!(await page.$('[data-frame-lv-search-open]'))) await click(page, '[data-rail="left"] [data-dock-toggle="projekt"]');
      await click(page, '[data-frame-lv-search-open]');
      await waitFor(page, '[data-frame-lv-list]');
    },
  },
  {
    name: 'einstellungen',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-rail-item="einstellungen"]');
      await waitFor(page, '[data-window="einstellungen"] [data-settings-skin]');
    },
  },
  {
    name: 'befehlspalette',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-rail-item="suche"]');
      await waitFor(page, '[data-frame-palette]');
    },
  },
  {
    name: 'hinweise',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      await click(page, '[data-notices-button]');
      await waitFor(page, '[data-notices-list]');
    },
  },
  {
    name: 'leisten-offen',
    query: EXAMPLE,
    go: async (page) => {
      await example(page);
      // Below 1100 px the rails cannot open (no such button): the picture shows them closed.
      for (const sel of ['[data-rail="left"] [data-rail-expand]', '[data-rail="right"] [data-rail-expand]']) if (await page.$(sel)) await click(page, sel);
    },
  },
  { name: 'workflow-planung', query: EXAMPLE, go: workflow('wf-planning') },
  { name: 'workflow-mengen', query: EXAMPLE, go: workflow('wf-quantities') },
  { name: 'workflow-ausgabe', query: EXAMPLE, go: workflow('wf-output') },
].filter((p) => p.name.includes(opt.only));

/**
 * Puts the injected skin on. The frame sets `data-skin` to its own skin when it mounts, so this waits
 * for that first; set afterwards, the probe's name stays (the frame sets it only on mount).
 */
async function wearSkin(page) {
  if (!skin) return;
  if (!skin.css) {
    // Stored before the start (`storeSkin`): the frame wears it as it would after a choice in Einstellungen.
    await page.waitForFunction((name) => document.documentElement.getAttribute('data-skin') === name, skin.name, { timeout: 15000 });
    return;
  }
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-skin'), null, { timeout: 15000 });
  await page.addStyleTag({ content: skin.css });
  await page.evaluate((name) => document.documentElement.setAttribute('data-skin', name), skin.name);
}

/** A built-in skin is chosen as the planner does: remembered in this browser before the app starts. */
async function storeSkin(context) {
  if (!skin || skin.css) return;
  await context.addInitScript((name) => localStorage.setItem('lvs.frame.skin', name), skin.name);
}

/** The skin is still on just before the picture; a picture in the wrong skin would mislead. */
async function stillWorn(page) {
  if (!skin) return;
  const now = await page.evaluate(() => document.documentElement.getAttribute('data-skin'));
  if (now !== skin.name) throw new Error(`data-skin is "${now}", not "${skin.name}", before the picture`);
}

/** Every custom property that applies on `<html>`, by name, with its computed value. */
function customProperties(page) {
  return page.evaluate(() => {
    const names = new Set();
    const walk = (rules) => {
      for (const rule of rules) {
        if (rule.style) for (const prop of rule.style) if (prop.startsWith('--')) names.add(prop);
        if (rule.cssRules) walk(rule.cssRules);
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        walk(sheet.cssRules);
      } catch {
        /* a sheet that cannot be read has no rules of the app */
      }
    }
    const style = getComputedStyle(document.documentElement);
    for (const prop of style) if (prop.startsWith('--')) names.add(prop);
    const values = {};
    for (const name of [...names].sort()) values[name] = style.getPropertyValue(name).trim();
    return values;
  });
}

/** Pictures until two in a row are the same bytes (at most four), so a late paint is not caught. */
async function steadyPicture(page) {
  let last = null;
  for (let i = 0; i < 4; i += 1) {
    const shot = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' });
    if (last?.equals(shot)) return shot;
    last = shot;
    await page.waitForTimeout(200);
  }
  return last;
}

// ───────────────────────────── a minimal PNG reader ─────────────────────────────

/** Width, height and RGBA pixels of an 8-bit, non-interlaced RGB or RGBA PNG (what the browser writes). */
function decodePng(bytes) {
  if (bytes.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data = [];
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colour, , , interlace] = body.subarray(8, 13);
      if (depth !== 8 || interlace !== 0 || (colour !== 2 && colour !== 6)) throw new Error(`PNG kind not read here (depth ${depth}, colour ${colour}, interlace ${interlace})`);
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? line[x - channels] : 0;
      const up = prev[x];
      const upLeft = x >= channels ? prev[x - channels] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        add = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      line[x] = (line[x] + add) & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      const from = x * channels;
      const to = (y * width + x) * 4;
      pixels[to] = line[from];
      pixels[to + 1] = line[from + 1];
      pixels[to + 2] = line[from + 2];
      pixels[to + 3] = channels === 4 ? line[from + 3] : 255;
    }
    prev = line;
  }
  return { width, height, pixels };
}

/** How many pixels differ; a different size counts every pixel of the larger picture. */
function differingPixels(a, b) {
  if (a.equals(b)) return 0;
  const x = decodePng(a);
  const y = decodePng(b);
  if (x.width !== y.width || x.height !== y.height) return Math.max(x.width * x.height, y.width * y.height);
  let n = 0;
  for (let i = 0; i < x.pixels.length; i += 4) {
    if (x.pixels[i] !== y.pixels[i] || x.pixels[i + 1] !== y.pixels[i + 1] || x.pixels[i + 2] !== y.pixels[i + 2] || x.pixels[i + 3] !== y.pixels[i + 3]) n += 1;
  }
  return n;
}

// ───────────────────────────── the pictures ─────────────────────────────

const started = Date.now();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

let browser = null;
for (const channel of opt.browser ? [opt.browser] : ['msedge', 'chrome']) {
  try {
    browser = await chromium.launch({ headless: !opt.headed, channel, args: STEADY_RENDERING });
    break;
  } catch {
    /* try the next browser */
  }
}
if (!browser) throw new Error('Neither Edge nor Chrome could be started. Install one, or pass --browser.');

/** Places that could not be reached, with the reason; they have no picture. */
const leftOut = [];
for (const theme of THEMES) {
  for (const size of SIZES) {
    const suffix = `${theme.name}-${size.width}x${size.height}`;
    for (const place of PLACES) {
      const context = await browser.newContext({
        viewport: size,
        deviceScaleFactor: 1,
        locale: 'de-DE',
        timezoneId: 'Europe/Berlin',
        colorScheme: 'light',
        reducedMotion: 'reduce',
      });
      await storeSkin(context);
      const page = await context.newPage();
      try {
        await page.clock.setFixedTime(FIXED_TIME);
        const query = ['layout=frame', `theme=${theme.address}`, place.query].filter(Boolean).join('&');
        await page.goto(`${base}?${query}`, { waitUntil: 'load' });
        await page.addStyleTag({ content: QUIET });
        await wearSkin(page);
        await place.go(page);
        await page.mouse.move(2, 2);
        await settle(page);
        await page.evaluate(() => document.fonts.ready.then(() => null));
        await stillWorn(page);
        const shot = await steadyPicture(page);
        writeFileSync(resolve(out, `${place.name}-${suffix}.png`), shot);
        if (place.tokens) writeFileSync(resolve(out, `tokens-${suffix}.json`), `${JSON.stringify(await customProperties(page), null, 2)}\n`);
        process.stdout.write(` ok  ${place.name}-${suffix}\n`);
      } catch (e) {
        const why = String(e).split('\n')[0].slice(0, 200);
        leftOut.push(`${place.name}-${suffix}: ${why}`);
        process.stdout.write(`[--]  ${place.name}-${suffix}  — ${why}\n`);
      }
      await context.close();
    }
  }
}
await browser.close();

const seconds = Math.round((Date.now() - started) / 1000);
if (leftOut.length) process.stdout.write(`\n${leftOut.length} picture(s) left out:\n${leftOut.map((l) => `  ${l}`).join('\n')}\n`);

if (opt.write) {
  const worn = skin ? ` in the skin „${skin.name}“` : '';
  process.stdout.write(`\nWritten to ${relative(root, out)}${worn} in ${seconds} s.\n`);
  process.exit(leftOut.length ? 1 : 0);
}

// ───────────────────────────── the comparison ─────────────────────────────

const files = (folder) => new Set(readdirSync(folder).filter((f) => f.endsWith('.png') || f.endsWith('.json')));
const before = files(target);
const now = files(out);
const differences = [];
for (const name of [...new Set([...before, ...now])].sort()) {
  if (!before.has(name)) differences.push(`${name}: not in the baseline`);
  else if (!now.has(name)) differences.push(`${name}: missing in this run`);
  else if (name.endsWith('.png')) {
    const n = differingPixels(readFileSync(resolve(target, name)), readFileSync(resolve(out, name)));
    if (n > 0) differences.push(`${name}: ${n} pixels differ`);
  } else {
    const a = JSON.parse(readFileSync(resolve(target, name), 'utf8'));
    const b = JSON.parse(readFileSync(resolve(out, name), 'utf8'));
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((k) => a[k] !== b[k]);
    if (keys.length) differences.push(`${name}: ${keys.length} properties differ: ${keys.map((k) => `${k} (${a[k] ?? 'none'} → ${b[k] ?? 'none'})`).join(', ')}`);
  }
}
writeFileSync(resolve(out, 'differences.txt'), `${differences.join('\n')}\n`);
if (differences.length) {
  process.stdout.write(`\n${differences.length} difference(s) against ${relative(root, target)}:\n${differences.map((d) => `  ${d}`).join('\n')}\n`);
  process.stdout.write(`Pictures of this run: ${relative(root, out)} (${seconds} s)\n`);
  process.exit(1);
}
process.stdout.write(`\nNo difference against ${relative(root, target)}: ${now.size} files compared (${seconds} s).\n`);
process.exit(0);
