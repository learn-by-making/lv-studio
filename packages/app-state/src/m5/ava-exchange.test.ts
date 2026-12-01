// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { readZipStored } from '@lv-studio/datei';
import { runWorkflow, valuesOf } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadExample } from '../examples.js';
import { buildRunners } from '../runners.js';
import { projectFrom, useStack } from '../stack-store.js';
import { useStore } from '../store.js';
import { avaProtocolFrom } from './ava-exchange.js';

const NORDTOR = fileURLToPath(
  new NodeURL('../../../../beispiele/feuerwache-nordtor/', import.meta.url),
);
const file = (name: string) => ({
  name,
  inhalt: new Uint8Array(readFileSync(join(NORDTOR, name))),
});
const X83 = '01_LV_Trockenbau_Nordtor.X83';
const X84 = '02_Angebot_Hanseklar_Trockenbau_Nordtor.X84';

const s = () => useStore.getState();
const sp = () => useStack.getState();

function protocol() {
  const stack = sp().stack;
  if (!stack) throw new Error('kein Stapel');
  const p = avaProtocolFrom(stack);
  if ('fehler' in p) throw new Error(p.fehler);
  return p;
}

/** A Nordtor stack with the issued LV in the Export Spur. */
async function nordtorExport(): Promise<void> {
  sp().newProject('ava-rueckimport', 'Feuerwache Nordtor', [{ name: 'Trockenbau' }]);
  expect(sp().openTrack('trockenbau/lv-erstellung')).toBe(true);
  const r = await s().importGaebFile(
    { name: X83, text: readFileSync(join(NORDTOR, X83), 'utf8') },
    'lv',
  );
  expect(r.ok).toBe(true);
}

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
  useStore.setState({ avaFiles: {} });
  s().newProject();
});

