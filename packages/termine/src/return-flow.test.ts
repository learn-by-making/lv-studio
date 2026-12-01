import { columnLetter, type XlsxWriteSheet, type XlsxValue, writeXlsx } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import { DEMO_TODAY, demoSchedule } from './demo';
import { stepKey, scheduleFiles, scheduleFolder, scheduleWorkbook } from './workbook.js';
import { SHEET } from './workbook-text.js';
import { setActual } from './plan';
import { calculateSchedule } from './calculation.js';
import {
  ACTUAL_FEEDBACK,
  readActualDate,
  scheduleFromCsv,
  scheduleFromWorkbook,
  adoptActualProposals,
} from './return-flow.js';
import { newVersion } from './tracking.js';

const plan = demoSchedule();
const b = calculateSchedule(plan, DEMO_TODAY);
const lotValue = b.lose[0]!;
const k0 = stepKey(lotValue.losId, lotValue.schritte[0]!.schrittId);
const k1 = stepKey(lotValue.losId, lotValue.schritte[1]!.schrittId);
const k2 = stepKey(lotValue.losId, lotValue.schritte[2]!.schrittId);
const stepCount = b.lose.reduce((n, l) => n + l.schritte.length, 0);

/** Simulates a person editing the To-do in Excel: cells by key and column index (H=7 … L=11). */
function edited(
  changes: Record<string, Partial<Record<7 | 8 | 9 | 11, XlsxValue>>>,
  extra: (lines: XlsxValue[][]) => void = () => {},
  p = plan,
): Uint8Array {
  const m = scheduleFolder(calculateSchedule(p, DEMO_TODAY), p);
  const todo = m.blaetter.find((x) => x.name === SHEET.todo)! as XlsxWriteSheet & {
    zeilen: XlsxValue[][];
  };
  const lines = todo.zeilen.map((z) => [...z]);
  for (const z of lines) {
    const key = (z[0] as { wert?: unknown } | null)?.wert;
    const a = typeof key === 'string' ? changes[key] : undefined;
    if (a) for (const [i, w] of Object.entries(a)) z[Number(i)] = w;
  }
  extra(lines);
  const allSheets = m.blaetter.map((x) =>
    x.name === SHEET.todo
      ? {
          ...todo,
          zeilen: lines,
          tabelle: {
            ...todo.tabelle!,
            bereich: `A4:${columnLetter(lines[3]!.length - 1)}${lines.length}`,
          },
        }
      : x,
  );
  return writeXlsx(allSheets, m.optionen);
}

