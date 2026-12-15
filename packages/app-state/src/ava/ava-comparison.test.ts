// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { carryManual } from '@lv-studio/core';
import type { Position } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack } from '../stack-store.js';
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
const X83_EDITED = '08_LV_aus_AVA_bearbeitet.X83';

const s = () => useStore.getState();
const sp = () => useStack.getState();
const pos = (oz: string) => s().project?.positions.find((p) => p.oz === oz && !p.flags.isRemoved);

function protocol() {
  const stack = sp().stack;
  if (!stack) throw new Error('kein Stapel');
  const p = avaProtocolFrom(stack);
  if ('fehler' in p) throw new Error(p.fehler);
  return p;
}

/** Nordtor Export Spur with the issued X83, optionally one position turned into a generated one. */
async function nordtor(generated?: string): Promise<void> {
  sp().newProject('ava-rueckimport', 'Feuerwache Nordtor', [{ name: 'Trockenbau' }]);
  expect(sp().openTrack('trockenbau/lv-erstellung')).toBe(true);
  const r = await s().importGaebFile(
    { name: X83, text: readFileSync(join(NORDTOR, X83), 'utf8') },
    'lv',
  );
  expect(r.ok).toBe(true);
  if (generated) {
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    useStore.setState({
      project: {
        ...project,
        positions: project.positions.map((p) =>
          p.oz === generated
            ? {
                ...p,
                key: 'flaechen:wand-f90',
                manual: false,
                module: 'flaechen',
                formula: 'Wandfläche = Umfang × Höhe',
              }
            : p,
        ),
      },
    });
  }
  const v = await s().avaVersenden({
    profilId: 'orca-ava',
    gaebVersion: '3.3',
    anlass: 'an das eigene AVA-Programm',
    am: '2026-10-12T09:00:00.000Z',
    pdf: false,
    excel: false,
  });
  if (!v.ok) throw new Error(v.grund);
}

function fromManual(oz: string, quantity: number): void {
  const p = pos(oz);
  if (!p) throw new Error(oz);
  s().requestUnlock({ positionKey: p.key, field: 'quantity' });
  s().applyManualValue(quantity, 'auf der Baustelle nachgemessen');
}

async function back() {
  const r = await s().avaEditedLvRead(file(X83_EDITED), {
    at: '2026-10-28T09:00:00.000Z',
  });
  if (!r.ok) throw new Error(r.grund);
  return r;
}

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
  useStore.setState({ avaFiles: {} });
  s().newProject();
});

