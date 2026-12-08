import { defaultWorkflow, emptyWorkflow, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { OLDER_FORMAT_REFUSAL, parse, serialize, wrapGbn } from './file.js';
import { stackNamesToGerman } from './format-names.js';
import { workflowNodesOf } from './lv-track.js';

/**
 * The format step `lvprojekt/3 → /4` (per Gewerk the old LV kinds became one LV-Erstellung with a
 * Workflow node each) is no longer reached: since lvstudio/7 a file of an older format is refused
 * (KA2). The fixture is a `/3` file written out by hand.
 */

const T = '2026-10-20T09:00:00.000Z';
const T_LATE = '2026-10-25T09:00:00.000Z';

const content = (positions: { key: string }[], extra: Record<string, unknown> = {}) => ({
  schemaVersion: 'gbn/18',
  name: 'Lindenhof',
  info: {},
  settings: {},
  rooms: [],
  positions,
  log: [{ id: 1, ts: T, kind: 'import', text: 'angelegt' }],
  workState: {},
  ...extra,
});

const track = (id: string, phase: string, workflow: Workflow, more: Record<string, unknown> = {}) => ({
  id,
  phase,
  trade: id.includes('/') ? id.split('/')[0] : null,
  name: phase === 'mengen' ? 'Mengen & Preise' : phase === 'texte' ? 'Texte' : phase === 'export' ? 'Export' : phase,
  workflow: { ...workflow, id },
  steps: [{ id: 'a', label: 'A', state: 'offen' }],
  processed: {},
  notes: [],
  created: T,
  changed: T,
  ...more,
});

/** A chain with an LV block, as Mengen & Preise had it. */
const quantitiesChain = (): Workflow => defaultWorkflow();
/** Texte with its own LV block (the same id `lv` as in Mengen). */
const textsChain = (): Workflow => ({
  ...emptyWorkflow('Texte'),
  blocks: [
    { id: 'vorbemerkungen', definition: 'vorbemerkungen', config: {} },
    { id: 'lv', definition: 'lv', config: {} },
  ],
  connections: [],
  positions: { lv: { x: 10, y: 20 } },
});
/** Export with the LV's Ausgabe, which takes an LV. */
const exportChain = (): Workflow => ({ ...emptyWorkflow('Export'), blocks: [{ id: 'lv-ausgeben', definition: 'lv-ausgeben', config: {} }], connections: [] });

function file3(): Record<string, unknown> {
  return {
    format: 'lvprojekt/3',
    id: 'lindenhof',
    name: 'Bürohaus Lindenhof',
    template: '2d',
    phases: [
      { id: 'lv-erstellung', name: 'LV-Erstellung', order: 1 },
      { id: 'vergabe', name: 'Vergabe', order: 2 },
      { id: 'projekt', name: 'projektweit', order: 3 },
    ],
    trades: [{ id: 'maler', name: 'Maler' }],
    tracks: [
      track('grundlagen', 'grundlagen', emptyWorkflow('Grundlagen')),
      track('maler/mengen', 'mengen', quantitiesChain(), {
        content: content([{ key: 'p1' }], { workState: { blockFiles: { lv: [{ name: 'a.x83' }] }, notes: ['eins'] } }),
        processed: { 'grundlagen#raeume': 2, 'maler/texte#texte': 1 },
        notes: [{ id: 'n1', text: 'Brüstung?', by: 'a. muster', at: T, origin: 'planer', kind: 'frage' }],
        lastRun: { at: T, nodes: { lv: { state: 'gut' } }, fingerprints: { lv: 'f1' } },
      }),
      track('maler/texte', 'texte', textsChain(), {
        content: content([{ key: 'p1' }, { key: 'p9' }], {
          info: { bauherr: 'Muster AG' },
          workState: { blockFiles: { lv: [{ name: 'b.x83' }] }, notes: ['zwei'] },
        }),
        processed: { 'grundlagen#raeume': 1 },
        notes: [{ id: 'n1', text: 'Farbe?', by: 'm. weber', at: T, origin: 'planer' }],
        changed: T_LATE,
      }),
      track('maler/export', 'export', exportChain()),
      track('maler/vergabe', 'vergabe', emptyWorkflow('Vergabe')),
      // A Lese-LV the planner put into the Vergabe: not merged (lvprojekt/4), back in the Ausschreibung (lvstudio/6).
      track('maler/leselv', 'leselv', emptyWorkflow('Lese-LV'), { phaseId: 'vergabe' }),
      track('offen', 'offen', emptyWorkflow('Offene Punkte')),
    ],
    inflows: [
      { from: { track: 'grundlagen', output: 'raeume' }, to: { track: 'maler/mengen' } },
      { from: { track: 'maler/mengen', output: 'lv' }, to: { track: 'maler/texte' } },
      { from: { track: 'maler/mengen', output: 'lv' }, to: { track: 'maler/export' } },
      { from: { track: 'maler/texte', output: 'texte' }, to: { track: 'maler/export' } },
      { from: { track: 'maler/mengen', output: 'lv' }, to: { track: 'maler/vergabe' } },
      { from: { track: 'maler/mengen', output: 'hinweise' }, to: { track: 'offen' } },
      { from: { track: 'maler/texte', output: 'hinweise' }, to: { track: 'offen' } },
    ],
    outputs: [
      { track: 'maler/mengen', name: 'lv', revision: 3, occasion: 'neu', at: T },
      { track: 'maler/texte', name: 'lv', revision: 1, occasion: 'alt', at: T },
      { track: 'maler/texte', name: 'texte', revision: 2, occasion: 'Texte', at: T },
    ],
    openItems: [
      { id: 'p1', nr: 1, kind: 'frage', topic: 'Brüstung?', track: 'maler/texte', by: 'm. weber', at: T, done: false, source: 'notiz:maler/texte:n1' },
    ],
    snapshots: [{ id: 'z1', name: 'Stand', at: T, items: [{ id: 'p1', kind: 'frage', topic: 'x', track: 'maler/mengen', by: 'x', at: T, done: false }] }],
    tools: {},
    hints: [
      { id: 'h1', text: 'Dieser Workflow', scope: { track: 'maler/texte' }, by: 'büro', at: T, origin: 'eigene' },
      { id: 'h2', text: 'Alle Texte', scope: { phase: 'texte' }, by: 'büro', at: T, origin: 'eigene' },
      { id: 'h3', text: 'Vergabe', scope: { phase: 'vergabe' }, by: 'büro', at: T, origin: 'eigene' },
    ],
    moduleMemory: { 'maler/texte': { leistungsfaecher: { blocks: [], connections: [] } } },
    log: [{ at: T, who: 'planer', what: 'Projekt angelegt' }],
    created: T,
    changed: T_LATE,
  };
}

describe('files before lvstudio/7 (KA2)', () => {
  it('an lvprojekt/1, /2 or /3 file is refused with one German sentence, not merged', () => {
    const { phases: _p, ...noPhases } = file3();
    const asTwo = { ...stackNamesToGerman(noPhases), format: 'lvprojekt/2', phasen: [] };
    expect(() => parse(JSON.stringify(asTwo))).toThrow(OLDER_FORMAT_REFUSAL);
    expect(() => parse(JSON.stringify({ ...asTwo, format: 'lvprojekt/1' }))).toThrow(OLDER_FORMAT_REFUSAL);
    expect(() => parse(JSON.stringify(file3()))).toThrow(OLDER_FORMAT_REFUSAL);
  });

  it('wrapGbn writes lvstudio/7: the .gbn goes into the LV-Erstellung, its chain into a Mengen node', () => {
    const s = wrapGbn(content([{ key: 'p1' }]), { now: T, trade: 'Maler' });
    expect(s.format).toBe('lvstudio/7');
    expect(s.tracks.map((t) => [t.id, t.phase])).toEqual([['maler/lv-erstellung', 'lv-erstellung']]);
    expect(workflowNodesOf(s.tracks[0] as never).map((n) => n.kind)).toEqual(['quantities']);
    expect(parse(serialize(s))).toEqual(s);
  });
});
