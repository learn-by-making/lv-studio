// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, useStore } from '@lv-studio/app-state';
import { outlineEntries } from '@lv-studio/lv-model';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { LvOutline, type LvOutlineWords } from './outline.js';

/**
 * The window „Gliederung“ (GL.4): the same tree as the table from `outlineEntries`, a click to the row,
 * and the same moves by drag and by keys, each one undo step and said.
 */

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const WORDS: LvOutlineWords = {
  tree: 'Gliederung des LV',
  count: (n) => `${n} Pos.`,
  open: (name) => `${name} aufklappen`,
  close: (name) => `${name} zuklappen`,
  empty: 'Das LV hat noch keine Gliederungspunkte und keine Positionen.',
  noText: '(ohne Kurztext)',
  emptyText: 'ohne Text',
  text: 'Text',
  keys: 'Ziehen verschiebt · Alt+↑/↓ · Alt+Umschalt+←/→',
  moves: {
    steps: { up: 'Nach oben', down: 'Nach unten', out: 'Eine Ebene höher', in: 'Eine Ebene tiefer' },
    keys: { up: 'Alt+Umschalt+↑', down: 'Alt+Umschalt+↓', out: 'Alt+Umschalt+←', in: 'Alt+Umschalt+→' },
    drop: 'Ablegen:',
    refused: '⊘ Nicht möglich:',
  },
};

const said: { text: string; undo: boolean }[] = [];
const jumps: string[] = [];

function draw() {
  render(
    <DesignFrame value={BARE}>
      <LvOutline words={WORDS} onPosition={(k) => jumps.push(`p:${k}`)} onTitle={(k) => jumps.push(`t:${k}`)} say={(text, undo) => said.push({ text, undo: undo === true })} />
    </DesignFrame>,
  );
}

