import { addBlock, allBlocks, connect, defaultWorkflow, emptyWorkflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { parse, serialize } from './file.js';
import { moduleOn, setModule } from './module.js';
import { EMPTY_FACTS, sourceBlocks, stepsFromWorkflow } from './steps.js';
import { createStack } from './stack.js';
import type { ProjectStack } from './types.js';

const W = { now: '2026-10-21T10:00:00.000Z', who: 'test' };

function stack(): ProjectStack {
  return createStack({
    name: 'X',
    template: '2d',
    trades: ['Bodenbelag', 'Maler'],
    now: W.now,
  });
}

function ok(r: ReturnType<typeof setModule>): ProjectStack {
  if (!r.ok) throw new Error(r.reason);
  return r.stack;
}

describe('setModul', () => {
  it('switches a module off in every Spur that has its blocks, remembers, logs, and restores', () => {
    const s0 = stack();
    expect(moduleOn(s0, 'flaechen')).toBe(true);
    const origin = setModule(s0, 'flaechen', false, W);
    const s1 = ok(origin);
    expect(moduleOn(s1, 'flaechen')).toBe(false);
    // lvprojekt/4: the blocks sit in the Mengen node of each LV-Erstellung; the memory names the node.
    const quantities = s1.tracks.filter((s) => s.phase === 'lv-erstellung');
    expect(quantities.length).toBe(2);
    for (const trk of quantities) {
      expect(allBlocks(trk.workflow).some((f) => f.block.definition === 'flaechengewerke')).toBe(false);
      expect(s1.moduleMemory?.[trk.id]?.flaechen?.blocks.length).toBeGreaterThan(0);
      // KA2.7: „Eigene Regeln“ left the module (and the Positionen node); its one block is in Mengen.
      expect(s1.moduleMemory?.[trk.id]?.flaechen?.path).toEqual(['wf-quantities']);
      expect(s1.moduleMemory?.[trk.id]?.['flaechen@wf-positions']).toBeUndefined();
    }
    expect(origin.ok && origin.report?.length).toBe(2);
    expect(s1.log.at(-1)?.what).toBe('Modul Flächengewerke aus (in 2 Workflow(s))');

    const s2 = ok(setModule(s1, 'flaechen', true, W));
    expect(moduleOn(s2, 'flaechen')).toBe(true);
    for (const trk of s2.tracks.filter((s) => s.phase === 'lv-erstellung')) {
      const before = s0.tracks.find((x) => x.id === trk.id);
      // Every block back on its level, every wire back (the order of the list may differ).
      const shape = (w: typeof trk.workflow) =>
        allBlocks(w)
          .flatMap((f) => [
            `${f.path.join('/')}:${f.block.id}`,
            ...((f.block.config.workflow as typeof w | undefined)?.connections ?? []).map((c) => `${f.block.id}:${c.from}>${c.to}:${c.fromPort}`),
          ])
          .concat(w.connections.map((c) => `${c.from}>${c.to}:${c.fromPort}`))
          .sort();
      expect(shape(trk.workflow)).toEqual(shape(before?.workflow ?? trk.workflow));
    }
    expect(s2.moduleMemory).toEqual({});
  });

  it('refuses an unknown module and does nothing for a repeated switch', () => {
    const s0 = stack();
    const r = setModule(s0, 'gibtsnicht', false, W);
    expect(r.ok).toBe(false);
    const same = setModule(s0, 'flaechen', true, W);
    expect(same.ok && same.stack).toBe(s0);
  });

  it('survives the .lvprojekt round trip; old files without the fields stay valid', () => {
    const s1 = ok(setModule(stack(), 'flaechen', false, W));
    const back = parse(serialize(s1));
    expect(back.modules).toEqual({ flaechen: false });
    expect(Object.keys(back.moduleMemory ?? {}).length).toBe(2);
    const old = parse(serialize(stack()));
    expect(old.modules).toBeUndefined();
  });

  it('refuses a file whose module switch is not a boolean', () => {
    const raw = JSON.parse(serialize(stack()));
    raw.modules = { flaechen: 'aus' };
    expect(() => parse(JSON.stringify(raw))).toThrow(/modules\.flaechen/);
  });
});

describe('quellBloecke and the list Spur', () => {
  it('the Mengenfächer is no source of its own (B5.24): it reads the Liste on its wire', () => {
    let wf = emptyWorkflow('Liste');
    wf = addBlock(wf, 'mengenfaecher').workflow;
    wf = addBlock(wf, 'lv').workflow;
    wf = connect(wf, 'mengenfaecher', 'lv');
    expect(sourceBlocks(wf)).toEqual([]);
    const added = addBlock(defaultWorkflow(), 'liste');
    wf = addBlock(added.workflow, 'mengenfaecher').workflow;
    wf = connect(wf, added.instance.id, 'mengenfaecher');
    expect(sourceBlocks(wf).map((b) => b.id)).toEqual(['liste', added.instance.id]);
  });

  it('„Listen → Positionen“ is no source of its own (KA6): it reads the Liste on its wire', () => {
    let wf = emptyWorkflow('Liste');
    wf = addBlock(wf, 'list2lv').workflow;
    expect(sourceBlocks(wf)).toEqual([]);
    const added = addBlock(defaultWorkflow(), 'liste');
    wf = addBlock(added.workflow, 'list2lv').workflow;
    wf = connect(wf, added.instance.id, 'list2lv');
    expect(sourceBlocks(wf).map((b) => b.id)).toEqual(['liste', added.instance.id]);
  });
});

describe('Fahrplan for every phase', () => {
  const wf = emptyWorkflow('x');
  const stateOf = (phase: Parameters<typeof stepsFromWorkflow>[2], f = {}) =>
    stepsFromWorkflow(wf, { ...EMPTY_FACTS, ...f }, phase).map(
      (s) => `${s.id}:${s.state}${s.count ? `:${s.count}` : ''}`,
    );

  it('without facts every other phase waits', () => {
    for (const p of [
      'grundlagen',
      'produkte',
      'vorlagen',
      'uebergeordnet',
      'export',
      'leselv',
      'offen',
    ] as const) {
      expect(stepsFromWorkflow(wf, EMPTY_FACTS, p).every((s) => s.state === 'wartet')).toBe(
        true,
      );
    }
  });

  it('grundlagen counts Unterlagen', () => {
    expect(
      stateOf('grundlagen', { foundations: { plans: 0, roomLists: 1, costCalculations: 2 } }),
    ).toEqual([
      'plaene:offen:keine',
      'raumliste:erledigt:1 Liste',
      'kostenberechnung:erledigt:2 Datei(en)',
    ]);
  });

  it('produkte: an unchecked neutralisation waits', () => {
    expect(stateOf('produkte', { products: { manufacturerTexts: 3, referenceProducts: 0 } })).toEqual([
      'recherche:erledigt:3 Herstellertext(e)',
      'leitfabrikate:offen:keine',
      'neutralisieren:wartet',
    ]);
    expect(
      stateOf('produkte', {
        products: { manufacturerTexts: 0, referenceProducts: 1, productNamesOpen: 2 },
      })[2],
    ).toBe('neutralisieren:offen:2 Produktname(n) offen');
  });

  it('vorlagen, uebergeordnet', () => {
    expect(stateOf('vorlagen', { templates: { positions: 12, title: 4 } })).toEqual([
      'import:erledigt:12 Pos.',
      'vergleich:wartet',
      'gliederung:erledigt:4 Titel',
    ]);
    expect(stateOf('uebergeordnet', { overarching: { positions: 2 } })).toEqual([
      'baustelleneinrichtung:offen:2 Pos. im Titel',
      'geruest:offen:2 Pos. im Titel',
      'planung:offen:2 Pos. im Titel',
    ]);
    expect(stateOf('uebergeordnet', { overarching: { positions: 2, per: { geruest: 1 } } })[1]).toBe(
      'geruest:erledigt:1 Pos.',
    );
  });

  it('export goes x83 → AVA → Rückimport', () => {
    expect(stateOf('export', { export: { x83: 0, sent: 0, reimports: 0 } })).toEqual([
      'x83:offen:keine',
      'ava:wartet',
      'rueckimport:wartet',
    ]);
    expect(stateOf('export', { export: { x83: 1, sent: 1, reimports: 0 } })).toEqual([
      'x83:erledigt:1 Datei',
      'ava:erledigt:1 versendet',
      'rueckimport:offen',
    ]);
  });

  it('leselv and offene punkte count answers', () => {
    expect(stateOf('leselv', { proofLv: { comments: 8, answered: 7, incorporated: 0 } })).toEqual(
      [
        'kommentare:erledigt:8 Kommentar(e)',
        'tabelle:offen:7 von 8 beantwortet',
        'eingearbeitet:offen:0 von 8 eingearbeitet',
      ],
    );
    expect(
      stateOf('offen', { open: { items: 0, snapshots: 0, answered: 0, done: 0 } }),
    ).toEqual([
      'sammeln:offen:keine',
      'zwischenstand:wartet',
      'antworten:wartet',
      'einarbeiten:wartet',
    ]);
    expect(
      stateOf('offen', { open: { items: 2, snapshots: 1, answered: 2, done: 2 } }),
    ).toEqual([
      'sammeln:erledigt:2 Punkte',
      'zwischenstand:erledigt:1',
      'antworten:erledigt:2 von 2 beantwortet',
      'einarbeiten:erledigt:2 von 2 erledigt',
    ]);
  });
});

describe('reading an lvprojekt/1 written before the ports were named (0058)', () => {
  it('gives every wire of every Spur its ports, one per kind both blocks share', () => {
    const s = stack();
    const track = s.tracks[0] as ProjectStack['tracks'][number];
    const wf = addBlock(defaultWorkflow(), 'modell-liste').workflow;
    const old = {
      ...s,
      tracks: [
        {
          ...track,
          workflow: {
            ...wf,
            connections: [
              ...wf.connections.map(({ from, to }) => ({ from, to })),
              { from: 'modell-liste', to: 'flaechengewerke' },
            ],
          },
        },
        ...s.tracks.slice(1),
      ],
    };
    const parsed = parse(JSON.stringify(old));
    const wires = (parsed.tracks[0]?.workflow.connections ?? []).filter((c) => c.from === 'modell-liste');
    // The model gives its rooms on the one Datenart Liste since KA2: one wire, not two.
    expect(wires.map((c) => c.fromPort)).toEqual(['list']);
    expect(parsed.tracks[0]?.workflow.connections.every((c) => c.fromPort === c.toPort)).toBe(true);
  });
});

describe('the Abrechnung inside a Spur is read under its gbn/18 name (0058 Nr. 4, format step)', () => {
  it('`arbeitsstand.bau` in a gbn/16 content of a Spur comes back as `workState.billing` of gbn/18', () => {
    const s = stack();
    const track = s.tracks[0] as ProjectStack['tracks'][number];
    const billing = { aufmasse: [{ id: 'a1', name: 'EG' }], nachtraege: [], rechnungen: [] };
    const old = {
      ...s,
      tracks: [{ ...track, content: { schemaVersion: 'gbn/16', arbeitsstand: { bau: billing } } }, ...s.tracks.slice(1)],
    };
    const parsed = parse(JSON.stringify(old));
    expect(parsed.tracks[0]?.content).toEqual({ schemaVersion: 'gbn/18', workState: { billing: billing } });
    // A Spur without content stays without.
    expect(parsed.tracks[1]?.content).toBeUndefined();
  });
});
