import { readFileSync } from 'node:fs';
import { asBlockDefinition, readBlock, blockIdOf, type OwnBlock } from '@lv-studio/eigene-bausteine';
import { createStack, phasesOf, workflowsOfPhase } from '@lv-studio/stapel';
import {
  addBlock,
  OUTPUT_NODE_ID,
  blockById,
  connect,
  defaultWorkflow,
  definitionOf,
  emptyWorkflow,
  innerWorkflow,
  runWorkflow,
  setPosition,
  WORKFLOW_NODE_ID,
  type Workflow,
  setExtraCatalogue,
} from '@lv-studio/workflow';
import { afterEach, describe, expect, it } from 'vitest';
import { exampleEntries } from './examples.js';
import {
  ownBlocksIn,
  remove,
  add,
  insertPhase,
  phaseEntry,
  interfaceOf,
  interfaceSentence,
  fitWorkflow,
  insertWorkflow,
  workflowEntry,
  merge,
} from './insert.js';
import {
  brokenSentences,
  emptyPalette,
  migrate,
  PALETTE_FORMAT,
  type Palette,
  paletteFileName,
  readPalette,
  writePalette,
} from './format.js';
import { PALETTE_SCHEMA } from './schema.js';

const NOW = '2026-11-05T10:00:00.000Z';
const FLOORING = (() => {
  const r = readBlock(
    readFileSync(new URL('../../../beispiele/eigene-bausteine/buero-muster.raeume-ohne-belag-1.0.0.lvbaustein.json', import.meta.url), 'utf-8'),
  );
  if (!r.ok) throw new Error(r.error);
  return r.block;
})();
const FLOORING_ID = blockIdOf(FLOORING);

/** The register of own blocks a test knows, and the catalogue hook as app-state sets it. */
function registerOwn(blockList: readonly OwnBlock[]) {
  setExtraCatalogue({
    find: (id) => {
      const b = blockList.find((x) => blockIdOf(x) === id);
      return b ? asBlockDefinition(b) : undefined;
    },
    alle: () => blockList.map(asBlockDefinition),
  });
}
const find = (id: string) => (id === FLOORING_ID ? FLOORING : undefined);

afterEach(() => setExtraCatalogue(null));

/** Raumliste → Flächengewerke → Ausgang (positions), plus the own block on rooms. */
function withOutput(): Workflow {
  let w = emptyWorkflow('Flächen');
  w = addBlock(w, 'raumliste').workflow;
  w = addBlock(w, 'flaechengewerke').workflow;
  w = addBlock(w, OUTPUT_NODE_ID, { plugs: [{ kind: 'positions' }] }).workflow;
  w = addBlock(w, FLOORING_ID).workflow;
  w = connect(w, 'raumliste', 'flaechengewerke');
  w = connect(w, 'flaechengewerke', OUTPUT_NODE_ID);
  w = connect(w, 'raumliste', FLOORING_ID, 'rooms');
  return w;
}

