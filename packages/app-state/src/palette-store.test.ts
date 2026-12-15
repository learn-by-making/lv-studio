// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBlock, blockIdOf } from '@lv-studio/eigene-bausteine';
import { emptyPalette, readPalette, writePalette } from '@lv-studio/palette';
import { phasesOf, workflowsOfPhase } from '@lv-studio/stapel';
import { addBlock, changeWorkflowAtPath, definitionOf, innerWorkflow, isBuilt, WORKFLOW_NODE_ID, workflowAtPath } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { ownBlocksSave, ownLibraryForget } from './own-blocks/own-blocks.js';
import { PALETTE_KEY, paletteFromStorage, paletteForget, usePalette } from './palette-store.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const COVERING = (() => {
  const r = readBlock(
    readFileSync(join(__dirname, '../../../beispiele/eigene-bausteine/buero-muster.raeume-ohne-belag-1.0.0.lvbaustein.json'), 'utf-8'),
  );
  if (!r.ok) throw new Error(r.error);
  return r.block;
})();

let clock = 0;
beforeEach(() => {
  clock = 0;
  paletteForget();
  ownLibraryForget();
  usePalette.setState({ palette: emptyPalette(), message: null });
  useStore.setState({ ownBlockLibrary: [], ownBlocksProject: [] });
  useStack.setState({
    stack: null,
    activeTrack: null,
    loaded: null,
    message: null,
    now: () => `2026-11-05T10:00:${String(clock++).padStart(2, '0')}.000Z`,
  });
  useStore.getState().newProject();
  useStack.getState().newProject('2d', 'Bürohaus Lindenhof', ['Bodenbelag', 'Maler']);
});

const pal = () => usePalette.getState();
const engine = () => useStore.getState();

