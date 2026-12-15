// @vitest-environment jsdom
/**
 * „Listen → Positionen“ with a Legende (NE13.4): the field „Wert, ausgeschrieben“ is offered beside the
 * column that has a legend, goes into the Positionsvorlage as its own chip, and the preview writes the
 * full word; a value the legend does not know stands as it is, marked and said in words.
 */
import 'fake-indexeddb/auto';
import { onWire, useStore } from '@lv-studio/app-state';
import type { TemplatePart } from '@lv-studio/list-lv';
import { listeFromRows, listeWithLegends } from '@lv-studio/wandler';
import { blockAt, connect, type Workflow } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { TEXTS } from '../texts.js';
import { ListToPositionsPage } from './positionsfaecher.js';

const t = TEXTS.trackPages.list;
const st = () => useStore.getState();
const before = { workflow: st().workflow, runReport: st().runReport };

/** Invented stair flights: the covering as an abbreviation, „XPS“ not in the legend. */
const STAIRS = listeWithLegends(
  onWire(
    listeFromRows(
      [
        ['Lauf', 'Belag', 'Stufen [St]'],
        ['Lauf 1', 'XPS', '10'],
        ['Lauf 2', 'KAU', '10'],
      ],
      { name: 'Treppen.csv', listType: 'andere', headerRow: 0 },
    ).liste,
  ),
  { belag: [{ short: 'KAU', word: 'Kautschuk' }] },
);

function setUp(template: TemplatePart[]): void {
  let wf: Workflow = {
    id: 'w',
    name: 't',
    blocks: [
      { id: 'lst', definition: 'liste', config: { listType: 'andere' } },
      {
        id: 'l2p',
        definition: 'list2lv',
        config: { uses: { Belag: 'trennt' }, quantityBy: 'Stufen', template },
      },
    ],
    connections: [],
  };
  wf = connect(wf, 'lst', 'l2p');
  useStore.setState({
    workflow: wf,
    runReport: {
      ran: ['lst'],
      skipped: [],
      outputs: new Map([['lst', { list: [STAIRS] }]]),
      cyclic: false,
    },
  });
}

const draw = () =>
  render(
    <DesignFrame value={BARE}>
      <ListToPositionsPage block="l2p" />
    </DesignFrame>,
  );
const click = (el: Element | null | undefined) =>
  act(() => void fireEvent.click(el as HTMLElement));

beforeEach(() => resetBlockSteps());
afterEach(() => {
  cleanup();
  useStore.setState(before);
});

describe('the field „Wert, ausgeschrieben“ in the Positionsvorlage (NE13.4)', () => {
  it('is offered only beside a column with a legend, and goes into the Vorlage as its own field', () => {
    setUp(['Belag aus ']);
    draw();
    click(document.querySelector('[data-block-step-tab="Text"]'));
    const offered = [...document.querySelectorAll('[data-pf-fields] [data-pf-chip="written"]')];
    expect(offered).toHaveLength(1);
    expect(offered[0]?.getAttribute('title')).toBe(t.writtenTip('Belag'));
    const editor = document.querySelector('[data-pf-editor]') as HTMLElement;
    act(() => editor.focus());
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    click(offered[0]);
    expect(editor.querySelector('[data-pf-chip="written"]')?.textContent).toBe(
      t.writtenChip('Belag'),
    );
    act(() => void fireEvent.blur(editor));
    expect(blockAt(st().workflow, 'l2p')?.config.template).toEqual([
      'Belag aus ',
      { field: 'Belag', writtenOut: true },
    ]);
  });

  it('the preview writes the full word; a value not in the legend stands as it is, marked and said', () => {
    setUp(['Belag aus ', { field: 'Belag', writtenOut: true }, '.']);
    draw();
    click(document.querySelector('[data-block-step-tab="Text"]'));
    // The editor draws the stored field as the written-out chip.
    expect(document.querySelector('[data-pf-editor] [data-pf-chip="written"]')?.textContent).toBe(
      t.writtenChip('Belag'),
    );
    // The positions are ordered by their value: „KAU“ first, written out, in the short text too.
    expect(document.querySelector('[data-pf-short]')?.textContent).toBe('Kautschuk');
    expect(document.querySelector('[data-pf-long]')?.textContent).toBe('Belag aus Kautschuk.');
    click(document.querySelector('[data-pf-browse] button:last-of-type'));
    expect(document.querySelector('[data-pf-long]')?.textContent).toBe('Belag aus XPS.');
    expect(document.querySelector('[data-pf-unknown]')?.textContent).toBe('XPS');
    expect(document.querySelector('[data-pf-gap="legende"]')?.textContent).toBe(
      `${t.notInLegend('XPS')} · Belag`,
    );
  });
});
