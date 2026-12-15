// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { defaultCheckRules } from '@lv-studio/check';
import { parseProject, serializeProject } from '@lv-studio/core';
import { exportGaeb } from '@lv-studio/gaeb';
import { quantityMissing, type Position } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { workStateFields, projectWithWorkState } from './work-state.js';
import { factsForTrack } from './fahrplan.js';
import { listEnsure } from './examples-sources.js';
import { confirmEstimatedPrices } from './estimates.js';
import { blockInsert } from './kette.js';
import { STANDARD_LV_OPTIONS } from './lv-actions.js';
import { lvStale, refreshAll } from './refresh.js';
import { useStore } from './store.js';

const bytes = (path: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new NodeURL(`../../../beispiele/${path}`, import.meta.url))),
  );
const text = (path: string) => new TextDecoder().decode(bytes(path));
const NORD = 'feuerwache-nordtor';
const X83 = {
  name: '01_LV_Trockenbau_Nordtor.X83',
  text: text(`${NORD}/01_LV_Trockenbau_Nordtor.X83`),
};
const X84 = '02_Angebot_Hanseklar_Trockenbau_Nordtor.X84';
const X86 = '03_Auftrag_Trockenbau_Nordtor.X86';

const s = () => useStore.getState();
const pos = (oz: string) => s().project?.positions.find((p) => p.oz.endsWith(oz)) as Position;

beforeEach(() => {
  s().newProject();
});

describe('importGaebFile', () => {
  it('als LV: hand positions, a missing quantity marked missing, an input record', async () => {
    const r = await s().importGaebFile(
      {
        name: '02_Eigenes-Standard-LV_Maler.X81',
        text: text('atelierhaus-glashuette/02_Eigenes-Standard-LV_Maler.X81'),
      },
      'lv',
    );
    expect(r.ok).toBe(true);
    const ps = s().project?.positions ?? [];
    expect(ps).toHaveLength(12);
    expect(ps.every((p) => p.manual === true && quantityMissing(p))).toBe(true);
    expect(s().project?.inputs.at(-1)?.kind).toBe('gaeb');
    // An OZ already there is not taken twice.
    const again = await s().importGaebFile(
      { name: 'x.X83', text: text('atelierhaus-glashuette/02_Eigenes-Standard-LV_Maler.X81') },
      'lv',
    );
    expect(again.ok && again.keys.length).toBe(0);
  });

  it('als Vorlage/Fremd-LV: held by LV-Vergleich and Übernehmen, not the LV', async () => {
    await s().importGaebFile(
      { name: 'Buero.X83', text: text('atelierhaus-glashuette/02_Eigenes-Standard-LV_Maler.X81') },
      'vorlage',
    );
    await s().importGaebFile(
      {
        name: 'Fremd.X83',
        text: text('atelierhaus-glashuette/03_Fremd-LV_Bodenbelag_Glashuette.X81'),
      },
      'fremd',
    );
    expect(s().project?.positions).toHaveLength(0);
    const comparison = s().workflow.blocks.find((b) => b.definition === 'lv-vergleich')!;
    const adopt = s().workflow.blocks.find((b) => b.definition === 'uebernehmen-bewerten')!;
    expect(s().blockFiles[comparison.id]?.map((d) => d.rolle)).toEqual(['vorlage', 'fremd']);
    // Two LVs held: the comparison ran through the chain.
    expect(s().moduleResults.vergleiche).toHaveLength(1);
    // Marking and adopting: positions with empty quantities through the lv block.
    const r = s().templateAllMark(adopt.id, 'Buero.X83', 'uebernehmen');
    expect(r.ok).toBe(true);
    await s().generateLv();
    expect(s().project?.positions).toHaveLength(12);
    expect(s().project?.positions.every((p) => quantityMissing(p) && p.manual !== true)).toBe(true);
    expect(s().moduleResults.gliederungen[0]?.proposals).toHaveLength(12);
    // Unmark one: it leaves the Gliederung on the next run.
    const first = (adopt.config.auswahl as unknown) === undefined;
    expect(first).toBe(true);
    const selection = s().workflow.blocks.find((b) => b.id === adopt.id)?.config.auswahl as {
      eintraege: { key: string }[];
    };
    s().templateMark(adopt.id, 'Buero.X83', selection.eintraege[0]?.key as string, null);
    await s().generateLv();
    expect(s().moduleResults.gliederungen[0]?.proposals).toHaveLength(11);
  });

  it('refuses an unreadable file with the reason', async () => {
    const r = await s().importGaebFile({ name: 'x.X83', text: 'kein xml <' }, 'lv');
    expect(r.ok).toBe(false);
  });
});

