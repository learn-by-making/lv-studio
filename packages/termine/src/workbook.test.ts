import {
  dateToExcelSerial,
  type XlsxWriteSheet,
  type XlsxValue,
  type XlsxCellObject,
  xlsxFiles,
  xmlError,
  readZip,
  readZipStored,
} from '@lv-studio/datei';
import { readXlsx } from '@lv-studio/import';
import { describe, expect, it } from 'vitest';
import { DEMO_TODAY, demoSchedule } from './demo';
import { germanDate, isoWeek, plusKT } from './calendar.js';
import {
  layerText,
  stepKey,
  scheduleFiles,
  scheduleFileFolders,
  scheduleFileName,
  scheduleFolder,
  scheduleWorkbook,
  scheduleWorkbookCompressed,
} from './workbook.js';
import { ganttStepSign, weekFormula } from './workbook-gantt.js';
import { SHEET, HEADER, readTemplatesRow, MARKING, NAME, TODO_STATUS } from './workbook-text.js';
import { setDuration, setActual } from './plan';
import { calculateSchedule } from './calculation.js';
import { newVersion } from './tracking.js';

const plan = demoSchedule();
const b = calculateSchedule(plan, DEMO_TODAY);

const object = (w: XlsxValue): XlsxCellObject | null =>
  typeof w === 'object' && w !== null ? w : null;
const sheet = (allSheets: XlsxWriteSheet[], name: string) => allSheets.find((x) => x.name === name)!;
const lines = (bytes: Uint8Array, name: string) =>
  readXlsx(bytes).sheets.find((s) => s.name === name)!.rows;
const headerIndex = (rows: string[][]) => rows.findIndex((r) => r[0] === HEADER.schluessel);

function allFormulas(allSheets: XlsxWriteSheet[]): string[] {
  return allSheets.flatMap((x) =>
    x.zeilen.flatMap((z) => z.flatMap((w) => (object(w)?.formel ? [object(w)!.formel!] : []))),
  );
}

