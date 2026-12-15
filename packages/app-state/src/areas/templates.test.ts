// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { quantityMissing } from '@lv-studio/lv-model';
import { blockById } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { projectWithWorkState } from '../work-state.js';
import { blockInsert } from '../kette.js';
import { useStore } from '../store.js';
import { LIBRARY_KEY } from './templates.js';

/** The Fremd-LV's titles 01 and 03 become 01 and 02, renumbered. */
const PLAN = {
  quellMaske: '01.0010',
  zielMaske: '1.01.0010',
  titel: [
    { von: '01', nach: '01' },
    { von: '03', nach: '02' },
  ],
  nummerierung: { art: 'schritt' as const },
};

const bytes = (path: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new NodeURL(`../../../../beispiele/${path}`, import.meta.url))),
  );
const text = (path: string) => new TextDecoder().decode(bytes(path));
const GLASS = 'atelierhaus-glashuette';
const OFFICE = {
  name: '02_Eigenes-Standard-LV_Maler.X81',
  inhalt: bytes(`${GLASS}/02_Eigenes-Standard-LV_Maler.X81`),
};
const FOREIGN = {
  name: '03_Fremd-LV_Bodenbelag_Glashuette.X81',
  text: text(`${GLASS}/03_Fremd-LV_Bodenbelag_Glashuette.X81`),
};
const s = () => useStore.getState();

beforeEach(() => {
  s().newProject();
});

describe('Vorlagenbibliothek', () => {
  it('keeps the library outside the project, in its own storage key, and exports it', () => {
    const r = s().libraryImportGaeb(OFFICE, { trade: 'Maler' });
    expect(r.ok).toBe(true);
    const n = s().library.eintraege.length;
    expect(n).toBeGreaterThan(0);
    expect(localStorage.getItem(LIBRARY_KEY)).toContain('lvstudio-bibliothek/1');
    // Same file again: nothing new.
    s().libraryImportGaeb(OFFICE, { trade: 'Maler' });
    expect(s().library.eintraege.length).toBe(n);
    // Not in the project file.
    const project = projectWithWorkState(s());
    expect(JSON.stringify(project)).not.toContain('lvstudio-bibliothek');
    // A new project keeps the own library.
    s().newProject();
    expect(s().library.eintraege.length).toBe(n);
    // Export → read back.
    const file = s().libraryFile();
    expect(s().libraryRead(file.text).ok).toBe(true);
    expect(s().libraryRead('{"format":"lvstudio-bibliothek/9","eintraege":[]}').ok).toBe(
      false,
    );
    expect(s().libraryXlsx().bytes.length).toBeGreaterThan(100);
    expect(s().librarySearch('Wand').length).toBeGreaterThan(0);
  });

  it('„Übernehmen“ runs entries chosen from the library as proposals without quantity or price into the LV', async () => {
    // KA2.7: the Vorlagenbibliothek is in the Eigene Einstellungen; „Übernehmen“ chooses from it (was the block VLB).
    s().libraryImportGaeb(OFFICE, { trade: 'Maler' });
    const entry = s().library.eintraege.at(-1)?.id as string;
    useStore.setState({ workflow: { id: 'w', name: 't', blocks: [], connections: [] } });
    let wf = blockInsert(s().workflow, 'lv').workflow;
    const r = blockInsert(wf, 'uebernehmen-bewerten');
    wf = r.workflow;
    useStore.setState({ workflow: wf });
    // One wire per kind both share: positions, and the text block beside them.
    expect(wf.connections).toEqual([
      { from: r.instanceId, to: 'lv', fromPort: 'positions', toPort: 'positions' },
      { from: r.instanceId, to: 'lv', fromPort: 'text', toPort: 'text' },
    ]);
    await s().generateLv();
    expect(s().runReport?.skipped.find((x) => x.id === r.instanceId)?.reason).toContain(
      'keine Vorlage aus der Vorlagenbibliothek gewählt',
    );
    s().setBlockConfig(r.instanceId, { eintraege: [entry] });
    await s().generateLv();
    const ps = s().project?.positions ?? [];
    expect(ps.length).toBeGreaterThan(5);
    expect(ps.every((p) => quantityMissing(p) && p.unitPrice === null)).toBe(true);
    expect(s().moduleResults.bibliotheksVorschlaege).toHaveLength(1);
    // An entry no longer in the library is reported, never left out silently.
    s().setBlockConfig(r.instanceId, { eintraege: [entry, 'weg'] });
    await s().generateLv();
    expect(s().runReport?.skipped.find((x) => x.id === r.instanceId)?.reason).toContain('„weg“ ist nicht (mehr) in der Bibliothek');
  });

  it('the retired block „Vorlagenbibliothek“ is not offered, and in a project that has it still runs', async () => {
    expect(s().addBlockToWorkflow('vorlagenbibliothek')).toContain('wird nicht mehr angeboten');
    s().libraryImportGaeb(OFFICE, { trade: 'Maler' });
    const entry = s().library.eintraege.at(-1)?.id as string;
    useStore.setState({ workflow: { id: 'w', name: 't', blocks: [], connections: [] } });
    const r = blockInsert(blockInsert(s().workflow, 'lv').workflow, 'vorlagenbibliothek');
    useStore.setState({ workflow: r.workflow });
    s().setBlockConfig(r.instanceId, { eintraege: [entry] });
    await s().generateLv();
    expect(s().moduleResults.bibliotheksVorschlaege).toHaveLength(1);
  });

  it('inserts an entry through core with log and one undo step', () => {
    s().libraryImportGaeb(OFFICE, { trade: 'Maler' });
    s().insertTitle(0, 'Vorarbeiten');
    const title = s().project?.titles[0]?.key as string;
    const entry = s().library.eintraege.at(-1)?.id as string;
    const before = s().project?.positions.length ?? 0;
    const r = s().fromLibraryInsert(entry, { target: { title: title } });
    expect(r.ok).toBe(true);
    const created = s().project?.positions.length ?? 0;
    expect(created).toBeGreaterThan(before);
    expect(s().project?.log.some((l) => /aus Bibliothek/.test(l.text))).toBe(true);
    expect(s().undoLv().ok).toBe(true);
    expect(s().project?.positions.length).toBe(before);
  });
});

