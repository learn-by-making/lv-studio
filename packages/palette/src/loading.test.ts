import {
  allBlocks,
  connect,
  defaultWorkflow,
  emptyWorkflow,
  INPUT_NODE_ID,
  innerWorkflow,
  OUTPUT_NODE_ID,
  WORKFLOW_NODE_ID,
  type BlockInstance,
  type Workflow,
  workflowAtPath,
  workflowKindNode,
} from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { emptyPalette, readPalette, writePalette } from './format.js';
import { add, insertWorkflow, kindAt, workflowEntry } from './insert.js';

const NOW = '2026-11-23T10:00:00.000Z';
const noOwn = () => undefined;

/** Raumliste → Flächengewerke → Ausgang (plug Positionen). */
function rooms(): Workflow {
  return {
    ...emptyWorkflow('Flächen'),
    blocks: [
      { id: 'raumliste', definition: 'raumliste', config: {} },
      { id: 'flaechengewerke', definition: 'flaechengewerke', config: {} },
      { id: OUTPUT_NODE_ID, definition: OUTPUT_NODE_ID, config: { plugs: [{ kind: 'positions' }] } },
    ],
    connections: [
      { from: 'raumliste', to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' },
      { from: 'flaechengewerke', to: OUTPUT_NODE_ID, fromPort: 'positions', toPort: 'positions' },
    ],
  };
}

/** A track graph whose one Workflow node already holds `raumliste`. */
function graphWithRooms(): Workflow {
  return { ...emptyWorkflow('LV-Erstellung'), blocks: [{ id: 'wf-a', definition: WORKFLOW_NODE_ID, label: 'A', config: { workflow: defaultWorkflow() } }] };
}

function entryOf(w: Workflow, name = 'Flächen', details: Record<string, unknown> = {}) {
  const e = workflowEntry(emptyPalette(), w, { name, datum: NOW, ...details }, noOwn);
  if (!e.ok || e.eintrag.art !== 'workflow') throw new Error('kein Eintrag');
  return e.eintrag;
}

function ids(w: Workflow): string[] {
  return allBlocks(w).map((f) => f.block.id);
}

describe('1 · Kennungen frei auf jeder Ebene', () => {
  it('ein eingesetzter Workflow bringt keine Kennung mit, die in einem anderen Knoten schon steht', () => {
    const r = insertWorkflow(graphWithRooms(), entryOf(rooms()));
    const all = ids(r.workflow);
    expect(new Set(all).size).toBe(all.length);
    const node = r.workflow.blocks.find((b) => b.id === r.knotenId) as BlockInstance;
    const inside = innerWorkflow(node) as Workflow;
    const room = inside.blocks.find((b) => b.definition === 'raumliste') as BlockInstance;
    const trades = inside.blocks.find((b) => b.definition === 'flaechengewerke') as BlockInstance;
    expect(room.id).not.toBe('raumliste');
    // The wires follow the new ids.
    const output = inside.blocks.find((b) => b.definition === OUTPUT_NODE_ID) as BlockInstance;
    expect(inside.connections).toEqual([
      { from: room.id, to: trades.id, fromPort: 'rooms', toPort: 'rooms' },
      { from: trades.id, to: output.id, fromPort: 'positions', toPort: 'positions' },
    ]);
  });

  it('eingesetzt in einen Knoten (Baukasten-Pfad): frei im ganzen Graphen, nicht nur auf der Ebene', () => {
    const root = graphWithRooms();
    const nested = { ...root, blocks: [...root.blocks, { id: 'wf-b', definition: WORKFLOW_NODE_ID, label: 'B', config: { workflow: emptyWorkflow('B') } }] };
    const level = workflowAtPath(nested, ['wf-b']);
    const r = insertWorkflow(level, entryOf(rooms()), undefined, undefined, nested);
    const whole = { ...nested, blocks: nested.blocks.map((b) => (b.id === 'wf-b' ? { ...b, config: { workflow: r.workflow } } : b)) };
    const all = ids(whole);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('2 · Die Art des Workflow-Knotens', () => {
  it('ein Eintrag aus einem Knoten einer Art kommt als Knoten dieser Art zurück, auch über die Datei', () => {
    const root = { ...emptyWorkflow('LV'), blocks: [workflowKindNode('quantities', 'wf-quantities')] };
    const at = kindAt(root, ['wf-quantities']);
    expect(at).toEqual({ kind: 'quantities' });
    const e = entryOf(workflowAtPath(root, ['wf-quantities']), 'Mengen', at);
    const read = readPalette(writePalette(add(emptyPalette(), e)));
    if (!read.ok) throw new Error(read.fehler);
    const back = read.palette.eintraege[0];
    if (back?.art !== 'workflow') throw new Error('Art');
    const r = insertWorkflow(emptyWorkflow('Ziel'), back);
    const node = r.workflow.blocks.find((b) => b.id === r.knotenId);
    expect(node?.config.kind).toBe('quantities');
  });

  it('ein Eintrag ohne Art lädt wie bisher: Knoten ohne Art', () => {
    const r = insertWorkflow(emptyWorkflow('Ziel'), entryOf(rooms()));
    expect(r.workflow.blocks.find((b) => b.id === r.knotenId)?.config.kind).toBeUndefined();
    expect(kindAt(graphWithRooms(), [])).toEqual({});
    expect(kindAt(graphWithRooms(), ['wf-a'])).toEqual({});
  });
});

describe('3 · Alte Palettendateien werden gehoben wie eine .lvstudio-Datei', () => {
  it('Eingang und Ausgang mit „kinds“ bekommen Stecker, nur für verkabelte Arten', () => {
    const inner: Workflow = {
      ...emptyWorkflow('innen'),
      blocks: [
        { id: INPUT_NODE_ID, definition: INPUT_NODE_ID, config: { kinds: ['rooms', 'lv'] } },
        { id: 'flaechengewerke', definition: 'flaechengewerke', config: {} },
        { id: OUTPUT_NODE_ID, definition: OUTPUT_NODE_ID, config: { kinds: ['positions', 'text'] } },
      ],
      connections: [
        { from: INPUT_NODE_ID, to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' },
        { from: 'flaechengewerke', to: OUTPUT_NODE_ID, fromPort: 'positions', toPort: 'positions' },
      ],
    };
    const raw = {
      format: 'lvstudio-palette/1',
      eintraege: [{ id: 'alt', name: 'Alt', art: 'workflow', datum: '2026-11-01', inhalt: { workflow: inner } }],
    };
    const r = readPalette(JSON.stringify(raw));
    if (!r.ok) throw new Error(r.fehler);
    expect(r.kaputt).toEqual([]);
    const e = r.palette.eintraege[0];
    if (e?.art !== 'workflow') throw new Error('Art');
    const input = e.inhalt.workflow.blocks.find((b) => b.id === INPUT_NODE_ID);
    const output = e.inhalt.workflow.blocks.find((b) => b.id === OUTPUT_NODE_ID);
    expect(input?.config).toEqual({ plugs: [{ kind: 'rooms' }] });
    expect(output?.config).toEqual({ plugs: [{ kind: 'positions' }] });
  });

  it('ein Knoten einer älteren Vorlagen-Fassung bekommt, was die Vorlage seither dazubekam', () => {
    const old = workflowKindNode('output', 'wf-output');
    const inside = innerWorkflow(old) as Workflow;
    const without: Workflow = {
      ...inside,
      blocks: inside.blocks.filter((b) => b.definition !== 'ava-austausch'),
      connections: inside.connections.filter((c) => !inside.blocks.some((b) => b.definition === 'ava-austausch' && (b.id === c.to || b.id === c.from))),
    };
    const raw = {
      format: 'lvstudio-palette/1',
      eintraege: [{ id: 'aus', name: 'Ausgabe', art: 'workflow', datum: '2026-11-01', inhalt: { workflow: without, kind: 'output' } }],
    };
    const r = readPalette(JSON.stringify(raw));
    if (!r.ok) throw new Error(r.fehler);
    const e = r.palette.eintraege[0];
    if (e?.art !== 'workflow') throw new Error('Art');
    expect(e.inhalt.workflow.blocks.some((b) => b.definition === 'ava-austausch')).toBe(true);
    expect(e.inhalt.revision).toBe(2);
  });
});

describe('4 · Ein Workflow aus der Palette ist leer: Einstellungen eines LV reisen nicht', () => {
  function bound(): Workflow {
    let w: Workflow = {
      ...emptyWorkflow('LV'),
      blocks: [
        { id: 'lv', definition: 'lv', config: { main: true } },
        { id: 'mzu', definition: 'assign-quantities', config: { assignments: { 'p-1': 'flaechen:boden' }, open: { 'p-2': 'kommt später' } } },
        { id: 'kab', definition: 'kostenabgleich', config: { leitpositionen: { '352': 'p-1' }, toleranzProzent: 10 } },
        { id: 'rim', definition: 'ava-rueckimport', config: { entscheidungen: { 'oz:01.0010': 'uebernehmen' }, optionen: { preise: true } } },
      ],
      connections: [],
    };
    w = connect(w, 'mzu', 'lv');
    return w;
  }

  it('beim Hineinlegen bleiben sie draußen, alles andere bleibt', () => {
    const e = workflowEntry(emptyPalette(), bound(), { name: 'Gebunden', datum: NOW }, noOwn);
    if (!e.ok || e.eintrag.art !== 'workflow') throw new Error('kein Eintrag');
    const { workflow } = e.eintrag.inhalt;
    const cfg = (id: string) => workflow.blocks.find((b) => b.id === id)?.config;
    expect(cfg('lv')).toEqual({});
    expect(cfg('mzu')).toEqual({});
    expect(cfg('kab')).toEqual({ toleranzProzent: 10 });
    expect(cfg('rim')).toEqual({ optionen: { preise: true } });
    expect(e.hinweise.length).toBe(5);
    const text = writePalette(add(emptyPalette(), e.eintrag));
    for (const k of ['main', 'assignments', '"open"', 'leitpositionen', 'entscheidungen']) expect(text).not.toContain(k);
  });

  it('auch Auswahl, Umbauplan, Bieter, Nachlässe, Angebotsdatum, Los, Budget, Dateinamen; Produktneutral bleibt', () => {
    const w: Workflow = {
      ...emptyWorkflow('LV'),
      blocks: [
        { id: 'ub', definition: 'uebernehmen-bewerten', config: { auswahl: { eintraege: [] }, schwelle: 3 } },
        { id: 'mo', definition: 'lv-morph', config: { plan: { quellMaske: '11NN', titel: [] } } },
        { id: 'ps', definition: 'preisspiegel', config: { bieter: { 'a.x84': 'A' }, nachlaesse: {}, budget: 'kosten.xlsx', preisdatenbank: false } },
        { id: 'pu', definition: 'preisdatenbank-uebernehmen', config: { angebotsdatum: { A: '2026-10-01' }, los: '2' } },
        { id: 'vg', definition: 'lv-vergleich', config: { links: 'a.x83', rechts: 'b.x83' } },
        { id: 'pl', definition: 'plaene', config: { datei: 'EG.pdf', massstab: 100 } },
        { id: 'pn', definition: 'produktneutral', config: { nennen: { Fabrikat: true }, matrixWahl: 'x' } },
      ],
      connections: [],
    };
    const e = workflowEntry(emptyPalette(), w, { name: 'Dateien', datum: NOW }, noOwn);
    if (!e.ok || e.eintrag.art !== 'workflow') throw new Error('kein Eintrag');
    const { workflow } = e.eintrag.inhalt;
    const cfg = (id: string) => workflow.blocks.find((b) => b.id === id)?.config;
    expect(cfg('ub')).toEqual({ schwelle: 3 });
    expect(cfg('mo')).toEqual({});
    expect(cfg('ps')).toEqual({ preisdatenbank: false });
    expect(cfg('pu')).toEqual({});
    expect(cfg('vg')).toEqual({});
    expect(cfg('pl')).toEqual({ massstab: 100 });
    expect(cfg('pn')).toEqual({ nennen: { Fabrikat: true }, matrixWahl: 'x' });
    expect(e.hinweise.length).toBe(10);
  });

  it('auch in einem Workflow-Knoten', () => {
    const outer: Workflow = { ...emptyWorkflow('a'), blocks: [{ id: 'wf-x', definition: WORKFLOW_NODE_ID, config: { workflow: bound() } }] };
    const e = workflowEntry(emptyPalette(), outer, { name: 'Außen', datum: NOW }, noOwn);
    if (!e.ok || e.eintrag.art !== 'workflow') throw new Error('kein Eintrag');
    expect(JSON.stringify(e.eintrag.inhalt)).not.toContain('leitpositionen');
  });

  it('eine Datei, die sie noch trägt, lädt; sie werden weggelassen und genannt', () => {
    const raw = {
      format: 'lvstudio-palette/1',
      eintraege: [{ id: 'g', name: 'Gebunden', art: 'workflow', datum: '2026-11-01', inhalt: { workflow: bound() } }],
    };
    const r = readPalette(JSON.stringify(raw));
    if (!r.ok) throw new Error(r.fehler);
    expect(r.kaputt).toEqual([]);
    const e = r.palette.eintraege[0];
    if (e?.art !== 'workflow') throw new Error('Art');
    expect(e.inhalt.workflow.blocks.find((b) => b.id === 'lv')?.config.main).toBeUndefined();
    expect(e.inhalt.workflow.blocks.find((b) => b.id === 'mzu')?.config.assignments).toBeUndefined();
    expect(r.hinweise.filter((h) => h.includes('weggelassen'))).toHaveLength(5);
    expect(r.weggelassen).toHaveLength(5);
    expect(r.hinweise.some((h) => h.includes('„Gebunden“') && h.includes('leitpositionen'))).toBe(true);
  });
});
