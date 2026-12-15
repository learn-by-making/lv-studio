// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { blockWithId } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { workStateFields, projectWithWorkState } from '../work-state.js';
import { STANDARD_LV_OPTIONS } from '../lv-actions.js';
import { useStack } from '../stack-store.js';
import { useStore } from '../store.js';
import { registerFrom } from './plans.js';

const bytes = (path: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new NodeURL(`../../../../beispiele/${path}`, import.meta.url))),
  );
const PLAN = {
  name: '07_Grundriss_EG_Vektor.pdf',
  inhalt: bytes('kulturspeicher-kranhafen/07_Grundriss_EG_Vektor.pdf'),
};
const s = () => useStore.getState();

function newStack(): void {
  useStack.setState({ now: () => '2026-10-22T08:00:00.000Z' });
  useStack.getState().newProject('2d', 'Test', ['Trockenbau']);
}

describe('Grundlagenregister', () => {
  it('refuses without a stack', async () => {
    const access = s().stackAccess;
    useStore.setState({ stackAccess: null });
    const r = await s().registerFileTake(PLAN);
    expect(r.ok === false && r.grund).toContain('Projektstapel');
    useStore.setState({ stackAccess: access });
  });

  it('takes a file in: checksum, plan header as source, once only', async () => {
    newStack();
    const r = await s().registerFileTake(PLAN, { planart: 'Grundriss' });
    expect(r.ok).toBe(true);
    const reg = registerFrom(useStack.getState().stack);
    expect(reg?.eintraege).toHaveLength(1);
    expect(reg?.eintraege[0]).toMatchObject({
      plannummer: 'GR_EG_A_101',
      index: 'c',
      plannummerHerkunft: { art: 'plankopf' },
      planart: 'Grundriss',
      stand: '2026-10-19',
      massstab: 100,
    });
    expect(reg?.eintraege[0]?.pruefsumme).toMatch(/^[0-9a-f]{64}$/);
    const again = await s().registerFileTake({ ...PLAN, name: 'Kopie.pdf' });
    expect(again.ok && again.meldungen?.join(' ')).toContain('nicht doppelt');
    expect(registerFrom(useStack.getState().stack)?.eintraege).toHaveLength(1);
  });

  it('a higher Index makes the old one überholt and publishes the Grundlagen', async () => {
    newStack();
    const old = { name: 'GR_EG_A_101_c.pdf', inhalt: new TextEncoder().encode('alt') };
    const created = { name: 'GR_EG_A_101_d.pdf', inhalt: new TextEncoder().encode('neu') };
    await s().registerFileTake(old);
    const before = useStack.getState().stack?.outputs.length ?? 0;
    const r = await s().registerFileTake(created);
    const reg = registerFrom(useStack.getState().stack);
    expect(reg?.eintraege.map((e) => e.status)).toEqual(['ueberholt', 'aktuell']);
    expect(r.ok && r.meldungen?.join(' ')).toContain('weitergegeben');
    const outputs = useStack.getState().stack?.outputs ?? [];
    expect(outputs.length).toBe(before + 1);
    expect(outputs.at(-1)).toMatchObject({ name: 'grundlagen', track: 'grundlagen' });
  });

  it('appends an Ergänzung, never twice; exports csv and xlsx', async () => {
    newStack();
    await s().registerFileTake(PLAN);
    const e = { text: 'Brüstungshöhen geändert', quelle: 'E-Mail', am: '2026-10-20T10:00:00Z' };
    expect(s().registerAdd('G1', e).ok).toBe(true);
    s().registerAdd('G1', e);
    expect(s().registerRead()?.eintraege[0]?.ergaenzungen).toEqual([e]);
    expect(s().registerAdd('G7', e).ok).toBe(false);
    const csv = s().registerFile('csv');
    expect(new TextDecoder().decode(csv?.bytes).split('\r\n')[1]).toContain('07_Grundriss');
    expect(s().registerFile('xlsx')?.bytes.length).toBeGreaterThan(100);
  });

  it('the block reports held files not yet in the register, and writes nothing', async () => {
    newStack();
    useStack.getState().openTrack('grundlagen');
    const id = await s().blockFileLoad('grundlagenregister', PLAN, { replace: false });
    await s().generateLv();
    const p = s().moduleResults.grundlagenregister[0];
    expect(p?.nichtImRegister).toEqual([PLAN.name]);
    expect(p?.register).toBeNull();
    expect(registerFrom(useStack.getState().stack)).toBeNull();
    const r = await s().registerFromBlock(id);
    expect(r.ok).toBe(true);
    await s().generateLv();
    expect(s().moduleResults.grundlagenregister[0]?.nichtImRegister).toEqual([]);
  });
});

