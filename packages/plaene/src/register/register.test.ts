import { tableToCsv, tableToXlsx } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import { FILING_COLUMNS, registerFilingCsv, registerTable } from './export.js';
import { readPlanList, compareWithPlanList } from './plan-list.js';
import {
  filingSubkind,
  complete,
  type FoundationsRegister,
  EMPTY_REGISTER,
  assignTrack,
  planNumberFromName,
  checksum,
  registerPlan,
  setPlanNumber,
  compareIndex,
  noteCheck,
} from './register.js';

const utf8 = (s: string) => new TextEncoder().encode(s);

function withPlans(): FoundationsRegister {
  let r = EMPTY_REGISTER;
  r = registerPlan(r, {
    name: 'GR_EG_A_101_b.pdf',
    eingang: '2026-10-05',
    pruefsumme: 'aa',
    planart: 'Grundriss',
    massstab: 100,
    verwendetVon: [{ spur: 'Bodenbelag' }, { spur: 'Maler', lvFassung: 'F1' }],
  }).register;
  r = registerPlan(r, {
    name: 'SN_A_A_201_a.pdf',
    eingang: '2026-10-05',
    pruefsumme: 'bb',
    planart: 'Schnitt',
  }).register;
  return r;
}

describe('Plannummer und Index aus dem Dateinamen', () => {
  it('liest das übliche Muster, auch mit Bindestrichen', () => {
    expect(planNumberFromName('GR_EG_A_101_c.pdf')).toEqual({
      plannummer: 'GR_EG_A_101',
      index: 'c',
      regel: 'unterstrich-index',
    });
    expect(planNumberFromName('A-GR-EG-101_Index-d.pdf')).toMatchObject({
      plannummer: 'A-GR-EG-101',
      index: 'd',
    });
  });

  it('ein Name ohne Muster bleibt leer, nichts geraten', () => {
    expect(planNumberFromName('07_Grundriss_EG_Vektor.pdf')).toBeNull();
    expect(planNumberFromName('Grundriss neu final.pdf')).toBeNull();
    const r = registerPlan(EMPTY_REGISTER, {
      name: '07_Grundriss_EG_Vektor.pdf',
      eingang: '2026-10-22',
      pruefsumme: 'x',
    });
    expect(r.eintrag).toMatchObject({
      plannummer: null,
      index: null,
      plannummerHerkunft: null,
      planart: null,
    });
    expect(r.bericht.some((b) => b.text.includes('Felder bleiben leer'))).toBe(true);
  });

  it('eigene Regeln ersetzen die vorbelegten', () => {
    const rule = {
      id: 'eigene',
      beschreibung: 'Nummer-Index',
      muster: '^P(?<nummer>\\d{4})(?<index>[A-Z])\\.pdf$',
      quelle: 'eigene' as const,
    };
    expect(planNumberFromName('P0815B.pdf', [rule])).toEqual({
      plannummer: '0815',
      index: 'B',
      regel: 'eigene',
    });
    expect(planNumberFromName('GR_EG_A_101_c.pdf', [rule])).toBeNull();
  });

  it('ordnet Indizes, aber nicht Buchstaben gegen Zahlen', () => {
    expect(compareIndex('c', 'b')).toBeGreaterThan(0);
    expect(compareIndex('aa', 'z')).toBeGreaterThan(0);
    expect(compareIndex('10', '9')).toBeGreaterThan(0);
    expect(compareIndex('a', '1')).toBeNull();
  });
});