describe('Palette im Browser', () => {
  it('legt den Workflow der Spur hinein, merkt sie unter eigenem Schlüssel, nicht im Projekt', () => {
    const r = pal().workflowHineinlegen({ name: 'Flächen Bodenbelag', description: 'mit Türliste' });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('liegt in der Palette');
    expect(r.messages[0]).toContain('ohne äußere Anschlüsse');
    const remembered = localStorage.getItem(PALETTE_KEY);
    expect(remembered).not.toBeNull();
    const read = readPalette(remembered ?? '');
    expect(read.ok && read.palette.eintraege.map((e) => e.name)).toEqual(['Flächen Bodenbelag']);
    expect(paletteFromStorage().palette.eintraege).toHaveLength(1);
    // The project file knows nothing of the palette.
    expect(useStack.getState().saveStack()).not.toContain('Flächen Bodenbelag');
  });

  it('ohne Speicher lebt sie für die Sitzung', () => {
    const real = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true });
    try {
      pal().workflowHineinlegen({ name: 'Sitzung' });
      expect(paletteFromStorage().palette.eintraege.map((e) => e.name)).toEqual(['Sitzung']);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { value: real, configurable: true });
    }
  });

  it('setzt einen Workflow als Workflow-Knoten in die offene Spur, mit Protokoll', () => {
    // The Bausteine of one Workflow go in; a Workflow node stands only beside the others (Q40, NE16.7).
    const inner = engine().workflow.blocks[0]?.id ?? '';
    engine().kitIn(inner);
    const size = workflowAtPath(engine().workflow, [inner]).blocks.length;
    pal().workflowHineinlegen({ name: 'Flächen' });
    engine().kitOut(0);
    const id = pal().palette.eintraege[0]?.id ?? '';
    const before = engine().workflow.blocks.length;
    const logBefore = useStack.getState().stack?.log.length ?? 0;
    const r = pal().insert(id);
    expect(r.ok).toBe(true);
    expect(r.messages).toEqual([]);
    const wf = engine().workflow;
    expect(wf.blocks).toHaveLength(before + 1);
    const node = wf.blocks.at(-1);
    expect(node?.definition).toBe(WORKFLOW_NODE_ID);
    expect(node?.label).toBe('Flächen');
    expect(innerWorkflow(node ?? { id: '', definition: '', config: {} })?.blocks).toHaveLength(size);
    expect(engine().project?.log.at(-1)?.text).toContain('Aus der Palette eingesetzt: Workflow „Flächen“');
    const log = useStack.getState().stack?.log ?? [];
    expect(log.length).toBe(logBefore + 1);
    expect(log.at(-1)?.what).toContain('Aus der Palette eingesetzt');
  });

  it('nimmt eigene Bausteine mit; beim Empfänger laufen sie aus der Projektkopie, die Spur trägt sie weiter', () => {
    useStore.setState({ ownBlockLibrary: [COVERING] });
    // The own block inside one Workflow, and that Workflow's Bausteine into the palette (Q40: no Workflow in a Workflow).
    const inner = engine().workflow.blocks[0]?.id ?? '';
    const wf = changeWorkflowAtPath(engine().workflow, [inner], (w) => addBlock(w, blockIdOf(COVERING)).workflow);
    useStore.setState({ workflow: wf });
    engine().kitIn(inner);
    pal().workflowHineinlegen({ name: 'Mit Prüfung' });
    engine().kitOut(0);
    const file = pal().asFile(pal().palette.eintraege[0]?.id);
    expect(file?.name).toBe('mit-pruefung.lvpalette.json');
    expect(file?.content).toContain('"format": "lvstudio-baustein/1"');

    // Another computer: no library, empty palette; the file is loaded and put in.
    useStore.setState({ ownBlockLibrary: [], ownBlocksProject: [] });
    usePalette.setState({ palette: emptyPalette() });
    const loaded = pal().fileLoad(file?.content ?? '');
    expect(loaded.ok).toBe(true);
    const r = pal().insert(pal().palette.eintraege[0]?.id ?? '');
    expect(r.messages.some((m) => m.includes('kam aus der Palette mit'))).toBe(true);
    const node = engine().workflow.blocks.at(-1);
    const inside = node ? innerWorkflow(node) : null;
    const own = inside?.blocks.find((b) => b.definition === blockIdOf(COVERING));
    const ownDef = own ? definitionOf(own) : undefined;
    expect(ownDef && isBuilt(ownDef)).toBe(true);
    expect(ownBlocksSave(engine())?.map((b) => b.id)).toEqual([COVERING.id]);
  });

  it('eine Phase hinein und in ein anderes Gewerk wieder heraus: die LV-Erstellung bekommt ihre Workflows nebeneinander, Protokoll', () => {
    const r = pal().phaseHineinlegen('lv-erstellung', {});
    expect(r.ok).toBe(true);
    const e = pal().palette.eintraege[0];
    expect(e?.art).toBe('phase');
    useStack.getState().setActiveTrade('maler');
    useStack.getState().openTrack('grundlagen');
    const before = useStack.getState().stack?.tracks.find((t) => t.id === 'maler/lv-erstellung')?.workflow.blocks.length ?? 0;
    const a = pal().insert(e?.id ?? '');
    expect(a.ok).toBe(true);
    const stack = useStack.getState().stack;
    // lvprojekt/4: one LV-Erstellung per Gewerk; the palette's LV workflow joins it as a node.
    expect(stack?.tracks.filter((t) => t.trade === 'maler' && t.phase === 'lv-erstellung')).toHaveLength(1);
    // Q40 (NE16.7): the palette's LV-Erstellung holds Workflows; they stand beside the others, never in one node.
    const after = stack?.tracks.find((t) => t.id === 'maler/lv-erstellung')?.workflow.blocks ?? [];
    expect(after.length).toBe(before * 2);
    expect(after.some((b) => (innerWorkflow(b)?.blocks ?? []).some((x) => x.definition === WORKFLOW_NODE_ID))).toBe(false);
    expect(stack?.log.at(-1)?.what).toContain('Aus der Palette eingesetzt: Phase „Ausschreibung“');
    expect(phasesOf(stack ?? { phases: [] }).map((p) => p.id)).toContain('lv-erstellung');
    expect(a.messages.some((m) => m.includes('neben den anderen, nicht in einem Workflow'))).toBe(true);
  });

  it('eine Phase, die das Projekt nicht hat, eingesetzt: angelegt; ein Workflow der LV-Arbeit geht trotzdem in die LV-Erstellung', () => {
    expect(pal().phaseHineinlegen('lv-erstellung', { name: 'Kostenschätzung' }).ok).toBe(true);
    const e = pal().palette.eintraege[0];
    if (e?.art !== 'phase') throw new Error('Art');
    // as if it came from another office's project, where the phase is called so
    usePalette.setState({ palette: { ...pal().palette, eintraege: [{ ...e, inhalt: { ...e.inhalt, phase: { id: 'kostenschaetzung', name: 'Kostenschätzung' } } }] } });
    useStack.getState().setActiveTrade('maler');
    useStack.getState().openTrack('grundlagen');
    const a = pal().insert(e.id);
    expect(a.ok).toBe(true);
    const stack = useStack.getState().stack;
    if (!stack) throw new Error('kein Projekt');
    expect(phasesOf(stack).find((p) => p.id === 'kostenschaetzung')?.name).toBe('Kostenschätzung');
    expect(workflowsOfPhase(stack, 'kostenschaetzung')).toEqual([]);
    expect(stack.tracks.filter((t) => t.trade === 'maler' && t.phase === 'lv-erstellung')).toHaveLength(1);
  });

  it('Datei laden: keine Palette wird abgelehnt, Doppeltes nicht verdoppelt, Kaputtes benannt', () => {
    expect(pal().fileLoad('{}').ok).toBe(false);
    pal().workflowHineinlegen({ name: 'A' });
    const file = pal().asFile() ?? { name: '', content: '' };
    expect(file.name).toBe('palette.lvpalette.json');
    const still = pal().fileLoad(file.content);
    expect(still.text).toBe('Nichts Neues: alles schon in der Palette.');
    const raw = JSON.parse(file.content);
    raw.eintraege.push({ id: 'k', name: 'Kaputt', art: 'workflow', datum: 'gestern', inhalt: {} });
    const r = pal().fileLoad(JSON.stringify(raw));
    expect(r.messages.some((m) => m.startsWith('„Kaputt“ nicht gelesen'))).toBe(true);
    expect(pal().palette.eintraege).toHaveLength(1);
  });

  it('Beispiele: einsetzbar, nicht entfernbar', () => {
    const b = pal().examples()[3];
    expect(b?.id).toBe('beispiel:raum-positionen');
    const r = pal().insert(b?.id ?? '');
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Positionen heraus');
    expect(pal().remove(b?.id ?? '').ok).toBe(false);
  });

  it('Entfernen nimmt den Eintrag aus Palette und Speicher', () => {
    pal().workflowHineinlegen({ name: 'Weg' });
    const id = pal().palette.eintraege[0]?.id ?? '';
    expect(pal().remove(id).ok).toBe(true);
    expect(paletteFromStorage().palette.eintraege).toEqual([]);
    expect(writePalette(pal().palette)).toContain('"eintraege": []');
  });

  it('ein Eintrag, der nur Workflows hält, setzt sie neben die anderen, nie in einen Workflow (Q40, NE16.7)', () => {
    pal().workflowHineinlegen({ name: 'Alle Workflows' });
    const id = pal().palette.eintraege[0]?.id ?? '';
    const before = engine().workflow.blocks;
    const r = pal().insert(id);
    expect(r.ok).toBe(true);
    const after = engine().workflow.blocks;
    expect(after).toHaveLength(before.length * 2);
    expect(after.every((b) => b.definition === WORKFLOW_NODE_ID)).toBe(true);
    expect(after.some((b) => (innerWorkflow(b)?.blocks ?? []).some((x) => x.definition === WORKFLOW_NODE_ID))).toBe(false);
    expect(r.messages.some((m) => m.includes('ein Workflow enthält keine Workflows'))).toBe(true);
    // Inside a Workflow nothing goes in that would make a Workflow node there.
    engine().kitIn(after[0]?.id ?? '');
    const refused = pal().insert(id);
    expect(refused.ok).toBe(false);
  });
});