describe('Plan-Ansicht PDF', () => {
  it('builds the render model of the held page, as a result', async () => {
    s().newProject();
    await s().blockFileLoad('plan-ansicht-pdf', PLAN);
    await s().generateLv();
    const a = s().moduleResults.planAnsichten[0];
    expect(a).toMatchObject({ datei: PLAN.name, seite: 1, seiten: 2 });
    expect(a?.modell.pfade).toHaveLength(26);
    expect(a?.modell.texte).toHaveLength(32);
  });
});

describe('Mengen aus PDF-Plan', () => {
  it('no calibration, no quantity; the scale bar calibrates; rooms, symbols, cross-check', async () => {
    s().newProject();
    const id = await s().blockFileLoad('mengen-aus-pdf', PLAN);
    await s().pdfRoomsMeasure(id, 'Boden');
    await s().generateLv();
    let p = s().moduleResults.pdfAufmasse[0];
    expect(p?.ohneMenge).toContain('Keine Kalibrierung');
    expect(p?.tabellen).toEqual([]);
    expect((await s().pdfMeasurementAdopt('m²', id)).ok).toBe(false);

    // The header's scale is a proposal until confirmed.
    await s().pdfKalibrieren(id, { art: 'plankopf' });
    await s().generateLv();
    expect(s().moduleResults.pdfAufmasse[0]?.ohneMenge).toContain('noch nicht bestätigt');
    expect(s().pdfCalibrationConfirm(id).ok).toBe(true);

    const k = await s().pdfKalibrieren(id, { art: 'pfad', pfad: 21, strecke: 5 });
    expect(k.ok && k.text).toBe('Maßstab 1:100 (kalibriert an 5,00 m)');
    expect((await s().pdfSymbolBenennen(id, 'B3', 'Bodenablauf')).ok).toBe(true);
    await s().generateLv();
    p = s().moduleResults.pdfAufmasse[0];
    expect(p?.ohneMenge).toBeNull();
    const areas = p?.zeilen
      .filter((z) => z.einheit === 'm²')
      .map((z) => [z.raumnummer, z.menge]);
    expect(areas?.map(([n]) => n)).toEqual(['0.03', '0.13', '0.10', '0.11']);
    expect(p?.zeilen.find((z) => z.raumnummer === '0.03')?.menge).toBeCloseTo(108, 4);
    expect(
      p?.zeilen.filter((z) => z.einheit === 'Stk').map((z) => [z.raumnummer, z.menge]),
    ).toEqual([
      ['0.10', 2],
      ['0.11', 1],
    ]);
    expect(p?.findings.map((b) => b.raumnummer)).toEqual(['0.03']);
    expect(p?.tabellen.map((t) => t.einheit)).toEqual(['m²', 'Stk']);
  });

  it('hands the m² table to „Listen → Positionen“ and the chain makes the LV; state is kept with the Spur', async () => {
    s().newProject();
    const id = await s().blockFileLoad('mengen-aus-pdf', PLAN);
    await s().pdfKalibrieren(id, { art: 'massstab', n: 100 });
    await s().pdfRoomsMeasure(id, 'Bodenfläche');
    const r = await s().pdfMeasurementAdopt('m²', id);
    expect(r.ok).toBe(true);
    // The table travels on the wire (KA6); the block keeps its choice: one position per Bezeichnung, the area summed.
    expect(blockWithId(s().workflow, 'list2lv')?.block.config).toMatchObject({ uses: { Bezeichnung: 'trennt' }, quantityBy: 'Fläche', unit: 'm²' });
    const live = (s().project?.positions ?? []).filter((x) => !x.flags.isRemoved);
    expect(live).toHaveLength(1);
    expect(live[0]?.unit).toBe('m²');
    // The takeoff table writes m² to two places (67,125 → 67,13), and the list sums the cells.
    expect(live[0]?.source.quantity).toBeCloseTo(108 + 67.13 + 45 + 45, 6);
    // The default chain's empty room list is reported; the PDF path itself ran.
    const ran = s().runReport?.ran ?? [];
    expect(ran).toEqual(expect.arrayContaining([id, 'list2lv', 'lv']));

    const project = projectWithWorkState(s());
    expect(project).not.toBeNull();
    const fields = workStateFields(project!, {
      checkRules: s().checkRules,
      lvOptions: STANDARD_LV_OPTIONS,
    });
    expect(fields.pdfMeasurement?.[id]?.messungen).toHaveLength(4);
    expect(fields.pdfMeasurement?.[id]?.einheit).toBe('m²');
    expect(
      workStateFields(
        { ...project!, workState: {} },
        {
          checkRules: s().checkRules,
          lvOptions: STANDARD_LV_OPTIONS,
        },
      ).pdfMeasurement,
    ).toEqual({});
  });

  it('refuses a pick that names no path', async () => {
    s().newProject();
    const id = await s().blockFileLoad('mengen-aus-pdf', PLAN);
    const r = await s().pdfMeasurementAdd(id, {
      art: 'flaeche',
      auswahl: { pfad: 999 },
      bezeichnung: 'X',
    });
    expect(r.ok).toBe(false);
  });
});
