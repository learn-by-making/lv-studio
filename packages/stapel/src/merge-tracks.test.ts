import { allBlocks, defaultWorkflow, emptyWorkflow, type Workflow, workflowKindOf } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { migrate, parse, serialize, wrapGbn } from './file.js';
import { stackNamesToGerman } from './format-names.js';
import { isLvTrack, lvTracks, workflowNodesOf } from './lv-track.js';
import { mergeLvTracksWithReport } from './merge-tracks.js';

/**
 * The format step `lvprojekt/3 → /4`: per Gewerk the old LV kinds become one
 * LV-Erstellung with a Workflow node each. The fixture is a `/3` file written out by hand.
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
/** Export with a GAEB writer that takes an LV. */
const exportChain = (): Workflow => ({ ...emptyWorkflow('Export'), blocks: [{ id: 'tabelle-gaeb', definition: 'tabelle-gaeb', config: {} }], connections: [] });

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
      // A Lese-LV the planner put into the Vergabe: not merged.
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

describe('lvprojekt/3 → /4: one LV-Erstellung per Gewerk (mergeLvTracks)', () => {
  const { stack: raw, report } = mergeLvTracksWithReport(structuredClone(file3()));
  const s = parse(JSON.stringify(raw));
  const lv = s.tracks.find((t) => t.id === 'maler/mengen');

  it('Mengen, Texte and Export become one track: the Mengen id, three Workflow nodes in data-flow order', () => {
    expect(s.format).toBe('lvstudio/5');
    expect(lv).toMatchObject({ phase: 'lv-erstellung', phaseId: 'lv-erstellung', trade: 'maler', name: 'LV-Erstellung', steps: [] });
    expect(lvTracks(s)).toHaveLength(1);
    expect(s.tracks.map((t) => t.id)).toEqual(['grundlagen', 'maler/mengen', 'maler/vergabe', 'maler/leselv', 'offen']);
    const nodes = workflowNodesOf(lv as NonNullable<typeof lv>);
    expect(nodes.map((n) => [n.id, n.kind, n.label])).toEqual([
      ['wf-quantities', 'quantities', 'Mengen & Preise'],
      ['wf-texts', 'texts', 'Texte'],
      ['wf-output', 'output', 'Export'],
    ]);
    expect(report.merged).toEqual([{ trade: 'maler', track: 'maler/mengen', from: ['maler/mengen', 'maler/texte', 'maler/export'] }]);
  });

  it('block ids are unique on every level; the renamed LV of Texte takes its files and its place along', () => {
    const ids = allBlocks(lv?.workflow as Workflow).map((f) => f.block.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    const texts = lv?.workflow.blocks.find((b) => b.id === 'wf-texts')?.config.workflow as Workflow;
    expect(texts.blocks.map((b) => b.id)).toContain('lv-2');
    expect(texts.positions).toEqual({ 'lv-2': { x: 10, y: 20 } });
    const ws = (lv?.content as { workState: { blockFiles: Record<string, unknown> } } | undefined)?.workState;
    expect(ws?.blockFiles).toEqual({ lv: [{ name: 'a.x83' }], 'lv-2': [{ name: 'b.x83' }] });
  });

  it('the lv Zufluss Mengen → Export becomes a wire into an Eingang LV of the Export node; Mengen → Texte too', () => {
    const top = lv?.workflow.connections.map((c) => `${c.from}>${c.to}:${c.fromPort}`);
    expect(top).toEqual(['wf-quantities>wf-texts:lv', 'wf-quantities>wf-output:lv']);
    const out = lv?.workflow.blocks.find((b) => b.id === 'wf-output')?.config.workflow as Workflow;
    // The AVA-Datenaustausch comes with the Ausgabe's revision 2 on reading, fed from the same Eingang.
    expect(out.connections.map((c) => `${c.from}>${c.to}:${c.fromPort}`)).toEqual(['eingang-2>tabelle-gaeb:lv', 'eingang-2>ava-austausch:lv']);
    const quantities = lv?.workflow.blocks.find((b) => b.id === 'wf-quantities')?.config.workflow as Workflow;
    expect(quantities.connections.some((c) => c.from === 'lv' && c.to.startsWith('ausgang') && c.fromPort === 'lv')).toBe(true);
    expect(workflowKindOf(lv?.workflow.blocks[0] as never)).toBe('quantities');
  });

  it('other Zuflüsse between them are no wire: one open item says so', () => {
    const item = s.openItems.find((p) => p.source === 'umwandlung:maler/mengen:weitergaben');
    expect(item?.topic).toMatch(/Texte → Export \(texte\).*Verbindungen vorschlagen/);
    expect(item).toMatchObject({ kind: 'hinweis', track: 'maler/mengen', done: false, at: T_LATE, nr: 2 });
  });

  it('Zuflüsse to outside are re-pointed, the internal ones are gone, each once', () => {
    expect(s.inflows.map((z) => `${z.from.track}#${z.from.output}>${z.to.track}`)).toEqual([
      'grundlagen#raeume>maler/mengen',
      'maler/mengen#lv>maler/vergabe',
      'maler/mengen#hinweise>offen',
    ]);
  });

  it('outputs are re-pointed; per name the highest revision stays', () => {
    expect(s.outputs.map((a) => `${a.track}:${a.name}:${a.revision}`)).toEqual(['maler/mengen:lv:3', 'maler/mengen:texte:2']);
  });

  it('a content that differs is kept aside with an open item; what fits is merged', () => {
    const c = (lv as { content: unknown }).content as { positions: { key: string }[]; info: Record<string, string>; workState: Record<string, unknown>; log: { id: number }[] };
    expect(c.positions.map((p) => p.key)).toEqual(['p1']);
    expect(c.info).toEqual({ bauherr: 'Muster AG' });
    expect(c.workState.notes).toEqual(['eins']);
    expect(c.log.map((l) => l.id)).toEqual([1, 2]);
    expect(lv?.carried).toHaveLength(1);
    expect(lv?.carried?.[0]).toMatchObject({ from: 'maler/texte', name: 'Inhalt aus „Texte“' });
    expect(lv?.carried?.[0]?.content).toEqual({ positions: [{ key: 'p9' }], workState: { notes: ['zwei'] } });
    expect(lv?.carried?.[0]?.reason).toMatch(/1 Position\(en\) ohne Gegenstück, Arbeitsstand \(notes\)/);
    const item = s.openItems.find((p) => p.source === 'umwandlung:maler/mengen:maler/texte');
    expect(item?.topic).toMatch(/beiseitegelegt/);
  });

  it('notes, revisions read and times: concatenated, highest, earliest and latest; the remembered run goes', () => {
    expect(lv?.notes.map((n) => n.text)).toEqual(['Brüstung?', 'Farbe?']);
    expect(lv?.processed).toEqual({ 'grundlagen#raeume': 2 });
    expect(lv?.created).toBe(T);
    expect(lv?.changed).toBe(T_LATE);
    expect(lv?.lastRun).toBeUndefined();
    expect(s.log.some((l) => /einmal aktualisieren/.test(l.what))).toBe(true);
  });

  it('open items, snapshots, hints and the module memory point at the LV track', () => {
    expect(s.openItems[0]).toMatchObject({ track: 'maler/mengen', source: 'notiz:maler/mengen:n1' });
    expect(s.snapshots[0]?.items[0]?.track).toBe('maler/mengen');
    expect(s.hints?.map((h) => h.scope)).toEqual([{ track: 'maler/mengen' }, { phase: 'lv-erstellung' }, { phase: 'vergabe' }]);
    expect(s.moduleMemory?.['maler/mengen']?.leistungsfaecher).toMatchObject({ path: ['wf-texts'] });
    expect(s.moduleMemory?.['maler/texte']).toBeUndefined();
  });

  it('a workflow of an old kind in another phase stays, is no LV track, and is reported', () => {
    const own = s.tracks.find((t) => t.id === 'maler/leselv');
    expect(own).toMatchObject({ phase: 'leselv', phaseId: 'vergabe' });
    expect(isLvTrack(own)).toBe(false);
    expect(report.kept.map((k) => k.track)).toEqual(['maler/leselv']);
    expect(s.log.some((l) => l.track === 'maler/leselv' && /bleibt ein eigener Workflow/.test(l.what))).toBe(true);
  });

  it('the log is only appended to, at the stack’s own time', () => {
    const before = file3().log as unknown[];
    expect(s.log.slice(0, before.length)).toEqual(before);
    expect(s.log.slice(before.length).every((l) => l.at === T_LATE && l.who === 'LV-Studio')).toBe(true);
  });
});

describe('the version chain to /4', () => {
  it('/1 and /2 files go all the way: their Mengen workflow becomes the LV-Erstellung', () => {
    const { phases: _p, ...noPhases } = file3();
    const asTwo = { ...stackNamesToGerman(noPhases), format: 'lvprojekt/2', phasen: [] };
    const two = parse(JSON.stringify(asTwo));
    expect(two.format).toBe('lvstudio/5');
    expect(lvTracks(two).map((t) => t.id)).toEqual(['maler/mengen']);
    const one = parse(JSON.stringify({ ...asTwo, format: 'lvprojekt/1' }));
    expect(one.phases.map((p) => p.id)).toEqual(['lv-erstellung', 'vergabe', 'bau', 'projekt']);
    expect(workflowNodesOf(lvTracks(one)[0] as never).map((n) => n.kind)).toEqual(['quantities', 'texts', 'output']);
  });

  it('a /4 file is left alone, and a round trip gives the same text', () => {
    const text = serialize(parse(JSON.stringify(file3())));
    const raw = JSON.parse(text) as Record<string, unknown>;
    expect(migrate(raw)).toBe(raw);
    expect(serialize(parse(text))).toBe(text);
  });

  it('a content of gbn/17 is lifted before it is compared', () => {
    const f = file3() as { tracks: Record<string, unknown>[] };
    const texts = f.tracks.find((t) => t.id === 'maler/texte') as Record<string, unknown>;
    texts.content = { schemaVersion: 'gbn/17', name: 'Lindenhof', positions: [{ key: 'p1' }], arbeitsstand: { quellwerte: { datei: 'r.csv', vorher: [], offen: [] } } };
    const s = parse(JSON.stringify(f));
    const c = s.tracks.find((t) => t.id === 'maler/mengen')?.content as { workState: Record<string, unknown> };
    expect(c.workState.sourceValues).toEqual({ file: 'r.csv', before: [], open: [] });
    expect(Object.keys(c.workState)).not.toContain('quellwerte');
  });

  it('wrapGbn writes /4: the .gbn goes into the LV-Erstellung, its chain into a Mengen node', () => {
    const s = wrapGbn(content([{ key: 'p1' }]), { now: T, trade: 'Maler' });
    expect(s.format).toBe('lvstudio/5');
    expect(s.tracks.map((t) => [t.id, t.phase])).toEqual([['maler/lv-erstellung', 'lv-erstellung']]);
    expect(workflowNodesOf(s.tracks[0] as never).map((n) => n.kind)).toEqual(['quantities']);
    expect(parse(serialize(s))).toEqual(s);
  });
});