const s = () => useStore.getState();
const titles = () => s().project?.titles ?? [];
const live = () => (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
const leaves = () => titles().filter((t) => live().some((p) => p.title === t.key)).map((t) => t.key);
const row = (at: string) => document.querySelector(`[data-lv-outline-row][data-lv-outline-at="${at}"]`) as HTMLElement;

beforeEach(async () => {
  said.length = 0;
  jumps.length = 0;
  await loadExample('lindenhof', FILES);
});
afterEach(cleanup);

describe('the window „Gliederung“', () => {
  it('the same tree as the table: every Gliederungspunkt from outlineEntries, in order, with its level; a click goes to its row', () => {
    draw();
    const shown = [...document.querySelectorAll('[data-lv-outline-title]')].map((x) => [x.getAttribute('data-lv-outline-title'), x.getAttribute('data-depth')]);
    const want = outlineEntries(s().project as never).flatMap((e) => (e.kind === 'gliederungspunkt' ? [[e.title.key, String(e.depth)]] : []));
    expect(shown).toEqual(want);
    const [leaf] = leaves() as [string];
    fireEvent.click(row(leaf).querySelector('[data-lv-outline-jump]') as HTMLElement);
    expect(jumps).toEqual([`t:${leaf}`]);
  });

  it('keys on a focused Gliederungspunkt: Alt+↓ down among its siblings, Alt+Umschalt+← a level higher; refused with the reason; each one undo step', () => {
    draw();
    const [a, b] = leaves() as [string, string];
    const nameA = titles().find((t) => t.key === a)?.name;
    const steps = s().project?.history.undo.length ?? 0;
    fireEvent.keyDown(row(a).querySelector('[data-lv-outline-jump]') as HTMLElement, { key: 'ArrowDown', altKey: true });
    expect(titles().find((t) => t.key === b)?.name).toBe(nameA);
    expect(s().project?.history.undo.length).toBe(steps + 1);
    expect(said.at(-1)?.undo).toBe(true);
    // the focus stays on the moved one, at its new place
    expect(document.activeElement?.closest('[data-lv-outline-row]')?.getAttribute('data-lv-outline-at')).toBe(b);
    fireEvent.keyDown(row(b).querySelector('[data-lv-outline-jump]') as HTMLElement, { key: 'ArrowLeft', altKey: true, shiftKey: true });
    expect(titles().find((t) => t.name === nameA)?.key.split('.')).toHaveLength(b.split('.').length - 1);
    // Up to the top level (Lindenhof's Teil-LVs stand on level 1, NE10).
    for (let key = titles().find((t) => t.name === nameA)?.key as string; key.includes('.'); key = titles().find((t) => t.name === nameA)?.key as string) {
      fireEvent.keyDown(row(key).querySelector('[data-lv-outline-jump]') as HTMLElement, { key: 'ArrowLeft', altKey: true, shiftKey: true });
    }
    expect(titles().find((t) => t.name === nameA)?.key.split('.')).toHaveLength(1);
    // the top level has no level higher: refused, said, nothing written
    const top = titles().find((t) => t.name === nameA)?.key as string;
    const before = s().project;
    fireEvent.keyDown(row(top).querySelector('[data-lv-outline-jump]') as HTMLElement, { key: 'ArrowLeft', altKey: true, shiftKey: true });
    expect(s().project).toBe(before);
    expect(said.at(-1)).toEqual({ text: expect.stringContaining('steht schon auf Ebene 1'), undo: false });
  });

  it('drag a position from the window into another Gliederungspunkt; a refused target is marked and says why', () => {
    draw();
    const [a, b] = leaves() as [string, string];
    fireEvent.click(row(a).querySelector('[data-lv-outline-toggle]') as HTMLElement);
    const p = live().find((x) => x.title === a)?.key as string;
    fireEvent.dragStart(row(p));
    fireEvent.dragOver(row(b), { clientY: 0 });
    expect(row(b).getAttribute('data-drop')).toBe('into');
    expect(document.querySelector('[data-lv-outline-drop-note="ok"]')).not.toBeNull();
    fireEvent.drop(row(b), { clientY: 0 });
    expect(live().find((x) => x.key === p)?.title).toBe(b);
    expect(said.at(-1)?.undo).toBe(true);
    // a Gliederungspunkt that holds Gliederungspunkte takes no positions
    const parent = titles().find((t) => titles().some((x) => x.key.startsWith(`${t.key}.`)))?.key as string;
    const q = live().find((x) => x.title === b)?.key as string;
    fireEvent.click(row(b).querySelector('[data-lv-outline-toggle]') as HTMLElement);
    fireEvent.dragStart(row(q));
    fireEvent.dragOver(row(parent), { clientY: 0 });
    expect(row(parent).hasAttribute('data-drop-refused')).toBe(true);
    expect(document.querySelector('[data-lv-outline-drop-note="refused"]')?.textContent).toContain('⊘ Nicht möglich:');
    const before = s().project;
    fireEvent.drop(row(parent), { clientY: 0 });
    expect(s().project).toBe(before);
  });
});

describe('texts in the window „Gliederung“ (GL.5)', () => {
  it('a text stands where it is read, says „ohne Text“ when empty, opens on a click and moves by keys and by drag', () => {
    s().insertOutlineText({ kind: 'start' }, '');
    const opened: string[] = [];
    render(
      <DesignFrame value={BARE}>
        <LvOutline words={WORDS} onPosition={() => undefined} onText={(id) => opened.push(id)} say={(text, undo) => said.push({ text, undo: undo === true })} />
      </DesignFrame>,
    );
    const label = () => row('text-t1').querySelector('[data-lv-outline-text="t1"]') as HTMLElement;
    expect(document.querySelector('[data-lv-outline] li')?.querySelector('[data-lv-outline-text]')).not.toBeNull();
    expect(label().textContent).toBe('Text ohne Text');
    fireEvent.click(label());
    expect(opened).toEqual(['t1']);
    const steps = s().project?.history.undo.length ?? 0;
    fireEvent.keyDown(label(), { key: 'ArrowDown', altKey: true });
    expect(s().project?.outlineTexts?.[0]?.slot).toBe(1);
    expect(s().project?.history.undo.length).toBe(steps + 1);
    expect(said.at(-1)?.undo).toBe(true);
    // dragged onto a Gliederungspunkt that holds positions: a text between positions there
    const [leaf] = leaves() as [string];
    fireEvent.dragStart(row('text-t1'));
    fireEvent.dragOver(row(leaf), { clientY: 0 });
    expect(document.querySelector('[data-lv-outline-drop-note="ok"]')?.textContent).toContain('jetzt Text');
    fireEvent.drop(row(leaf), { clientY: 0 });
    expect(s().project?.outlineTexts).toBeUndefined();
    expect(live().some((p) => p.title === leaf && p.kind === 'text')).toBe(true);
  });
});