describe('Format lvstudio-palette/1', () => {
  it('das Schema-Dokument entspricht dem exportierten Schema', () => {
    const file = JSON.parse(readFileSync(new URL('../schema/lvstudio-palette-1.schema.json', import.meta.url), 'utf-8'));
    expect(file).toEqual(JSON.parse(JSON.stringify(PALETTE_SCHEMA)));
  });

  it('schreibt und liest eine Palette verlustfrei, mit mitgenommenem eigenem Baustein', () => {
    registerOwn([FLOORING]);
    const e = workflowEntry(emptyPalette(), withOutput(), { name: 'Flächen mit Prüfung', beschreibung: 'für Bürobauten', datum: NOW }, find);
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(e.eintrag.bausteine.map((b) => b.id)).toEqual(['buero-muster.raeume-ohne-belag']);
    const p = add(emptyPalette(), e.eintrag);
    const text = writePalette(p);
    expect(text.endsWith('\n')).toBe(true);
    const r = readPalette(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.kaputt).toEqual([]);
    expect(r.hinweise).toEqual([]);
    expect(r.palette.eintraege[0]).toEqual(p.eintraege[0]);
    // Written the same way twice: fixed key order.
    expect(writePalette(r.palette)).toBe(text);
    expect(JSON.parse(text).format).toBe(PALETTE_FORMAT);
  });

  it('a setting locked in the Baukasten travels with the workflow (3b-2), without a format step', () => {
    const w = withOutput();
    const room = w.blocks.find((b) => b.id === 'raumliste');
    if (!room) throw new Error('keine Raumliste');
    room.lockedSettings = ['files', 'name'];
    const e = workflowEntry(emptyPalette(), w, { name: 'Gesperrt', datum: NOW }, find);
    if (!e.ok) throw new Error('nicht in die Palette gelegt');
    const text = writePalette(add(emptyPalette(), e.eintrag));
    expect(JSON.parse(text).format).toBe(PALETTE_FORMAT);
    const r = readPalette(text);
    if (!r.ok) throw new Error(r.fehler);
    const readResult = r.palette.eintraege[0];
    const block = readResult?.art === 'workflow' ? readResult.inhalt.workflow.blocks.find((b) => b.id === 'raumliste') : undefined;
    expect(block?.lockedSettings).toEqual(['files', 'name']);
    // A block without a lock is written without the field.
    expect(text.match(/lockedSettings/g)?.length).toBe(1);
  });

  it('liest einen Eintrag von vor dem Formatschritt: positionen und die arten des Ausgangs unter den neuen Namen', () => {
    registerOwn([FLOORING]);
    const w = setPosition(withOutput(), 'raumliste', { x: 10, y: 20 });
    const e = workflowEntry(emptyPalette(), w, { name: 'Alt', datum: NOW }, find);
    if (!e.ok) throw new Error('kein Eintrag');
    const p = add(emptyPalette(), e.eintrag);
    const raw = JSON.parse(writePalette(p));
    const wf = raw.eintraege[0].inhalt.workflow;
    wf.positionen = wf.positions;
    delete wf.positions;
    for (const b of wf.blocks) {
      if (b.definition !== OUTPUT_NODE_ID) continue;
      b.config = { arten: b.config.plugs.map((x: { kind: string }) => x.kind) };
    }
    const old = JSON.stringify(raw);
    expect(old).toContain('"arten"');
    const r = readPalette(old);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.kaputt).toEqual([]);
    expect(r.palette.eintraege[0]).toEqual(p.eintraege[0]);
    expect(writePalette(r.palette)).toBe(writePalette(p));
  });

  it('verweigert, was keine Palette oder zu neu ist, im Ganzen', () => {
    expect(readPalette('nicht json')).toEqual({ ok: false, fehler: 'Keine Palette: kein gültiges JSON.' });
    const r = readPalette(JSON.stringify({ format: 'lvstudio-baustein/1' }));
    expect(r.ok).toBe(false);
    const fresh = readPalette(JSON.stringify({ format: 'lvstudio-palette/2', eintraege: [] }));
    expect(fresh.ok).toBe(false);
    if (!fresh.ok) expect(fresh.fehler).toContain('bis „lvstudio-palette/1“');
    expect(readPalette(JSON.stringify({ format: PALETTE_FORMAT })).ok).toBe(false);
  });

  it('migriert ab /1: die aktuelle Fassung bleibt, wie sie ist', () => {
    const m = migrate({ format: 'lvstudio-palette/1', eintraege: [] });
    expect(m).toEqual({ ok: true, roh: { format: 'lvstudio-palette/1', eintraege: [] } });
  });

  it('liest die guten Einträge und benennt jeden kaputten mit seinen Gründen', () => {
    const good = exampleEntries()[0];
    if (!good) throw new Error('kein Beispiel');
    const raw = JSON.parse(writePalette({ eintraege: [good] }));
    raw.eintraege.push(
      { id: 'x', name: 'Ohne Datum', art: 'workflow', inhalt: { workflow: { blocks: [], connections: [] } } },
      { id: 'y', name: 'Falsches Kabel', art: 'workflow', datum: '2026-11-05', inhalt: { workflow: { blocks: [{ id: 'a', definition: 'lv' }], connections: [{ from: 'a', to: 'z' }] } } },
      { id: 'z', name: 'Kaputter Baustein', art: 'workflow', datum: '2026-11-05', inhalt: { workflow: { blocks: [], connections: [] } }, bausteine: [{ format: 'lvstudio-baustein/1', id: 'a.b' }] },
      'kein Objekt',
      { id: good.id, name: 'Gleiche Kennung', art: 'phase', datum: '2026-11-05', inhalt: { phase: { id: 'vergabe', name: 'Vergabe' }, workflows: [] } },
    );
    const r = readPalette(JSON.stringify(raw));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.palette.eintraege.map((e) => e.name)).toEqual([good.name, 'Gleiche Kennung']);
    expect(r.palette.eintraege[1]?.id).toBe(`${good.id}-2`);
    expect(r.kaputt.map((k) => k.name)).toEqual(['Ohne Datum', 'Falsches Kabel', 'Kaputter Baustein', null]);
    const sentences = brokenSentences(r.kaputt);
    expect(sentences[0]).toContain('Datum fehlt');
    expect(sentences[1]).toContain('führt zu einem Baustein, den es nicht gibt');
    expect(sentences[2]).toContain('Eigener Baustein „a.b“ nicht lesbar');
    expect(sentences[3]).toBe('Eintrag 5 nicht gelesen: kein Eintrag (kein Objekt).');
    expect(r.hinweise[0]).toContain('doppelt');
  });

  it('sagt, wenn ein genutzter eigener Baustein nicht in der Datei liegt', () => {
    const e = workflowEntry(emptyPalette(), withOutput(), { name: 'Ohne Baustein', datum: NOW }, () => undefined);
    if (!e.ok) throw new Error(e.grund);
    const r = readPalette(writePalette({ eintraege: [e.eintrag] }));
    expect(r.ok && r.hinweise[0]).toContain(`${FLOORING_ID} ist nicht in der Datei`);
  });

  it('Dateiname aus dem Namen', () => {
    expect(paletteFileName('Flächen & Türen')).toBe('flaechen-tueren.lvpalette.json');
    expect(paletteFileName()).toBe('palette.lvpalette.json');
  });
});