describe('LV aus der AVA zurückholen (0048)', () => {
  it('a dispatch records the full content — the base of the three-way comparison', async () => {
    await nordtor();
    const from = protocol().vorgaenge[0];
    expect(from?.inhalt?.positionen).toHaveLength(15);
    expect(from?.inhalt?.titel).toHaveLength(4);
    expect(from?.inhalt?.positionen[0]?.langtext).toContain('Metallständern CW 75');
  });

  it('reading the returned X83 records it, finds the dispatch and applies nothing', async () => {
    await nordtor();
    fromManual('1.01.0040', 78);
    const before = JSON.stringify(s().project?.positions);
    const r = await back();
    expect(r.vorgang).toMatchObject({ richtung: 'ein', phase: 'X83', bearbeitet: true });
    expect(r.bezug?.exportId).toBe('ava-1');
    expect(r.abgleich.basis).toMatchObject({ art: 'voll', vorgangId: 'ava-1' });
    expect(JSON.stringify(s().project?.positions)).toBe(before);
    expect(s().project?.log[0]?.text).toContain('als bearbeitetes LV gelesen');
    expect(s().project?.log[0]?.text).toContain('nichts übernommen');
  });

  it('the review model: new, renumbered, long text, Konflikt, deleted, new title', async () => {
    await nordtor();
    fromManual('1.01.0040', 78);
    await back();
    const r = s().avaComparison();
    if (!r.ok) throw new Error(r.grund);
    const a = r.abgleich;
    expect(a.zahlen.neuInAva).toBe(2);
    expect(a.ozZuordnung).toEqual([
      expect.objectContaining({ alt: '1.01.0060', neu: '1.01.0070' }),
    ]);
    const quantity = a.vorschlaege.find((v) => v.oz === '1.01.0040' && v.feld === 'Menge');
    expect(quantity).toMatchObject({ ausgang: 'konflikt', lvWert: '78', avaWert: '81,6' });
    // Default „nachVersand“ after a dispatch: the AVA leads — pre-selected, nothing applied yet.
    expect(a.fuehrend.wirksam).toBe('ava');
    expect(quantity?.vorauswahl).toBe(true);
    expect(a.vorschlaege.find((v) => v.art === 'entfernen')).toMatchObject({
      oz: '1.02.0030',
      vorauswahl: false,
    });
    expect(a.titel.find((t) => t.key === '1.05')?.art).toBe('neuInAva');
  });

  it('with LV-Studio leading, the conflict is not pre-selected', async () => {
    await nordtor();
    expect(s().avaLeading()?.setting).toBe('nachVersand');
    expect(s().avaLeadingSet('lvstudio').ok).toBe(true);
    fromManual('1.01.0040', 78);
    await back();
    const r = s().avaComparison();
    if (!r.ok) throw new Error(r.grund);
    expect(r.abgleich.fuehrend.wirksam).toBe('lvstudio');
    expect(
      r.abgleich.vorschlaege.find((v) => v.oz === '1.01.0040' && v.feld === 'Menge')?.vorauswahl,
    ).toBe(false);
    expect(protocol().einstellungen.fuehrend).toBe('lvstudio');
  });

  it('applies the pre-selection in one undoable step, through the manual paths, logged per field', async () => {
    await nordtor();
    s().avaLeadingSet('lvstudio');
    fromManual('1.01.0040', 78);
    const r0 = await back();
    const steps = s().project?.history.undo.length ?? 0;
    const r = s().avaComparisonApply(r0.vorgang.id);
    if (!r.ok) throw new Error(r.grund);
    expect(r.abgelehnt).toEqual([]);
    // Long text 02.0020: a manual value with the reason, the original kept.
    const long = pos('1.02.0020');
    expect(long?.overrides.longText?.reason).toBe(`aus AVA-Rücklauf ${X83_EDITED}`);
    expect(long?.overrides.longText?.value).toContain('Glasvlieskaschierung');
    // Renumbered, inserted, new title.
    expect(pos('1.01.0070')?.source.shortText).toBe('Türöffnung herstellen');
    expect(pos('1.01.0060')).toBeUndefined();
    expect(pos('1.05.0010')?.source.shortText).toContain('Deckensegel');
    expect(s().project?.titles.find((t) => t.key === '1.05')?.name).toBe('Aufenthaltsbereich');
    expect(pos('1.01.0005')?.source.shortText).toContain('Ausführungsbeschreibung');
    // Konflikt kept (LV-Studio leads), deletion not applied without being named.
    expect(pos('1.01.0040')?.overrides.quantity?.value).toBe(78);
    expect(pos('1.02.0030')).toBeDefined();
    // One step, one log entry with sections.
    expect(s().project?.history.undo.length).toBe(steps + 1);
    const entry = s().project?.log[0];
    expect(entry?.text).toContain('aus AVA übernommen');
    expect(entry?.details?.sections.map((x) => x.title)).toEqual([
      'Aus AVA übernommen',
      'LV-Studio behalten',
      'Nicht angewendet',
    ]);
    // The exchange log notes the decisions.
    const note = protocol().anwendungen.at(-1);
    expect(note?.importId).toBe(r0.vorgang.id);
    expect(note?.entscheidungen?.find((e) => e.oz === '1.01.0040')).toMatchObject({
      feld: 'Menge',
      wahl: 'lvstudio',
    });
    expect(note?.entscheidungen?.find((e) => e.oz === '1.02.0030')?.wahl).toBe('lvstudio');
  });

  it('undo takes the whole step back', async () => {
    await nordtor();
    await back();
    const before = s()
      .project?.positions.filter((p) => !p.flags.isRemoved)
      .map((p) => p.oz);
    const r = s().avaComparisonApply(protocol().vorgaenge.at(-1)?.id as string);
    expect(r.ok).toBe(true);
    expect(s().undoLv().ok).toBe(true);
    expect(
      s()
        .project?.positions.filter((p) => !p.flags.isRemoved)
        .map((p) => p.oz),
    ).toEqual(before);
  });

  it('a deletion is applied only when named, and stays „entfernt“ (back with undo)', async () => {
    await nordtor();
    await back();
    const r0 = s().avaComparison();
    if (!r0.ok) throw new Error(r0.grund);
    const remove = r0.abgleich.vorschlaege.find((v) => v.art === 'entfernen');
    const r = s().avaComparisonApply(r0.abgleich.importId as string, [remove?.id as string]);
    expect(r.ok).toBe(true);
    const p = s().project?.positions.find((x) => x.oz === '1.02.0030');
    expect(p?.flags.isRemoved).toBe(true);
    expect(p?.deleted?.reason).toContain('in der AVA entfernt');
  });

  it('after applying, the sync status reads „übernommen“ and kept values are no open deviation', async () => {
    await nordtor();
    s().avaLeadingSet('lvstudio');
    fromManual('1.01.0040', 78);
    const r0 = await back();
    s().avaComparisonApply(r0.vorgang.id);
    const st = s().avaSynchronstatus();
    expect(st?.rueckmeldung?.id).toBe(r0.vorgang.id);
    expect(st?.zeilen.find((z) => z.oz === '1.02.0020')?.status).toBe('uebernommen');
    const keep = st?.zeilen.find((z) => z.oz === '1.01.0040');
    expect(keep?.status).not.toBe('konflikt');
    expect(keep?.hinweise.join(' ')).toContain('LV-Studio behalten');
  });

  it('a generated position gets a manual value — the calculation path stays, a later source change is a conflict', async () => {
    await nordtor('1.01.0040');
    await back();
    const r0 = s().avaComparison();
    if (!r0.ok) throw new Error(r0.grund);
    const v = r0.abgleich.vorschlaege.find((x) => x.oz === '1.01.0040' && x.feld === 'Menge');
    expect(v).toMatchObject({ ausgang: 'nurAva', vorauswahl: true });
    s().avaComparisonApply(r0.abgleich.importId as string);
    const p = s().project?.positions.find((x) => x.key === 'flaechen:wand-f90') as Position;
    expect(p.manual).toBe(false);
    expect(p.formula).toBe('Wandfläche = Umfang × Höhe');
    expect(p.overrides.quantity).toMatchObject({ value: 81.6, original: 74.2 });
    // The next generation computes 75 m²: a conflict, not an overwrite.
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    const fresh = {
      ...p,
      overrides: {},
      unlocked: {},
      conflicts: {},
      source: { ...p.source, quantity: 75 },
    };
    const created = carryManual(
      { titles: project.titles, positions: [fresh] },
      project.positions,
      project.titles,
    );
    const after = created.positions.find((x) => x.key === 'flaechen:wand-f90');
    expect(after?.conflicts.quantity).toBeDefined();
    expect(after?.overrides.quantity?.value).toBe(81.6);
  });

  it('a second, later return compares against the one the planner worked through', async () => {
    await nordtor();
    const r1 = await back();
    s().avaComparisonApply(r1.vorgang.id);
    const xml = readFileSync(join(NORDTOR, X83_EDITED), 'utf8').replace(
      '<Qty>612.000</Qty>',
      '<Qty>620.000</Qty>',
    );
    const r2 = await s().avaEditedLvRead(
      { name: '09_LV_aus_AVA_zweiter_Ruecklauf.X83', inhalt: xml },
      { at: '2026-11-02T09:00:00.000Z' },
    );
    if (!r2.ok) throw new Error(r2.grund);
    expect(r2.abgleich.basis).toMatchObject({ quelle: 'ruecklauf', vorgangId: r1.vorgang.id });
    // Only the new AVA change is a proposal; the refused deletion stays reported, not re-proposed as new.
    const quantities = r2.abgleich.vorschlaege.filter((v) => v.feld === 'Menge');
    expect(quantities.map((v) => v.oz)).toEqual(['1.02.0010']);
  });

  it('X81 is refused with the reason; without a stack the log belongs to the project', async () => {
    await nordtor();
    const x81 = readFileSync(join(NORDTOR, X83), 'utf8').replace('<DP>83</DP>', '<DP>81</DP>');
    const r = await s().avaEditedLvRead({ name: 'LV.X81', inhalt: x81 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toContain('X81 wird als bearbeitetes LV nicht gelesen');
    expect(s().avaComparison('ava-99').ok).toBe(false);
    expect(s().avaLeadingSet('excel' as never).ok).toBe(false);
  });
});
