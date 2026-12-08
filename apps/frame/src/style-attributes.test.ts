/**
 * The frame's stylesheets select on `data-*` attributes and `.fr-*` classes that parts in gemeinsam
 * and the frame write. Neither side sees the other, so these checks fail when a name changes on one
 * side only: the stylesheet would then style nothing, or the part would go unstyled.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STYLE_ATTRIBUTES } from './style-attributes.js';

const pathOf = (path: string): string => fileURLToPath(new NodeURL(path, import.meta.url));
const source = (path: string): string => readFileSync(pathOf(path), 'utf8');
const withoutComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The structure, the grid, and every skin (`skin-<name>.css`). */
const STYLESHEETS = [
  './frame.css',
  './lv-grid.css',
  ...readdirSync(pathOf('./')).filter((f) => /^skin-[\w-]+\.css$/.test(f)).map((f) => `./${f}`),
];
const sheets = STYLESHEETS.map((path) => withoutComments(source(path)));

/**
 * The selector text of every rule. A prelude is what stands between the last `{`, `}` or `;` and the
 * next `{`; declarations always end at a `;` or `}`, so a property value or an `attr()` in `content:`
 * never reaches a prelude. At-rule preludes (`@media …`) come along but hold no attribute selector.
 */
const selectors = (css: string): string[] =>
  [...css.matchAll(/([^{};]*)\{/g)].map((m) => m[1] ?? '');

const attributesIn = (css: string): string[] =>
  selectors(css).flatMap((s) => [...s.matchAll(/\[\s*(data-[\w-]+)/g)].map((m) => m[1] ?? ''));

const frClassesIn = (css: string): string[] =>
  selectors(css).flatMap((s) => [...s.matchAll(/\.(fr-[\w-]+)/g)].map((m) => m[1] ?? ''));

const sourceFiles = (dir: string): string[] =>
  readdirSync(pathOf(dir), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file))
    .map((file) => readFileSync(join(pathOf(dir), file), 'utf8'));

/** Every non-test source of the parts that can write what the frame's stylesheets style. */
const code = [...sourceFiles('../../gemeinsam/src/'), ...sourceFiles('./')].join('\n');

/** Written as a JSX attribute, an object key or a string: the name followed by `=`, a quote or `:`. */
const writesAttribute = (name: string): boolean =>
  new RegExp(`(?<![\\w-])${name}[='"\`:]`).test(code);

/** Written through the DOM: `el.dataset.fooBar` for `data-foo-bar`. */
const writesDataset = (name: string): boolean => {
  const camel = name
    .slice('data-'.length)
    .replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  return new RegExp(`\\.dataset\\.${camel}\\b`).test(code);
};

const difference = (a: Iterable<string>, b: Iterable<string>): string[] => {
  const other = new Set(b);
  return [...new Set(a)].filter((name) => !other.has(name)).sort();
};

describe('the data-* attributes the frame styles are kept in step with the parts that write them', () => {
  const styled = new Set(sheets.flatMap(attributesIn));

  it('STYLE_ATTRIBUTES is exactly the set of data-* names in the selectors of the stylesheets', () => {
    expect(styled.size).toBeGreaterThan(200);
    expect({
      inSelectorsNotInList: difference(styled, STYLE_ATTRIBUTES),
      inListNotInSelectors: difference(STYLE_ATTRIBUTES, styled),
    }).toEqual({ inSelectorsNotInList: [], inListNotInSelectors: [] });
  });

  it('STYLE_ATTRIBUTES is sorted and has no duplicate', () => {
    expect([...STYLE_ATTRIBUTES]).toEqual([...new Set(STYLE_ATTRIBUTES)].sort());
  });

  it('every listed attribute is written by a source file of gemeinsam or the frame', () => {
    const unwritten = STYLE_ATTRIBUTES.filter(
      (name) => !writesAttribute(name) && !writesDataset(name),
    );
    expect(unwritten).toEqual([]);
  });
});

describe('the .fr-* classes the frame styles are kept in step with the parts that write them', () => {
  const plain = source('../../gemeinsam/src/controls/design-plain.tsx');
  /** plainDesign builds each class as the layout's prefix plus a suffix: `${p}-feld`. */
  const plainSuffixes = new Set([...plain.matchAll(/\$\{p\}-([\w-]+)/g)].map((m) => m[1] ?? ''));
  const styled = new Set(sheets.flatMap(frClassesIn));

  it('every class plainDesign writes is styled by the frame', () => {
    expect(plainSuffixes.size).toBeGreaterThan(10);
    expect(
      difference(
        [...plainSuffixes].map((s) => `fr-${s}`),
        styled,
      ),
    ).toEqual([]);
  });

  it('every .fr-* class the frame styles is written by plainDesign or by the frame', () => {
    const written = (name: string): boolean =>
      plainSuffixes.has(name.slice('fr-'.length)) ||
      new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(code);
    expect([...styled].filter((name) => !written(name)).sort()).toEqual([]);
  });
});