describe('In die Palette legen', () => {
  it('ohne Namen oder ohne Bausteine nicht', () => {
    expect(workflowEntry(emptyPalette(), defaultWorkflow(), { name: ' ', datum: NOW }, find)).toEqual({ ok: false, grund: 'Ein Eintrag der Palette braucht einen Namen.' });
    expect(workflowEntry(emptyPalette(), emptyWorkflow('x'), { name: 'Leer', datum: NOW }, find).ok).toBe(false);
  });

  it('kopiert: eine spätere Änderung am Workflow ändert die Palette nicht', () => {
    const w = defaultWorkflow();
    const e = workflowEntry(emptyPalette(), w, { name: 'Raum', datum: NOW }, find);
    if (!e.ok) throw new Error(e.grund);
    (w.blocks[0] as { label?: string }).label = 'geändert';
    expect(e.eintrag.art === 'workflow' && e.eintrag.inhalt.workflow.blocks[0]?.label).toBeUndefined();
  });

  it('gleicher Name: eigene Kennung; Entfernen nimmt nur diesen Eintrag', () => {
    let p: Palette = emptyPalette();
    for (let i = 0; i < 2; i += 1) {
      const e = workflowEntry(p, defaultWorkflow(), { name: 'Raum', datum: NOW }, find);
      if (!e.ok) throw new Error(e.grund);
      p = add(p, e.eintrag);
    }
    expect(p.eintraege.map((e) => e.id)).toEqual(['raum', 'raum-2']);
    expect(remove(p, 'raum').eintraege.map((e) => e.id)).toEqual(['raum-2']);
  });

  it('eine Phase nimmt die Workflows ihrer Spuren für ein Gewerk mit', () => {
    const stack = createStack({ name: 'P', template: '2d', trades: ['Bodenbelag', 'Maler'], now: NOW });
    const e = phaseEntry(emptyPalette(), stack, 'lv-erstellung', 'bodenbelag', { name: '', datum: NOW }, find);
    if (!e.ok) throw new Error(e.grund);
    expect(e.eintrag.name).toBe('LV-Erstellung');
    if (e.eintrag.art !== 'phase') throw new Error('Art');
    const { workflows } = e.eintrag.inhalt;
    const tracks = stack.tracks.filter((s) => s.trade === 'bodenbelag' && workflows.some((w) => w.art === s.phase));
    expect(workflows.length).toBe(tracks.length);
    expect(workflows.length).toBeGreaterThan(0);
    expect(phaseEntry(emptyPalette(), stack, 'gibt-es-nicht', null, { name: '', datum: NOW }, find).ok).toBe(false);
  });

  it('eigene Bausteine auch aus Workflow-Knoten', () => {
    const inner = withOutput();
    const outer = { ...emptyWorkflow('a'), blocks: [{ id: 'workflow', definition: WORKFLOW_NODE_ID, config: { workflow: inner } }] };
    expect(ownBlocksIn([outer], find)).toEqual([FLOORING]);
  });

  it('eine geladene Datei verdoppelt nichts', () => {
    const [a, b] = exampleEntries();
    if (!a || !b) throw new Error('Beispiele');
    const p = add(emptyPalette(), a);
    const r = merge(p, [a, b]);
    expect(r.schonDa).toEqual([a.name]);
    expect(r.dazu).toEqual([b.name]);
    expect(r.palette.eintraege).toHaveLength(2);
  });
});

