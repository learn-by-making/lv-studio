// @vitest-environment jsdom
/**
 * GL.7 · A position's key follows it through every move inside LV-Studio (decision 0070, brief GL
 * part 7). On Bürohaus Lindenhof (fictional), with a quantity and a Kurztext typed by hand, one step
 * after the other: a Gliederungspunkt inserted above positions (all move in), a position moved
 * across levels, a Gliederungspunkt moved with its positions under another, the mask's digits and
 * steps changed, a text turned into a Hinweistext and back, a new run (`carryManual()`), and an X83
 * written and read back the way a returned file is matched. After each step every position that
 * existed before still has the same key, its manual changes and its source.
 *
 * Our key is **not** written into the GAEB file (`Description/@ID` is the maintainer's trial with an
 * AVA, docs/open-questions-gaeb.md): after export and import the positions are found again by OZ.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { exportGaeb } from '@lv-studio/gaeb';
import { kindOf, type Position, type Project } from '@lv-studio/lv-model';
import { compare, readEditedLv } from '@lv-studio/rueckimport';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadExample } from './examples.js';
import { useStore } from './store.js';

const LINDENHOF = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(LINDENHOF)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(LINDENHOF, name)));
}

const s = () => useStore.getState();
const project = () => s().project as Project;
const live = () => project().positions.filter((p) => !p.flags.isRemoved);
const byKey = (key: string) => project().positions.find((p) => p.key === key) as Position;

/** What makes a position the same one: its manual layer and its source, by key. */
interface Fingerprint {
  overrides: string;
  source: string;
  rooms: string;
  module: string | undefined;
  manual: boolean | undefined;
}
const fingerprint = (p: Position): Fingerprint => ({
  overrides: JSON.stringify(Object.fromEntries(Object.entries(p.overrides).map(([f, o]) => [f, o?.value]))),
  source: JSON.stringify(p.source),
  rooms: p.contributions.map((c) => c.roomId).join(','),
  module: p.module,
  manual: p.manual,
});
const prints = () => new Map(live().map((p) => [p.key, fingerprint(p)]));

let baseline: Map<string, Fingerprint>;
let a: Position;
let b: Position;

/** Every position of the baseline is still there, live, with its key, manual changes and source. */
function sameIdentity(step: string): void {
  const now = prints();
  for (const [key, print] of baseline) {
    expect(now.get(key), `${step}: ${key}`).toEqual(print);
  }
}

beforeAll(async () => {
  await loadExample('lindenhof', FILES);
  const generated = live().filter((p) => p.contributions.length > 0 && kindOf(p) === 'normal');
  const first = (title: string) => generated.find((p) => p.title === title) as Position;
  a = first('1.1.01');
  b = first('1.1.02');
  expect(a && b).toBeTruthy();
  s().requestUnlock({ positionKey: a.key, field: 'quantity' });
  s().applyManualValue(123.45, 'Aufmaß vor Ort (fiktiv)');
  s().requestUnlock({ positionKey: b.key, field: 'shortText' });
  s().applyManualValue('Kurztext von Hand', 'Wortlaut der Planerin');
  expect(byKey(a.key).overrides.quantity?.value).toBe(123.45);
  expect(byKey(b.key).overrides.shortText?.value).toBe('Kurztext von Hand');
  baseline = prints();
}, 120_000);

