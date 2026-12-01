import { readFileSync } from 'node:fs';
import { generateInto } from '@lv-studio/core';
import {
  DEMO_MAPPING,
  DEMO_PROJECT_NAME,
  defaultPrices,
  defaultRules,
  defaultTemplates,
  defaultUnits,
  demoTableV1,
  generate,
  parseRooms,
} from '@lv-studio/flaechen';
import {
  longTextOf,
  type Position,
  quantityOf,
  round2,
  shortTextOf,
  totalOf,
} from '@lv-studio/lv-model';
import { buildLvPdf } from '@lv-studio/pdf';
import { gaebToTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import { pdfToTable } from './index.js';

/**
 * Round trip LV → PDF → table (0042), on the page text — not on the marker.
 * The PDFs in `beispiele/` were written before the marker existed, so they are
 * read like any AVA's print; a freshly written one is built without `info`.
 * Every difference to the source LV is listed; the expected list is empty.
 */

const example = (path: string) =>
  new Uint8Array(readFileSync(new URL(`../../../../beispiele/${path}`, import.meta.url)));

function ok<T>(result: { ok: true; ergebnis: T } | { ok: false; fehler: string }): T {
  if (!result.ok) throw new Error(result.fehler);
  return result.ergebnis;
}

function demoLv() {
  const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
  const result = generate({
    rooms,
    rules: defaultRules(),
    prices: defaultPrices(),
    templates: defaultTemplates(),
    units: defaultUnits(),
  });
  return generateInto(result, { moduleKey: 'flaechen' });
}

const smooth = (s: unknown) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** Differences between the source positions and the table read from the PDF, one line each. */
function differences(
  positions: readonly Position[],
  title: ReadonlyMap<string, string>,
  lines: readonly Record<string, unknown>[],
  withPrices: boolean,
): string[] {
  const out: string[] = [];
  const byOz = new Map(lines.map((z) => [String(z.oz), z]));
  for (const p of positions) {
    const z = byOz.get(p.oz);
    if (!z) {
      out.push(`${p.oz}: fehlt in der PDF-Tabelle`);
      continue;
    }
    const target: Record<string, unknown> = {
      titelpfad: title.get(p.title),
      kurztext: smooth(shortTextOf(p)),
      langtext: smooth(longTextOf(p)),
      menge: round2(quantityOf(p)),
      einheit: p.unit,
      ep: withPrices ? p.unitPrice : null,
      gp: withPrices ? totalOf(p) : null,
    };
    for (const [field, valueText] of Object.entries(target)) {
      const actual = field === 'kurztext' || field === 'langtext' ? smooth(z[field]) : z[field];
      if (actual !== valueText) out.push(`${p.oz} ${field}: „${String(valueText)}“ ≠ „${String(actual)}“`);
    }
  }
  for (const z of lines) {
    if (!positions.some((p) => p.oz === z.oz)) out.push(`${String(z.oz)}: nur in der PDF`);
  }
  return out;
}

describe('round trip LV → PDF → Tabelle', () => {
  const lv = demoLv();
  const live = lv.positions.filter((p) => p.flags.isRemoved !== true);
  const title = new Map(lv.titles.map((t) => [t.key, t.name]));

  for (const withPrices of [false, true]) {
    it(`a freshly written LV PDF ${withPrices ? 'with' : 'without'} prices reads back without differences`, async () => {
      const pdf = buildLvPdf(
        lv.titles.map((t) => ({ oz: t.key, name: t.name })),
        lv.positions,
        {
          projectName: DEMO_PROJECT_NAME,
          withPrices: withPrices,
          vat: 19,
          date: new Date('2026-10-06T12:00:00.000Z'),
          producer: 'Test',
        },
      );
      const t = ok(await pdfToTable(pdf.bytes, 'LV.pdf'));
      expect(differences(live, title, t.zeilen, withPrices)).toEqual([]);
    });
  }

  it('beispiele/LV_Lindenhof_blanko.pdf and _bepreist.pdf match the demo LV', async () => {
    const blank = ok(await pdfToTable(example('LV_Lindenhof_blanko.pdf'), 'blanko.pdf'));
    expect(differences(live, title, blank.zeilen, false)).toEqual([]);
    const priced = ok(await pdfToTable(example('LV_Lindenhof_bepreist.pdf'), 'bepreist.pdf'));
    expect(differences(live, title, priced.zeilen, true)).toEqual([]);
  });

  it('the cover sheet of LV_mit_Deckblatt.pdf is reported line by line, the positions still match', async () => {
    const r = await pdfToTable(example('LV_mit_Deckblatt.pdf'), 'deckblatt.pdf');
    expect(differences(live, title, ok(r).zeilen, true)).toEqual([]);
    const coverSheet = r.bericht.filter(
      (m) => m.art === 'verworfen' && m.text.includes('keine OZ erkannt'),
    );
    expect(coverSheet.length).toBeGreaterThan(10);
    expect(coverSheet[0]?.text).toMatch(/^Zeile 1 \(Seite 1\): keine OZ erkannt/);
  });

  it('Feuerwache Nordtor Lese-LV (another writer) matches its X83 in text, quantity and unit', async () => {
    const r = await pdfToTable(
      example('feuerwache-nordtor/04_Lese-LV_Trockenbau_Nordtor.pdf'),
      'Lese-LV.pdf',
    );
    const pdf = ok(r);
    const xml = new TextDecoder().decode(
      example('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83'),
    );
    const x83 = ok(gaebToTable(xml, '01.X83')).tabelle;
    expect(pdf.zeilen).toHaveLength(x83.zeilen.length);
    const diff: string[] = [];
    x83.zeilen.forEach((target, i) => {
      const actual = pdf.zeilen[i] as Record<string, unknown>;
      // The reader of X83 knows no lot: 1.01.0010 there is 01.0010 in the print.
      if (!String(target.oz).endsWith(String(actual.oz))) diff.push(`${target.oz} ≠ ${actual.oz}`);
      for (const f of ['titelpfad', 'menge', 'einheit', 'ep'] as const) {
        if (target[f] !== actual[f]) diff.push(`${target.oz} ${f}: ${target[f]} ≠ ${actual[f]}`);
      }
      for (const f of ['kurztext', 'langtext'] as const) {
        if (smooth(target[f]) !== smooth(actual[f])) diff.push(`${target.oz} ${f}`);
      }
    });
    expect(diff).toEqual([]);
    // the blank price lines („EP ............") are a blank, not a number
    expect(pdf.zeilen.every((z) => z.ep === null && z.gp === null)).toBe(true);
    // header and footer removed and named
    expect(
      r.bericht.some((m) =>
        m.text.includes('Kopf-/Fußzeile auf 3 Seiten entfernt: „Seite 1 von 3“'),
      ),
    ).toBe(true);
  });

  it('the annotated Lese-LV (05) reads the same positions — annotations do not disturb the text', async () => {
    const a = ok(
      await pdfToTable(example('feuerwache-nordtor/04_Lese-LV_Trockenbau_Nordtor.pdf'), 'a.pdf'),
    );
    const b = ok(
      await pdfToTable(
        example('feuerwache-nordtor/05_Lese-LV_Trockenbau_Nordtor_mit_Kommentaren.pdf'),
        'b.pdf',
      ),
    );
    expect(b.zeilen).toEqual(a.zeilen);
  });
});
