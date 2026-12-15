import { readZipStored } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import {
  filingForReturn,
  filingForDispatch,
  exchangeBundle,
  coverSentences,
  coverText,
  NO_XSD_HINT,
  newProtocol,
  bundleName,
  checklist,
  checklistCsv,
  checklistText,
  roundTripTest,
  VIEWER_HINT,
} from './index.js';
import { create, nordtorLv, pos, dispatch } from './test-helpers.js';

const clean = ['1.01.0010', '1.01.0020', '1.02.0010'].map((oz) => pos(oz));

describe('Prüfliste vor dem Export', () => {
  it('a clean LV: in order, „nicht geprüft“ where nothing ran, and always the viewer sentence', () => {
    const l = checklist({ positionen: clean, phase: 'X83' });
    const z = Object.fromEntries(l.punkte.map((x) => [x.id, x.zustand]));
    expect(z.menge).toBe('ok');
    expect(z.einheit).toBe('ok');
    expect(z['oz-maske']).toBe('ok');
    expect(z.qualitaet).toBe('nicht-geprueft');
    expect(z['kurztext-laenge']).toBe('nicht-geprueft');
    expect(z.regelwerte).toBe('nicht-geprueft');
    expect(l.punkte.find((x) => x.id === 'gaeb-viewer')?.text).toBe(VIEWER_HINT);
    expect(l.punkte.every((x) => x.wort.length > 0)).toBe(true);
    expect(l.blockiert).toBe(false);
  });

  it('names missing quantities, units and Positionsarten with their OZ', () => {
    const l = checklist({
      positionen: [
        pos('1.01.0010', { quantityMissing: true }),
        pos('1.01.0020', { unit: '' }),
        pos('1.01.0030', { kind: 'bedarf' }),
        pos('1.01.0040', { kind: 'text', unit: '' }),
      ],
      phase: 'X83',
      unbestaetigteRegeln: 2,
    });
    const p = (id: string) => l.punkte.find((x) => x.id === id);
    expect(p('menge')?.oz).toEqual(['1.01.0010']);
    expect(p('menge')?.text).toContain('ohne <Qty>');
    expect(p('menge')?.text).not.toContain('0,000');
    // A Hinweistext has no unit by design.
    expect(p('einheit')?.oz).toEqual(['1.01.0020']);
    expect(p('positionsart')?.zustand).toBe('hinweis');
    // A Hinweistext goes out as `Remark` since GL.6: not among the kinds GAEB does not carry.
    expect(p('positionsart')?.oz).toEqual(['1.01.0030']);
    expect(p('positionsart')?.text).toContain('nicht in GAEB geschrieben');
    expect(p('regelwerte')?.zustand).toBe('hinweis');
  });

  it('reports only — it stops a dispatch only when the planner asked for that', () => {
    const lv = [pos('1.01.0010', { unit: '' })];
    expect(checklist({ positionen: lv, phase: 'X83' }).blockiert).toBe(false);
    const b = checklist({ positionen: lv, phase: 'X83', blockieren: true });
    expect(b.blockiert).toBe(true);
    expect(b.gruende[0]).toContain('Einheiten');
    // Hints alone never stop it.
    expect(
      checklist({
        positionen: [pos('1.01.0010', { kind: 'wahl' })],
        phase: 'X83',
        blockieren: true,
      }).blockiert,
    ).toBe(false);
  });

  it('checks the OZ against the project mask and the profile’s mask', () => {
    const l = checklist({
      positionen: [pos('1.01.0010'), pos('1.1.10'), pos('A-7')],
      phase: 'X83',
      profil: {
        ...newProtocol().profile[0]!,
        ozMaske: { headings: [2, 2], position: 4, step: 10 },
      },
    });
    const m = l.punkte.find((x) => x.id === 'oz-maske');
    expect(m?.zustand).toBe('auffaellig');
    expect(m?.oz).toEqual(['A-7', '1.1.10']);
    expect(m?.text).toContain('NN.NN.NNNN');
    expect(m?.text).toContain('BoQBkdn');
  });

  it('uses the short-text limit only when one is set; X82 asks for prices', () => {
    const long = [
      pos('1.01.0010', { source: { shortText: 'x'.repeat(80), longText: '', quantity: 1 } }),
    ];
    const l = checklist({ positionen: long, phase: 'X82', kurztextMax: 70 });
    expect(l.punkte.find((x) => x.id === 'kurztext-laenge')?.zustand).toBe('auffaellig');
    expect(l.punkte.find((x) => x.id === 'preise')?.zustand).toBe('auffaellig');
    expect(
      checklist({ positionen: long, phase: 'X83' }).punkte.some((x) => x.id === 'preise'),
    ).toBe(false);
  });

  it('takes the Qualitätsprüfung as given and open conflicts from the LV', () => {
    const l = checklist({
      positionen: [pos('1.01.0010', { conflicts: { quantity: { source: 5, manual: 6 } } })],
      phase: 'X83',
      qualitaet: {
        zusammenfassung: '1 × auffällig',
        befunde: [{ severity: 'auffaellig', text: 'x', at: { oz: '1.01.0010' } }],
        nichtGeprueft: 0,
      },
    });
    expect(l.punkte.find((x) => x.id === 'qualitaet')?.zustand).toBe('auffaellig');
    expect(l.punkte.find((x) => x.id === 'konflikte')?.oz).toEqual(['1.01.0010']);
  });

  it('writes the list as text and CSV with the state words', () => {
    const l = checklist({ positionen: clean, phase: 'X83' });
    const t = checklistText(l, 'LV Test');
    expect(t).toContain('[in Ordnung] Mengen');
    expect(t).toContain(VIEWER_HINT);
    expect(checklistCsv(l).split('\r\n')[0]).toBe('﻿Punkt;Zustand;Text;OZ');
  });
});