describe('GL.7: the key follows a position through every move', () => {
  it('a Gliederungspunkt inserted above positions: all of them move in, each keeps its key', () => {
    const before = live().filter((p) => p.title === '1.1.01').map((p) => p.key);
    const r = s().insertOutline({ kind: 'sub', title: '1.1.01', name: 'Erdgeschoss (fiktiv)' });
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    expect(before.map((k) => byKey(k).title)).toEqual(before.map(() => '1.1.01.01'));
    expect(byKey(a.key).oz.startsWith('1.1.01.01.')).toBe(true);
    sameIdentity('Gliederungspunkt darüber');
  });

  it('a position moved across levels by moveInOutline keeps its key', () => {
    const r = s().moveInOutline({ kind: 'positionen', keys: [b.key] }, { kind: 'into', title: '1.1.01.01' });
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    expect(byKey(b.key).title).toBe('1.1.01.01');
    sameIdentity('Position über Ebenen');
  });

  it('a Gliederungspunkt moved with its positions under another: they keep their keys', () => {
    const inside = live().filter((p) => p.title === '1.1.03').map((p) => p.key);
    expect(inside.length).toBeGreaterThan(0);
    const r = s().moveInOutline({ kind: 'gliederungspunkt', title: '1.1.03' }, { kind: 'into', title: '1.1.01' });
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    const moved = new Set(inside.map((k) => byKey(k).title));
    expect(moved.size).toBe(1);
    expect([...moved][0]?.startsWith('1.1.01.')).toBe(true);
    sameIdentity('Gliederungspunkt unter einen anderen');
  });

  it('the mask’s digits and steps change: OZ change, keys do not', () => {
    const mask = s().lvOptions.mask;
    // Joined Teil-LVs (NE10) and the Gliederungspunkt inserted above: four levels.
    expect(mask.headings).toHaveLength(4);
    const ozBefore = byKey(a.key).oz;
    const digits = s().setOutlineMask({ ...mask, headings: [2, ...mask.headings.slice(1)] });
    expect(digits.ok, digits.ok ? '' : digits.grund).toBe(true);
    expect(byKey(a.key).oz).not.toBe(ozBefore);
    // A step renumbers: the positions in ones, the fourth level in tens.
    const now = s().lvOptions.mask;
    const steps = s().setOutlineMask({ ...now, step: now.step === 10 ? 1 : 10, headingSteps: [1, 1, 1, 10] });
    expect(steps.ok, steps.ok ? '' : steps.grund).toBe(true);
    expect(s().lvOptions.mask.headingSteps).toEqual([1, 1, 1, 10]);
    sameIdentity('Maske');
  });

  it('a text turned into a Hinweistext and back leaves every position as it was', () => {
    const t = s().insertOutlineText({ kind: 'start' }, 'Vorbemerkung (fiktiv)\nZweite Zeile');
    expect(t.ok).toBe(true);
    const id = (project().outlineTexts ?? [])[0]?.id as string;
    const keys = new Set(project().positions.map((p) => p.key));
    const down = s().moveInOutline({ kind: 'text', id }, { kind: 'after', position: a.key });
    expect(down.ok, down.ok ? '' : down.grund).toBe(true);
    const hint = project().positions.find((p) => !keys.has(p.key)) as Position;
    expect(kindOf(hint)).toBe('text');
    sameIdentity('Text wird Hinweistext');
    const up = s().moveInOutline({ kind: 'positionen', keys: [hint.key] }, { kind: 'before', title: project().titles[0]?.key as string });
    expect(up.ok, up.ok ? '' : up.grund).toBe(true);
    expect(project().positions.some((p) => p.key === hint.key)).toBe(false);
    expect((project().outlineTexts ?? []).map((x) => x.text)).toContain('Vorbemerkung (fiktiv)\nZweite Zeile');
    sameIdentity('Hinweistext wird Text');
  });

  it('a new run keeps the manual layer (carryManual): same keys, values and sources', async () => {
    const before = s().runReport;
    await s().generateLv({ force: true });
    expect(s().runReport).not.toBe(before);
    expect(s().runReport?.ran.length ?? 0).toBeGreaterThan(0);
    expect(byKey(a.key).overrides.quantity?.value).toBe(123.45);
    expect(byKey(b.key).overrides.shortText?.value).toBe('Kurztext von Hand');
    sameIdentity('neuer Lauf');
  }, 120_000);

  it('an X83 written and read back finds every position again by its OZ; our key is not in the file', () => {
    const p = project();
    const x83 = exportGaeb(p.positions, p.titles, {
      projectName: 'Bürohaus Lindenhof',
      phase: '83',
      version: '3.3',
      mask: s().lvOptions.mask,
      ...(p.outlineTexts ? { outlineTexts: p.outlineTexts } : {}),
    }).xml;
    for (const key of baseline.keys()) expect(x83).not.toContain(key);
    const read = readEditedLv(x83, 'Lindenhof_zurueck.X83');
    if (!read.ok) throw new Error(read.fehler);
    const lines = compare(p.positions, read.datei).zeilen;
    for (const key of baseline.keys()) {
      const line = lines.find((l) => l.positionKey === key);
      expect(line?.art, key).toBe('beide');
      expect(line?.oz).toBe(byKey(key).oz);
      expect([line?.menge.geaendert, line?.kurztext.geaendert, line?.langtext.geaendert], key).toEqual([false, false, false]);
    }
    sameIdentity('Export und Import');
  });
});
