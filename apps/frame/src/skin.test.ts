/**
 * The seam between the frame's structure and its skin. frame.css holds every rule and reads its look
 * from tokens; skin-standard.css sets those tokens. A colour or font written into frame.css would not
 * follow a different skin, and a token frame.css reads that no file defines would draw nothing.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = (path: string): string => readFileSync(fileURLToPath(new NodeURL(path, import.meta.url)), 'utf8');
const withoutComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

const structure = withoutComments(source('./frame.css'));
const skin = withoutComments(source('./skin-standard.css'));

/**
 * Custom properties a component writes into a style attribute, so frame.css may read them although
 * no stylesheet defines them. Each names the file that sets it, so the test can check it is still set.
 */
const SET_FROM_CODE: Readonly<Record<string, string>> = {
  '--dock-left': '../../gemeinsam/src/dock/dock-frame.tsx',
  '--dock-right': '../../gemeinsam/src/dock/dock-frame.tsx',
  '--dock-top': '../../gemeinsam/src/dock/dock-frame.tsx',
  '--dock-bottom': '../../gemeinsam/src/dock/dock-frame.tsx',
  '--notices-top': '../../gemeinsam/src/dock/notices.tsx',
  '--notices-right': '../../gemeinsam/src/dock/notices.tsx',
  '--window-slot': '../../gemeinsam/src/dock/window-frame.tsx',
};

const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g;
const FONT_FAMILY = /\b(?:Inter|Consolas|Menlo|Monaco|Arial|Helvetica|Segoe|ui-monospace|ui-sans-serif|monospace|sans-serif|serif|system-ui|cursive|fantasy)\b/g;

const defined = (css: string): Set<string> => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] ?? ''));

