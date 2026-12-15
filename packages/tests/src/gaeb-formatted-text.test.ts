import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkGaebStructure, exportGaeb } from '@lv-studio/gaeb';
import { buildLvPdf } from '@lv-studio/pdf';
import {
  type OutlineText,
  type OzMask,
  type Position,
  positionsWithFields,
  serializeText,
  type TextFields,
  textFieldToken,
  textRefToken,
  type Title,
  withResolvedFields,
} from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * NE12.4 · A formatted text (bold, lists, fields) in GAEB DA XML 3.3 and in the LV-PDF.
 *
 * Read before building (docs/open-questions-gaeb.md, „Formatierter Text“, XSD 3.3 2021-05 and Fachdokumentation
 * 3.3, Ausgabe 2023-01): the long text `DetailTxt/Text` (`tgFTextTC`) holds `p`, `ul`, `ol`; a `span` carries
 * the formatting in `style`, bold as `font-weight:bold` (FD 11.3.2, S. 82–85); a list item `li` holds `p` and a
 * nested list. The Kurztext (`tgMLText`) holds no list: a list item there is a paragraph with its lead in words.
 * A field is written as the project's value at the moment of writing, a missing one as „[… fehlt]“. Golden file
 * below; with `GAEB_XSD_DIR` (the unpacked GAEB ZIPs, outside the repository) it is checked against the official
 * XSD 3.3. Fictional data.
 */

const GOLDEN = './__golden__/texte/formatierter-text.X83';
const GOLDEN_FILE = fileURLToPath(new URL(GOLDEN, import.meta.url));
const SCRIPT = fileURLToPath(new URL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));

function pos(key: string, oz: string, short: string, longText: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.slice(0, oz.lastIndexOf('.')),
    unit: 'm²',
    source: { shortText: short, longText, quantity: 120 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
    ...extra,
  };
}

const fields: TextFields = {
  bauvorhaben: { label: 'Bauvorhaben', value: 'Kita Am Weiher (fiktiv)' },
  auftraggeber: { label: 'Auftraggeber', value: '' },
};
const mask: OzMask = { headings: [1, 2], position: 4, step: 10 };
const titles: Title[] = [
  { key: '1', name: 'Kita Am Weiher (fiktiv)' },
  { key: '1.01', name: 'Bodenbelag' },
];
const start: OutlineText = {
  id: 't1',
  slot: 0,
  text: serializeText([
    { list: null, level: 1, runs: [{ text: 'Vorbemerkung', bold: true }] },
    { list: null, level: 1, runs: [{ text: 'Für ' }, { field: 'bauvorhaben' }, { text: ' gilt ' }, { text: 'vorab', bold: true }, { text: ':' }] },
    { list: 'ul', level: 1, runs: [{ text: 'Zufahrt über den Hof' }] },
    { list: 'ul', level: 2, runs: [{ text: 'nur werktags', bold: true }] },
    { list: 'ul', level: 1, runs: [{ text: 'Lager nach Absprache' }] },
    { list: 'ol', level: 1, runs: [{ text: 'Auftraggeber: ' }, { field: 'auftraggeber' }] },
    { list: 'ol', level: 1, runs: [{ text: 'Abnahme gemeinsam' }] },
  ]),
};
const lino = pos('k:lino', '1.01.0010', 'Linoleum 2,5 mm', 'Linoleum 2,5 mm, vollflächig verklebt (fiktiv).');
const hint = pos('k:hint', '1.01.0015', 'Hinweis zum Belag', `{{ul}}Ausführung wie Pos. ${textRefToken('k:lino')}, jedoch {{b}}ohne Kleber{{/b}}\n{{ul}}Ort: ${textFieldToken('bauvorhaben')}`, { kind: 'text' });
const options = { projectName: 'Formatierter Text fiktiv', phase: '83' as const, version: '3.3' as const, date: '2026-12-10', mask };

function written() {
  const outlineTexts = [{ ...start, text: withResolvedFields(start.text, fields) }];
  return exportGaeb(positionsWithFields([lino, hint], fields), titles, { ...options, outlineTexts });
}