describe('adoptDoorList / adoptFixtureList', () => {
  it('put the lists into their blocks; the LV changes only with the update', async () => {
    await s().startDemo();
    const lv = structuredClone(s().project?.positions);
    const csv = (name: string) => {
      const rows = text(name)
        .trim()
        .split(/\r?\n/)
        .map((l) => l.split(';'));
      return { header: rows[0] as string[], rows: rows.slice(1) };
    };
    const t = await s().adoptDoorList(
      csv('Tuerliste_Sonnenhof_EG.csv'),
      'Tuerliste_Sonnenhof_EG.csv',
    );
    expect(t.ok).toBe(true);
    expect(s().openings.length).toBeGreaterThan(0);
    // The door list goes into a „Liste“ of Türen (KA2).
    expect(s().workflow.blocks.some((b) => b.definition === 'liste' && b.config.listType === 'tueren')).toBe(true);
    const f = await s().adoptFixtureList(
      csv('Einbauten_Sonnenhof_EG.csv'),
      'Einbauten_Sonnenhof_EG.csv',
    );
    expect(s().fixtureFile).toBe('Einbauten_Sonnenhof_EG.csv');
    expect(f.ok || s().fixtures.length === 0).toBe(true);
    // Loading runs only the list blocks: the LV is as before, and „veraltet“.
    expect(s().project?.positions).toEqual(lv);
    expect(lvStale().stale).toBe(true);
    await refreshAll();
    expect(lvStale().stale).toBe(false);
    expect(s().project?.positions).not.toEqual(lv);
  });
});

describe('manual unit price actions', () => {
  it('set, reset and log, with an undo step', async () => {
    await s().importGaebFile(X83, 'lv');
    const p = s().project?.positions[0] as Position;
    const r = s().setManualPrice(p.key, 42, 'Angebot telefonisch');
    expect(r.ok).toBe(true);
    const created = s().project?.positions[0] as Position;
    expect(created.unitPrice).toBe(42);
    expect(created.manualPrice?.original).toBe(p.unitPrice);
    expect(s().project?.log[0]?.text).toMatch(/EP: .* → 42/);
    expect(s().canUndoLv()).toBe(true);
    s().resetManualPrice(p.key);
    expect(s().project?.positions[0]?.unitPrice).toBe(p.unitPrice);
    expect(s().setManualPrice('gibt-es-nicht', 1, 'x').ok).toBe(false);
  });
});

describe('Rückimport through the store', () => {
  async function exportTrack(file: string) {
    await s().importGaebFile(X83, 'lv');
    await s().blockFileLoad('ava-rueckimport', {
      name: file,
      inhalt: bytes(`${NORD}/${file}`),
    });
    await s().generateLv();
  }

  it('applies the chosen prices as manual EPs with the Rückimport reason', async () => {
    await exportTrack(X84);
    expect(s().moduleResults.rueckimporte).toHaveLength(1);
    const r = await s().reimportApply();
    expect(r.angewendet).toBe(15);
    expect(r.konflikte).toEqual([]);
    expect(r.bieterkommentare).toHaveLength(1);
    const p = s().project?.positions[0] as Position;
    expect(p.manualPrice?.reason).toBe(`Rückimport ${X84} (X84 Angebot)`);
    expect(s().project?.inputs.some((i) => i.fileName === X84)).toBe(true);
    // The price's record says which file position it came from.
    const step = s().priceDetermination[p.key]?.at(-1);
    expect(step).toMatchObject({ art: 'datei', ep: p.unitPrice });
    expect(step?.text).toContain(`Rückimport ${X84} (X84 Angebot) · Datei-OZ`);
  });

  it('never overwrites a manual price: the X86 after the X84 is a conflict', async () => {
    await exportTrack(X84);
    await s().reimportApply();
    const before = pos('03.0020').unitPrice;
    await s().blockFileLoad('ava-rueckimport', { name: X86, inhalt: bytes(`${NORD}/${X86}`) });
    await s().generateLv();
    const r = await s().reimportApply();
    expect(r.konflikte.length).toBeGreaterThan(0);
    expect(r.konflikte[0]?.feld).toBe('unitPrice');
    expect(pos('03.0020').unitPrice).toBe(before);
  });

  it('only the chosen rows', async () => {
    await exportTrack(X84);
    const row = s().moduleResults.rueckimporte[0]?.vergleich.zeilen[0]?.id as string;
    const r = await s().reimportApply(undefined, { rows: [row] });
    expect(r.angewendet).toBe(1);
  });
});

