import { describe, expect, it } from 'vitest';
import { SHEET, HEADER } from './workbook-text.js';
import {
  scheduleVba,
  scheduleVbaBytes,
  scheduleVbaReadme,
  vbaComment,
  checkVba,
  vbaText,
} from './vba';

const opt = { projektName: 'Grundschule Am Weidengrund', stand: '2026-10-21' };
const text = scheduleVba(opt);

/** Decodes a VBA string expression `"a" & ChrW(252) & "b"` back. */
function decode(expr: string): string {
  return expr
    .split(' & ')
    .map((t) => {
      const m = /^ChrW\((\d+)\)$/.exec(t);
      if (m) return String.fromCharCode(Number(m[1]));
      return t.slice(1, -1).replace(/""/g, '"');
    })
    .join('');
}

describe('terminplanVba', () => {
  it('is a module with the three documented subs and nothing for mail', () => {
    expect(text.startsWith('Attribute VB_Name = "LVStudioTerminplan"\r\n')).toBe(true);
    expect(text).toContain('Option Explicit');
    const subs = [...text.matchAll(/^Public Sub (\w+)\(\)/gm)].map((m) => m[1]);
    expect(subs).toEqual(['GanttAktualisieren', 'DateienVerknuepfen', 'IstZurueckschreiben']);
    expect(text).not.toMatch(/ToDoAusOutlook/);
  });

  it('is pure ASCII with CRLF line ends', () => {
    expect([...text].every((c) => c.charCodeAt(0) < 0x7f)).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(scheduleVbaBytes(opt).length).toBe(text.length);
  });

  it('contains none of the forbidden calls', () => {
    expect(checkVba(text)).toEqual([]);
  });

  it('the check catches forbidden calls', () => {
    const evil = [
      'Shell "cmd.exe"',
      'Set o = CreateObject("WScript.Shell")',
      'Kill "C:\\x.txt"',
      'Private Declare PtrSafe Function x Lib "kernel32" () As Long',
      'x = "https://example.org"',
      'ThisWorkbook.Save',
      'Sub Auto_Open()',
    ];
    for (const z of evil) expect(checkVba(z).length).toBeGreaterThan(0);
  });

  it('balances Sub/Function/If/For/Do blocks', () => {
    // Join continued lines (` _`) first.
    const lines = text
      .replace(/ _\r\n\s*/g, ' ')
      .split('\r\n')
      .map((z) => z.trim())
      .filter((z) => !z.startsWith("'"));
    const countOf = (re: RegExp) => lines.filter((z) => re.test(z)).length;
    expect(countOf(/^(Public |Private )?Sub /)).toBe(countOf(/^End Sub$/));
    expect(countOf(/^(Public |Private )?Function /)).toBe(countOf(/^End Function$/));
    expect(countOf(/^(If|ElseIf) .* Then$/) - countOf(/^ElseIf /)).toBe(countOf(/^End If$/));
    expect(countOf(/^For /)).toBe(countOf(/^Next\b/));
    expect(countOf(/^Do /)).toBe(countOf(/^Loop$/));
  });

  it('builds every heading it looks for from the workbook constants (ChrW for umlauts)', () => {
    const value = (fn: string) => {
      const m = new RegExp(`    ${fn} = (.+)\\r\\n`).exec(text);
      return m ? decode(m[1]!) : null;
    };
    expect(value('T_SCHLUESSEL')).toBe(HEADER.schluessel);
    expect(value('T_SOLL_ENDE')).toBe(HEADER.sollEnde);
    expect(value('T_FAELLIG')).toBe(HEADER.faellig);
    expect(value('T_BLATT_TODO')).toBe(SHEET.todo);
    expect(value('T_IST_RUECKMELDUNG')).toBe('Ist-Rückmeldung');
    expect(value('T_TRENNER')).toBe(' · ');
    expect(decode(vbaText('a"b'))).toBe('a"b');
    expect(vbaComment('Fälligkeit „über"')).toBe('Faelligkeit "ueber"');
  });

  it('looks for the files of 80_Termine by the names it is given, relative to the workbook', () => {
    expect(text).toContain(
      'DateiListe = Array("Vergabeterminplan.xlsx", "To-do.xlsx", "Gantt.xlsx")',
    );
    expect(text).toContain('ThisWorkbook.Path & Application.PathSeparator');
    const own = scheduleVba({ ...opt, dateien: { gesamt: 'Terminplan_Weidengrund.xlsm' } });
    expect(own).toContain('Array("Terminplan_Weidengrund.xlsm", "Vergabeterminplan.xlsx"');
    // Never overwrites a formula, never saves, writes a new CSV only.
    expect(text).toContain('If Not zelle.HasFormula Then');
    expect(text).toContain('If Len(Dir(pfad)) > 0 Then');
  });

  it('LIESMICH explains the import, .xlsm and allowing macros for this one file', () => {
    const l = scheduleVbaReadme(opt);
    expect(l).toContain('Datei importieren');
    expect(l).toContain('.xlsm');
    expect(l).toContain('„Zulassen"');
    expect(l).toContain('nicht herabsetzen');
  });
});