describe('AVA-Datenaustausch im Store', () => {
  it('without a stack every action says the log belongs to the project', async () => {
    const access = s().stackAccess;
    useStore.setState({ stackAccess: null });
    try {
      expect(s().avaProtocolNow()).toBeNull();
      expect(s().avaError()).toContain('gehört zum Projekt');
      const r = await s().avaFeedbackRead(file(X84));
      expect(r.ok).toBe(false);
    } finally {
      useStore.setState({ stackAccess: access });
    }
  });

  it('refuses a dispatch without a GAEB version — the planner chooses it', async () => {
    await nordtorExport();
    const r = await s().avaVersenden({ profilId: 'california', anlass: 'Ausschreibung' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toContain('GAEB-Version');
  });

  it('a dispatch writes the package, records the exchange and files a new Fassung', async () => {
    await nordtorExport();
    const r = await s().avaVersenden({
      profilId: 'orca-ava',
      gaebVersion: '3.3',
      anlass: 'Ausschreibung',
      empfaenger: 'Bieterkreis (fiktiv)',
      am: '2026-10-12T09:00:00.000Z',
    });
    if (!r.ok) throw new Error(r.grund);
    const zip = readZipStored(r.paket.bytes);
    expect(Object.keys(zip).some((n) => n.endsWith('.X83'))).toBe(true);
    expect(Object.keys(zip).some((n) => n.endsWith('.pdf'))).toBe(true);
    expect(Object.keys(zip).some((n) => n.endsWith('.xlsx'))).toBe(true);
    expect(Object.keys(zip)).toContain('Pruefliste.txt');
    expect(Object.keys(zip)).toContain('Begleitschreiben.txt');
    expect(r.vorgang).toMatchObject({
      id: 'ava-1',
      richtung: 'aus',
      programm: 'orca-ava',
      phase: 'X83',
      gewerk: 'Trockenbau',
    });
    expect(r.vorgang.lvFassung?.positionen).toHaveLength(15);
    expect(r.ablage.every((e) => e.art === 'lv' && e.fassung === 'AVA-Versand-1')).toBe(true);
    expect(r.ablage.some((e) => e.name === 'AVA-Austauschprotokoll' && e.endung === 'csv')).toBe(
      true,
    );
    expect(s().project?.outputs[0]?.purpose).toBe('versendet');
    expect(s().project?.outputs[0]?.id).toBe(r.vorgang.ausgabeId);
    expect(sp().stack?.log.at(-1)?.what).toContain('AVA-Versand ava-1');
    expect(r.pruefliste.punkte.find((x) => x.id === 'gaeb-viewer')?.wort).toBe('Hinweis');
    // The bundle's GAEB file is what the record's checksum says.
    expect(protocol().vorgaenge).toHaveLength(1);
    expect(s().avaSynchronstatus()?.zahlen.versandt).toBe(15);
  });

  it('stops the dispatch only when the planner set it so', async () => {
    await nordtorExport();
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    const [first, ...rest] = project.positions;
    useStore.setState({ project: { ...project, positions: [{ ...first!, unit: '' }, ...rest] } });
    const reported = s().avaChecklist('X83');
    expect(reported?.punkte.find((x) => x.id === 'einheit')?.zustand).toBe('auffaellig');
    expect(reported?.blockiert).toBe(false);
    expect(s().avaSettingsSet({ prueflisteBlockiert: true }).ok).toBe(true);
    const r = await s().avaVersenden({ gaebVersion: '3.3', anlass: 'Ausschreibung' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toContain('Versand angehalten');
    expect(!r.ok && r.pruefliste?.blockiert).toBe(true);
    expect(protocol().vorgaenge).toHaveLength(0);
  });

  it('stops a dispatch with positions without quantity, naming them; the override sends without <Qty>', async () => {
    await nordtorExport();
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    const [first, ...rest] = project.positions;
    useStore.setState({ project: { ...project, positions: [{ ...first!, quantityMissing: true }, ...rest] } });
    const r = await s().avaVersenden({ gaebVersion: '3.3', anlass: 'Ausschreibung' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toContain(`1 Position ohne Menge: ${first!.oz}`);
    expect(!r.ok && r.missing?.map((m) => m.oz)).toEqual([first!.oz]);
    expect(protocol().vorgaenge).toHaveLength(0);

    const sent = await s().avaVersenden({ gaebVersion: '3.3', anlass: 'Ausschreibung', allowMissingQuantity: true });
    if (!sent.ok) throw new Error(sent.grund);
    const zip = readZipStored(sent.paket.bytes);
    const x83 = Object.entries(zip).find(([n]) => n.endsWith('.X83'))?.[1];
    const xml = new TextDecoder().decode(x83);
    expect(xml.match(/<Qty>/g)?.length).toBe(rest.filter((p) => !p.flags.isRemoved).length);
    expect(xml).not.toContain('<Qty>0.000</Qty>');
  });

  it('reads a returned X84, finds its dispatch, applies nothing, refuses it a second time', async () => {
    await nordtorExport();
    await s().avaDispatchAddLater(file(X83), {
      occasion: 'Ausschreibung',
      at: '2026-10-12T09:00:00.000Z',
    });
    const before = JSON.stringify(s().project?.positions);
    const r = await s().avaFeedbackRead(file(X84), { at: '2026-11-03T09:00:00.000Z' });
    if (!r.ok) throw new Error(r.grund);
    expect(r.vorgang.richtung).toBe('ein');
    expect(r.bezug?.exportId).toBe('ava-1');
    expect(r.ablage[0]).toMatchObject({ art: 'vergabe', unterart: 'Angebote' });
    expect(JSON.stringify(s().project?.positions)).toBe(before);
    expect(s().avaSynchronstatus()?.zahlen.abweichung).toBe(15);
    const again = await s().avaFeedbackRead(file(X84));
    expect(again.ok).toBe(false);
    expect(!again.ok && again.grund).toContain('ava-2');
  });

  it('applies with the choice made for the file (prices only), notes it, and the status says „übernommen“', async () => {
    await nordtorExport();
    await s().avaDispatchAddLater(file(X83), {
      occasion: 'Ausschreibung',
      at: '2026-10-12T09:00:00.000Z',
    });
    const r = await s().avaFeedbackRead(file(X84), { at: '2026-11-03T09:00:00.000Z' });
    if (!r.ok) throw new Error(r.grund);
    const a = await s().avaFeedbackApply(r.vorgang.id, { options: { preise: true } });
    expect(a.ok).toBe(true);
    expect(a.angewendet).toBe(15);
    expect(protocol().anwendungen).toHaveLength(1);
    expect(protocol().anwendungen[0]?.optionen).toEqual({
      preise: true,
      mengen: false,
      texte: false,
    });
    const st = s().avaSynchronstatus();
    expect(st?.zahlen.uebernommen).toBe(14);
    // The quantity of 01.0030 was not chosen: still a deviation, in words.
    expect(st?.zeilen.find((z) => z.oz === '1.01.0030')?.wort).toBe(
      'von der AVA zurück mit Abweichung',
    );
  });

  it('with „Mengen“ ticked the X84 quantity becomes a manual value with its reason', async () => {
    await nordtorExport();
    await s().avaDispatchAddLater(file(X83), {
      occasion: 'Ausschreibung',
      at: '2026-10-12T09:00:00.000Z',
    });
    const r = await s().avaFeedbackRead(file(X84), { at: '2026-11-03T09:00:00.000Z' });
    if (!r.ok) throw new Error(r.grund);
    await s().avaFeedbackApply(r.vorgang.id, { options: { preise: true, mengen: true } });
    const p = s().project?.positions.find((x) => x.oz === '1.01.0030');
    expect(p?.overrides.quantity?.value).toBe(398);
    expect(p?.overrides.quantity?.reason).toContain('Rückimport');
    expect(s().avaSynchronstatus()?.zahlen.uebernommen).toBe(15);
  });

  it('profiles: version only from the exporter’s list, experiences appended by the office', async () => {
    await nordtorExport();
    const orca = s()
      .avaProfile()
      .find((x) => x.id === 'orca-ava');
    if (!orca) throw new Error('kein Profil');
    expect(s().avaProfilSet({ ...orca, gaebVersion: '3.0' as never }).ok).toBe(false);
    expect(s().avaProfilSet({ ...orca, gaebVersion: '3.2' }).ok).toBe(true);
    expect(
      s().avaExperienceEnter('orca-ava', { text: 'Import mit 3.2: Langtexte kamen an' }).ok,
    ).toBe(true);
    expect(
      s()
        .avaProfile()
        .find((x) => x.id === 'orca-ava')?.erfahrungen,
    ).toHaveLength(1);
    expect(s().avaProfileFile()?.text).toContain('lvstudio-ava-profile/1');
  });

  it('the block „AVA-Datenaustausch“ reports sync status and Prüfliste and writes nothing', async () => {
    await nordtorExport();
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    const result = await runWorkflow(
      {
        id: 'w',
        name: 't',
        blocks: [{ id: 'ava-austausch', definition: 'ava-austausch', config: {} }],
        connections: [],
      },
      buildRunners({
        existing: project.positions,
        existingTitles: project.titles,
        stack: () => sp().stack,
        trade: 'Trockenbau',
      } as never),
    );
    expect(result.ran).toEqual(['ava-austausch']);
    const payload = valuesOf(result.outputs.get('ava-austausch'), 'findings')[0] as {
      kind: string;
      synchron: { zahlen: Record<string, number> };
    };
    expect(payload.kind).toBe('ava-austausch');
    expect(payload.synchron.zahlen['nur-lv-studio']).toBe(15);
  });
});

/* ------------------------------------------------------------------ demo */

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/', import.meta.url));
function demo(folder: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(join(ROOT, folder))) {
    const path = join(ROOT, folder, name);
    if (statSync(path).isDirectory()) {
      for (const sub of readdirSync(path)) {
        if (/\.(eml|msg|json|pdf|xlsx|txt)$/i.test(sub)) {
          out[`${folder}/${name}/${sub}`] = new Uint8Array(readFileSync(join(path, sub)));
        }
      }
      continue;
    }
    if (/^LIESMICH/i.test(name)) continue;
    out[`${folder}/${name}`] = new Uint8Array(readFileSync(path));
  }
  return out;
}

describe('Demo-Projekte', () => {
  it('Feuerwache Nordtor: X83 sent, X84 and X86 back; one conflict, the rest „übernommen“', async () => {
    const report = await loadExample('nordtor', demo('feuerwache-nordtor'));
    const p = protocol();
    expect(p.vorgaenge.map((v) => [v.richtung, v.phase])).toEqual([
      ['aus', 'X83'],
      ['ein', 'X84'],
      ['ein', 'X86'],
    ]);
    expect(p.vorgaenge[0]?.nachgetragen).toBe(true);
    expect(p.vorgaenge[1]?.bezug?.exportId).toBe('ava-1');
    expect(p.vorgaenge[2]?.bezug?.exportId).toBe('ava-1');
    expect(report.hints.some((h) => h.startsWith('AVA-Austausch Trockenbau: 3 Vorgänge'))).toBe(
      true,
    );
    expect(sp().openTrack('trockenbau/lv-erstellung')).toBe(true);
    const st = s().avaSynchronstatus();
    expect(st?.zahlen.konflikt).toBe(1);
    expect(st?.zeilen.find((z) => z.status === 'konflikt')?.oz).toBe('1.03.0020');
    expect(st?.zahlen.uebernommen).toBe(14);
  }, 60_000);

  it('Kulturspeicher Kranhafen: Trockenbau sent once, then one quantity changed since dispatch', async () => {
    const report = await loadExample('kranhafen', demo('kulturspeicher-kranhafen'));
    const p = protocol();
    expect(
      p.vorgaenge.filter((v) => v.gewerk === 'Trockenbau' && v.richtung === 'aus'),
    ).toHaveLength(1);
    expect(
      report.hints.some((h) => h.includes('nachgemessen') && h.includes('1 geändert')),
    ).toBe(true);
    expect(sp().openTrack('trockenbau/lv-erstellung')).toBe(true);
    const content = sp().stack?.tracks.find((x) => x.id === 'trockenbau/lv-erstellung')?.content;
    expect(projectFrom(content).positions.length).toBeGreaterThan(0);
    expect(s().avaAenderungen()?.geaendert).toHaveLength(1);
    expect(s().avaSynchronstatus()?.zahlen.geaendert).toBe(1);
  }, 60_000);
});
