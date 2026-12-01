import { describe, expect, it } from 'vitest';
import {
  fill,
  fillAidTable,
  exampleFormSheets,
  exampleFormPdf,
  dataList,
  dataValues,
  ownField,
  type FormSheet,
  formSheetFromPdf,
  readFormFields,
  fillForm,
  emptyCollection,
  pdfTextString,
  checklist,
  checklistSentence,
  readCollection,
  collectionText,
  mergeCollection,
  proposalFor,
} from './index.js';

const list = dataList();
const info = {
  bauvorhaben: 'Feuerwache Nordtor (fiktiv)',
  gewerk: 'Trockenbau',
  auftraggeber: 'Stadt Beispielstadt',
  vergabenummer: 'VG-2026-017',
  vergabeart: 'Öffentliche Ausschreibung',
  angebotsfrist: '2026-11-20',
  bearbeiter: 'J. Muster',
};
const derived = {
  lvNetto: { wert: '48210.5', wie: 'Netto des LV, 15 Positionen' },
  lvPositionen: { wert: '15', wie: 'Positionen des LV' },
};
const values = dataValues(list, { info, abgeleitet: derived, eigene: {} });

describe('Datenliste', () => {
  it('lists master data, derived values and own fields; empty stays null, not „"', () => {
    expect(list.some((f) => f.key === 'vergabenummer' && f.herkunft === 'projekt')).toBe(true);
    expect(values.get('vergabenummer')?.wert).toBe('VG-2026-017');
    expect(values.get('bauort')?.wert).toBeNull();
    expect(values.get('lvTitel')).toMatchObject({ wert: null, wie: 'nicht ermittelt' });
  });

  it('gives an own field a unique key', () => {
    const a = ownField('Tariftreue erklärt', 'ja-nein', list);
    expect(a.key).toBe('eigen:tariftreue-erklaert');
    expect(ownField('Tariftreue erklärt', 'ja-nein', [...list, a]).key).toBe(
      'eigen:tariftreue-erklaert-2',
    );
  });
});

