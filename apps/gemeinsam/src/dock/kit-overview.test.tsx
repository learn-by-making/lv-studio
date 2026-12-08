// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import { addBlock, BLOCKS, emptyWorkflow, firstSentence, CATEGORIES } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KitOverview, type OwnWays } from './kit-overview.js';
import { DesignFrame } from '../controls/design.js';
import { setMotor } from '../motor.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.overview;
let said: string[] = [];

beforeEach(() => {
  said = [];
  setMotor({
    reportMessage: (x) => said.push(x),
    recalculate: async () => undefined,
    projectEnsure: () => undefined,
    openProjectFile: async () => undefined,
    lvChanged: () => undefined,
    fileQuestions: () => undefined,
  });
  useStore.setState({ workflow: addBlock(emptyWorkflow('Test'), 'liste').workflow, kitPath: [] });
});
afterEach(() => {
  cleanup();
});

const show = (own?: OwnWays) =>
  render(
    <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>
      <KitOverview own={own} />
    </DesignFrame>,
  );
const tiles = () => [...document.querySelectorAll('[data-bk-kachel]')].map((x) => x.getAttribute('data-bk-kachel'));
const tile = (id: string) => document.querySelector(`[data-bk-kachel="${id}"]`) as HTMLElement;
const tab = (k: string) => document.querySelector(`[data-bk-tab="${k}"]`) as HTMLElement;
const row = () => document.querySelector('[data-bk-zeile]')?.textContent ?? '';

