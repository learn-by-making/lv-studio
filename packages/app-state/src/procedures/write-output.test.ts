/**
 * Writing an Ausgabe-Baustein over hand-built input: no store, no run, no download. The exporters
 * the store owns are stand-ins that say what they were asked; the GAEB gate, the exchange file and
 * the report writers are the real ones. Projects and positions are fictional.
 */
import { outputFileName } from '@lv-studio/archive';
import { emptyProject, type Position, type Project, type Title } from '@lv-studio/lv-model';
import type { ConvertedTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import { gaebQuantityGate } from '../gaeb-gate.js';
import { STANDARD_LV_OPTIONS, sumsRuleNow } from '../lv-actions.js';
import type { OutputPrepared } from '../output.js';
import type { ExportFormat } from '../store.js';
import {
  type OutputWriteInput,
  type OutputWriters,
  outputChoiceOf,
  outputWriteOf,
  writtenResultOf,
} from './write-output.js';

const STAMP = new Date(2026, 11, 6, 10, 0);

const position = (oz: string, quantity: number | null, removed = false): Position => ({
  key: `k:${oz}`,
  oz,
  title: '01',
  unit: 'm²',
  source: { shortText: `Belag ${oz}`, longText: '', quantity: quantity ?? 0 },
  unitPrice: null,
  contributions: [],
  skipped: [],
  formula: '',
  overrides: {},
  unlocked: {},
  conflicts: {},
  changes: {},
  flags: removed ? { isRemoved: true } : {},
  ...(quantity === null ? { quantityMissing: true } : {}),
});

const TITLES: Title[] = [{ key: '01', name: 'Böden' }];
const LV = {
  name: 'Böden Ahornweg',
  titles: TITLES,
  positions: [position('1.01.0010', 12), position('1.01.0020', 7)],
};
const PROJECT: Project = {
  ...emptyProject('Musterhaus Ahornweg'),
  titles: TITLES,
  positions: LV.positions,
};

const FINDINGS: ConvertedTable = {
  name: 'Befunde Ahornweg',
  spalten: [
    { key: 'pruefung', label: 'Prüfung' },
    { key: 'befund', label: 'Befund' },
  ],
  zeilen: [{ pruefung: 'Mengencheck', befund: 'Menge auffällig' }],
  hinweise: [],
};

function prepared(block: string, over: Partial<OutputPrepared>): OutputPrepared {
  return {
    kind: 'ausgabe',
    block,
    outputBlock: 'lv-ausgeben',
    format: 'x83',
    formatLabel: 'X83',
    report: [],
    lock: null,
    ...over,
  };
}

function input(
  definition: string,
  p: OutputPrepared | null,
  over: Partial<OutputWriteInput> & { format?: string } = {},
): OutputWriteInput {
  const { format, ...rest } = over;
  // „LV ausgeben“ ticks its formats (`formats`, none = X83); „Bericht schreiben“ chooses one.
  const config = format ? (definition === 'lv-ausgeben' ? { formats: [format] } : { format }) : {};
  return {
    blockId: 'b',
    instance: { definition, config },
    ran: p ? [{ kind: 'anderes' }, p] : undefined,
    project: PROJECT,
    trackContext: null,
    sumRule: sumsRuleNow({ lvOptions: STANDARD_LV_OPTIONS }),
    mask: STANDARD_LV_OPTIONS.mask,
    stamp: STAMP,
    allowMissingQuantity: false,
    ...rest,
  };
}

/** Stand-ins for the store's exporters: the station keeps the real gate, the rest says what it got. */
function writers() {
  const asked: {
    format: ExportFormat;
    pdfPrices: boolean;
    allowMissingQuantity?: boolean;
    stamp: Date;
  }[] = [];
  const w: OutputWriters = {
    stationsFile: (lv, _project, o) => {
      asked.push({
        format: o.format,
        pdfPrices: o.pdfPrices,
        allowMissingQuantity: o.allowMissingQuantity,
        stamp: o.stamp,
      });
      const blocked = gaebQuantityGate(lv.positions, o.format, o.allowMissingQuantity);
      if (blocked) return { blocked };
      return {
        content: `${o.format}${o.pdfPrices ? ' bepreist' : ''}`,
        label: `LV_${o.format}`,
        extension: o.format,
        kind: o.format,
        mime: `test/${o.format}`,
        note: 'erster Hinweis',
        withoutKind: o.format === 'x83' ? 'Positionsart nicht geschrieben' : '',
      };
    },
    exportWordLv: (_o, lv) =>
      lv && !lv.positions.every((x) => x.flags.isRemoved)
        ? { name: `${lv.name}.docx`, bytes: new Uint8Array([1, 2]) }
        : null,
    exportExcelLv: (o, lv) =>
      lv && !lv.positions.every((x) => x.flags.isRemoved)
        ? {
            name: `${lv.name}${o?.prices ? ' bepreist' : ''}.xlsx`,
            bytes: new Uint8Array([3, o?.longText ? 1 : 0]),
            hints: ['Excel-Hinweis'],
          }
        : null,
  };
  return { w, asked };
}

const gaeb = prepared('b', { outputBlock: 'lv-ausgeben', format: 'x83', lv: LV });

describe('refusals before a file is made', () => {
  it('a missing instance or one that is not an Ausgabe-Baustein', () => {
    expect(outputChoiceOf({ ...input('lv-ausgeben', gaeb), instance: undefined })).toEqual({
      ok: false,
      reason: 'Kein Ausgabe-Baustein.',
    });
    expect(outputChoiceOf(input('lv', gaeb))).toEqual({
      ok: false,
      reason: 'Kein Ausgabe-Baustein.',
    });
  });

  it('a block that has not run, or whose run prepared another block', () => {
    const notRun = {
      ok: false,
      reason: '„LV ausgeben“ ist noch nicht gelaufen — erst die Kette ausführen.',
    };
    expect(outputChoiceOf(input('lv-ausgeben', null))).toEqual(notRun);
    expect(outputChoiceOf(input('lv-ausgeben', { ...gaeb, block: 'andere' }))).toEqual(notRun);
  });

  it('a format the block does not have, and a planned format with its reason', () => {
    expect(outputChoiceOf(input('lv-ausgeben', gaeb, { format: 'x99' }))).toEqual({
      ok: false,
      reason: 'Format „x99“ gibt es bei „LV ausgeben“ nicht.',
    });
    const planned = outputChoiceOf(input('lv-ausgeben', gaeb, { format: 'da11' }));
    expect(planned).toEqual({
      ok: false,
      reason: 'DA11 schreibt LV-Studio noch nicht; das Aufmaß bleibt in der Abrechnung.',
    });
    const bcf = outputChoiceOf(
      input(
        'bericht-schreiben',
        prepared('b', { outputBlock: 'bericht-schreiben', format: 'csv', findings: FINDINGS }),
        { format: 'bcf' },
      ),
    );
    expect(bcf).toMatchObject({ ok: false, reason: expect.stringContaining('BCF') });
  });

  it('no project open', () => {
    expect(outputChoiceOf(input('lv-ausgeben', gaeb, { project: null }))).toEqual({
      ok: false,
      reason: 'Kein Projekt geöffnet.',
    });
  });

  it('the format of the config wins over the one of the run', () => {
    const choice = outputChoiceOf(input('lv-ausgeben', gaeb, { format: 'x81' }));
    expect(choice).toMatchObject({ name: 'LV ausgeben', chosen: 'x81', format: { id: 'x81' } });
    expect(outputChoiceOf(input('lv-ausgeben', gaeb))).toMatchObject({ chosen: 'x83' });
  });

  it('„LV ausgeben“ writes the ticked format asked for, the first ticked without one, never another', () => {
    const ticked = {
      ...input('lv-ausgeben', gaeb),
      instance: { definition: 'lv-ausgeben', config: { formats: ['bieter', 'x82'] } },
    };
    expect(outputChoiceOf(ticked)).toMatchObject({ chosen: 'x82' });
    expect(outputChoiceOf({ ...ticked, format: 'bieter' })).toMatchObject({ chosen: 'bieter' });
    expect(outputChoiceOf({ ...ticked, format: 'word-lv' })).toEqual({
      ok: false,
      reason: 'Format „word-lv“ ist bei „LV ausgeben“ nicht angehakt.',
    });
    expect(
      outputChoiceOf({ ...ticked, instance: { definition: 'lv-ausgeben', config: { formats: [] } } }),
    ).toEqual({ ok: false, reason: 'Bei „LV ausgeben“ ist kein Format angehakt.' });
  });
});

describe('refusals while the file is made', () => {
  it('the GAEB gate names the positions without quantity, and the override lets the file through', () => {
    const missing = {
      ...gaeb,
      lv: { ...LV, positions: [position('1.01.0010', 12), position('1.01.0020', null)] },
    };
    const { w, asked } = writers();
    const r = outputWriteOf(input('lv-ausgeben', missing), w);
    expect(r).toEqual({
      ok: false,
      reason: expect.stringMatching(
        /^GAEB nicht geschrieben – 1 Position ohne Menge: 1\.01\.0020 Belag 1\.01\.0020\. .*„Trotzdem schreiben“ wählen/,
      ),
      missing: [{ oz: '1.01.0020', shortText: 'Belag 1.01.0020' }],
    });
    expect(
      outputWriteOf(input('lv-ausgeben', missing, { allowMissingQuantity: true }), w),
    ).toMatchObject({ ok: true });
    expect(asked.map((a) => a.allowMissingQuantity)).toEqual([false, true]);
  });

  it('nothing to write: no LV for Word or Excel, no findings for the report', () => {
    const empty = { ...LV, positions: [position('1.01.0010', 12, true)] };
    const nothing = (block: string) => ({
      ok: false,
      reason: `„${block}“ hat nichts zu schreiben — kein LV angekommen.`,
    });
    for (const format of ['word-lv', 'excel-lv']) {
      const p = prepared('b', { outputBlock: 'lv-ausgeben', format, lv: empty });
      expect(outputWriteOf(input('lv-ausgeben', p, { format }), writers().w)).toEqual(
        nothing('LV ausgeben'),
      );
    }
    const report = prepared('b', { outputBlock: 'bericht-schreiben', format: 'csv' });
    expect(outputWriteOf(input('bericht-schreiben', report), writers().w)).toEqual(
      nothing('Bericht schreiben'),
    );
    const gaebNothing = prepared('b', { format: 'x83' });
    expect(outputWriteOf(input('lv-ausgeben', gaebNothing), writers().w)).toEqual(
      nothing('LV ausgeben'),
    );
  });

  it('the report PDF of a table without columns is refused with the writer’s reason', () => {
    const p = prepared('b', {
      outputBlock: 'bericht-schreiben',
      format: 'pdf',
      findings: { ...FINDINGS, spalten: [] },
    });
    expect(outputWriteOf(input('bericht-schreiben', p), writers().w)).toEqual({
      ok: false,
      reason: '„Befunde Ahornweg“ hat keine Spalten.',
    });
  });

  it('no project for exportWrite', () => {
    expect(writtenResultOf('LV ausgeben', null)).toEqual({
      ok: false,
      reason: 'Kein Projekt geöffnet.',
    });
    expect(writtenResultOf('LV ausgeben', 'Download a.pdf')).toEqual({
      ok: true,
      text: 'LV ausgeben: Download a.pdf',
    });
  });
});

describe('one file per Ausgabe-Baustein', () => {
  it('LV ausgeben, GAEB: the Export-Station file in the chosen format, with the Positionsart sentence', () => {
    const { w, asked } = writers();
    const r = outputWriteOf(input('lv-ausgeben', gaeb, { format: 'x82' }), w);
    expect(r).toEqual({
      ok: true,
      name: 'LV ausgeben',
      file: {
        fileName: outputFileName({ label: 'LV_x82', extension: 'x82', date: STAMP }),
        content: 'x82',
        mime: 'test/x82',
        kind: 'x82',
        what: 'X82 · 2 Positionen · Baustein „LV ausgeben“',
        extra: '',
        note: 'erster Hinweis',
      },
    });
    expect(asked).toEqual([
      { format: 'x82', pdfPrices: false, allowMissingQuantity: false, stamp: STAMP },
    ]);
    const x83 = outputWriteOf(input('lv-ausgeben', gaeb), w);
    expect(x83).toMatchObject({ ok: true, file: { extra: 'Positionsart nicht geschrieben' } });
  });

  it('LV ausgeben, PDF: the LV-PDF, priced only in the format „bepreist“; removed positions are not counted', () => {
    const lv = { ...LV, positions: [...LV.positions, position('1.01.0030', 3, true)] };
    const p = prepared('b', { outputBlock: 'lv-ausgeben', format: 'bieter', lv });
    const { w, asked } = writers();
    expect(outputWriteOf(input('lv-ausgeben', p, { format: 'bieter' }), w)).toMatchObject({
      ok: true,
      file: { content: 'pdf', kind: 'pdf', what: 'PDF · 2 Positionen · Baustein „LV ausgeben“' },
    });
    expect(outputWriteOf(input('lv-ausgeben', p, { format: 'bepreist' }), w)).toMatchObject({
      ok: true,
      file: { content: 'pdf bepreist' },
    });
    expect(asked.map((a) => [a.format, a.pdfPrices])).toEqual([
      ['pdf', false],
      ['pdf', true],
    ]);
  });

  it('LV ausgeben, Tabelle: Excel, Excel priced, the Mengenermittlung and Word', () => {
    const p = prepared('b', { outputBlock: 'lv-ausgeben', format: 'excel-lv', lv: LV });
    const { w } = writers();
    const excelMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    expect(outputWriteOf(input('lv-ausgeben', p, { format: 'excel-lv' }), w)).toEqual({
      ok: true,
      name: 'LV ausgeben',
      file: {
        fileName: 'Böden Ahornweg.xlsx',
        content: new Uint8Array([3, 1]),
        mime: excelMime,
        kind: 'xlsx',
        what: 'Excel-LV · Baustein „LV ausgeben“',
        note: 'Excel-Hinweis',
      },
    });
    expect(
      outputWriteOf(input('lv-ausgeben', p, { format: 'excel-lv-preise' }), w),
    ).toMatchObject({
      file: {
        fileName: 'Böden Ahornweg bepreist.xlsx',
        what: 'Excel-LV bepreist · Baustein „LV ausgeben“',
      },
    });
    expect(outputWriteOf(input('lv-ausgeben', p, { format: 'csv' }), w)).toMatchObject({
      file: {
        content: 'csv',
        kind: 'csv',
        what: 'CSV · 2 Positionen · Baustein „LV ausgeben“',
      },
    });
    expect(outputWriteOf(input('lv-ausgeben', p, { format: 'word-lv' }), w)).toEqual({
      ok: true,
      name: 'LV ausgeben',
      file: {
        fileName: 'Böden Ahornweg.docx',
        content: new Uint8Array([1, 2]),
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        kind: 'docx',
        what: 'Word-LV · Baustein „LV ausgeben“',
      },
    });
  });

  it('LV ausgeben, Austausch: lvstudio-lv/1 with the Spur and the Gewerk of the track, else of the project', () => {
    const p = prepared('b', {
      outputBlock: 'lv-ausgeben',
      format: 'lvstudio-lv/1',
      lv: LV,
    });
    const project = {
      ...PROJECT,
      name: 'Musterhaus: Ahornweg',
      info: { ...PROJECT.info, gewerk: ' Bodenbelag ' },
    };
    const r = outputWriteOf(input('lv-ausgeben', p, { project, format: 'lvstudio-lv/1' }), writers().w);
    expect(r).toMatchObject({
      ok: true,
      name: 'LV ausgeben',
      file: {
        fileName: 'Musterhaus_ Ahornweg.lvstudio-lv.json',
        mime: 'application/json;charset=utf-8',
        kind: 'lvstudio-lv',
        what: 'lvstudio-lv/1 · Baustein „LV ausgeben“',
      },
    });
    const text = r.ok ? (r.file.content as string) : '';
    expect(text.endsWith('}\n')).toBe(true);
    const json = JSON.parse(text) as {
      format: string;
      lvs: { spur: string | null; gewerk: string | null; positionen: unknown[] }[];
    };
    expect(json.format).toBe('lvstudio-lv/1');
    expect(json.lvs[0]).toMatchObject({ spur: null, gewerk: 'Bodenbelag' });
    expect(json.lvs[0]?.positionen).toHaveLength(2);
    const tracked = outputWriteOf(
      input('lv-ausgeben', p, {
        project,
        format: 'lvstudio-lv/1',
        trackContext: { track: 'Spur A', trade: 'Estrich', name: 'Estrich' },
      }),
      writers().w,
    );
    const lvs = JSON.parse(tracked.ok ? (tracked.file.content as string) : '{}').lvs as {
      spur: string;
      gewerk: string;
    }[];
    expect(lvs[0]).toMatchObject({ spur: 'Spur A', gewerk: 'Estrich' });
  });

  it('Bericht schreiben: the findings as CSV, or as a PDF report', () => {
    const p = prepared('b', {
      outputBlock: 'bericht-schreiben',
      format: 'csv',
      findings: FINDINGS,
    });
    const csv = outputWriteOf(input('bericht-schreiben', p), writers().w);
    expect(csv).toMatchObject({
      ok: true,
      name: 'Bericht schreiben',
      file: {
        fileName: 'Befunde_Ahornweg.csv',
        mime: 'text/csv;charset=utf-8',
        kind: 'csv',
        what: 'Befunde · 1 Zeilen · Baustein „Bericht schreiben“',
      },
    });
    expect(csv.ok && (csv.file.content as string)).toContain('Menge auffällig');
    const pdf = outputWriteOf(input('bericht-schreiben', p, { format: 'pdf' }), writers().w);
    expect(pdf).toMatchObject({
      ok: true,
      file: {
        fileName: 'Befunde_Ahornweg.pdf',
        mime: 'application/pdf',
        kind: 'pdf',
        what: 'Prüfbericht · 1 Befunde · Baustein „Bericht schreiben“',
      },
    });
    expect(pdf.ok && pdf.file.content instanceof Uint8Array).toBe(true);
  });
});
