import { generateInto } from '@lv-studio/core';
import { lvCreationWorkflow } from '@lv-studio/stapel';
import { allBlocks, kindNodeOf, workflowAtPath } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { lindenhofWorkflow } from './example-lindenhof.js';
import { blockInsertIn, kindForBlock } from './kette.js';
import { fillNullPrices, mergeLvParts } from './price-fill.js';

/** Blocks go into the Workflow node of their kind; LV parts keep their titles apart; a price list by Kurztext. */
describe('blocks in the LV track graph', () => {
  it('a block goes into the node of its kind, wired to the node’s Eingang and Ausgang, its id free on every level', () => {
    const root = lvCreationWorkflow();
    const r = blockInsertIn(root, 'list2lv');
    expect(r.node).toBe('wf-quantities');
    const inside = workflowAtPath(r.workflow, ['wf-quantities']);
    expect(inside.connections.some((c) => c.to === r.instanceId && c.toPort === 'list')).toBe(true);
    expect(inside.connections.some((c) => c.from === r.instanceId && c.fromPort === 'positions')).toBe(true);
    // the top level holds Workflow nodes only
    expect(r.workflow.blocks.every((b) => b.definition === 'workflow')).toBe(true);
  });

  it('a block already on any level is the one; a missing kind gets its node, wired by the kinds', () => {
    const root = lvCreationWorkflow();
    expect(blockInsertIn(root, 'raumliste').instanceId).toBe('raumliste');
    expect(kindForBlock('geruest')).toBe('overarching');
    const r = blockInsertIn(root, 'geruest');
    const node = kindNodeOf(r.workflow, 'overarching');
    expect(node?.id).toBe(r.node);
    expect(r.workflow.connections.some((c) => c.from === node?.id && c.to === 'wf-lv-assembly' && c.fromPort === 'positions')).toBe(true);
  });

  it('the Lindenhof graph has unique ids on every level and four LVZ', () => {
    const wf = lindenhofWorkflow('bodenbelag/lv-erstellung');
    const ids = allBlocks(wf).map((f) => f.block.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(allBlocks(wf).filter((f) => f.block.definition === 'lv')).toHaveLength(4);
  });
});

function lv(title: string, name: string, items: [string, string, string][]) {
  return generateInto(
    {
      titles: [{ key: title, name }],
      proposals: items.map(([key, shortText, unit], i) => ({
        key,
        titleKey: title,
        titleName: name,
        positionNumber: String((i + 1) * 10).padStart(4, '0'),
        unit,
        shortText,
        longText: '',
        quantity: 1,
        unitPrice: null,
        contributions: [],
        skipped: [],
        formula: '',
      })),
      warnings: [],
    },
    { moduleKey: 'test' },
  );
}

describe('LV parts and price lists', () => {
  it('a later part whose title number another part uses for another name gets the next free number', () => {
    const floors = lv('01', 'Bodenbeläge', [['a', 'Linoleum', 'm²']]);
    const doors = lv('01', 'Türen', [['b', 'Übergangsprofil', 'St']]);
    const r = mergeLvParts([floors, doors]);
    // Both parts stand in the level-1 Gliederungspunkt 1 (gbn/23); the next free number is beside the taken one.
    expect(r.lv.titles.map((t) => [t.key, t.name])).toEqual([
      ['1', 'Ausbau – Flächengewerke'],
      ['1.01', 'Bodenbeläge'],
      ['1.02', 'Türen'],
    ]);
    const moved = r.lv.positions.find((p) => p.key === 'b');
    expect(moved?.title).toBe('1.02');
    expect(moved?.oz.split('.').at(-2)).toBe('02');
  });

  it('a price list without OZ fills by the very Kurztext and unit, never by a similar one', () => {
    const part = lv('01', 'Türen', [
      ['a', 'Übergangsprofil Teppich/Linoleum', 'St'],
      ['b', 'Übergangsprofil Fliese/Linoleum', 'St'],
    ]);
    const r = fillNullPrices(part, [{ shortText: 'übergangsprofil teppich/linoleum', unit: 'St', unitPrice: 24.5, source: '08' }]);
    expect(r.lv.positions.map((p) => p.unitPrice)).toEqual([24.5, null]);
  });
});