describe('Schätzpreise through the store', () => {
  it('apply only after confirmation, as manual EPs; a manual EP is not overwritten', async () => {
    await s().startDemo();
    const id = await s().blockFileLoad('schaetzpreise', {
      name: '06_Preisansaetze_Lindenhof.xlsx',
      inhalt: bytes('lindenhof/06_Preisansaetze_Lindenhof.xlsx'),
    });
    s().setBlockConfig(id, { auchMitPreis: true });
    await s().generateLv();
    const merged =
      s().moduleResults.schaetzpreise[0]?.vorschlaege.filter((v) => v.vorschlag !== null) ?? [];
    expect(merged.length).toBeGreaterThan(0);
    const key = merged[0]?.positionKey as string;
    const before = s().project?.positions.find((p) => p.key === key)?.unitPrice;
    // The run itself wrote nothing.
    expect(s().project?.positions.find((p) => p.key === key)?.manualPrice).toBeUndefined();
    // Not confirmed: nothing goes in, and it is said.
    const refused = s().estimatedPricesAdopt([key]);
    expect(refused.ok).toBe(false);
    expect(refused.ok ? '' : refused.grund).toBe('Kein Schätzpreis übernommen; 1 Vorschlag ist noch nicht bestätigt.');
    expect(s().project?.positions.find((p) => p.key === key)?.manualPrice).toBeUndefined();
    expect(confirmEstimatedPrices(undefined, [key])).toBe(1);
    const r = s().estimatedPricesAdopt([key]);
    expect(r.ok).toBe(true);
    expect(r.ok ? r.text : '').toMatch(/^1 Schätzpreis als EP in 1 Position übernommen[.;]/);
    const p = s().project?.positions.find((x) => x.key === key) as Position;
    expect(p.unitPrice).toBe(merged[0]?.vorschlag);
    expect(p.manualPrice?.original).toBe(before);
    expect(p.manualPrice?.reason).toBe(merged[0]?.grund);
    expect(p.manualPrice?.reason).toMatch(/^Schätzpreis/);
    // A second time: already in, nothing doubled.
    const again = s().estimatedPricesAdopt([key]);
    expect(again.ok ? '' : again.grund).toBe('Kein Schätzpreis übernommen; 1 war schon übernommen.');
    // The manual EP survives the next run of the chain.
    await s().generateLv();
    expect(s().project?.positions.find((x) => x.key === key)?.unitPrice).toBe(merged[0]?.vorschlag);
  });

  it('an EP the planner typed is never overwritten, and the sentence names it', async () => {
    await s().startDemo();
    const id = await s().blockFileLoad('schaetzpreise', {
      name: '06_Preisansaetze_Lindenhof.xlsx',
      inhalt: bytes('lindenhof/06_Preisansaetze_Lindenhof.xlsx'),
    });
    s().setBlockConfig(id, { auchMitPreis: true });
    await s().generateLv();
    const own = s().moduleResults.schaetzpreise[0]?.vorschlaege.find((v) => v.vorschlag !== null);
    if (!own) throw new Error('kein Vorschlag');
    expect(s().setManualPrice(own.positionKey, 12.34, 'eigener Preis').ok).toBe(true);
    expect(confirmEstimatedPrices(undefined, [own.positionKey])).toBe(1);
    const r = s().estimatedPricesAdopt();
    expect(r.ok ? '' : r.grund).toBe(
      `Kein Schätzpreis übernommen; 1 Position hat schon einen EP von Hand und bleibt, wie sie ist (${own.oz}).`,
    );
    const p = s().project?.positions.find((x) => x.key === own.positionKey) as Position;
    expect(p.unitPrice).toBe(12.34);
    expect(p.manualPrice?.reason).toBe('eigener Preis');
  });

  it('keeps how the EP came about — candidates, spread, hand changes, notes — and exports none of it (0063)', async () => {
    await s().startDemo();
    const id = await s().blockFileLoad('schaetzpreise', {
      name: '06_Preisansaetze_Lindenhof.xlsx',
      inhalt: bytes('lindenhof/06_Preisansaetze_Lindenhof.xlsx'),
    });
    s().setBlockConfig(id, { auchMitPreis: true });
    await s().generateLv();
    const v = s().moduleResults.schaetzpreise[0]?.vorschlaege.find((x) => x.vorschlag !== null && x.kandidaten.length > 0);
    const key = v?.positionKey as string;
    expect(confirmEstimatedPrices(undefined, [key])).toBe(1);
    expect(s().estimatedPricesAdopt([key]).ok).toBe(true);
    s().priceDeterminationNote(key, 'Geheimnotiz: Angebot Muster war ausgelastet');
    expect(s().setManualPrice(key, 99.5, 'gerundet nach Rücksprache').ok).toBe(true);
    const steps = s().priceDetermination[key] ?? [];
    expect(steps.map((x) => x.art)).toEqual(['schaetzpreis', 'notiz', 'hand']);
    expect(steps[0]?.kandidaten?.length).toBe(v?.kandidaten.length);
    expect(steps[0]?.kandidaten?.[0]?.quelle).toBe(v?.kandidaten[0]?.ansatz.quelle);
    expect(steps[0]?.spanne).toEqual({ min: v?.min, median: v?.median, max: v?.max });
    expect(steps[2]).toMatchObject({ ep: 99.5, text: 'gerundet nach Rücksprache' });

    // Saved with the project's working state and back.
    const project = projectWithWorkState(s());
    if (!project) throw new Error('kein Projekt');
    const again = workStateFields(parseProject(serializeProject(project)), {
      checkRules: defaultCheckRules(),
      lvOptions: s().lvOptions,
    });
    expect(again.priceDetermination?.[key]?.map((x) => x.art)).toEqual(['schaetzpreis', 'notiz', 'hand']);

    // In no export: the GAEB file is made from the positions, which carry none of it.
    const p = s().project as NonNullable<ReturnType<typeof s>['project']>;
    const x82 = exportGaeb(p.positions, p.titles, { projectName: 'Test', phase: '82', version: '3.3' });
    expect(x82.xml).not.toContain('Geheimnotiz');
    expect(x82.xml).not.toContain(v?.kandidaten[0]?.ansatz.quelle as string);
  });
});

