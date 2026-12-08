import { addTrack, createStack, setWorkflowPhase } from '@lv-studio/stapel';
import { describe, expect, it } from 'vitest';
import { phaseChoices, projectBrowser } from './project-browser.js';

const NOW = '2026-12-06T10:00:00.000Z';
const W = { now: NOW };

function stack() {
  return createStack({ name: 'Kita Musterhof', template: '2d', trades: ['Bodenbelag', 'Maler'], now: NOW });
}

/** A tree as short lines: kind and name, indented. */
function lines(nodes: readonly { kind: string; name?: string; children?: readonly unknown[] }[], depth = 0): string[] {
  return nodes.flatMap((n) => [`${'  '.repeat(depth)}${n.kind}${n.name ? ` ${n.name}` : ''}`, ...lines((n.children ?? []) as never, depth + 1)]);
}

describe('the Projekt-Browser', () => {
  it('by AVA: projektweit first, then the phases in order; each with its VEs and Workflows; an empty phase stays', () => {
    const s = stack();
    const tree = projectBrowser(s, 'ava');
    expect(tree.map((n) => n.kind === 'phase' && n.name)).toEqual(['projektweit', 'Ausschreibung', 'Vergabe', 'Abrechnung']);
    const out = lines(tree as never);
    expect(out.slice(0, 3)).toEqual(['phase projektweit', '  workflow Grundlagen', '  workflow Offene Punkte']);
    expect(out).toContain('  ve Bodenbelag');
    expect(out).toContain('    workflow LV-Erstellung');
    // Vergabe and Abrechnung hold nothing in a new project.
    const vergabe = tree.find((n) => n.kind === 'phase' && n.phase === 'vergabe');
    expect(vergabe && 'children' in vergabe ? vergabe.children : null).toEqual([]);
  });

  it('by VE: the project-wide Workflows first, then each VE with the phases it has Workflows in', () => {
    const tree = projectBrowser(stack(), 've');
    expect(tree.map((n) => (n.kind === 've' ? n.name : n.kind))).toEqual(['wide', 'Bodenbelag', 'Maler']);
    expect(lines(tree as never).slice(0, 6)).toEqual(['wide', '  workflow Grundlagen', '  workflow Offene Punkte', 've Bodenbelag', '  phase Ausschreibung', '    workflow LV-Erstellung']);
  });

  it('a Workflow put into another phase stands there; a project-wide one put into a phase stands under „alle VEs“', () => {
    const added = addTrack(stack(), { phase: 'bau', trade: 'bodenbelag' }, W);
    if (!added.ok) throw new Error(added.reason);
    let s = added.stack;
    const lv = s.tracks.find((t) => t.phase === 'bau') as (typeof s.tracks)[number];
    const wide = s.tracks.find((t) => t.trade === null) as (typeof s.tracks)[number];
    // The LV-Erstellung is not offered a move: it belongs to the Ausschreibung always.
    expect(setWorkflowPhase(s, s.tracks.find((t) => t.phase === 'lv-erstellung')?.id as string, 'vergabe', W).ok).toBe(false);
    const r1 = setWorkflowPhase(s, lv.id, 'vergabe', W);
    if (!r1.ok) throw new Error(r1.reason);
    const r2 = setWorkflowPhase(r1.stack, wide.id, 'vergabe', W);
    if (!r2.ok) throw new Error(r2.reason);
    s = r2.stack;
    const vergabe = projectBrowser(s, 'ava').find((n) => n.kind === 'phase' && n.phase === 'vergabe');
    expect(lines([vergabe] as never)).toEqual(['phase Vergabe', '  all', `    workflow ${wide.name}`, `  ve ${s.trades.find((g) => g.id === lv.trade)?.name}`, `    workflow ${lv.name}`]);
    expect(phaseChoices(s, lv.id).find((c) => c.current)?.id).toBe('vergabe');
    expect(phaseChoices(s, lv.id).map((c) => c.name)).toEqual(['Ausschreibung', 'Vergabe', 'Abrechnung', 'projektweit']);
  });
});