describe('Aus der Palette einsetzen', () => {
  it('ein Workflow mit Ausgang wird ein Workflow-Knoten mit dessen Anschlüssen', () => {
    registerOwn([FLOORING]);
    const target = defaultWorkflow();
    const source = withOutput();
    const r = insertWorkflow(target, { id: 'flaechen', name: 'Flächen', inhalt: { workflow: source } });
    expect(r.meldungen).toEqual([]);
    expect(r.knotenId).toBe('workflow');
    expect(r.schnittstelle).toEqual({ eingaenge: [], ausgaenge: ['positions'], hat: true });
    expect(interfaceSentence(r.schnittstelle)).toBe('Positionen heraus.');
    const nodeEntry = r.workflow.blocks.find((b) => b.id === r.knotenId);
    if (!nodeEntry) throw new Error('Knoten');
    expect(nodeEntry.label).toBe('Flächen');
    expect(definitionOf(nodeEntry)?.outputs).toEqual(['positions']);
    expect(innerWorkflow(nodeEntry)?.connections).toHaveLength(3);
    // The rest of the target is untouched, no outer wire is guessed.
    expect(r.workflow.connections).toEqual(target.connections);
  });

  it('ohne Ausgang: ohne äußere Anschlüsse, und es läuft trotzdem durch dieselbe Bahn', async () => {
    const r = insertWorkflow(emptyWorkflow('Workflow'), { id: 'raum', name: 'Vom Raum zum LV', inhalt: { workflow: defaultWorkflow() } });
    expect(r.schnittstelle).toEqual({ eingaenge: [], ausgaenge: [], hat: false });
    expect(interfaceSentence(r.schnittstelle)).toContain('ohne äußere Anschlüsse');
    const nodeEntry = r.workflow.blocks[0];
    if (!nodeEntry) throw new Error('Knoten');
    expect(definitionOf(nodeEntry)?.inputs).toEqual([]);
    expect(definitionOf(nodeEntry)?.outputs).toEqual([]);
    const ran: string[] = [];
    const on = (id: string, out: Record<string, unknown[]>) => async () => {
      ran.push(id);
      return out;
    };
    const report = await runWorkflow(r.workflow, {
      raumliste: on('raumliste', { rooms: [{}] }),
      flaechengewerke: on('flaechengewerke', { positions: [{}] }),
      lv: on('lv', { lv: ['LV'] }),
    });
    expect(ran).toEqual(['raumliste', 'flaechengewerke', 'lv']);
    expect(report.ran).toEqual(['workflow/raumliste', 'workflow/flaechengewerke', 'workflow/lv']);
  });

  it('vergibt Kennungen neu und benennt, was beim Empfänger nicht passt', () => {
    const foreign: Workflow = {
      id: 'x',
      name: 'Fremd',
      blocks: [
        { id: 'A1', definition: 'raumliste', config: {} },
        { id: 'B7', definition: 'lv', config: {} },
        { id: 'C', definition: 'gibt-es-hier-nicht', config: {} },
      ],
      connections: [
        { from: 'A1', to: 'B7', fromPort: 'rooms', toPort: 'rooms' },
        { from: 'A1', to: 'C', fromPort: 'rooms', toPort: 'rooms' },
      ],
      positions: { A1: { x: 10, y: 20 }, weg: { x: 1, y: 1 } },
    };
    const r = fitWorkflow(foreign);
    expect(r.workflow.blocks.map((b) => b.id)).toEqual(['raumliste', 'lv', 'gibt-es-hier-nicht']);
    expect(r.workflow.connections).toEqual([]);
    expect(r.workflow.positions).toEqual({ raumliste: { x: 10, y: 20 } });
    expect(r.meldungen).toHaveLength(3);
    expect(r.meldungen[0]).toContain('„gibt-es-hier-nicht“ (gibt-es-hier-nicht) ist hier nicht im Baukasten');
    expect(r.meldungen[1]).toContain('Kabel „Raumliste“ → „Leistungsverzeichnis“ (Räume) nicht gelegt');
    expect(r.meldungen[2]).toContain('Baustein ist im Baukasten nicht bekannt');
  });

  it('ein Kabel älterer Dateien ohne Datenart bekommt sie beim Empfänger', () => {
    const old = { ...defaultWorkflow(), connections: [{ from: 'raumliste', to: 'flaechengewerke' }] } as unknown as Workflow;
    const r = fitWorkflow(old);
    expect(r.workflow.connections).toEqual([{ from: 'raumliste', to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' }]);
  });

  it('ein Workflow mit eigenem Baustein, dessen Definition fehlt: der Baustein bleibt, das Kabel wird benannt', () => {
    const r = fitWorkflow(withOutput());
    expect(blockById(FLOORING_ID)).toBeUndefined();
    expect(r.workflow.blocks.some((b) => b.definition === FLOORING_ID)).toBe(true);
    expect(r.meldungen.some((m) => m.includes('nicht im Baukasten'))).toBe(true);
  });

  it('eine Phase wird zu neuen Spuren über addSpur, mit Protokollzeile', () => {
    const source = createStack({ name: 'Quelle', template: '2d', trades: ['Bodenbelag'], now: NOW });
    const e = phaseEntry(emptyPalette(), source, 'vergabe', 'bodenbelag', { name: 'Vergabe Standard', datum: NOW }, find);
    if (!e.ok || e.eintrag.art !== 'phase') throw new Error('Eintrag');
    const target = createStack({ name: 'Ziel', template: '2d', trades: ['Maler'], now: NOW });
    const before = target.tracks.length;
    const r = insertPhase(target, e.eintrag, 'maler', { now: NOW });
    if (!r.ok) throw new Error(r.reason);
    expect(r.spuren.length).toBe(e.eintrag.inhalt.workflows.length);
    expect(r.stack.tracks.length).toBe(before + r.spuren.length);
    for (const id of r.spuren) expect(r.stack.tracks.find((s) => s.id === id)?.trade).toBe('maler');
    expect(r.stack.log.at(-1)?.what).toContain('Aus der Palette eingesetzt: Phase „Vergabe Standard“');
    // The log only grows.
    expect(r.stack.log.slice(0, target.log.length)).toEqual(target.log);
  });

  it('eine Phase, die das Projekt nicht hat, wird angelegt; ohne Gewerk bleibt ein Gewerk-Workflow draußen und wird genannt', () => {
    const target = createStack({ name: 'Ziel', template: '2d', trades: ['Maler'], now: NOW });
    const entry = {
      name: 'Planung',
      inhalt: {
        phase: { id: 'planung', name: 'Planung' },
        workflows: [
          { art: 'mengen' as const, name: 'Mengen', workflow: defaultWorkflow() },
          { art: 'grundlagen' as const, name: 'Grundlagen 2', workflow: emptyWorkflow('g') },
        ],
      },
    };
    const r = insertPhase(target, entry, null, { now: NOW });
    if (!r.ok) throw new Error(r.reason);
    expect(phasesOf(r.stack).map((p) => p.name)).toContain('Planung');
    // through phaseAnlegen: the wished id is kept, the log says so
    expect(phasesOf(r.stack).find((p) => p.name === 'Planung')?.id).toBe('planung');
    expect(r.stack.log.some((l) => l.what === 'Phase „Planung“ angelegt')).toBe(true);
    expect(r.spuren).toHaveLength(1);
    expect(r.meldungen.some((m) => m.includes('„Mengen“ gehört zu einem Gewerk'))).toBe(true);
    // The new Spur stands in the phase that was put in, not in the phase of its kind
    const fresh = r.stack.tracks.find((s) => s.id === r.spuren[0]);
    expect(fresh?.phaseId).toBe('planung');
    expect(workflowsOfPhase(r.stack, 'planung').map((s) => s.name)).toEqual(['Grundlagen 2']);
    expect(r.stack.log.some((l) => l.what.startsWith('Workflow „Grundlagen 2“ der Phase „Planung“ zugeordnet'))).toBe(true);
    expect(insertPhase(target, entry, 'gibt-es-nicht', { now: NOW }).ok).toBe(false);
  });
});

describe('Beispiele', () => {
  it('laufen alle ohne Meldung durch das Einpassen und haben Kennungen „beispiel:…“', () => {
    for (const b of exampleEntries()) {
      expect(b.id.startsWith('beispiel:')).toBe(true);
      if (b.art !== 'workflow') throw new Error('Art');
      expect(fitWorkflow(b.inhalt.workflow).meldungen).toEqual([]);
    }
    const withPart = exampleEntries().find((b) => b.id === 'beispiel:raum-positionen');
    expect(withPart?.art === 'workflow' && interfaceOf(withPart.inhalt.workflow).ausgaenge).toEqual(['positions']);
  });
});
