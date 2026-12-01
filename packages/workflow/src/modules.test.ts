import { describe, expect, it } from 'vitest';
import { blockById } from './catalogue.js';
import { MODULE_BLOCKS, switchModules, moduleOfBlock } from './modules.js';
import { addBlock, connect, defaultWorkflow, executionOrder } from './workflow.js';

function withCheck() {
  let wf = defaultWorkflow();
  wf = addBlock(wf, 'mengencheck').workflow;
  wf = connect(wf, 'lv', 'mengencheck');
  return wf;
}

describe('MODULE_BLOECKE', () => {
  it('names only blocks the catalogue knows', () => {
    for (const m of Object.values(MODULE_BLOCKS)) {
      for (const b of m.blocks) expect(blockById(b), `${m.id}: ${b}`).toBeDefined();
    }
  });
  it('finds the module of a block', () => {
    expect(moduleOfBlock('flaechengewerke')?.id).toBe('flaechen');
    expect(moduleOfBlock('lv')).toBeUndefined();
  });
});

describe('moduleSchalten', () => {
  it('switching off removes the blocks and bridges only where connectionProblem allows', () => {
    const r = switchModules(defaultWorkflow(), 'flaechen', false);
    expect(r.workflow.blocks.map((b) => b.id)).toEqual(['raumliste', 'lv']);
    // rooms → lv does not fit: refused, with the reason
    expect(r.workflow.connections).toEqual([]);
    expect(r.report.some((z) => z.includes('nicht verbunden') && z.includes('erwartet'))).toBe(
      true,
    );
    expect(r.remembered?.blocks.map((b) => b.id)).toEqual(['flaechengewerke']);
  });

  it('switching on with memory restores the chain exactly', () => {
    const switchedOff = switchModules(defaultWorkflow(), 'flaechen', false);
    const switchedOn = switchModules(switchedOff.workflow, 'flaechen', true, switchedOff.remembered);
    expect(new Set(switchedOn.workflow.connections.map((c) => `${c.from}>${c.to}`))).toEqual(
      new Set(['raumliste>flaechengewerke', 'flaechengewerke>lv']),
    );
    expect(executionOrder(switchedOn.workflow)).not.toBeNull();
  });

  it('a bridge made while off goes again when the module comes back', () => {
    // leistungsfaecher sits between generator and lv: positions → positions fits.
    let wf = defaultWorkflow();
    wf = addBlock(wf, 'leistungsfaecher').workflow;
    wf = {
      ...wf,
      connections: [
        { from: 'raumliste', to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' },
        {
          from: 'flaechengewerke',
          to: 'leistungsfaecher',
          fromPort: 'positions',
          toPort: 'positions',
        },
        { from: 'leistungsfaecher', to: 'lv', fromPort: 'positions', toPort: 'positions' },
      ],
    };
    const switchedOff = switchModules(wf, 'leistungsfaecher', false);
    expect(switchedOff.workflow.connections).toContainEqual({
      from: 'flaechengewerke',
      to: 'lv',
      fromPort: 'positions',
      toPort: 'positions',
    });
    expect(switchedOff.remembered?.bridges).toEqual([
      { from: 'flaechengewerke', to: 'lv', fromPort: 'positions', toPort: 'positions' },
    ]);
    const switchedOn = switchModules(switchedOff.workflow, 'leistungsfaecher', true, switchedOff.remembered);
    expect(switchedOn.workflow.connections).not.toContainEqual({
      from: 'flaechengewerke',
      to: 'lv',
      fromPort: 'positions',
      toPort: 'positions',
    });
    expect(switchedOn.workflow.connections).toContainEqual({
      from: 'leistungsfaecher',
      to: 'lv',
      fromPort: 'positions',
      toPort: 'positions',
    });
    expect(switchedOn.report.some((z) => z.includes('Überbrückung'))).toBe(true);
  });

  it('switching on without memory wires through connectionProblem and reports', () => {
    const r = switchModules(defaultWorkflow(), 'mengencheck', true);
    expect(r.workflow.blocks.some((b) => b.definition === 'mengencheck')).toBe(true);
    expect(r.workflow.connections).toContainEqual({
      from: 'lv',
      to: 'mengencheck',
      fromPort: 'lv',
      toPort: 'lv',
    });
    expect(r.workflow.connections).toContainEqual({
      from: 'flaechengewerke',
      to: 'mengencheck',
      fromPort: 'positions',
      toPort: 'positions',
    });
    expect(r.report.length).toBeGreaterThan(0);
    expect(executionOrder(r.workflow)).not.toBeNull();
  });

  it('off for a module that is not there, on for one already there, unknown module: no change', () => {
    const wf = withCheck();
    expect(switchModules(wf, 'listen', false).workflow).toBe(wf);
    expect(switchModules(wf, 'mengencheck', true).workflow).toBe(wf);
    const r = switchModules(wf, 'gibtsnicht', false);
    expect(r.workflow).toBe(wf);
    expect(r.report[0]).toContain('keine Bausteine');
  });
});