describe('Baukasten-Übersicht, knapp wie der OP Create Dialog (shared part)', () => {
  it('a tab per family in its colour with its code, then the Strukturbausteine and „KI (geplant)“, „eigene" last; LIS open, names only', () => {
    show();
    const tabs = [...document.querySelectorAll('[data-bk-tab]')].map((x) => x.getAttribute('data-bk-tab'));
    // The Strukturbausteine are there for the Ausgang, the only one of them that is picked
    expect(tabs).toEqual([...CATEGORIES.map((f) => f.code), 'eigene']);
    expect(tab('struktur').textContent).toBe('Strukturbausteine');
    expect(tab('struktur').hasAttribute('data-bk-family')).toBe(false);
    expect(tab('LV').textContent).toBe('LV');
    expect(tab('LV').getAttribute('data-bk-farbe')).toBe('gaeb');
    // BEF has a colour of its own, not the green of the list families
    expect(tab('BEF').getAttribute('data-bk-farbe')).toBe('befund');
    expect(tab('LIS').getAttribute('aria-selected')).toBe('true');
    expect(tiles()).toContain('liste');
    expect(tiles()).not.toContain('vorbemerkungen');
    // no long text in the grid: a tile is its name (and signs), never the description
    const room = BLOCKS.find((b) => b.id === 'liste');
    expect(tile('liste').textContent).not.toContain(room?.description ?? '§');
  });

  it('reading in stands first and carries the arrow; the order is by name within', () => {
    show();
    const reads = [...document.querySelectorAll('[data-bk-kachel]')].map((x) => x.querySelector('[data-bk-pfeil]') !== null);
    const firstOther = reads.findIndex((a) => !a);
    expect(firstOther).toBeGreaterThan(0);
    expect(reads.slice(firstOther).includes(true)).toBe(false);
    expect(tile('liste').getAttribute('data-art')).toBe('uebersetzer');
    expect(tile('liste').querySelector('[data-bk-pfeil]')?.textContent).toBe(t.arrow);
  });

  it('a tab click shows only that family; typing searches over all families', () => {
    show();
    fireEvent.click(tab('TXT'));
    expect(tiles()).toContain('vorbemerkungen');
    expect(tiles()).not.toContain('liste');
    fireEvent.change(screen.getByLabelText(t.search), { target: { value: 'fläche' } });
    expect(tiles()).toContain('flaechengewerke');
    expect(tiles()).not.toContain('vorbemerkungen');
    expect(document.querySelector('[data-bk-treffer]')?.textContent).toBe(t.hit(tiles().length));
  });

  it('the search is the one search of the kit: a field with the magnifier, named „Suchen“, the hint while empty', () => {
    show();
    const field = document.querySelector('[data-bk-uebersicht] [data-kit-search]');
    expect(field?.querySelector('[data-kit-search-sign]')).toBeTruthy();
    const input = field?.querySelector('input') as HTMLInputElement;
    expect(input).toBe(screen.getByLabelText(t.search));
    expect(input.getAttribute('placeholder')).toBe(t.placeholder);
    expect(input.type).toBe('search');
  });

  it('the line below shows the first sentence of the block under the mouse or the focus', () => {
    show();
    expect(row()).toBe(t.legend);
    fireEvent.mouseEnter(tile('mengen-aus-pdf'));
    const plan = BLOCKS.find((b) => b.id === 'mengen-aus-pdf');
    expect(row()).toBe(t.row('Mengen aus PDF-Plan', firstSentence(plan?.description ?? '')));
    fireEvent.focus(tile('liste'));
    expect(row()).toContain(t.reason.imWorkflow);
    expect(tile('liste').getAttribute('aria-describedby')).toBe(document.querySelector('[data-bk-zeile]')?.id);
  });

  it('click places the block through the one path; a block already in the workflow says so', async () => {
    show();
    fireEvent.click(tab('POS'));
    await act(async () => {
      fireEvent.click(tile('flaechengewerke'));
    });
    expect(useStore.getState().workflow.blocks.some((b) => b.definition === 'flaechengewerke')).toBe(true);
    expect(said).toContain(t.inserted('Flächengewerke'));
    expect(tile('flaechengewerke').getAttribute('data-status')).toBe('imWorkflow');
    expect(tile('flaechengewerke').querySelector('[data-bk-zeichen]')?.textContent).toBe(t.sign.imWorkflow);
    const n = useStore.getState().workflow.blocks.length;
    await act(async () => {
      fireEvent.click(tile('flaechengewerke'));
    });
    expect(useStore.getState().workflow.blocks.length).toBe(n);
  });

  it('keyboard: arrows walk the grid, Enter places the block', async () => {
    show();
    const first = document.querySelectorAll<HTMLElement>('[data-bk-kachel]')[0] as HTMLElement;
    expect(first.tabIndex).toBe(0);
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    const second = document.querySelectorAll<HTMLElement>('[data-bk-kachel]')[1] as HTMLElement;
    expect(document.activeElement).toBe(second);
    expect(second.tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);
    fireEvent.keyDown(second, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'End' });
    const last = [...document.querySelectorAll<HTMLElement>('[data-bk-kachel]')].at(-1) as HTMLElement;
    expect(document.activeElement).toBe(last);
    const id = 'mengen-aus-pdf';
    act(() => tile(id).focus());
    await act(async () => {
      fireEvent.keyDown(tile(id), { key: 'Enter' });
    });
    expect(useStore.getState().workflow.blocks.some((b) => b.definition === id)).toBe(true);
  });

  it('a planned block is „in Vorbereitung“: greyed but visible, sign, aria-disabled, one line above, never placed', async () => {
    show();
    fireEvent.click(tab('ki'));
    const k = tile('ki-winzig');
    expect(k).toBeTruthy();
    expect(k.getAttribute('aria-disabled')).toBe('true');
    expect(k.hasAttribute('data-vorbereitung')).toBe(true);
    // No reason per block: the word, and the one line above the tiles.
    expect(k.getAttribute('aria-label')).toContain(t.preparingWord);
    expect(k.getAttribute('aria-label')).not.toContain(t.reason.geplant);
    expect(document.querySelector('[data-vorbereitung-zeile]')?.textContent).toBe(t.preparingLine);
    expect(k.querySelector('[data-bk-zeichen]')?.textContent).toBe(t.sign.geplant);
    await act(async () => {
      fireEvent.click(k);
    });
    expect(useStore.getState().workflow.blocks.some((b) => b.definition === 'ki-winzig')).toBe(false);
  });

  it('a block that runs but is not in the Beta: italic grey, never placed, and its description in the line', async () => {
    show();
    fireEvent.click(tab('LV'));
    const k = tile('lv-morph');
    expect(k.hasAttribute('data-vorbereitung')).toBe(true);
    expect(k.getAttribute('aria-disabled')).toBe('true');
    await act(async () => {
      fireEvent.click(k);
    });
    expect(useStore.getState().workflow.blocks.some((b) => b.definition === 'lv-morph')).toBe(false);
    expect(row()).toContain('LV-Morph');
  });

  it('one build (0065): a former Plus block is available, without a sign, and the legend names no Plus', () => {
    show();
    // The Preisspiegel stands for the blocks that carried Plus: the BIM-Prüfung, one of them, is „in Vorbereitung“ while IFC is not ready.
    fireEvent.change(screen.getByLabelText(t.search), { target: { value: 'Preisspiegel' } });
    const k = tile('preisspiegel');
    expect(k.getAttribute('data-status')).toBe('verfuegbar');
    expect(k.getAttribute('aria-disabled')).not.toBe('true');
    expect(k.getAttribute('aria-label')).not.toContain('Plus');
    expect(t.legend).not.toContain('Plus');
  });

  it('„eigene": „Eigenen Baustein bauen" first, it opens the layout\'s editor', () => {
    let opened = 0;
    show({ build: () => opened++ });
    fireEvent.click(tab('eigene'));
    const button = document.querySelector('[data-bk-bauen]') as HTMLElement;
    expect(button.textContent).toBe(t.build);
    expect(document.querySelector('[data-bk-eigene]')?.compareDocumentPosition(document.querySelector('[data-bk-raster]') as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(row()).toBe(t.buildSentence);
    fireEvent.click(button);
    expect(opened).toBe(1);
  });

  it('a layout without an editor says where it is, and still loads a block file', () => {
    show();
    fireEvent.click(tab('eigene'));
    expect(document.querySelector('[data-bk-raster]')?.textContent).toContain(t.noOwn);
    fireEvent.click(document.querySelector('[data-bk-bauen]') as HTMLElement);
    expect(row()).toBe(t.buildHere);
    expect(said).toContain(t.buildHere);
    expect(document.querySelector('[data-bk-laden]')?.textContent).toBe(t.load);
  });
});