describe('Ausfüllen', () => {
  const [coverLetter, note] = exampleFormSheets() as [FormSheet, FormSheet];

  it('fills from the list, formats a date and a sum, and names what is missing', () => {
    const a = fill(note, list, values);
    const z = (n: string) => a.zeilen.find((x) => x.feld.name === n);
    expect(z('Geschätzter Auftragswert netto')?.anzeige).toBe('48.210,50 €');
    expect(z('Unterschrift')?.stand).toBe('hand');
    expect(a.vollstaendig).toBe(true);
    expect(a.grund).toMatch(/zum Abhaken vorgeschlagen/);
    const b = fill(coverLetter, list, values);
    expect(b.zeilen.find((x) => x.feld.name === 'Ablauf der Angebotsfrist')?.anzeige).toBe(
      '20.11.2026',
    );
    expect(b.vollstaendig).toBe(true);
  });

  it('is not complete while a required value is missing — and never fills it with 0', () => {
    const without = dataValues(list, { info, abgeleitet: {}, eigene: {} });
    const a = fill(note, list, without);
    expect(a.vollstaendig).toBe(false);
    expect(a.fehlend).toEqual(['Geschätzter Auftragswert netto']);
    expect(a.zeilen.find((x) => x.feld.name === 'Geschätzter Auftragswert netto')?.wert).toBeNull();
    const t = fillAidTable(a);
    expect(t.zeilen.find((r) => r.feld === 'Geschätzter Auftragswert netto')).toMatchObject({
      eintrag: null,
      stand: 'fehlt · Pflicht',
    });
  });

  it('ticks a checkbox from a value, and does not propose a form with an unconfirmed assignment', () => {
    const fb: FormSheet = {
      id: 'x',
      name: 'X',
      kennung: '',
      beschreibung: '',
      herkunft: 'eigene',
      felder: [
        {
          name: 'oeff',
          quelle: { art: 'ankreuzen', key: 'vergabeart', gleich: 'öffentliche ausschreibung' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'nr',
          quelle: { art: 'daten', key: 'vergabenummer' },
          pflicht: true,
          zuordnung: 'vorgeschlagen',
        },
      ],
    };
    const a = fill(fb, list, values);
    expect(a.zeilen[0]?.wert).toBe(true);
    expect(a.vollstaendig).toBe(false);
    expect(a.grund).toMatch(/1 Zuordnung\(en\) nur vorgeschlagen: nr/);
  });
});

describe('Leeres Formblatt', () => {
  it('is not proposed for ticking — nothing has been checked', () => {
    const a = fill(
      { id: 'l', name: 'L', kennung: '', beschreibung: '', herkunft: 'eigene', felder: [] },
      list,
      values,
    );
    expect(a.vollstaendig).toBe(false);
    expect(a.grund).toBe('Das Formblatt hat noch keine Felder.');
  });
});

describe('Prüfliste', () => {
  const fbs = exampleFormSheets();
  it('proposes, keeps a tick while the values hold, and reports a change since', () => {
    const a = fill(fbs[1] as FormSheet, list, values);
    const folder = {
      formblaetter: ['beispiel-angebotsaufforderung', 'beispiel-vergabevermerk', 'weg'],
      abgehakt: {
        'beispiel-vergabevermerk': { am: '2026-10-28T10:00:00Z', fingerabdruck: a.fingerabdruck },
      },
    };
    const z = checklist(folder, fbs, list, values);
    expect(z.map((x) => x.stand)).toEqual(['vorgeschlagen', 'abgehakt', 'fehlt']);
    expect(z[1]?.text).toBe('abgehakt am 28.10.2026');
    const different = dataValues(list, {
      info: { ...info, vergabenummer: 'VG-2026-018' },
      abgeleitet: derived,
      eigene: {},
    });
    expect(checklist(folder, fbs, list, different)[1]?.stand).toBe('geaendert');
    expect(checklistSentence(z)).toBe(
      '3 Formblätter: 1 abgehakt, 1 vollständig, 1 Formblatt nicht vorhanden',
    );
  });
});

describe('Fillable PDF', () => {
  for (const xrefStream of [false, true]) {
    describe(xrefStream ? 'with a cross-reference stream' : 'with a cross-reference table', () => {
      const pdf = exampleFormPdf({ xrefStream });

      it('reads the fields: qualified names, kinds, the checkbox state', async () => {
        const r = await readFormFields(pdf);
        if (!r.ok) throw new Error(r.fehler);
        expect(r.seiten).toBe(1);
        expect(r.felder.map((f) => [f.name, f.typ])).toEqual([
          ['Kopf.Vergabenummer', 'text'],
          ['Kopf.Massnahme', 'text'],
          ['Auftraggeber', 'text'],
          ['Angebotsfrist', 'text'],
          ['Kostenschaetzung', 'text'],
          ['Oeffentliche_Ausschreibung', 'ankreuzen'],
          ['Unterschrift', 'unterschrift'],
        ]);
        expect(r.felder.find((f) => f.typ === 'ankreuzen')?.ein).toBe('Ja');
      });

      it('fills by an incremental update: original bytes untouched, values read back', async () => {
        const r = await fillForm(pdf, {
          'Kopf.Vergabenummer': 'VG-2026-017',
          Auftraggeber: 'Stadt Beispielstadt — Hochbauamt',
          Oeffentliche_Ausschreibung: true,
          Unterschrift: 'x',
          Gibtsnicht: 'y',
        });
        if (!r.ok) throw new Error(r.fehler);
        expect(r.bytes.subarray(0, pdf.length)).toEqual(pdf);
        expect(r.gefuellt).toEqual([
          'Kopf.Vergabenummer',
          'Auftraggeber',
          'Oeffentliche_Ausschreibung',
        ]);
        expect(r.bericht.join(' ')).toMatch(/Unterschrift.*nicht angefasst/);
        expect(r.bericht.join(' ')).toMatch(/Gibtsnicht.*nicht geschrieben/);
        const back = await readFormFields(r.bytes);
        if (!back.ok) throw new Error(back.fehler);
        const w = (n: string) => back.felder.find((f) => f.name === n)?.wert;
        expect(w('Kopf.Vergabenummer')).toBe('VG-2026-017');
        expect(w('Auftraggeber')).toBe('Stadt Beispielstadt — Hochbauamt');
        expect(w('Oeffentliche_Ausschreibung')).toBe('Ja');
        expect(w('Kopf.Massnahme')).toBeNull();
        // A second fill on top of the first keeps both.
        const two = await fillForm(r.bytes, { 'Kopf.Massnahme': 'Feuerwache Nordtor' });
        if (!two.ok) throw new Error(two.fehler);
        const z2 = await readFormFields(two.bytes);
        if (!z2.ok) throw new Error(z2.fehler);
        expect(z2.felder.find((f) => f.name === 'Kopf.Vergabenummer')?.wert).toBe('VG-2026-017');
        expect(z2.felder.find((f) => f.name === 'Kopf.Massnahme')?.wert).toBe('Feuerwache Nordtor');
      });
    });
  }

  it('refuses a PDF without form fields, with the reason', async () => {
    const empty = new TextEncoder().encode(
      '%PDF-1.4\n1 0 obj\n<</Type /Catalog /Pages 2 0 R>>\nendobj\n2 0 obj\n<</Type /Pages /Kids [] /Count 0>>\nendobj\nxref\n0 3\n0000000000 65535 f\r\n0000000009 00000 n\r\n0000000058 00000 n\r\ntrailer\n<</Size 3 /Root 1 0 R>>\nstartxref\n107\n%%EOF\n',
    );
    const r = await readFormFields(empty);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.fehler).toMatch(/keine ausfüllbaren Felder/);
  });

  it('writes a non-ASCII text as UTF-16BE with BOM', () => {
    expect(pdfTextString('Abc')).toBe('(Abc)');
    expect(pdfTextString('Ä')).toBe('<FEFF00C4>');
  });

  it('proposes assignments from the field names, and leaves unclear ones open', async () => {
    const r = await readFormFields(exampleFormPdf());
    if (!r.ok) throw new Error(r.fehler);
    const fb = formSheetFromPdf(
      'fb1',
      'Vermerk',
      { datei: 'v.pdf', pruefsumme: 'x', seiten: r.seiten, felder: r.felder },
      list,
    );
    const q = (n: string) => fb.felder.find((f) => f.name === n)?.quelle;
    expect(q('Kopf.Vergabenummer')).toEqual({ art: 'daten', key: 'vergabenummer' });
    expect(q('Kopf.Massnahme')).toEqual({ art: 'daten', key: 'bauvorhaben' });
    expect(q('Kostenschaetzung')).toEqual({ art: 'daten', key: 'lvNetto' });
    expect(q('Oeffentliche_Ausschreibung')).toEqual({ art: 'offen' });
    expect(q('Unterschrift')).toEqual({ art: 'hand' });
    expect(fb.felder.every((f) => f.zuordnung === 'vorgeschlagen')).toBe(true);
    expect(proposalFor('Datum', list).key).toBeNull();
  });
});

describe('Sammlung (file)', () => {
  it('writes and reads back, leaves broken entries out with a note, and merges without overwriting', () => {
    const s = { ...emptyCollection(), formblaetter: exampleFormSheets() };
    const r = readCollection(collectionText(s));
    if (!r.ok) throw new Error(r.fehler);
    expect(r.sammlung.formblaetter).toHaveLength(2);
    const broken = readCollection(
      JSON.stringify({ format: 'lvstudio-formblaetter/1', formblaetter: [{ id: 'a' }] }),
    );
    expect(broken.ok && broken.hinweise[0]).toMatch(/ausgelassen/);
    expect(readCollection('{}').ok).toBe(false);
    const changed = {
      ...s,
      formblaetter: [{ ...(s.formblaetter[0] as FormSheet), kennung: 'X' }],
    };
    const m = mergeCollection(s, changed);
    expect(m.sammlung.formblaetter).toHaveLength(3);
    expect(m.sammlung.formblaetter[2]?.name).toMatch(/\(übernommen\)$/);
    expect(mergeCollection(s, s).text).toMatch(
      /0 Formblatt\/Formblätter übernommen, 2 schon vorhanden/,
    );
  });
});