describe('Register', () => {
  it('nimmt Stand aus einem eindeutigen Datum im Namen, sonst leer', () => {
    const a = registerPlan(EMPTY_REGISTER, {
      name: '02_Kranhafen_Modell_Stand-2026-10-19.ifc',
      eingang: '2026-10-20',
      pruefsumme: 'm',
    });
    expect(a.eintrag?.stand).toBe('2026-10-19');
    const b = registerPlan(EMPTY_REGISTER, {
      name: 'Plan.pdf',
      eingang: '2026-10-20',
      pruefsumme: 'p',
    });
    expect(b.eintrag?.stand).toBeNull();
  });

  it('neuer Index markiert den alten überholt und nennt die Spuren zum Nachziehen', () => {
    const r = registerPlan(withPlans(), {
      name: 'GR_EG_A_101_c.pdf',
      eingang: '2026-10-19',
      pruefsumme: 'cc',
    });
    const old = r.register.eintraege.find((e) => e.name === 'GR_EG_A_101_b.pdf');
    expect(old).toMatchObject({ status: 'ueberholt', ueberholtDurch: r.eintrag?.id });
    expect(r.nachziehen.map((n) => n.spur)).toEqual(['Bodenbelag', 'Maler']);
    expect(r.nachziehen[1]?.grund).toBe(
      'Maler verwendet GR_EG_A_101 Index b (LV-Fassung F1); neu ist Index c.',
    );
    expect(r.register.eintraege).toHaveLength(3);
  });

  it('ein nachgereichter älterer Index wird sofort als überholt geführt', () => {
    const r = registerPlan(withPlans(), {
      name: 'GR_EG_A_101_a.pdf',
      eingang: '2026-10-20',
      pruefsumme: 'a0',
    });
    expect(r.eintrag?.status).toBe('ueberholt');
    expect(r.nachziehen).toHaveLength(0);
    expect(r.bericht.some((b) => b.text.includes('älterer Index nachgereicht'))).toBe(true);
  });

  it('gleiche Prüfsumme wird nicht doppelt aufgenommen, die Verwendung zusammengeführt', () => {
    const r = registerPlan(withPlans(), {
      name: 'kopie.pdf',
      eingang: '2026-10-21',
      pruefsumme: 'aa',
      verwendetVon: [{ spur: 'Estrich' }],
    });
    expect(r.register.eintraege).toHaveLength(2);
    expect(r.eintrag?.verwendetVon.map((v) => v.spur)).toEqual(['Bodenbelag', 'Maler', 'Estrich']);
  });

  it('gleicher Name, anderer Inhalt: nächste Fassung', () => {
    const r = registerPlan(withPlans(), {
      name: 'SN_A_A_201_a.pdf',
      eingang: '2026-10-21',
      pruefsumme: 'b2',
    });
    expect(r.eintrag?.fassung).toBe(2);
  });

  it('Prüfvermerk und Spurzuordnung; ein unbekannter Eintrag wird gemeldet', () => {
    let r = withPlans();
    r = noteCheck(r, 'G2', { von: 'A. Muster', am: '2026-10-22' }).register;
    r = assignTrack(r, 'G2', { spur: 'Trockenbau' }).register;
    expect(r.eintraege[1]).toMatchObject({
      pruefvermerk: { von: 'A. Muster', am: '2026-10-22' },
      verwendetVon: [{ spur: 'Trockenbau' }],
    });
    const secondOne = noteCheck(r, 'G2', { von: 'K. Berg', am: '2026-10-23' });
    expect(secondOne.bericht[0]?.text).toContain('gesichtet von A. Muster am 2026-10-22');
    expect(noteCheck(r, 'G99', { von: 'x', am: 'y' }).bericht[0]?.art).toBe('verworfen');
  });

  it('Plannummer von Hand: Herkunft Planer, Überholung neu bewertet', () => {
    let r = registerPlan(withPlans(), {
      name: 'Grundriss EG neu.pdf',
      eingang: '2026-10-22',
      pruefsumme: 'n',
    }).register;
    const s = setPlanNumber(r, 'G3', 'GR_EG_A_101', 'd');
    r = s.register;
    expect(r.eintraege[2]?.plannummerHerkunft).toEqual({ art: 'planer' });
    expect(r.eintraege[0]?.status).toBe('ueberholt');
    expect(s.nachziehen).toHaveLength(2);
  });

  it('bildet die Prüfsumme als SHA-256', async () => {
    expect(await checksum(utf8('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('Planart → Ablage-Unterordner (0016)', () => {
    expect(filingSubkind('Schnitt')).toBe('Plaene');
    expect(filingSubkind('Raumbuch')).toBe('Raumlisten');
    expect(filingSubkind(null)).toBe('Sonstiges');
  });
});

describe('Planliste', () => {
  const csv =
    'Plan-Nr.;Index;Planinhalt;Maßstab;Datum\r\nGR_EG_A_101;c;Grundriss EG;1:100;19.10.2026\r\nSN_A_A_201;a;Schnitt A-A;1:50;05.10.2026\r\nAN_N_301;b;Ansicht Nord;1:100;12.10.2026\r\n;;Leerzeile mit Text;;\r\n';

  it('liest eine CSV-Planliste und vergleicht: fehlt, neuerer Index, gleich, nur im Register', async () => {
    const l = await readPlanList(utf8(csv), 'Planliste.csv');
    if (!l.ok) throw new Error(l.fehler);
    expect(l.ergebnis.zeilen).toHaveLength(3);
    expect(l.ergebnis.zeilen[0]).toMatchObject({
      plannummer: 'GR_EG_A_101',
      index: 'c',
      massstab: 100,
      titel: 'Grundriss EG',
    });
    expect(l.bericht.some((b) => b.text.includes('ohne Plannummer'))).toBe(true);
    const register = registerPlan(withPlans(), {
      name: 'Notiz.txt',
      eingang: '2026-10-22',
      pruefsumme: 'z',
    }).register;
    const v = compareWithPlanList(register, l.ergebnis);
    expect(v.zeilen.map((z) => [z.plannummer, z.status])).toEqual([
      ['AN_N_301', 'fehlt im Register'],
      ['GR_EG_A_101', 'neuerer Index auf der Liste'],
      ['SN_A_A_201', 'gleich'],
    ]);
    expect(v.zeilen[1]?.text).toBe(
      'GR_EG_A_101: Planliste nennt Index c, im Register ist Index b (GR_EG_A_101_b.pdf).',
    );
    expect(v.ohnePlannummer).toBe(1);
  });

  it('liest eine XLSX-Planliste über wandler', async () => {
    const x = tableToXlsx({
      name: 'Planserver',
      spalten: [
        { key: 'nr', label: 'Plannummer' },
        { key: 'idx', label: 'Rev' },
      ],
      zeilen: [
        { nr: 'GR_EG_A_101', idx: 'b' },
        { nr: 'DT_001', idx: '3' },
      ],
      hinweise: [],
    });
    if (!x.ok) throw new Error(x.fehler);
    const l = await readPlanList(x.ergebnis.bytes, 'Planserver.xlsx');
    if (!l.ok) throw new Error(l.fehler);
    const v = compareWithPlanList(withPlans(), l.ergebnis);
    expect(v.zeilen.map((z) => z.status)).toEqual([
      'fehlt im Register',
      'gleich',
      'nur im Register',
    ]);
  });

  it('ohne Spalten Plannummer und Index keine Planliste', async () => {
    const l = await readPlanList(utf8('Titel;Datum\r\nA;B\r\n'), 'x.csv');
    expect(l.ok === false && l.fehler).toContain('braucht die Spalten Plannummer und Index');
  });
});

describe('Export', () => {
  it('Ablage-Format: die elf Spalten von grundlagenregister.csv zuerst, dann die eigenen', () => {
    const csv = registerFilingCsv(withPlans());
    expect(csv.startsWith('﻿')).toBe(true);
    const [header, first] = csv.slice(1).split('\r\n');
    // the header of packages/ablage/src/darstellung.ts grundlagenregisterCsv, verbatim
    expect(header?.split(';').slice(0, 11)).toEqual([
      'Art',
      'Name',
      'Fassung',
      'Ablagefassung',
      'Stand',
      'Eingang',
      'Quelle',
      'Datei_ID_SHA256',
      'Bytes',
      'Pfad',
      'Verwendet_von',
    ]);
    expect([...FILING_COLUMNS]).toEqual(header?.split(';').slice(0, 11));
    expect(first?.split(';').slice(0, 3)).toEqual(['Plaene', 'GR_EG_A_101_b.pdf', 'F1']);
    expect(first).toContain('Bodenbelag, Maler (F1)');
    expect(first).toContain('Dateiname (Regel unterstrich-index)');
  });

  it('entschärft Formelanfänge wie die Ablage', () => {
    const r = registerPlan(EMPTY_REGISTER, {
      name: '=HYPERLINK(1).pdf',
      eingang: '2026-10-22',
      pruefsumme: 'q',
    }).register;
    expect(registerFilingCsv(r)).toContain(";'=HYPERLINK(1).pdf;");
  });

  it('Tabelle für XLSX/CSV: leere Felder bleiben leer', () => {
    const t = registerTable(
      registerPlan(EMPTY_REGISTER, { name: 'Plan.pdf', eingang: '2026-10-22' }).register,
    );
    // The legend says „Datei-ID“ and what it is; the column id is Datei_ID_SHA256.
    expect(t.hinweise?.join(' ')).toContain('Datei-ID: SHA-256 des Dateiinhalts');
    expect(t.hinweise?.join(' ')).not.toContain('Prüfsumme');
    expect(t.zeilen[0]).toMatchObject({
      name: 'Plan.pdf',
      stand: null,
      datei_id_sha256: null,
      planart: null,
      massstab: null,
    });
    const c = tableToCsv(t);
    expect(c.ok && c.ergebnis.text).toContain('Plan.pdf');
    expect(tableToXlsx(t).ok).toBe(true);
  });
});

describe('Ergänzungen (0040)', () => {
  const base = registerPlan(EMPTY_REGISTER, {
    name: 'GR_EG_A_101_c.pdf',
    eingang: '2026-10-19',
    pruefsumme: 'abc',
  }).register;
  const e = {
    text: 'Brüstungshöhen im 2. OG geändert',
    quelle: 'E-Mail Bauherrin',
    am: '2026-10-20T09:00:00Z',
  };

  it('hängt an, ändert die Daten des Eintrags nicht', () => {
    const r = complete(base, 'G1', e);
    const g = r.register.eintraege[0];
    expect(g?.ergaenzungen).toEqual([e]);
    expect({ ...g, ergaenzungen: undefined }).toEqual({
      ...base.eintraege[0],
      ergaenzungen: undefined,
    });
    expect(base.eintraege[0]?.ergaenzungen).toBeUndefined();
  });

  it('nimmt dieselbe Ergänzung nicht zweimal, weist Leeres und Unbekanntes ab', () => {
    const once = complete(base, 'G1', e).register;
    const twice = complete(once, 'G1', { ...e, am: '2026-10-21T09:00:00Z' });
    expect(twice.register.eintraege[0]?.ergaenzungen).toHaveLength(1);
    expect(twice.bericht[0]?.text).toContain('schon eingetragen');
    expect(complete(base, 'G1', { ...e, text: ' ' }).bericht[0]?.art).toBe('verworfen');
    expect(complete(base, 'G9', e).bericht[0]?.text).toContain('G9');
    const other = complete(once, 'G1', { ...e, quelle: 'E-Mail Tragwerk' });
    expect(other.register.eintraege[0]?.ergaenzungen).toHaveLength(2);
  });
});