describe('frame.css is the structure, skin-standard.css the look', () => {
  it('frame.css writes no colour and no font family: it reads them from the skin', () => {
    expect([...structure.matchAll(COLOUR_LITERAL)].map((m) => m[0])).toEqual([]);
    expect([...structure.matchAll(FONT_FAMILY)].map((m) => m[0])).toEqual([]);
  });

  it('every token frame.css reads without a fallback is defined by a stylesheet or set from code', () => {
    const known = new Set([...defined(structure), ...defined(skin), ...Object.keys(SET_FROM_CODE)]);
    const read = [...structure.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((m) => m[1] ?? '');
    expect(read.length).toBeGreaterThan(100);
    expect([...new Set(read.filter((name) => !known.has(name)))]).toEqual([]);
  });

  it('each property listed as set from code is set in its file and read by frame.css', () => {
    for (const [name, file] of Object.entries(SET_FROM_CODE)) {
      expect(source(file), `${name} in ${file}`).toContain(`'${name}'`);
      expect(structure, name).toMatch(new RegExp(`var\\(\\s*${name}[\\s,)]`));
    }
  });

  it('skin-standard.css has the day block and the evening block', () => {
    expect(skin).toContain(':root {');
    expect(skin).toContain(":root[data-frame-theme='dunkel'] {");
  });
});

/** The declarations of the first rule whose selector is exactly `selector`; '' when there is none. */
const block = (css: string, selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return '';
  const open = css.indexOf('{', at);
  return css.slice(open + 1, css.indexOf('}', open));
};
const sorted = (names: Set<string>): string[] => [...names].sort();

/** A test skin injected by scripts/skin-probe.mjs; if it sets what Standard sets, a second skin can too. */
const probe = withoutComments(source('./test/skin-probe.css'));
const PROBE_DAY = ":root[data-skin='probe']";
const PROBE_EVENING = ":root[data-skin='probe'][data-frame-theme='dunkel']";

describe('the test skin „probe“ is a whole skin and nothing else', () => {
  it('sets exactly the tokens of Standard’s day block, by day', () => {
    const standardDay = defined(block(skin, ':root'));
    expect(standardDay.size).toBeGreaterThan(50);
    expect(sorted(defined(block(probe, PROBE_DAY)))).toEqual(sorted(standardDay));
  });

  it('sets exactly the tokens of Standard’s evening block, in the evening', () => {
    const standardEvening = defined(block(skin, ":root[data-frame-theme='dunkel']"));
    expect(standardEvening.size).toBeGreaterThan(20);
    expect(sorted(defined(block(probe, PROBE_EVENING)))).toEqual(sorted(standardEvening));
  });

  it('has no selector other than the two skin selectors', () => {
    const selectors = [...probe.matchAll(/([^{};]*)\{/g)].map((m) => (m[1] ?? '').trim());
    expect(selectors).toEqual([PROBE_DAY, PROBE_EVENING]);
  });

  it('is imported by no source file, so it never reaches lv-studio.html', () => {
    const apps = fileURLToPath(new NodeURL('../../', import.meta.url));
    const importers: string[] = [];
    for (const app of readdirSync(apps)) {
      const files = [
        ...readdirSync(join(apps, app)).filter((f) => /\.(ts|html)$/.test(f)),
        ...(existsSync(join(apps, app, 'src'))
          ? readdirSync(join(apps, app, 'src'), { recursive: true, encoding: 'utf8' }).map((f) => join('src', f))
          : []),
      ].filter((f) => /\.(tsx?|css|html)$/.test(f) && !/\.test\./.test(f) && !f.endsWith('skin-probe.css'));
      for (const file of files) {
        // A path in a string can import it; a mention in a comment cannot.
        const text = withoutComments(readFileSync(join(apps, app, file), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
        if (/['"`][^'"`\n]*skin-probe\.css/.test(text)) importers.push(`${app}/${file}`);
      }
    }
    expect(importers).toEqual([]);
  });
});

/* ---------- a skin's own file: tokens, and look rules under its name ---------- */

/**
 * What a look rule of a skin may set: colours, lines' colours, corners, shadows, the font family, the
 * spacing and case of letters, and the paint of a sign, and the sizes of `SKIN_SIZES`. Nothing else that
 * decides what exists, where it stands or how large it is: no `display`, no other size, no margin or
 * padding, no position, no order, no `content`, no `line-height`, no `font-weight` and no
 * `border-style` (a weight or a dashed line carries a state), no `opacity` or `visibility`.
 */
const LOOK_PROPERTIES: readonly string[] = [
  'background',
  'background-color',
  'border-bottom-color',
  'border-bottom-left-radius',
  'border-bottom-right-radius',
  'border-color',
  'border-left-color',
  'border-radius',
  'border-right-color',
  'border-top-color',
  'border-top-left-radius',
  'border-top-right-radius',
  'box-shadow',
  'color',
  'fill',
  'font-family',
  'letter-spacing',
  'outline-color',
  'stroke',
  'text-decoration-color',
  'text-transform',
];

/**
 * The sizes a skin may set (07.12.2026, left to the skin's designer): the height of the window heads
 * (`--fr-fensterkopf`, a token of frame.css a skin may set although Standard does not) and the font
 * sizes (Standard's `--fr-groesse-*` tokens, and `font-size` in a look rule). Every other size, the
 * structure, the DOM and the app's own controls stay the frame's.
 */
const SKIN_SIZES: readonly string[] = [
  '--fr-fensterkopf',
  '--fr-groesse-code',
  '--fr-groesse-klein',
  '--fr-groesse-kopf',
  '--fr-groesse-marke',
  '--fr-groesse-schalter',
  '--fr-groesse-text',
  '--fr-groesse-titel',
  '--fr-groesse-vorschau',
  'font-size',
];

interface Rule {
  selectors: string[];
  declarations: [string, string][];
}

/** A selector list split at its top-level commas (not those inside `:is(…)` or `:not(…)`). */
const splitList = (list: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i += 1) {
    const c = list[i];
    if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    else if (c === ',' && depth === 0) {
      parts.push(list.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(list.slice(from).trim());
  return parts;
};

/** The rules of a stylesheet without at-rules (a skin has none): selectors and declarations. */
const rulesOf = (css: string): Rule[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: splitList(m[1] ?? ''),
    declarations: (m[2] ?? '')
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d): [string, string] => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]),
  }));

/** Standard's token names, by day and in the evening, and the size tokens of `SKIN_SIZES`: what a skin may set. */
const standardDay = defined(block(skin, ':root'));
const standardAll = new Set([
  ...standardDay,
  ...defined(block(skin, ":root[data-frame-theme='dunkel']")),
  ...SKIN_SIZES.filter((s) => s.startsWith('--')),
]);

/**
 * What is wrong with a skin file named `name`: an at-rule, an address, a selector not under the
 * skin's name, a token block that does not set Standard's tokens, a look rule that sets more than a
 * look. Empty when the file keeps to the seam.
 */
function skinProblems(css: string, name: string): string[] {
  const text = withoutComments(css);
  const problems: string[] = [];
  if (text.includes('@')) problems.push('an at-rule (@import, @media, @font-face …): a skin has none');
  if (/url\(/.test(text)) problems.push('url(): a skin loads nothing');
  if (/!important/.test(text)) problems.push('!important: a skin wins by its selector');
  const day = `:root[data-skin='${name}']`;
  const evening = `${day}[data-frame-theme='dunkel']`;
  let dayBlocks = 0;
  for (const rule of rulesOf(text)) {
    const tokens = rule.selectors.length === 1 && (rule.selectors[0] === day || rule.selectors[0] === evening);
    if (tokens) {
      const names = rule.declarations.map(([p]) => p);
      for (const p of names) {
        if (p !== 'color-scheme' && !p.startsWith('--')) problems.push(`${rule.selectors[0]}: ${p} is not a token`);
        if (p.startsWith('--') && !standardAll.has(p)) problems.push(`${rule.selectors[0]}: ${p} is no token of Standard`);
      }
      if (rule.selectors[0] === day) {
        dayBlocks += 1;
        const missing = [...standardDay].filter((t) => !names.includes(t));
        if (missing.length) problems.push(`${day}: does not set ${missing.join(', ')}`);
      }
      continue;
    }
    for (const selector of rule.selectors) {
      const look = selector.startsWith(`${evening} `) || selector.startsWith(`${day} `);
      if (!look) problems.push(`${selector}: a look rule stands under ${day} or ${evening}, then a space`);
    }
    for (const [p] of rule.declarations) {
      const token = p.startsWith('--') && standardAll.has(p);
      if (!token && !LOOK_PROPERTIES.includes(p) && !SKIN_SIZES.includes(p)) problems.push(`${rule.selectors.join(', ')}: ${p} is not a look`);
    }
  }
  if (dayBlocks !== 1) problems.push(`${dayBlocks} blocks ${day}: one sets the skin's tokens by day`);
  return problems;
}

/** The skins shipped beside Standard: `skin-<name>.css` in this folder. */
const SKIN_FILES = readdirSync(fileURLToPath(new NodeURL('./', import.meta.url)))
  .map((f) => /^skin-([\w-]+)\.css$/.exec(f)?.[1] ?? '')
  .filter((n) => n && n !== 'standard');

describe('a skin file keeps to the seam: tokens, and look rules under its name', () => {
  const ok = (body: string) => `:root[data-skin='x'] {\n${[...standardDay].map((t) => `${t}: 0;`).join('\n')}\n}\n${body}`;

  it('a whole token block and plain look rules pass', () => {
    expect(skinProblems(ok(":root[data-skin='x'] [data-rail-item][data-rail-marked] { box-shadow: inset 0 0 0 1px #fff; border-radius: 6px; }"), 'x')).toEqual([]);
    expect(skinProblems(ok(":root[data-skin='x'][data-frame-theme='dunkel'] [data-window-bar] { --fr-kopf-grund: #222; color: #fff; }"), 'x')).toEqual([]);
  });

  it('refuses what changes what exists, where it stands or how large it is', () => {
    for (const bad of ['display: none', 'width: 10px', 'height: 26px', 'min-height: 26px', 'line-height: 1.4', 'padding: 0', 'margin: 3px', 'order: 2', "content: 'x'", 'position: absolute', 'font-weight: 400', 'border-style: solid', 'border-width: 2px', 'opacity: 0', 'visibility: hidden', '--fr-zeile: 30px', '--fr-kopf-hoehe: 30px', '--fr-knopf: 30px', '--fr-reiter: 30px']) {
      expect(skinProblems(ok(`:root[data-skin='x'] [data-kit-tab] { ${bad}; }`), 'x'), bad).not.toEqual([]);
    }
    // A size token other than the window head's is refused in the token block too.
    expect(skinProblems(ok(":root[data-skin='x'][data-frame-theme='dunkel'] { --fr-zeile: 30px; }"), 'x')).not.toEqual([]);
  });

  it('lets a skin set the sizes of SKIN_SIZES: the height of the window heads and the font sizes, nothing more', () => {
    expect(skinProblems(ok(":root[data-skin='x'] [data-window-title] { font-size: 12px; }"), 'x')).toEqual([]);
    expect(skinProblems(ok(":root[data-skin='x'] [data-window-bar] { --fr-fensterkopf: 26px; }"), 'x')).toEqual([]);
    expect(skinProblems(ok(":root[data-skin='x'][data-frame-theme='dunkel'] { --fr-fensterkopf: 26px; --fr-groesse-titel: 14px; }"), 'x')).toEqual([]);
    // The list names the window head's height and exactly Standard's type sizes, and frame.css reads each.
    const typeSizes = [...standardDay].filter((t) => t.startsWith('--fr-groesse-')).sort();
    expect(typeSizes.length).toBeGreaterThan(5);
    expect(SKIN_SIZES.filter((s) => s.startsWith('--fr-groesse-'))).toEqual(typeSizes);
    expect(SKIN_SIZES.filter((s) => !s.startsWith('--fr-groesse-'))).toEqual(['--fr-fensterkopf', 'font-size']);
    expect(block(structure, ':root')).toMatch(/--fr-fensterkopf:\s*22px;/);
    for (const token of SKIN_SIZES.filter((s) => s.startsWith('--'))) expect(structure, token).toContain(`var(${token})`);
  });

  it('refuses a rule outside its name, an at-rule, an address and a token block that leaves a token out', () => {
    expect(skinProblems(ok('[data-kit-tab] { color: red; }'), 'x')).not.toEqual([]);
    expect(skinProblems(ok(":root[data-skin='y'] [data-kit-tab] { color: red; }"), 'x')).not.toEqual([]);
    expect(skinProblems(ok("@media (min-width: 1px) { :root[data-skin='x'] a { color: red; } }"), 'x')).not.toEqual([]);
    expect(skinProblems(ok(":root[data-skin='x'] a { background: url(x.png); }"), 'x')).not.toEqual([]);
    expect(skinProblems(":root[data-skin='x'] { --fr-grund: #fff; }", 'x')).not.toEqual([]);
  });

  it.each(SKIN_FILES.map((n) => [n]))('skin-%s.css keeps to it', (name) => {
    expect(skinProblems(source(`./skin-${name}.css`), name)).toEqual([]);
  });

  it('no skin touches the app’s own controls (☰, Vollbild, the window buttons): they are the same in every skin', () => {
    for (const name of SKIN_FILES) {
      const selectors = rulesOf(withoutComments(source(`./skin-${name}.css`))).flatMap((r) => r.selectors);
      expect(selectors.filter((s) => /fr-menu|data-dock-fullscreen|data-window-buttons|data-window-close|data-frame-theme-button/.test(s.replace(/\[data-frame-theme='dunkel'\]/g, ''))), name).toEqual([]);
    }
  });

  it('every skin file is a FrameSkin and is imported after Standard, so its day wins over Standard’s evening', () => {
    // FRAME_SKINS stands in frame-state.ts; LV-Studio's frame and the standalone tools' frame import the skins alike.
    const state = source('./frame-state.ts');
    for (const file of ['./layout.tsx', './tool-frame.tsx']) {
      const layout = source(file);
      const standardAt = layout.indexOf("import './skin-standard.css';");
      expect(standardAt, file).toBeGreaterThan(-1);
      for (const name of SKIN_FILES) {
        expect(layout.indexOf(`import './skin-${name}.css';`), `${file}: ${name}`).toBeGreaterThan(standardAt);
        expect(state, name).toContain(`'${name}'`);
      }
    }
  });
});

/* ---------- the evening: every skin with an evening block reads (WCAG AA) ---------- */

/** The token blocks that apply to a skin in the evening, in the order the cascade lays them over each other. */
function eveningLayers(name: string): string[] {
  const layers = [block(skin, ':root'), block(skin, ":root[data-frame-theme='dunkel']")];
  if (name === 'standard') return layers;
  const css = withoutComments(source(`./skin-${name}.css`));
  return [...layers, block(css, `:root[data-skin='${name}']`), block(css, `:root[data-skin='${name}'][data-frame-theme='dunkel']`)];
}

/** Each token's value as the evening sets it (the last layer that sets it wins). */
function tokensOf(layers: string[]): Map<string, string> {
  const values = new Map<string, string>();
  for (const layer of layers) for (const m of layer.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) values.set(m[1] ?? '', (m[2] ?? '').trim());
  return values;
}

type Rgb = [number, number, number];
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A token's colour in sRGB (0–1): a hex value, a var() of another token, or a color-mix in srgb of two. */
function colourOf(tokens: Map<string, string>, value: string): Rgb {
  const v = value.trim();
  const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(v);
  if (ref) return colourOf(tokens, tokens.get(ref[1] ?? '') ?? '');
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const n = Number.parseInt(hex[1] ?? '', 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const mix = /^color-mix\(in srgb,\s*(var\([^)]+\)|#[0-9a-f]{6})\s+(\d+(?:\.\d+)?)%,\s*(var\([^)]+\)|#[0-9a-f]{6})\s*\)$/i.exec(v);
  if (mix) {
    const a = colourOf(tokens, mix[1] ?? '');
    const b = colourOf(tokens, mix[3] ?? '');
    const p = Number(mix[2]) / 100;
    return [0, 1, 2].map((i) => (a[i] ?? 0) * p + (b[i] ?? 0) * (1 - p)) as Rgb;
  }
  throw new Error(`not a colour this test reads: ${value}`);
}

const luminance = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The luminance of a family colour: oklch(L C h) to linear sRGB (Björn Ottosson's matrices), clamped. */
function familyLuminance(l: number, c: number, hue: number): number {
  const a = c * Math.cos((hue * Math.PI) / 180);
  const b = c * Math.sin((hue * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const R = clamp(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S);
  const G = clamp(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S);
  const B = clamp(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/** The families' hues, as skin-standard.css sets them on their elements. */
const FAMILY_HUES = [...skin.matchAll(/\[data-fam='(\w+)'\][^{]*\{\s*--fr-fam-h:\s*(\d+)/g)].map((m) => [m[1] ?? '', Number(m[2])] as const);

/** Text on its ground: 4.5 : 1 (WCAG AA for text). Ink and quiet ink on every ground they stand on. */
const TEXT_PAIRS: readonly (readonly [string, string])[] = [
  ...['--fr-blatt', '--fr-grund', '--fr-titel', '--fr-kopf-grund', '--fr-wahl', '--fr-feld', '--fr-gesetzt', '--fr-gedrueckt', '--head'].map((g) => ['--fr-tinte', g] as const),
  ...['--fr-blatt', '--fr-grund', '--fr-titel', '--fr-kopf-grund', '--fr-wahl', '--fr-gesetzt'].map((g) => ['--fr-leise', g] as const),
  ['--fr-fehlt', '--fr-blatt'],
  ['--fr-fehlt', '--fr-fehlt-grund'],
  ['--fr-gruppe', '--fr-blatt'],
  // the demo's text and a hint on the pale ground of a note (14.12.2026)
  ['--fr-tinte', '--fr-hinweis-grund'],
  ['--fr-leise', '--fr-hinweis-grund'],
  ['--fr-primaer-text', '--fr-primaer'],
  ['--fr-rahmen-text', '--fr-rahmen'],
  ['--fr-rahmen-leise', '--fr-rahmen'],
];
/** A line or mark beside text, not text: 3 : 1 (WCAG AA for non-text). */
const MARK_PAIRS: readonly (readonly [string, string])[] = [
  ['--fr-fokus', '--fr-blatt'],
  ['--fr-wahl-linie', '--fr-wahl'],
];

/** The skins with an evening of their own: Standard, and each skin file with an evening block. */
const EVENING_SKINS = [
  'standard',
  ...SKIN_FILES.filter((n) => block(withoutComments(source(`./skin-${n}.css`)), `:root[data-skin='${n}'][data-frame-theme='dunkel']`) !== ''),
];

describe('the evening of each skin that has one', () => {
  const standardEvening = defined(block(skin, ":root[data-frame-theme='dunkel']"));

  it('System OS and Architekt have an evening; System MS has none (08.12.2026)', () => {
    expect(EVENING_SKINS.sort()).toEqual(['architekt', 'standard', 'system-os']);
    expect(FAMILY_HUES.length).toBe(10);
    // The measure itself: black on white is 21 : 1, and a family colour by day comes out as the design's.
    expect(ratio(luminance([0, 0, 0]), luminance([1, 1, 1]))).toBeCloseTo(21, 5);
    expect(ratio(familyLuminance(0.555, 0.07, 251), 1)).toBeGreaterThan(4.5);
  });

  // Status is never colour alone: the evening's look rules set colours and lines only (the seam test
  // above refuses a weight, a line's style, opacity or visibility in any skin rule).

  it.each(EVENING_SKINS.filter((n) => n !== 'standard').map((n) => [n]))('%s sets every token of Standard’s evening, and is dark', (name) => {
    const evening = block(withoutComments(source(`./skin-${name}.css`)), `:root[data-skin='${name}'][data-frame-theme='dunkel']`);
    const names = defined(evening);
    expect([...standardEvening].filter((t) => !names.has(t))).toEqual([]);
    expect(evening).toMatch(/color-scheme:\s*dark/);
    // A document in a preview stays light, like the paper it shows: the evening leaves its tokens alone.
    expect([...names].filter((t) => t.startsWith('--fr-dokument') || t === '--fr-vorschau-grund')).toEqual([]);
  });

  it.each(EVENING_SKINS.map((n) => [n]))('%s in the evening: text 4.5 : 1 on its ground, lines and marks 3 : 1, the families lighter', (name) => {
    const tokens = tokensOf(eveningLayers(name));
    const lum = (t: string) => luminance(colourOf(tokens, `var(${t})`));
    const low: string[] = [];
    for (const [fg, bg] of TEXT_PAIRS) {
      const r = ratio(lum(fg), lum(bg));
      if (r < 4.5) low.push(`${fg} on ${bg}: ${r.toFixed(2)}`);
    }
    for (const [fg, bg] of MARK_PAIRS) {
      const r = ratio(lum(fg), lum(bg));
      if (r < 3) low.push(`${fg} on ${bg}: ${r.toFixed(2)}`);
    }
    // The ground is darker than the window, the window than its head: the evening is dark.
    expect(lum('--fr-grund')).toBeLessThan(lum('--fr-tinte'));
    expect(lum('--fr-blatt')).toBeLessThan(0.05);
    // The families: lighter than by day, and their code (plaque, node) reads on each.
    const l = Number(tokens.get('--fr-fam-l'));
    const c = Number(tokens.get('--fr-fam-c'));
    expect(l).toBeGreaterThan(Number(tokensOf([block(skin, ':root')]).get('--fr-fam-l')));
    for (const [fam, hue] of FAMILY_HUES) {
      const f = familyLuminance(l, c, hue);
      for (const ink of ['--fr-fam-ink', '--fr-plakette']) {
        const r = ratio(lum(ink), f);
        if (r < 4.5) low.push(`${ink} on ${fam}: ${r.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
  });
});