describe('Lese-LV through the store', () => {
  it('comments → table → answers → worked in, logged; Fahrplan counts them', async () => {
    await s().importGaebFile(X83, 'lv');
    await s().blockFileLoad('pdf-kommentare', {
      name: '06_Kommentare_Lese-LV_Nordtor.csv',
      inhalt: bytes(`${NORD}/06_Kommentare_Lese-LV_Nordtor.csv`),
    });
    useStore.setState({ workflow: blockInsert(s().workflow, 'hinweistabelle').workflow });
    await s().generateLv();
    expect(s().hints).toHaveLength(8);
    const r = await s().answersRead({
      name: '07_Offene-Punkte_Antworten_Nordtor.xlsx',
      inhalt: bytes(`${NORD}/07_Offene-Punkte_Antworten_Nordtor.xlsx`),
    });
    expect(r.ok).toBe(true);
    const open = s().hints.filter((h) => h.status === 'offen');
    expect(open).toHaveLength(1);
    const e = s().hintIncorporated(open[0]?.nr as number, { answer: 'eingearbeitet' });
    expect(e.ok).toBe(true);
    expect(s().project?.log[0]?.text).toMatch(/eingearbeitet/);
    // The rows survive a run of the chain (Nr, answer, status kept).
    await s().generateLv();
    expect(s().hints.every((h) => h.status !== 'offen')).toBe(true);
    expect(s().hintTableFile()?.name).toMatch(/\.xlsx$/);
    const stack = {
      tracks: [{ id: 'l', phase: 'leselv', trade: null, workflow: s().workflow, steps: [] }],
      openItems: [],
      snapshots: [],
      trades: [],
    } as never;
    expect(factsForTrack(s(), stack, 'l').proofLv).toEqual({
      comments: 8,
      answered: 8,
      incorporated: 8,
    });
  });
});