describe('terminplanAusWorkbook', () => {
  it('an untouched workbook proposes nothing', () => {
    const r = scheduleFromWorkbook(scheduleWorkbook(b, plan), plan);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.vorschlaege).toEqual([]);
    expect(r.unveraendert).toBe(stepCount);
    expect(r.meldungen.filter((m) => m.schwere !== 'hinweis')).toEqual([]);
    expect(r.vorlage).toEqual({
      blatt: SHEET.todo,
      projekt: plan.projektName,
      stand: DEMO_TODAY,
      fassung: null,
    });
  });

  it('proposes Ist dates, statuses and notes; nothing is applied until confirmed', () => {
    const bytes = edited({
      [k0]: {
        7: 'erledigt',
        8: { datum: '2026-11-09' },
        9: { datum: '2026-12-02' },
        11: 'an AG per Mail',
      },
      [k1]: { 7: 'in Arbeit', 8: '03.12.2026' },
    });
    const r = scheduleFromWorkbook(bytes, plan);
    if (!r.ok) throw new Error(r.grund);
    expect(r.vorschlaege.map((v) => v.schluessel)).toEqual([k0, k1]);
    const v0 = r.vorschlaege[0]!;
    expect(v0.neu).toEqual({
      losId: lotValue.losId,
      schrittId: lotValue.schritte[0]!.schrittId,
      status: 'erledigt',
      beginn: '2026-11-09',
      ende: '2026-12-02',
      notiz: 'an AG per Mail',
    });
    expect(v0.bisher).toBeNull();
    expect(v0.aenderungen).toContain('Status: offen → erledigt');
    expect(r.vorschlaege[1]!.neu.status).toBe('laufend');
    expect(r.vorschlaege[1]!.neu.beginn).toBe('2026-12-03');
    expect(plan.ist).toEqual([]);
    const isNew = adoptActualProposals(plan, r.vorschlaege);
    const b2 = calculateSchedule(isNew, DEMO_TODAY);
    expect(b2.lose[0]!.schritte[0]!.status).toBe('erledigt');
    expect(b2.lose[0]!.schritte[0]!.istEnde).toBe('2026-12-02');
  });

  it('finds rows by key, so a sorted To-do reads the same', () => {
    const bytes = edited({ [k0]: { 7: 'erledigt', 9: { datum: '2026-12-02' } } }, (z) => {
      const data = z.splice(4);
      z.push(...data.reverse());
    });
    const r = scheduleFromWorkbook(bytes, plan);
    if (!r.ok) throw new Error(r.grund);
    expect(r.vorschlaege.map((v) => v.schluessel)).toEqual([k0]);
  });

  it('reports invalid dates, unknown statuses, contradictions, unknown and doubled keys — and proposes none of them', () => {
    const bytes = edited(
      {
        [k0]: { 7: 'fertig' },
        [k1]: { 7: 'erledigt', 9: '3.12.26' },
        [k2]: { 7: 'in Arbeit', 9: { datum: '2026-12-02' } },
      },
      (z) => {
        z.push([
          { wert: 'gibt-es#99/nicht' },
          null,
          null,
          null,
          null,
          null,
          null,
          { wert: 'erledigt' },
        ]);
        z.push([...z[4]!]);
      },
    );
    const r = scheduleFromWorkbook(bytes, plan);
    if (!r.ok) throw new Error(r.grund);
    const kinds = r.meldungen.map((m) => m.art);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'ungueltiger-status',
        'ungueltiges-datum',
        'widerspruch',
        'unbekannte-zeile',
        'doppelte-zeile',
      ]),
    );
    expect(r.vorschlaege).toEqual([]);
    const date = r.meldungen.find((m) => m.art === 'ungueltiges-datum')!;
    expect(date.text).toContain('3.12.26');
    expect(date.zeile).toBeGreaterThan(4);
  });

  it('an empty cell never clears a recorded Ist date', () => {
    const withActual = setActual(plan, {
      losId: lotValue.losId,
      schrittId: lotValue.schritte[0]!.schrittId,
      status: 'erledigt',
      ende: '2026-12-01',
      notiz: 'alt',
    });
    const bytes = edited({ [k0]: { 7: 'erledigt', 9: null, 11: null } }, () => {}, withActual);
    const r = scheduleFromWorkbook(bytes, withActual);
    if (!r.ok) throw new Error(r.grund);
    expect(r.vorschlaege).toEqual([]);
    expect(r.meldungen.filter((m) => m.art === 'leer-bleibt').length).toBe(2);
  });

  it('refuses a file without marker, of another project, or without the To-do sheet', () => {
    const foreign = writeXlsx([
      {
        name: 'To-do',
        zeilen: [
          ['Schlüssel', 'Status'],
          ['a', 'offen'],
        ],
      },
    ]);
    const r1 = scheduleFromWorkbook(foreign, plan);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.grund).toContain('lv-studio-Vorlage');
    const different = { ...plan, projektName: 'Anderes Projekt' };
    const r2 = scheduleFromWorkbook(scheduleWorkbook(b, plan), different);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.grund).toContain('Anderes Projekt');
    const gantt = scheduleFiles(b, plan)['Gantt.xlsx']!;
    const r3 = scheduleFromWorkbook(gantt, plan);
    expect(r3.ok).toBe(false);
    expect(scheduleFromWorkbook(new TextEncoder().encode('kein zip'), plan).ok).toBe(false);
  });

  it('refuses a To-do whose editable columns are missing', () => {
    const r = scheduleFromWorkbook(
      edited({}, (z) => {
        z[3] = z[3]!.slice(0, 8);
        for (let i = 4; i < z.length; i += 1) z[i] = z[i]!.slice(0, 8);
      }),
      plan,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.grund).toMatch(/begonnen am/);
  });

  it('reads To-do.xlsx of the separate files too', () => {
    const r = scheduleFromWorkbook(scheduleFiles(b, plan)['To-do.xlsx']!, plan);
    expect(r.ok && r.unveraendert).toBe(stepCount);
  });

  it('says when the file belongs to an older Fassung', () => {
    const bytes = scheduleWorkbook(b, plan);
    const withPart = newVersion(plan, { datum: '2026-10-22', grund: 'Basis', heute: DEMO_TODAY });
    const r = scheduleFromWorkbook(bytes, withPart);
    expect(r.ok && r.meldungen.some((m) => m.art === 'andere-fassung')).toBe(true);
  });
});

describe('terminplanAusCsv (the macro IstZurueckschreiben)', () => {
  it('reads the CSV with the marker and proposes the same way', () => {
    const csv = [
      `# lv-studio-Vorlage terminplan/1 · ${ACTUAL_FEEDBACK} · ${plan.projektName} · Stand ${DEMO_TODAY} · Fassung –`,
      'Schlüssel;Status;begonnen am;erledigt am;Notiz',
      `${k0};erledigt;2026-11-09;2026-12-02;"Notiz; mit Semikolon"`,
      `${k1};offen;;;`,
    ].join('\r\n');
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(csv)]);
    const r = scheduleFromCsv(bytes, plan);
    if (!r.ok) throw new Error(r.grund);
    expect(r.quelle).toBe('csv');
    expect(r.vorschlaege.length).toBe(1);
    expect(r.vorschlaege[0]!.neu.notiz).toBe('Notiz; mit Semikolon');
    expect(r.meldungen.some((m) => m.art === 'fehlende-zeilen')).toBe(true);
  });

  it('refuses a CSV whose marker names another sheet', () => {
    const csv = `# lv-studio-Vorlage terminplan/1 · Gantt · ${plan.projektName} · Stand ${DEMO_TODAY} · Fassung –\r\nSchlüssel;Status\r\n`;
    expect(scheduleFromCsv(new TextEncoder().encode(csv), plan).ok).toBe(false);
  });
});

describe('leseIstDatum', () => {
  it('reads date cells, ISO and serial numbers; refuses two-digit years and impossible days', () => {
    expect(readActualDate('3.5.2027')).toEqual({ ok: true, datum: '2027-05-03' });
    expect(readActualDate('03.05.2027')).toEqual({ ok: true, datum: '2027-05-03' });
    expect(readActualDate('2027-05-03')).toEqual({ ok: true, datum: '2027-05-03' });
    expect(readActualDate('46510')).toEqual({ ok: true, datum: '2027-05-03' });
    expect(readActualDate('3.5.27').ok).toBe(false);
    expect(readActualDate('31.02.2027').ok).toBe(false);
    expect(readActualDate('morgen').ok).toBe(false);
    expect(readActualDate('01.01.1999').ok).toBe(false);
  });
});