describe('NE12.4: a formatted text goes into GAEB as the schema carries it', () => {
  it('bold as a styled span, lists as ul/ol nested in li, fields as their values, a missing one said', async () => {
    const r = written();
    expect(r.xml).toContain('<span style="font-weight:bold">Vorbemerkung</span>');
    expect(r.xml).toContain('<ul><li><p><span>Zufahrt über den Hof</span></p><ul><li><p><span style="font-weight:bold">nur werktags</span></p></li></ul></li>');
    expect(r.xml).toContain('<ol><li><p><span>Auftraggeber: [Auftraggeber fehlt]</span></p></li><li><p><span>Abnahme gemeinsam</span></p></li></ol>');
    expect(r.xml).toContain('Kita Am Weiher (fiktiv)');
    expect(r.xml).toContain('Ausführung wie Pos. 1.01.0010, jedoch </span><span style="font-weight:bold">ohne Kleber</span>');
    expect(r.xml).not.toContain('{{');
    expect(checkGaebStructure(r.xml).errors).toEqual([]);
    await expect(r.xml).toMatchFileSnapshot(GOLDEN);
  });

  it('a list in the first line (the Kurztext, tgMLText) is a paragraph with its lead in words', () => {
    const outlineTexts = [{ id: 't2', slot: 0, text: '{{ul}}Erste Zeile als Punkt\nRest' }];
    const r = exportGaeb([lino], titles, { ...options, outlineTexts });
    expect(r.xml).toContain('<TextOutlTxt><p><span>• </span><span>Erste Zeile als Punkt</span></p></TextOutlTxt>');
    expect(checkGaebStructure(r.xml).errors).toEqual([]);
  });

  it('a plain text is written as before, one <p><span> per line', () => {
    const r = exportGaeb([lino], titles, { ...options, outlineTexts: [{ id: 't3', slot: 0, text: 'Zeile eins\n\nZeile drei' }] });
    expect(r.xml).toContain('<Text><p/><p><span>Zeile drei</span></p></Text>');
    expect(r.xml).toContain('<TextOutlTxt><p><span>Zeile eins</span></p></TextOutlTxt>');
  });

  it('the golden file, and the same LV as X81 and X82, pass the official XSD 3.3 when GAEB_XSD_DIR is set', () => {
    const xsd = process.env.GAEB_XSD_DIR;
    if (!xsd) return;
    const dir = mkdtempSync(join(tmpdir(), 'ne12-'));
    const files = (['81', '82'] as const).map((phase) => {
      const file = join(dir, `formatierter-text.X${phase}`);
      const outlineTexts = [{ ...start, text: withResolvedFields(start.text, fields) }];
      writeFileSync(file, exportGaeb(positionsWithFields([lino, hint], fields), titles, { ...options, phase, outlineTexts }).xml);
      return file;
    });
    const run = spawnSync(process.env.GAEB_PYTHON ?? 'python', [SCRIPT, xsd, GOLDEN_FILE, ...files], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML|SKIP/);
    expect(run.stdout.match(/GUELTIG /g)).toHaveLength(3);
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });
});

describe('NE12.4: the LV-PDF prints what the editor shows', () => {
  it('a formatted text prints its words, its leads and its bold; no token reaches the page', () => {
    const outlineTexts = [{ ...start, text: withResolvedFields(start.text, fields) }];
    const pdf = buildLvPdf(
      titles.map((t) => ({ oz: t.key, name: t.name })),
      positionsWithFields([lino, hint], fields),
      { projectName: 'fiktiv', withPrices: false, vat: 19, date: new Date(2026, 11, 10), producer: 'Test', outlineTexts },
    );
    const raw = new TextDecoder('latin1').decode(pdf.bytes);
    expect(raw).not.toContain('{{');
    expect(raw).toContain('(Vorbemerkung)');
    expect(raw).toContain('(nur werktags)');
    expect(raw).toContain('\x95');
    expect(raw).toContain('(1.)');
    expect(raw).toContain('[Auftraggeber fehlt]');
    expect(raw).toContain('1.01.0010, jedoch ');
  });
});
