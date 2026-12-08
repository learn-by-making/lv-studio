/**
 * The frame of a block in the Baukasten (07.12.2026): a
 * waiting block (`data-zustand="wartet"`, from `nodeState()`) has the solid frame of every block; it
 * says it waits by its ◌ with words and „wartet“ in its state line (node-check.ts). A planned block
 * (`data-geplant`, „in Vorbereitung“) keeps its dashed frame.
 *
 * jsdom draws no layout: this test reads the rules of the frame and of every skin.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const sheet = (name: string): string =>
  readFileSync(fileURLToPath(new NodeURL(`./${name}`, import.meta.url)), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule of a sheet as its selector (whitespace collapsed) and its declarations. */
function rules(css: string): { selector: string; body: Record<string, string> }[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: (m[1] ?? '').trim().replace(/\s+/g, ' '),
    body: Object.fromEntries(
      (m[2] ?? '')
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]),
    ),
  }));
}

const sheets = ['frame.css', ...readdirSync(fileURLToPath(new NodeURL('./', import.meta.url))).filter((f) => /^skin-.*\.css$/.test(f))];
const all = sheets.flatMap((name) => rules(sheet(name)).map((r) => ({ ...r, name })));

/** The line of a block's frame, wherever a rule draws it. */
const LINE = ['border', 'border-style', 'outline', 'outline-style'];

describe('the frame of a block in the Baukasten', () => {
  it('a waiting block has no dashed frame: no rule for data-zustand="wartet" draws a line', () => {
    const waiting = all.filter((r) => r.selector.includes("[data-zustand='wartet']") && r.selector.includes('[data-node]'));
    expect(waiting.length).toBeGreaterThan(0);
    for (const r of waiting) for (const p of LINE) expect(r.body[p], `${r.name}: ${r.selector}`).toBeUndefined();
  });

  it('a planned block keeps its dashed frame', () => {
    const planned = all.filter((r) => r.name === 'frame.css' && r.selector === '[data-bk-ebene] [data-node][data-geplant]');
    expect(planned).toHaveLength(1);
    expect(planned[0]?.body['border-style']).toBe('dashed');
  });
});