describe('working state of the module blocks', () => {
  it('files, Hinweise, phrase and assignments survive a save (bytes as base64)', async () => {
    // The Leitfabrikat list is a „Liste“ of Produkte holding the file (KA2).
    const id = await s().blockFileLoad(
      'liste',
      {
        name: '06_Leitfabrikate_Glashuette.xlsx',
        inhalt: bytes('atelierhaus-glashuette/06_Leitfabrikate_Glashuette.xlsx'),
      },
      { instanceId: listEnsure('produkte') },
    );
    s().setEquivalent('oder gleichwertig');
    s().setNameName(id, 'Weberflex', true);
    await s().generateLv();
    const project = projectWithWorkState(s());
    const reopened = parseProject(serializeProject(project!));
    const fields = workStateFields(reopened, {
      checkRules: defaultCheckRules(),
      lvOptions: STANDARD_LV_OPTIONS,
    });
    const back = fields.blockFiles?.[id]?.[0];
    expect(back?.inhalt).toEqual(bytes('atelierhaus-glashuette/06_Leitfabrikate_Glashuette.xlsx'));
    expect(fields.equivalent).toBe('oder gleichwertig');
    expect(
      (reopened.workState as { moduleFacts?: { referenceProducts?: number } }).moduleFacts
        ?.referenceProducts,
    ).toBeGreaterThan(0);
    expect(s().workflow.blocks.find((b) => b.id === id)?.config).toEqual({ listType: 'produkte', nennen: ['Weberflex'] });
  });
});

describe('confirmed pairs of returned files (0064 B)', () => {
  it('a confirmation replaces the earlier answer, goes into the log and travels with the working state', async () => {
    await s().importGaebFile(X83, 'lv');
    const key = s().project?.positions[0]?.key as string;
    const entry = { quelle: 'Kaiser Innenausbau', dateiOz: '01.0045', dateiKurztext: 'Wandanschluss', positionKey: key, wie: 'text' as const, grund: 'Kurztext zu 92 % gleich' };
    s().assignmentDecide(entry, false);
    s().assignmentDecide(entry, true);
    expect(s().assignments).toHaveLength(1);
    expect(s().assignments[0]).toMatchObject({ positionKey: key, wie: 'text' });
    expect(s().assignments[0]?.abgelehnt).toBeUndefined();
    expect(s().project?.log[0]?.text).toContain('Zuordnung bestätigt: Kaiser Innenausbau, Datei 01.0045');
    const project = projectWithWorkState(s());
    if (!project) throw new Error('kein Projekt');
    const again = workStateFields(parseProject(serializeProject(project)), {
      checkRules: defaultCheckRules(),
      lvOptions: s().lvOptions,
    });
    expect(again.assignments).toEqual(s().assignments);
  });
});

describe('node positions in the workflow (0058)', () => {
  it('a dropped node is saved with the project and comes back; a move marks the project changed', () => {
    const id = s().workflow.blocks[0]?.id as string;
    useStore.setState({ dirty: false });
    s().nodeMove(id, { x: 321, y: 123 });
    expect(s().workflow.positions?.[id]).toEqual({ x: 321, y: 123 });
    expect(s().dirty).toBe(true);
    const project = projectWithWorkState(s());
    if (!project) throw new Error('kein Projekt');
    const again = workStateFields(parseProject(serializeProject(project)), {
      checkRules: defaultCheckRules(),
      lvOptions: s().lvOptions,
    });
    expect(again.workflow?.positions).toEqual({ [id]: { x: 321, y: 123 } });
  });
});