describe('STLB-Bau (struck 29 Oct 2026)', () => {
  it('is no block any more; an old chain that still has it says so instead of running', () => {
    expect(blockById('stlb-bau')).toBeUndefined();
  });
});

describe('LV-Morph', () => {
  it('previews in the run, applies as one undo step, writes the OZ map', async () => {
    await s().importGaebFile(FOREIGN, 'lv');
    // The LV read from GAEB is the chain (as the demo's „LV aus Vorlage").
    useStore.setState({
      workflow: {
        id: 'w',
        name: 't',
        blocks: [{ id: 'lv', definition: 'lv', config: {} }],
        connections: [],
      },
    });
    const before = s().project?.positions.map((p) => p.oz) ?? [];
    const id = s().morphPlanSet(null, PLAN);
    await s().generateLv();
    const m = s().moduleResults.morphVorschauen[0];
    expect(s().runReport?.skipped.find((x) => x.id === id)?.reason).toBeUndefined();
    expect(m?.block).toBe(id);
    // Preview only: nothing changed.
    expect(s().project?.positions.map((p) => p.oz)).toEqual(before);
    expect(m?.vorschau.ozGeaendert).toBeGreaterThan(0);
    expect(s().morphAssignmentFile('csv')?.content).toContain('lvstudio-oz-zuordnung/1');
    const r = s().morphApply(id);
    expect(r.ok).toBe(true);
    expect(s().project?.titles.map((t) => t.key)).toContain('1.02');
    expect(s().project?.log.some((l) => l.text.includes('LV umgebaut'))).toBe(true);
    expect(s().undoLv().ok).toBe(true);
    expect(s().project?.positions.map((p) => p.oz)).toEqual(before);
  });

  it('refuses without a plan', async () => {
    await s().importGaebFile(FOREIGN, 'lv');
    const r = blockInsert(s().workflow, 'lv-morph');
    useStore.setState({ workflow: r.workflow });
    expect(s().morphApply(r.instanceId).ok).toBe(false);
  });
});