describe('Rundreise-Test', () => {
  it('Nordtor: every position comes back, the lot as the level-1 Gliederungspunkt with its label (gbn/23); not an XSD check', () => {
    const lv = nordtorLv();
    const r = roundTripTest(
      { name: lv.projectName, titles: lv.titles, positions: lv.positions },
    );
    expect(r.exportiert).toBe(15);
    expect(r.zurueckgelesen).toBe(15);
    expect(r.ohneVerlust).toBe(15);
    expect(r.verluste).toEqual([]);
    expect(r.hinweis).toBe(NO_XSD_HINT);
    expect(r.hinweis).toContain('dieser Test prüft nicht gegen die GAEB-XSD');
  });

  it('shows what the own reader loses: Positionsart, Wahlgruppe — level 1 keeps its own name (GL.6), lot 2 stays, a missing quantity comes back missing', () => {
    const lv = [
      pos('2.01.0010', { kind: 'bedarf' }),
      pos('2.01.0020', {
        quantityMissing: true,
        source: { shortText: 'a', longText: 'b', quantity: 0 },
      }),
      pos('2.01.0030', { unit: '' }),
      pos('2.01.0040', { kind: 'wahl', alternativeGroup: 'A' }),
    ];
    const r = roundTripTest({
      name: 'Test',
      titles: [
        { key: '2', name: 'Los 2' },
        { key: '2.01', name: 'Titel' },
      ],
      positions: lv,
    });
    const kinds = r.verluste.map((v) => v.art);
    expect(kinds).toContain('Positionsart');
    expect(kinds).toContain('Wahlgruppe');
    // The export writes a missing quantity without <Qty>, and it comes back as
    // missing — no loss.
    expect(r.verluste.find((v) => v.art === 'Menge')).toBeUndefined();
    expect(r.verluste.find((v) => v.art === 'Los')).toBeUndefined();
    // Since GL.6 level 1 is written with its own name, not a label for the lot: nothing lost.
    expect(r.verluste.find((v) => v.art === 'Titel')).toBeUndefined();
    expect(r.ohneVerlust).toBe(2);
    expect(r.zusammenfassung).toContain('2 von 4');
  });

  it('X82 brings the prices back', () => {
    const lv = [pos('1.01.0010', { unitPrice: 12.5 }), pos('1.01.0020', { unitPrice: null })];
    const r = roundTripTest(
      { name: 'T', titles: [{ key: '1', name: 'Ausbau – Flächengewerke' }, { key: '1.01', name: 'T' }], positions: lv },
      { phase: '82' },
    );
    expect(r.verluste.filter((v) => v.art === 'Preis')).toEqual([]);
    expect(r.grenzen.some((g) => g.includes('X83'))).toBe(false);
  });
});

