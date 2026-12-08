// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { importGaeb } from '@lv-studio/gaeb';
import { longTextOf } from '@lv-studio/lv-model';
import { runWorkflow, type Workflow } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildRunners, type RunnerContext } from '../runners.js';
import { moduleResultsOf } from '../module-results.js';
import { outputsFromRun } from '../output.js';
import { useStore } from '../store.js';
import { OWN_LISTS_KEY, ownListsFromText, ownListsLoad } from './quality.js';

const NAME = '01_LV_Trockenbau_Nordtor.X83';
const TEXT = readFileSync(
  fileURLToPath(new NodeURL(`../../../../beispiele/feuerwache-nordtor/${NAME}`, import.meta.url)),
  'utf8',
);
const LV = importGaeb(TEXT, NAME);

const s = () => useStore.getState();

function chain(defs: string[]): Workflow {
  return {
    id: 'w',
    name: 't',
    blocks: defs.map((d) => ({ id: d, definition: d, config: {} })),
    connections: [],
  };
}

function context(state: Record<string, unknown> = {}): RunnerContext {
  return {
    existing: LV.positions,
    existingTitles: LV.titles,
    trade: 'Trockenbau',
    lvName: 'Trockenbau',
    state: () => ({
      ownStandards: [],
      ownAncillaryServices: [],
      moduleResults: { leitfabrikate: [] },
      ...state,
    }),
  } as unknown as RunnerContext;
}

beforeEach(() => {
  localStorage.clear();
  s().newProject();
  useStore.setState({ ownStandards: [], ownAncillaryServices: [] });
});

describe('Qualität runners', () => {
  it('reports in one report and keeps „nicht geprüft" apart from „nichts gefunden"', async () => {
    // KA2.4: „LV ausgeben“ (was „Tabelle schreiben“) with Excel, Excel priced and Word ticked.
    const w = chain(['lv-qualitaet', 'normverweise', 'lv-ausgeben']);
    const r = await runWorkflow(
      {
        ...w,
        blocks: w.blocks.map((b) =>
          b.id === 'lv-ausgeben' ? { ...b, config: { formats: ['excel-lv', 'excel-lv-preise', 'word-lv'] } } : b,
        ),
      },
      buildRunners(context()),
    );
    expect(r.skipped).toEqual([]);
    const e = moduleResultsOf(r.outputs, r.ran);
    const q = e.qualitaetsberichte[0];
    expect(q?.findings).toBe(q?.bericht.befunde);
    // No own lists: Nebenleistungen and the list checks did not run, and say why.
    expect(q?.bericht.notRun.some((n) => n.check === 'nebenleistungFehlt')).toBe(true);
    expect(e.normpruefungen[0]?.mitListe).toBe(false);
    expect(e.normpruefungen[0]?.pruefung.notRun.length).toBeGreaterThan(0);
    // Every finding carries its numbers.
    for (const b of q?.findings ?? []) expect(b.evidence.length).toBeGreaterThan(0);
    // One prepared file per ticked format, from the open LV; nothing written by the run.
    const prepared = outputsFromRun(r.outputs.get('lv-ausgeben')?.list, 'lv-ausgeben');
    expect(prepared.map((x) => x.format)).toEqual(['excel-lv', 'excel-lv-preise', 'word-lv']);
    expect(prepared.every((x) => x.lock === null && (x.lv?.positions.length ?? 0) > 0)).toBe(true);
  });

  it('runs the list checks once the own settings have a Normenliste', async () => {
    const r = await runWorkflow(
      chain(['normverweise']),
      buildRunners(context({ ownStandards: [{ norm: 'DIN 18340', ausgabeGueltig: '2019-09' }] })),
    );
    const n = moduleResultsOf(r.outputs, r.ran).normpruefungen[0];
    expect(n?.mitListe).toBe(true);
    expect(n?.pruefung.ran.length).toBeGreaterThan(1);
  });

  it('refuses an empty LV', async () => {
    const r = await runWorkflow(
      chain(['lv-qualitaet']),
      buildRunners({ existing: [] } as unknown as RunnerContext),
    );
    expect(r.skipped[0]?.reason).toBe('Kein LV angekommen.');
  });
});