describe('terminplanWorkbook — the single workbook', () => {
  const bytes = scheduleWorkbook(b, plan);
  const folder = scheduleFolder(b, plan);

  it('has the six sheets, each with the marker line in A1', () => {
    const wb = readXlsx(bytes);
    expect(wb.sheets.map((s) => s.name)).toEqual([
      SHEET.info,
      SHEET.plan,
      SHEET.todo,
      SHEET.gantt,
      SHEET.lv,
      SHEET.kalender,
    ]);
    for (const s of wb.sheets) {
      const v = readTemplatesRow(s.rows[0]![0]!);
      expect(v).toEqual({
        blatt: s.name,
        projekt: 'Grundschule Am Weidengrund',
        stand: DEMO_TODAY,
        fassung: null,
      });
    }
  });

  it('every part is well-formed XML, stored and deflated', async () => {
    for (const e of xlsxFiles(folder.blaetter, folder.optionen)) {
      expect([e.name, typeof e.daten === 'string' ? xmlError(e.daten) : null]).toEqual([
        e.name,
        null,
      ]);
    }
    const files = readZipStored(bytes);
    expect(Object.keys(files)).toContain('xl/tables/table1.xml');
    const compressed = await scheduleWorkbookCompressed(b, plan);
    expect(compressed.length).toBeLessThan(bytes.length / 5);
    const unpacked = await readZip(compressed);
    expect(Object.keys(unpacked).sort()).toEqual(Object.keys(files).sort());
    expect(readXlsx(compressed).sheets.length).toBe(6);
  });

  it('is deterministic', () => {
    expect(Buffer.from(scheduleWorkbook(b, plan)).equals(Buffer.from(bytes))).toBe(true);
  });

  it('writes the Soll dates of LV-Studio into the plan sheet, one row per Los and step', () => {
    const rows = lines(bytes, SHEET.plan);
    const k = headerIndex(rows);
    expect(rows[k]).toEqual([
      HEADER.schluessel,
      HEADER.los,
      HEADER.gewerk,
      HEADER.vergabeart,
      HEADER.kontingent,
      HEADER.verfahren,
      HEADER.schritt,
      HEADER.verantwortlich,
      HEADER.dauer,
      HEADER.einheit,
      HEADER.sollBeginn,
      HEADER.sollEnde,
      HEADER.fruehestEnde,
      HEADER.puffer,
      HEADER.istBeginn,
      HEADER.istEnde,
      HEADER.status,
      HEADER.lage,
    ]);
    const data = rows.slice(k + 1);
    const steps = b.lose.reduce((n, l) => n + l.schritte.length, 0);
    expect(data.length).toBe(b.lose.length + steps);
    for (const l of b.lose) {
      const lotRow = data.find((r) => r[0] === l.losId)!;
      expect(lotRow[11]).toBe(germanDate(l.ausfuehrungsbeginn));
      expect(lotRow[3]).toMatch(/^(EU-weit|national|privat|offen)$/);
      for (const s of l.schritte) {
        const r = data.find((x) => x[0] === stepKey(l.losId, s.schrittId))!;
        expect(r[10]).toBe(germanDate(s.spaetestBeginn!));
        expect(r[11]).toBe(germanDate(s.spaetestEnde!));
        expect(r[16]).toBe('offen');
        expect(r[14]).toBe('');
      }
    }
  });

  it('groups the steps under their Los row (outline) and freezes the key columns', () => {
    const p = sheet(folder.blaetter, SHEET.plan);
    expect(p.zeilenGruppen?.length).toBe(b.lose.length);
    expect(p.fixiert).toEqual({ zeilen: 4, spalten: 3 });
  });

  it('marks every column: computed grey, formula blue, editable yellow — in words, not only colour', () => {
    const t = sheet(folder.blaetter, SHEET.todo);
    const marking = t.zeilen[2]!.map((w) => object(w)?.wert);
    const header = t.zeilen[3]!.map((w) => object(w)?.wert);
    const kindValue = Object.fromEntries(header.map((k, i) => [k, marking[i]]));
    expect(kindValue[HEADER.schluessel]).toBe(MARKING.wert);
    expect(kindValue[HEADER.faellig]).toBe(MARKING.formel);
    for (const h of [HEADER.todoStatus, HEADER.begonnen, HEADER.erledigt, HEADER.zustaendig, HEADER.notiz]) {
      expect(kindValue[h]).toBe(MARKING.hand);
    }
    const firstData = t.zeilen[4]!;
    expect(object(firstData[7]!)?.stil?.hintergrund).toBe('FFF2CC');
    expect(object(firstData[0]!)?.stil?.hintergrund).toBe('F2F2F2');
  });

  it('To-do: one row per step, an Excel table, a Status dropdown, due date by key lookup', () => {
    const t = sheet(folder.blaetter, SHEET.todo);
    const n = b.lose.reduce((x, l) => x + l.schritte.length, 0);
    expect(t.zeilen.length - 4).toBe(n);
    expect(t.tabelle).toEqual({
      name: 'ToDoListe',
      bereich: `A4:L${4 + n}`,
      stil: 'TableStyleLight1',
    });
    const list = t.pruefungen!.find((p) => p.art === 'liste');
    expect(list && 'werte' in list ? list.werte : null).toEqual(TODO_STATUS);
    const due = object(t.zeilen[4]![5]!)!;
    expect(due.formel).toBe(
      `IFERROR(IF(INDEX(${NAME.planSollEnde},MATCH($A5,${NAME.planSchluessel},0))="","",INDEX(${NAME.planSollEnde},MATCH($A5,${NAME.planSchluessel},0))),"")`,
    );
    // Sorted by due date.
    const rows = lines(bytes, SHEET.todo).slice(4);
    const iso = rows.map((r) => r[5]!.split('.').reverse().join('-'));
    expect([...iso].sort()).toEqual(iso);
  });

  it('plan sheet takes Ist and Status from the To-do by key, so sorting the To-do is safe', () => {
    const p = sheet(folder.blaetter, SHEET.plan);
    const r = p.zeilen.findIndex((z) => object(z[0]!)?.wert === 'rohbau#01/lv') + 1;
    const actual = object(p.zeilen[r - 1]![15]!)!;
    expect(actual.formel).toContain(`MATCH($A${r},${NAME.todoSchluessel},0)`);
    expect(actual.formel).toContain(NAME.todoErledigt);
    // Empty stays "", not 0.
    expect(actual.wert).toBe('');
    expect(actual.formel).toMatch(/^IFERROR\(IF\(INDEX\(.+\)="","",INDEX/);
  });

  it('every sheet a formula names exists, and every name it uses is defined', () => {
    const allSheets = new Set(folder.blaetter.map((x) => x.name));
    const defined = new Set(folder.optionen.namen!.map((n) => n.name));
    for (const f of allFormulas(folder.blaetter)) {
      for (const m of f.matchAll(/'([^']+)'!/g)) expect(allSheets.has(m[1]!)).toBe(true);
      for (const name of Object.values(NAME)) {
        if (new RegExp(`\\b${name}\\b`).test(f)) expect(defined.has(name)).toBe(true);
      }
    }
    for (const n of folder.optionen.namen!) {
      const m = /^'([^']+)'!/.exec(n.bezug);
      expect(m && allSheets.has(m[1]!)).toBe(true);
    }
  });

  it('uses no function that needs a newer Excel (_xlfn) and no structured or R1C1 reference', () => {
    for (const f of allFormulas(scheduleFolder(b, plan).blaetter)) {
      expect(f).not.toMatch(
        /ISOWEEKNUM|XLOOKUP|(?<!COUNT)IFS\(|MAXIFS|MINIFS|LET\(|FILTER\(|TEXTJOIN|\[#|\[@/,
      );
    }
  });

  it('the LV-Terminplan links to the plan sheet and matches lvTermine()', () => {
    const rows = lines(bytes, SHEET.lv);
    const k = headerIndex(rows) >= 0 ? headerIndex(rows) : rows.findIndex((r) => r[0] === 'Gewerk-ID');
    const shell = rows.slice(k + 1).find((r) => r[0] === 'rohbau')!;
    const l = b.lose.find((x) => x.gewerk === 'rohbau')!;
    const lv = l.schritte.find((s) => s.art === 'lv-bearbeitung')!;
    expect(shell[3]).toBe(germanDate(lv.spaetestBeginn!));
    expect(shell[4]).toBe(germanDate(lv.spaetestEnde!));
    const f = allFormulas([sheet(folder.blaetter, SHEET.lv)]);
    expect(f.some((x) => x.includes(`'${SHEET.plan}'!$K$`))).toBe(true);
  });

  it('the Kalender lists the holidays and closure days of the range, used by the Gantt', () => {
    const rows = lines(bytes, SHEET.kalender).slice(4);
    expect(rows.some((r) => r[0] === '25.12.2026' && r[3] === '1. Weihnachtstag')).toBe(true);
    expect(rows.some((r) => r[0] === '08.03.2027' && r[2] === 'Feiertag (BE)')).toBe(true);
    expect(rows.filter((r) => r[3] === 'Weihnachtspause (fiktiv)').length).toBe(12 + 12);
    const name = folder.optionen.namen!.find((n) => n.name === NAME.freieTage)!;
    expect(name.bezug).toBe(`'${SHEET.kalender}'!$A$5:$A$${rows.length + 4}`);
  });

  it('Info: Stand, Fassung, an editable Vorwarnzeit (vorbelegt) and links to every sheet', () => {
    const info = sheet(folder.blaetter, SHEET.info);
    const text = info.zeilen.flatMap((z) => z.map((w) => String(object(w)?.wert ?? ''))).join('\n');
    expect(text).toContain('keine Fassung gespeichert');
    expect(text).toContain('default, keine Vorschrift');
    const left = info.zeilen.flatMap((z) =>
      z.flatMap((w) => (object(w)?.link ? [object(w)!.link!] : [])),
    );
    expect(left.map((l) => ('blatt' in l ? l.blatt : null))).toEqual(
      expect.arrayContaining([SHEET.plan, SHEET.todo, SHEET.gantt, SHEET.lv, SHEET.kalender]),
    );
    const prewarning = folder.optionen.namen!.find((n) => n.name === NAME.vorwarnung)!;
    expect(prewarning.bezug).toBe(`'${SHEET.info}'!$B$9`);
    expect(object(info.zeilen[8]![1]!)?.wert).toBe(14);
    expect(object(info.zeilen[4]![1]!)?.datum).toBe(DEMO_TODAY);
  });

  it('names a Fassung once there is one', () => {
    const withPart = newVersion(plan, { datum: '2026-10-22', grund: 'Basis', heute: DEMO_TODAY });
    const x = scheduleFolder(calculateSchedule(withPart, DEMO_TODAY), withPart);
    expect(readTemplatesRow(String(object(x.blaetter[0]!.zeilen[0]![0]!)?.wert))?.fassung).toBe(1);
  });

  it('file name is ASCII', () => {
    expect(scheduleFileName('Grundschule Am Weidengrund')).toBe(
      'Terminplan_Grundschule_Am_Weidengrund.xlsx',
    );
    expect(scheduleFileName('Büro Süd / Ost')).toBe('Terminplan_Buero_Sued_Ost.xlsx');
  });
});

describe('missing is never zero', () => {
  // The Rohbau's procedure gets a step without a duration: that Los cannot be computed.
  const shell = b.lose.find((l) => l.gewerk === 'rohbau')!;
  const broken = setDuration(plan, shell.terminschieneId!, shell.schritte[1]!.schrittId, null);
  const bk = calculateSchedule(broken, DEMO_TODAY);
  const bytes = scheduleWorkbook(bk, broken);

  it('a Los that cannot be computed keeps empty date cells and says why', () => {
    expect(bk.lose.filter((l) => !l.berechnet).length).toBeGreaterThan(0);
    const rows = lines(bytes, SHEET.plan);
    for (const l of bk.lose.filter((x) => !x.berechnet)) {
      const r = rows.find((x) => x[0] === l.losId)!;
      expect(r[6]).toMatch(/^nicht berechnet: /);
      expect(r[10]).toBe('');
      expect(r[12]).toBe('');
      expect(r[13]).toBe('');
      expect(rows.some((x) => x[0]!.startsWith(`${l.losId}/`))).toBe(false);
    }
    expect(lines(bytes, SHEET.todo).some((r) => r[0]!.startsWith('rohbau#'))).toBe(false);
  });

  it('no cell that LV-Studio could not fill reads as 0', () => {
    for (const s of readXlsx(bytes).sheets.filter(
      (x) => x.name !== SHEET.gantt && x.name !== SHEET.info,
    )) {
      const data = s.rows.slice(4);
      // Dauer and Puffer are the only number columns in the plan sheet.
      const allowed =
        s.name === SHEET.plan
          ? new Set([8, 13])
          : s.name === SHEET.lv
            ? new Set([7])
            : new Set<number>();
      for (const r of data)
        r.forEach((c, i) => {
          if (c === '0') expect(allowed.has(i)).toBe(true);
        });
    }
  });
});

describe('Gantt without macros', () => {
  const folder = scheduleFolder(b, plan);
  const g = sheet(folder.blaetter, SHEET.gantt);
  const H = 7;

  it('has a timeline from a Monday covering every date, start and raster as editable cells', () => {
    const start = object(g.zeilen[1]![2]!)!.datum!;
    expect(new Date(start).getUTCDay()).toBe(1);
    expect(object(g.zeilen[1]![4]!)!.wert).toBe(7);
    const header = g.zeilen[6]!;
    const last = object(header[header.length - 1]!)!.datum!;
    for (const l of b.lose) expect(l.ausfuehrungsbeginn <= plusKT(last, 6)).toBe(true);
    expect(object(header[H]!)!.formel).toBe(NAME.ganttStart);
    expect(object(header[H + 1]!)!.formel).toBe(`H7+${NAME.ganttRaster}`);
    const nameList = folder.optionen.namen!;
    expect(nameList.find((n) => n.name === NAME.ganttStart)!.bezug).toBe(`'${SHEET.gantt}'!$C$2`);
    expect(nameList.find((n) => n.name === NAME.ganttRaster)!.bezug).toBe(`'${SHEET.gantt}'!$E$2`);
  });

  it('marks today with ▼ in exactly one column, and holidays with F', () => {
    const today = g.zeilen[3]!.slice(H).map((w) => object(w)!.wert);
    expect(today.filter((x) => x === '▼').length).toBe(1);
    const free = g.zeilen[5]!.slice(H).map((w) => object(w)!.wert);
    const header = g.zeilen[6]!.slice(H).map((w) => object(w)!.datum!);
    const christmas = header.findIndex((d) => d <= '2026-12-25' && plusKT(d, 6) >= '2026-12-25');
    expect(free[christmas]).toBe('F');
    expect(free.filter((x) => x === 'F').length).toBeGreaterThan(5);
  });

  it('shades Soll as S, the Zuschlag as Z and the Ausführungsbeginn as A — letters, not only colour', () => {
    const r = g.zeilen.findIndex((z) => object(z[0]!)?.wert === 'rohbau#01');
    const lotRow = g.zeilen[r]!.slice(H).map((w) => object(w)!.wert);
    expect(lotRow.filter((x) => x === 'A').length).toBe(1);
    const surcharge = b.lose[0]!.schritte.find((s) => s.art === 'zuschlag')!;
    const zr = g.zeilen.findIndex((z) => object(z[0]!)?.wert === `rohbau#01/${surcharge.schrittId}`);
    expect(g.zeilen[zr]!.slice(H).map((w) => object(w)!.wert)).toContain('Z');
    const lv = g.zeilen[r + 1]!.slice(H).map((w) => object(w)!.wert);
    expect(lv).toContain('S');
    expect(object(g.zeilen[r + 1]![H]!)!.formel).toContain('"Ü"');
    const cf = g.bedingteFormate!.map((x) => x.formel);
    expect(cf).toEqual(expect.arrayContaining(['H8="Ü"', 'H8="I"', 'H8="S"', 'OR(H8="Z",H8="A")']));
  });

  it('the letter rules: Soll, Ist, overdue, Zuschlag', () => {
    const x = {
      sollBeginn: '2027-01-04',
      sollEnde: '2027-01-15',
      istBeginn: null,
      istEnde: null,
      status: 'offen',
      zuschlag: false,
    };
    expect(ganttStepSign('2027-01-04', 7, x, '2026-12-01')).toBe('S');
    expect(ganttStepSign('2027-01-18', 7, x, '2026-12-01')).toBe('');
    // Not done and the Soll end has passed: overdue cells up to today.
    expect(ganttStepSign('2027-01-18', 7, x, '2027-01-27')).toBe('Ü');
    expect(ganttStepSign('2027-01-25', 7, x, '2027-01-27')).toBe('Ü');
    expect(ganttStepSign('2027-02-01', 7, x, '2027-01-27')).toBe('');
    // Done late: Ist wins, no overdue.
    const isDone = { ...x, istBeginn: '2027-01-11', istEnde: '2027-01-20', status: 'erledigt' };
    expect(ganttStepSign('2027-01-18', 7, isDone, '2027-01-27')).toBe('I');
    expect(ganttStepSign('2027-01-04', 7, isDone, '2027-01-27')).toBe('S');
    // Started, not done: Ist up to today.
    const running = { ...x, istBeginn: '2027-01-05', status: 'in Arbeit' };
    expect(ganttStepSign('2027-01-04', 7, running, '2027-01-12')).toBe('I');
    expect(
      ganttStepSign(
        '2027-01-04',
        1,
        { ...x, zuschlag: true, sollBeginn: '2027-01-04', sollEnde: '2027-01-04' },
        '2026-12-01',
      ),
    ).toBe('Z');
  });

  it('a recorded Ist shows as I, and overdue steps say „überfällig" in the To-do', () => {
    const lv = b.lose[0]!.schritte[0]!;
    const withActual = setActual(plan, {
      losId: b.lose[0]!.losId,
      schrittId: lv.schrittId,
      status: 'erledigt',
      beginn: lv.spaetestBeginn!,
      ende: lv.spaetestEnde!,
    });
    const later = '2027-03-01';
    const b2 = calculateSchedule(withActual, later);
    const x = scheduleFolder(b2, withActual);
    const gantt = sheet(x.blaetter, SHEET.gantt);
    const r = gantt.zeilen.findIndex(
      (z) => object(z[0]!)?.wert === stepKey(b.lose[0]!.losId, lv.schrittId),
    );
    expect(gantt.zeilen[r]!.slice(H).map((w) => object(w)!.wert)).toContain('I');
    const rows = readXlsx(scheduleWorkbook(b2, withActual))
      .sheets.find((s) => s.name === SHEET.todo)!
      .rows.slice(4);
    const resolved = rows.find((z) => z[0] === stepKey(b.lose[0]!.losId, lv.schrittId))!;
    expect(resolved[7]).toBe('erledigt');
    expect(resolved[9]).toBe(germanDate(lv.spaetestEnde!));
    expect(resolved[6]).toBe('erledigt');
    expect(rows.some((z) => z[6] === 'überfällig')).toBe(true);
    const todo = sheet(x.blaetter, SHEET.todo);
    expect(todo.bedingteFormate!.some((c) => c.formel === '$G5="überfällig"')).toBe(true);
  });

  it('day raster: one column per day, W on weekends', () => {
    const x = scheduleFolder(b, plan, { raster: 'tag' });
    const gt = sheet(x.blaetter, SHEET.gantt);
    expect(gt.zeilen[6]!.length - H).toBeGreaterThan(6 * (g.zeilen[6]!.length - H));
    const free = gt.zeilen[5]!.slice(H, H + 7).map((w) => object(w)!.wert);
    expect(free.slice(5)).toEqual(['W', 'W']);
    expect(object(gt.zeilen[1]![4]!)!.wert).toBe(1);
  });

  it('the KW formula gives the ISO week (classic functions only)', () => {
    // Evaluate the formula the way Excel does: serial numbers, WEEKDAY type 1 (Sunday = 1).
    const serial = (iso: string) => dateToExcelSerial(iso)!;
    const weekday = (s: number) => ((s - 1) % 7) + 1; // serial 1 = 1900-01-01 = Sunday in Excel
    const year = (s: number) => new Date(Date.UTC(1899, 11, 30) + s * 86400000).getUTCFullYear();
    const date = (y: number, m: number, d: number) =>
      serial(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    const kw = (A: number) => {
      const j = year(A - weekday(A - 1) + 4);
      return Math.floor((A - date(j, 1, 3) + weekday(date(j, 1, 3)) + 5) / 7);
    };
    expect(weekFormula('H$7')).toBe(
      'INT((H$7-DATE(YEAR(H$7-WEEKDAY(H$7-1)+4),1,3)+WEEKDAY(DATE(YEAR(H$7-WEEKDAY(H$7-1)+4),1,3))+5)/7)',
    );
    for (let d = '2026-01-05'; d < '2030-01-01'; d = plusKT(d, 7)) {
      expect(kw(serial(d))).toBe(Number(isoWeek(d).slice(6)));
    }
  });
});

describe('lageText', () => {
  it('words for done, late, soon and fine', () => {
    expect(layerText('erledigt', '2027-01-10', '2027-01-12', '2027-02-01', 14)).toBe(
      'erledigt, verspätet',
    );
    expect(layerText('erledigt', '2027-01-10', null, '2027-02-01', 14)).toBe('erledigt');
    expect(layerText('offen', '2027-01-10', null, '2027-01-11', 14)).toBe('überfällig');
    expect(layerText('in Arbeit', '2027-01-20', null, '2027-01-11', 14)).toBe('bald fällig');
    expect(layerText('offen', '2027-03-20', null, '2027-01-11', 14)).toBe('');
    expect(layerText('offen', null, null, '2027-01-11', 14)).toBe('');
  });
});

describe('separate files', () => {
  const folders = scheduleFileFolders(b, plan);

  it('writes Vergabeterminplan.xlsx, To-do.xlsx and Gantt.xlsx, each well-formed', () => {
    expect(folders.map((m) => m.dateiname)).toEqual([
      'Vergabeterminplan.xlsx',
      'To-do.xlsx',
      'Gantt.xlsx',
    ]);
    for (const m of folders) {
      for (const e of xlsxFiles(m.blaetter, m.optionen)) {
        if (typeof e.daten === 'string')
          expect([m.dateiname, e.name, xmlError(e.daten)]).toEqual([m.dateiname, e.name, null]);
      }
    }
    const bytes = scheduleFiles(b, plan);
    expect(Object.keys(bytes)).toEqual(['Vergabeterminplan.xlsx', 'To-do.xlsx', 'Gantt.xlsx']);
    expect(readXlsx(bytes['To-do.xlsx']!).sheets.map((s) => s.name)).toEqual([
      SHEET.info,
      SHEET.todo,
    ]);
  });

  it('formulas stay inside their file (no external links); siblings are reached by hyperlink', () => {
    for (const m of folders) {
      const here = new Set(m.blaetter.map((x) => x.name));
      for (const f of allFormulas(m.blaetter)) {
        expect(f).not.toMatch(/\[[^\]]*\.xlsx\]/);
        for (const s of f.matchAll(/'([^']+)'!/g)) expect(here.has(s[1]!)).toBe(true);
      }
      const defined = new Set(m.optionen.namen!.map((n) => n.name));
      for (const f of allFormulas(m.blaetter)) {
        for (const name of Object.values(NAME)) {
          if (new RegExp(`\\b${name}\\b`).test(f))
            expect([m.dateiname, name, defined.has(name)]).toEqual([m.dateiname, name, true]);
        }
      }
    }
    const todo = folders[1]!;
    const left = todo.blaetter[0]!.zeilen.flatMap((z) =>
      z.flatMap((w) => (object(w)?.link ? [object(w)!.link!] : [])),
    );
    expect(left.some((l) => 'datei' in l && l.datei === 'Vergabeterminplan.xlsx')).toBe(true);
    // In To-do.xlsx the due date is a value as of the Stand.
    const due = object(todo.blaetter[1]!.zeilen[4]![5]!)!;
    expect(due.formel).toBeUndefined();
    expect(due.datum).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