describe('Austausch-Paket', () => {
  it('fills the Begleittext and drops a line whose placeholder is empty — and says so', () => {
    const b = coverText(
      {
        bauvorhaben: 'Feuerwache Nordtor',
        lv: 'Trockenbau',
        datum: '22.10.2026',
        empfaenger: '',
        ...coverSentences(2),
      },
      [{ name: 'LV.X83', beschreibung: 'GAEB' }],
    );
    expect(b.text).toContain('Bauvorhaben: Feuerwache Nordtor');
    expect(b.text).not.toContain('Prüfsumme');
    expect(b.text).toContain('- LV.X83 — GAEB');
    expect(b.text).toContain('2 Position(en) haben eine Positionsart');
    expect(b.text).toContain(VIEWER_HINT);
    expect(b.text).not.toContain('Übergabe an');
    expect(b.text).not.toContain('{');
    expect(b.ausgelassen.some((z) => z.startsWith('Übergabe an'))).toBe(true);
    expect(b.text).not.toMatch(/\r\n\r\n\r\n/);
  });

  it('packs the files into one ZIP and refuses a name twice', () => {
    const p = exchangeBundle('x.zip', [
      { name: 'LV.X83', inhalt: '<GAEB/>', beschreibung: 'GAEB' },
      { name: 'LV.pdf', inhalt: new Uint8Array([37, 80, 68, 70]), beschreibung: 'PDF' },
    ]);
    const content = readZipStored(p.bytes);
    expect(Object.keys(content).sort()).toEqual(['LV.X83', 'LV.pdf']);
    expect(() =>
      exchangeBundle('y.zip', [
        { name: 'a', inhalt: '1', beschreibung: '' },
        { name: 'a', inhalt: '2', beschreibung: '' },
      ]),
    ).toThrow(/Doppelter/);
    expect(bundleName('2026-10-22T10:00:00Z', 'Feuerwache Nordtor · Trockenbau', 1)).toBe(
      '2026-10-22_Feuerwache_Nordtor_Trockenbau_AVA-Versand-1.zip',
    );
  });

  it('files a dispatch as an LV Fassung and a return under 2_Vergabe by phase', async () => {
    const { v } = create(newProtocol(), await dispatch(clean));
    const outOf = filingForDispatch(
      v,
      2,
      [{ name: 'LV.X83', inhalt: 'x', beschreibung: '' }],
      'csv',
      '12',
    );
    expect(outOf.map((e) => [e.art, e.fassung, e.name, e.endung])).toEqual([
      ['lv', 'AVA-Versand-2', 'LV', 'X83'],
      ['lv', 'AVA-Versand-2', 'AVA-Austauschprotokoll', 'csv'],
    ]);
    expect(outOf[0]?.losNr).toBe('12');
    const x84 = filingForReturn(
      { ...v, richtung: 'ein', phase: 'X84', datei: 'A.X84' },
      'x',
      'csv',
    );
    expect(x84[0]).toMatchObject({
      art: 'vergabe',
      unterart: 'Angebote',
      name: 'A',
      endung: 'X84',
    });
    const x86 = filingForReturn(
      { ...v, richtung: 'ein', phase: 'X86', datei: 'B.X86' },
      'x',
      'csv',
    );
    expect(x86[0]?.unterart).toBe('Auftrag');
  });
});