describe('Qualität in the store', () => {
  it('writes Excel and Word from the open LV, never GAEB', async () => {
    expect(s().exportExcelLv()).toBeNull();
    await s().importGaebFile({ name: NAME, text: TEXT }, 'lv');
    const x = s().exportExcelLv();
    expect(x?.name.endsWith('.xlsx')).toBe(true);
    expect([x?.bytes[0], x?.bytes[1]]).toEqual([0x50, 0x4b]);
    expect(s().exportExcelLv({ prices: true })?.name).toMatch(/bepreist\.xlsx$/);
    const w = s().exportWordLv();
    expect(w?.name.endsWith('.docx')).toBe(true);
    expect([w?.bytes[0], w?.bytes[1]]).toEqual([0x50, 0x4b]);
  });

  it('recognises GAEB 90/2000 on drop and refuses to read it', async () => {
    expect(s().formatHint('alt.D83', 'irgendwas')).toMatch(/GAEB 90.*nicht frei verfügbar/);
    expect(s().formatHint('alt.P83', 'irgendwas')).toMatch(/GAEB 2000/);
    expect(s().formatHint(NAME, TEXT)).toBeNull();
    const r = await s().importGaebFile({ name: 'alt.D83', text: 'irgendwas' }, 'lv');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toMatch(/GAEB 90/);
  });

  it('inserts a Normverweis as a manual value with reason, log line and undo step', async () => {
    await s().importGaebFile({ name: NAME, text: TEXT }, 'lv');
    const p = s().project?.positions[0];
    const steps = s().project?.history?.undo.length ?? 0;
    expect(s().standardReferenceInsertIn(p?.key as string, 'Kein Verweis').ok).toBe(false);
    const r = s().standardReferenceInsertIn(p?.key as string, 'DIN 18340:2019-09');
    expect(r.ok).toBe(true);
    const created = s().project?.positions.find((x) => x.key === p?.key);
    expect(created && longTextOf(created)).toContain('DIN 18340:2019-09');
    expect(created?.overrides.longText?.reason).toBe('Normverweis eingefügt: DIN 18340:2019-09');
    expect(s().project?.log.some((l) => l.text.includes('Normverweis eingefügt'))).toBe(true);
    expect(s().project?.history?.undo.length ?? 0).toBeGreaterThan(steps);
  });

  it('keeps the own lists in the app storage and as a file; a broken row refuses the file', () => {
    s().setOwnStandards([{ norm: 'DIN 18340', ausgabeGueltig: '2019-09' }]);
    expect(localStorage.getItem(OWN_LISTS_KEY)).toContain('DIN 18340');
    expect(ownListsLoad().standards).toHaveLength(1);
    const file = s().ownListsFile();
    s().setOwnStandards([]);
    expect(s().ownListsRead(file.text).ok).toBe(true);
    expect(s().ownStandards).toEqual([{ norm: 'DIN 18340', ausgabeGueltig: '2019-09' }]);
    // Own settings: a new project does not clear them.
    s().newProject();
    expect(s().ownStandards).toHaveLength(1);
    const broken = ownListsFromText(
      JSON.stringify({
        format: 'lvstudio-buero-listen/1',
        normen: [{ norm: 'Quatsch', ausgabeGueltig: null }],
      }),
    );
    expect(broken.ok).toBe(false);
    expect(ownListsFromText(JSON.stringify({ format: 'lvstudio-buero-listen/2' })).ok).toBe(
      false,
    );
  });

  it('reads the lists under their names before 05.11.2026 (file and storage key)', () => {
    const old = JSON.stringify({ format: 'lvstudio-buero-listen/1', normen: [{ norm: 'DIN 18363', ausgabeGueltig: '2019-09' }], nebenleistungen: [] });
    expect(ownListsFromText(old).ok).toBe(true);
    localStorage.removeItem(OWN_LISTS_KEY);
    localStorage.setItem('lv-studio:buero-listen', old);
    expect(ownListsLoad().standards[0]?.norm).toBe('DIN 18363');
    expect(s().ownListsFile().text).toContain('lvstudio-eigene-listen/1');
  });

  it('writes the lists under their English names and reads both (format step)', () => {
    s().setOwnStandards([{ norm: 'DIN 18340', ausgabeGueltig: '2019-09' }]);
    const stored = JSON.parse(localStorage.getItem(OWN_LISTS_KEY) ?? '{}');
    expect(stored).toMatchObject({ format: 'lvstudio-eigene-listen/1', standards: [{ norm: 'DIN 18340' }], ancillaryServices: [] });
    expect(stored).not.toHaveProperty('normen');
    const before = JSON.stringify({ format: 'lvstudio-eigene-listen/1', normen: [{ norm: 'DIN 18363', ausgabeGueltig: null }], nebenleistungen: [] });
    const r = ownListsFromText(before);
    expect(r.ok && r.listen).toEqual({ standards: [{ norm: 'DIN 18363', ausgabeGueltig: null }], ancillaryServices: [] });
    const now = JSON.stringify({ format: 'lvstudio-eigene-listen/1', standards: [{ norm: 'DIN 18365', ausgabeGueltig: null }], normen: [] });
    const n = ownListsFromText(now);
    expect(n.ok && n.listen.standards.map((x) => x.norm)).toEqual(['DIN 18365']);
  });
});
