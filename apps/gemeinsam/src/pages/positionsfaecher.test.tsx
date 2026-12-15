// @vitest-environment jsdom
/**
 * „Listen → Positionen“ (KA6.5) on Kita Lerchenbühl, whose door list runs through the Positionsfächer:
 * the choice of the Liste when two arrive, the segments and their keys, the Zulage with its base
 * execution, the Positionsvorlage written with a field chip and its preview, and a Vorlage into the
 * library and back.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import {
  arrivedAt,
  fanChoiceOf,
  fanListeOf,
  fanListOf,
  type ListeOnWire,
  loadExample,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import { fanCount, type TemplatePart } from '@lv-studio/list-lv';
import { isListe } from '@lv-studio/wandler';
import { allBlocks, blockAt } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Design, DesignFrame } from '../controls/design.js';
import { closeHint, FloatingHint, setHintsOn } from '../controls/hint.js';
import { BARE } from '../controls/test-design.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { TEXTS } from '../texts.js';
import { ListToPositionsPage } from './positionsfaecher.js';

const FOLDER = fileURLToPath(
  new NodeURL('../../../../beispiele/kita-lerchenbuehl/', import.meta.url),
);
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(FOLDER))
  FILES[`kita-lerchenbuehl/${name}`] = new Uint8Array(readFileSync(join(FOLDER, name)));

const T_OUT = { timeout: 30000 };
const t = TEXTS.trackPages.list;
const st = () => useStore.getState();
const RUNNING: Design = {
  ...BARE,
  services: { ...BARE.services, recalculate: () => st().generateLv() },
};
let LTL = '';
const config = () => blockAt(st().workflow, LTL)?.config ?? {};
const listeNow = (): ListeOnWire =>
  fanListeOf(
    (arrivedAt(st().workflow, st().runReport?.outputs, LTL).list ?? []).filter(
      isListe,
    ) as ListeOnWire[],
    config(),
  );
const draw = () =>
  render(
    <DesignFrame value={RUNNING}>
      <ListToPositionsPage block={LTL} />
    </DesignFrame>,
  );
const click = (el: Element | null | undefined) =>
  act(() => void fireEvent.click(el as HTMLElement));
const row = (name: string) => document.querySelector(`[data-pf-row="${name}"]`) as HTMLElement;
const use = (name: string, u: string) =>
  row(name).querySelector(`[data-pf-use="${u}"]`) as HTMLElement;

beforeAll(async () => {
  useStack.setState({
    stack: null,
    activeTrack: null,
    activeTrade: null,
    loaded: null,
    message: null,
  });
  await loadExample('lerchenbuehl', FILES);
  const f = allBlocks(st().workflow).find((x) => x.block.definition === 'list2lv');
  LTL = f ? [...f.path, f.block.id].join('/') : '';
}, 60000);
beforeEach(() => resetBlockSteps());
afterEach(() => cleanup());

describe('Listen → Positionen on Kita Lerchenbühl', () => {
  it('names the Liste it reads when two arrive, and says so when none is chosen', async () => {
    const plain = LTL.split('/').at(-1) as string;
    const chosen = config().liste;
    expect(typeof chosen).toBe('string');
    act(() => st().setBlockConfig(plain, { liste: undefined }));
    draw();
    expect(document.querySelector('[data-pf-none]')?.textContent).toContain('Mehrere Listen');
    expect(document.querySelector('[data-pf-row]')).toBeNull();
    cleanup();
    act(() => st().setBlockConfig(plain, { liste: chosen }));
    draw();
    expect(document.querySelector('[data-pf-row]')).toBeTruthy();
  });

  it('Gruppieren: the width separates, the door closer is a Zulage on „nein“; keys set and clear the marked row', async () => {
    draw();
    expect(use('Breite', 'trennt').getAttribute('aria-checked')).toBe('true');
    expect(use('Türschließer', 'zulage').getAttribute('aria-checked')).toBe('true');
    const base = document.querySelector('[data-pf-base-row="Türschließer"]');
    expect(base).toBeTruthy();
    expect(base?.querySelector('[data-pf-missing]')).toBeNull();
    const count = fanCount(fanListOf(listeNow()), fanChoiceOf(config(), listeNow()));
    expect(
      document.querySelector('[data-pf-count-number]')?.getAttribute('data-pf-count-number'),
    ).toBe(String(count.positions));
    expect(document.querySelectorAll('[data-pf-position][data-pf-zulage]')).toHaveLength(
      count.addOns,
    );
    // Keys on the marked row: 1 is „trennt“, 0 takes it back.
    act(() => void fireEvent.pointerDown(row('Material')));
    const table = document.querySelector('[data-pf-table]') as HTMLElement;
    act(() => void fireEvent.keyDown(table, { key: '1' }));
    await waitFor(
      () => expect((config().uses as Record<string, string>).Material).toBe('trennt'),
      T_OUT,
    );
    act(() => void fireEvent.keyDown(table, { key: '0' }));
    await waitFor(
      () => expect((config().uses as Record<string, string>).Material).toBeUndefined(),
      T_OUT,
    );
  });

  it('the keys come as a hint at the table when a row is first clicked, once; silent with hints off (NF8b)', () => {
    const WORDS = {
      label: 'Hinweis',
      hide: 'ausblenden',
      hideTip: '',
      hideAll: 'alle ausblenden',
      hideAllTip: '',
    };
    const withHint = () =>
      render(
        <DesignFrame value={RUNNING}>
          <ListToPositionsPage block={LTL} />
          <FloatingHint words={WORDS} />
        </DesignFrame>,
      );
    const shown = () => document.querySelector('[data-hint="positionsfaecher.tasten"]');
    act(() => setHintsOn(true));
    withHint();
    // No sentence about the keys on the surface.
    expect(document.body.textContent).not.toContain(t.keys);
    act(() => void fireEvent.pointerDown(row('Material')));
    expect(shown()?.querySelector('[data-hint-text]')?.textContent).toBe(t.keys);
    act(() => closeHint());
    act(() => void fireEvent.pointerDown(row('Breite')));
    expect(shown()).toBeNull();
    cleanup();
    act(() => setHintsOn(false));
    withHint();
    act(() => void fireEvent.pointerDown(row('Material')));
    expect(shown()).toBeNull();
    act(() => setHintsOn(true));
  });

  it('Text: a field chip goes in at the caret and into the config on leaving; the preview marks what is not unique', async () => {
    draw();
    click(document.querySelector('[data-block-step-tab="Text"]'));
    const editor = document.querySelector('[data-pf-editor]') as HTMLElement;
    expect(editor.querySelectorAll('[data-pf-chip="field"]').length).toBeGreaterThan(0);
    const before = (config().template as TemplatePart[]).length;
    act(() => editor.focus());
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    click(document.querySelector('[data-pf-fields] [data-pf-chip="field"]'));
    act(() => void fireEvent.blur(editor));
    await waitFor(
      () => expect((config().template as TemplatePart[]).length).toBe(before + 1),
      T_OUT,
    );
    expect((config().template as TemplatePart[]).at(-1)).toEqual({
      field: listeNow().spalten[0]?.label,
    });
    // The example's Vorlage names the material, which differs inside the first width: marked, and said below.
    expect(document.querySelector('[data-pf-unclear]')?.textContent).toContain(
      t.unclear('Material'),
    );
    expect(document.querySelector('[data-pf-gap="uneinheitlich"]')).toBeTruthy();
  });

  it('a Positionsvorlage goes into the library and is taken back from it', async () => {
    draw();
    click(document.querySelector('[data-block-step-tab="Text"]'));
    const title = document.querySelector(`input[aria-label="${t.saveTitle}"]`) as HTMLInputElement;
    act(() => void fireEvent.change(title, { target: { value: 'Innentür Kita' } }));
    click(document.querySelector('[data-pf-save]'));
    await waitFor(
      () => expect(st().library.eintraege.some((e) => e.titel === 'Innentür Kita')).toBe(true),
      T_OUT,
    );
    const saved = config().template;
    const entry = st().library.eintraege.find((e) => e.titel === 'Innentür Kita');
    const plain = LTL.split('/').at(-1) as string;
    act(() => st().setBlockConfig(plain, { template: ['leer'] }));
    const choice = document.querySelector(
      `select[aria-label="${t.libraryTemplates}"]`,
    ) as HTMLSelectElement;
    expect(choice).toBeTruthy();
    act(() => void fireEvent.change(choice, { target: { value: entry?.id } }));
    click(document.querySelector('[data-pf-take]'));
    await waitFor(() => expect(config().template).toEqual(saved), T_OUT);
  });
});
