// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { exampleFormPdf, readFormFields } from '@lv-studio/formblaetter';
import { beforeEach, describe, expect, it } from 'vitest';
import { workStateFields, projectWithWorkState } from '../work-state.js';
import { useStore } from '../store.js';
import { FORM_SHEETS_KEY, formSheetsFromStorage } from './form-sheets.js';

const s = () => useStore.getState();

beforeEach(async () => {
  localStorage.clear();
  await s().formSheetExampleShow(false);
  for (const f of s().formSheetCollection.formblaetter) s().formSheetRemove(f.id);
  for (const f of s().formSheetCollection.eigeneFelder) s().ownFieldRemove(f.key);
  s().closeProject();
  await s().startDemo();
  useStore.setState({ formSheetValues: {}, awardFolder: { formblaetter: [], abgehakt: {} }, formSheetLists: [] });
});

describe('Formblätter in the store (0053)', () => {
  it('fills from the project data and the LV; a master-data value goes into project.info', () => {
    s().formSheetValueSet('vergabenummer', 'VG-2026-017');
    expect(s().project?.info.vergabenummer).toBe('VG-2026-017');
    const { values } = s().formSheetData();
    expect(values.get('vergabenummer')?.wert).toBe('VG-2026-017');
    // The demo LV has prices: a net sum and the number of positions.
    expect(Number(values.get('lvNetto')?.wert)).toBeGreaterThan(0);
    expect(Number(values.get('lvPositionen')?.wert)).toBeGreaterThan(0);
  });

  it('keeps an own field in the collection and its value in the project; both survive a save', () => {
    const key = s().ownFieldCreate('Tariftreue erklärt', 'ja-nein');
    s().formSheetValueSet(key, 'ja');
    expect(s().formSheetData().values.get(key)?.wert).toBe('ja');
    expect(formSheetsFromStorage().sammlung.eigeneFelder.map((f) => f.key)).toEqual([key]);
    const id = s().formSheetNew('Eigenerklärung');
    s().formSheetFieldNew(id, 'Tariftreue');
    s().formSheetFieldSet(id, 0, { quelle: { art: 'ankreuzen', key } });
    s().awardFolderSet([id]);
    const p = projectWithWorkState(s());
    if (!p) throw new Error('kein Projekt');
    useStore.setState({ formSheetValues: {}, awardFolder: { formblaetter: [], abgehakt: {} } });
    useStore.setState(
      workStateFields(p, { checkRules: s().checkRules, lvOptions: s().lvOptions }),
    );
    expect(s().formSheetValues[key]).toBe('ja');
    expect(s().awardFolder.formblaetter).toEqual([id]);
    expect(s().formSheetFilling(id)?.zeilen[0]?.wert).toBe(true);
  });

  it('ticks a form, logs it, and reports a value changed since', () => {
    const id = s().formSheetNew('Anschreiben');
    s().formSheetFieldNew(id, 'Vergabenummer');
    s().formSheetFieldSet(id, 0, { quelle: { art: 'daten', key: 'vergabenummer' } });
    s().awardFolderSet([id]);
    expect(s().formSheetChecklist()[0]?.stand).toBe('offen');
    s().formSheetValueSet('vergabenummer', 'VG-1');
    expect(s().formSheetChecklist()[0]?.stand).toBe('vorgeschlagen');
    expect(s().formSheetTick(id).ok).toBe(true);
    expect(s().project?.log[0]?.text).toBe('Formblatt „Anschreiben“ abgehakt.');
    expect(s().formSheetChecklist()[0]?.stand).toBe('abgehakt');
    s().formSheetValueSet('vergabenummer', 'VG-2');
    expect(s().formSheetChecklist()[0]?.stand).toBe('geaendert');
    const csv = s().checklistFile('csv');
    expect(csv.ok && String(csv.inhalt)).toMatch(/abgehakt, seitdem geändert/);
  });

  it('reads a fillable PDF, proposes assignments, and fills only confirmed ones', async () => {
    s().formSheetValueSet('vergabenummer', 'VG-2026-017');
    s().formSheetValueSet('bauvorhaben', 'Feuerwache Nordtor (fiktiv)');
    const r = await s().formSheetFromPdfRead({
      name: 'Vermerk.pdf',
      content: exampleFormPdf(),
    });
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/7 Felder gelesen/);
    const fb = s().formSheetCollection.formblaetter.at(-1);
    if (!fb) throw new Error('kein Formblatt');
    expect(s().formSheetFilling(fb.id)?.vollstaendig).toBe(false);
    const before = await s().formularPdfAusfuellen(fb.id);
    expect(before.ok).toBe(false); // nothing confirmed: nothing to write
    s().formSheetAssignmentsConfirm(fb.id);
    const d = await s().formularPdfAusfuellen(fb.id);
    if (!d.ok) throw new Error(d.grund);
    expect(d.name).toBe('Vermerk_ausgefuellt.pdf');
    const back = await readFormFields(d.inhalt as Uint8Array);
    if (!back.ok) throw new Error(back.fehler);
    expect(back.felder.find((f) => f.name === 'Kopf.Vergabenummer')?.wert).toBe('VG-2026-017');
    expect(back.felder.find((f) => f.name === 'Kopf.Massnahme')?.wert).toBe(
      'Feuerwache Nordtor (fiktiv)',
    );
  });

  it('shows the example collection without saving it, and returns to the own one', async () => {
    s().formSheetNew('Eigenes');
    await s().formSheetExampleShow(true);
    expect(s().formSheetCollection.formblaetter.map((f) => f.herkunft)).toEqual([
      'beispiel',
      'beispiel',
      'beispiel',
    ]);
    expect(
      JSON.parse(localStorage.getItem(FORM_SHEETS_KEY) ?? '{}').formblaetter,
    ).toHaveLength(1);
    const pdf = s().formSheetCollection.formblaetter.find((f) => f.pdf);
    expect(pdf).toBeDefined();
    await s().formSheetExampleShow(false);
    expect(s().formSheetCollection.formblaetter.map((f) => f.name)).toEqual(['Eigenes']);
  });

  it('the example works on a copy of the award check list: its forms never land in the project', async () => {
    const id = s().formSheetNew('Eigenes');
    s().awardFolderSet([id]);
    await s().formSheetExampleShow(true);
    s().awardFolderSet(['beispiel-vergabevermerk']);
    s().formSheetTick('beispiel-vergabevermerk');
    // A save during the example keeps the own list.
    const p = projectWithWorkState(s());
    if (!p) throw new Error('kein Projekt');
    const saved = p.workState as { formSheets?: { mappe: { formblaetter: string[] } } };
    expect(saved.formSheets?.mappe.formblaetter).toEqual([id]);
    await s().formSheetExampleShow(false);
    expect(s().awardFolder.formblaetter).toEqual([id]);
    expect(
      s()
        .formSheetChecklist()
        .map((z) => z.stand),
    ).toEqual(['offen']);
  });

  it('reads an own list (csv) — its columns become placeholders, kept in the project — and writes the Projektdatenblatt', async () => {
    s().formSheetValueSet('gewerk', 'Maler');
    const csv = 'Gewerk;Versand;Submission\nTrockenbau;02.11.2026;20.11.2026\nMaler;09.11.2026;27.11.2026\n';
    const r = await s().formSheetListRead({ name: 'Termine.csv', content: new TextEncoder().encode(csv) });
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/über die Spalte „Gewerk“/);
    const id = s().formSheetNew('Anschreiben');
    s().formSheetFieldNew(id, 'Frist');
    s().formSheetFieldSet(id, 0, { quelle: { art: 'formel', formel: 'Submission am {Submission}' } });
    expect(s().formSheetFilling(id)?.zeilen[0]?.anzeige).toBe('Submission am 27.11.2026');
    const p = projectWithWorkState(s());
    if (!p) throw new Error('kein Projekt');
    useStore.setState({ formSheetLists: [] });
    useStore.setState(workStateFields(p, { checkRules: s().checkRules, lvOptions: s().lvOptions }));
    expect(s().formSheetLists).toHaveLength(1);
    const sheet = s().datasheetFile('csv');
    expect(sheet.ok && String(sheet.inhalt)).toMatch(/Submission.*27\.11\.2026.*\{Submission\}/);
  });

  it('shares the collection as a file and merges it without overwriting', () => {
    s().formSheetNew('Anschreiben');
    const file = s().formSheetsFile();
    expect(file.name).toBe('Formblaetter.lvformblaetter.json');
    const r = s().formSheetsRead(file.content);
    expect(r.text).toMatch(/0 Formblatt\/Formblätter übernommen, 1 schon vorhanden/);
    expect(s().formSheetsRead('kein json').ok).toBe(false);
  });
});
