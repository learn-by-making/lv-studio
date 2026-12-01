import { runChecks } from '@lv-studio/check';
import {
  applyUpdate,
  carryManual,
  diffRooms,
  generateInto,
  nextHistoryId,
  planUpdate,
  setOverride,
} from '@lv-studio/core';
import { generate } from '@lv-studio/flaechen';
import { exportGaeb, importGaeb } from '@lv-studio/gaeb';
import { applyProfile, bestProfile, createProfile, readCsv } from '@lv-studio/import';
import { netTotal, type Position, quantityOf, round2 } from '@lv-studio/lv-model';
import { buildLvPdf } from '@lv-studio/pdf';
import { recogniseTemplate } from '@lv-studio/template';
import { describe, expect, it } from 'vitest';
import { bytesOf, importRooms, lvFrom, position, row, rowsOf, settings } from './demo-helpers.js';

/**
 * The Kita Sonnenhof demo files (fictional, `beispiele/_erzeugen_v2.py`) run
 * through the real pipeline: read → detect → parse → generate → merge into an
 * LV → check → GAEB X83 and back, plus the source update.
 *
 * The numbers asserted for single rooms were worked out by hand from the
 * rectangle each room is generated from (width × depth, 2 × (width + depth))
 * and the shipped placeholder rules — they are not copied from the engine's
 * output. Where a test documents a limit rather than a wish, its name starts
 * with „Grenze:". Where it found a bug, the comment says „Fixed (was a bug)".
 */

const BASE = 'Raumliste_Sonnenhof.csv';
const base = importRooms(BASE);
const { lv } = lvFrom(base.rooms);

describe('Raumliste_Sonnenhof.csv — the clean reference', () => {
  it('is read as UTF-8 with BOM and semicolons', () => {
    const read = readCsv(bytesOf(BASE));
    expect(read).toMatchObject({ delimiter: ';', encoding: 'utf-8', hadBom: true });
  });

  it('finds every room field by name, with full confidence', () => {
    expect(base.found.headerRow).toBe(0);
    expect(base.found.missing).toEqual([]);
    const mapped = base.mapping.filter((entry) => entry.field !== '');
    expect(mapped).toHaveLength(11);
    expect(mapped.every((entry) => entry.confidence === 'high')).toBe(true);
  });

  it('has 117 rooms over four storeys', () => {
    expect(base.rooms).toHaveLength(117);
    const per = (storey: string) => base.rooms.filter((room) => room.storey === storey).length;
    expect([per('UG'), per('EG'), per('1. OG'), per('2. OG')]).toEqual([19, 44, 43, 11]);
  });

  it('warns about exactly the two rooms without a clear height, by row', () => {
    expect(base.warnings.map((warning) => warning.text)).toEqual([
      'Lichte Höhe fehlt: 0.T1 Treppenhaus (Zeile 64)',
      'Lichte Höhe fehlt: 2.10 Abstellraum Dachschräge (Zeile 117)',
    ]);
  });

  it('is not mistaken for a takeoff template of our own', () => {
    expect(recogniseTemplate(base.rows)).toBeNull();
  });
});

describe('positions from the reference list', () => {
  it('produces the thirteen surface positions in OZ order', () => {
    expect(lv.positions.map((entry) => entry.oz)).toEqual([
      '1.01.0010',
      '1.01.0020',
      '1.02.0010',
      '1.02.0020',
      '1.03.0010',
      '1.03.0020',
      '1.03.0030',
      '1.04.0010',
      '1.04.0020',
      '1.05.0010',
      '1.05.0020',
      '1.05.0030',
      '1.05.0040',
    ]);
  });

  it('sums the floor areas to the totals of the room book', () => {
    // Totals computed independently from the CSV (decimal sum per finish).
    expect(quantityOf(position(lv.positions, 'screed'))).toBe(2137.55);
    expect(quantityOf(position(lv.positions, 'screedSealed'))).toBe(184.04);
    expect(quantityOf(position(lv.positions, 'floorTiles'))).toBe(435.93);
    expect(quantityOf(position(lv.positions, 'carpet'))).toBe(285.72);
    expect(quantityOf(position(lv.positions, 'linoleum'))).toBe(905.46);
    expect(quantityOf(position(lv.positions, 'rubber'))).toBe(326.4);
    // 49 rooms with a plastered ceiling.
    expect(quantityOf(position(lv.positions, 'plasterCeiling'))).toBe(551.93);
    expect(position(lv.positions, 'plasterCeiling').contributions).toHaveLength(49);
  });

  it('Gruppenraum 0.21 by hand: 7,20 × 6,50 m, LH 3,00 m, suspended ceiling', () => {
    // A = 46,80 m², U = 27,40 m. Openings above 2,50 m²: T 2,85 + F 4,32 × 2 = 11,49 m².
    expect(row(position(lv.positions, 'linoleum'), '0.21').quantity).toBe(46.8);
    // Paint: 27,40 × 3,00 = 82,20 − 11,49 = 70,71 m².
    expect(row(position(lv.positions, 'paintWall'), '0.21')).toMatchObject({
      base: 82.2,
      deduction: 11.49,
      quantity: 70.71,
      effectiveHeight: 3,
    });
    // Plaster runs 0,30 m above the suspended ceiling: 27,40 × 3,30 = 90,42 − 11,49 = 78,93 m².
    expect(row(position(lv.positions, 'plasterWall'), '0.21')).toMatchObject({
      base: 90.42,
      quantity: 78.93,
      effectiveHeight: 3.3,
    });
    // Skirting without a door list: five doors × 1,01 m flat = 27,40 − 5,05 = 22,35 m.
    expect(row(position(lv.positions, 'woodSkirting'), '0.21').quantity).toBe(22.35);
    // No ceiling position: an Abhangdecke is not a plastered ceiling.
    expect(
      position(lv.positions, 'plasterCeiling').contributions.some(
        (entry) => entry.roomId === '0.21',
      ),
    ).toBe(false);
  });

  it('Waschraum 0.25 by hand: tiles to 2,00 m, every opening above 0,10 m² deducted', () => {
    // U = 2 × (4,20 + 3,60) = 15,60 m; 15,60 × 2,00 = 31,20 − (1,78 + 1,53 + 1,20) = 26,69 m².
    expect(row(position(lv.positions, 'wallTiles'), '0.25')).toMatchObject({
      base: 31.2,
      deduction: 4.51,
      quantity: 26.69,
    });
    expect(row(position(lv.positions, 'floorTiles'), '0.25').quantity).toBe(15.12);
    expect(row(position(lv.positions, 'paintCeiling'), '0.25').quantity).toBe(15.12);
  });

  it('skips the rooms without a clear height, with the reason, and never as zero', () => {
    for (const key of ['paintWall', 'plasterWall']) {
      const wall = position(lv.positions, key);
      expect(wall.skipped).toEqual([
        '0.T1 Treppenhaus (Lichte Höhe fehlt)',
        '2.10 Abstellraum Dachschräge (Lichte Höhe fehlt)',
      ]);
      expect(wall.contributions.some((entry) => entry.roomId === '0.T1')).toBe(false);
    }
    // The floor of the same stairwell is still measured: one missing value
    // removes what depends on it, nothing else.
    expect(row(position(lv.positions, 'floorTiles'), '0.T1').quantity).toBe(15.68);
  });

  it('keeps every quantity traceable: rooms, formula and no position without a source', () => {
    for (const entry of lv.positions) {
      expect(entry.contributions.length).toBeGreaterThan(0);
      expect(entry.formula).not.toBe('');
      const sum = round2(entry.contributions.reduce((total, part) => total + part.quantity, 0));
      expect(sum).toBe(quantityOf(entry));
    }
  });
});

describe('Mengencheck on the reference list — it reports, it never changes', () => {
  const before = JSON.stringify(lv.positions);
  const checked = runChecks({ positions: lv.positions, titles: lv.titles });

  it('leaves every position exactly as it was', () => {
    expect(JSON.stringify(lv.positions)).toBe(before);
  });

  it('ran all eleven checks', () => {
    expect([...checked.ran].sort()).toEqual(
      [
        'abzugsanteil',
        'ausreisser',
        'nullmenge',
        'ohneQuelle',
        'relation',
        'verhaeltnis',
        'ozDoppelt',
        'ozLuecke',
        'titelLeer',
        'ohneKurztext',
        'ohneEinheit',
      ].sort(),
    );
    expect(checked.notRun).toEqual([]);
  });

  it('a generated LV passes the structure checks: no duplicate OZ, no gap, no empty title', () => {
    const structural = ['ozDoppelt', 'ozLuecke', 'titelLeer', 'ohneKurztext', 'ohneEinheit'];
    expect(checked.findings.filter((finding) => structural.includes(finding.check))).toEqual([]);
  });

  it('flags the Windfang 0.01: 11,82 of 26,40 m² are openings (44,77 %)', () => {
    // 2,40 × 2,00 m, U 8,80 × 3,00 = 26,40; deducted: entrance 4,62 + 2 × 3,60 window.
    const found = checked.findings.filter(
      (finding) => finding.check === 'abzugsanteil' && finding.at.roomId === '0.01',
    );
    expect(found.map((finding) => finding.at.oz).sort()).toEqual(['1.02.0010', '1.04.0010']);
    expect(found[0]?.evidence).toEqual([
      { label: 'Brutto', value: '26,40 m²' },
      { label: 'Abzug', value: '11,82 m²' },
      { label: 'Bleibt', value: '14,58 m²' },
      { label: 'Grenzwert', value: '40,00 %' },
    ]);
  });

  it('flags the narrow Putzmittelraum 0.17: 13,16 m² wall on 1,33 m² floor', () => {
    // 1,40 × 0,95 m, U 4,70 × 2,80 = 13,16; 13,16 / 1,33 = 9,89 > 6.
    const ratio = checked.findings.find(
      (finding) =>
        finding.check === 'verhaeltnis' &&
        finding.at.roomId === '0.17' &&
        finding.at.oz === '1.04.0010',
    );
    expect(ratio?.text).toBe('Wand zu Boden 9,89 in 0.17: 1.04.0010');
    expect(ratio?.severity).toBe('auffaellig');
  });

  it('flags the hall 0.02 skirting: 13 doors at the flat 1,01 m eat 46,89 %', () => {
    // 28,00 m perimeter − 13 × 1,01 = 14,87 m; the door list would replace the flat value.
    const skirting = checked.findings.find(
      (finding) => finding.check === 'abzugsanteil' && finding.at.roomId === '0.02',
    );
    expect(skirting?.text).toBe('Abzüge 46,89 % in 0.02: 1.03.0030');
  });

  it('compares 87 painted rooms for outliers — the 89 Anstrich rooms minus the 2 skipped', () => {
    const outlier = checked.findings.find(
      (finding) =>
        finding.check === 'ausreisser' &&
        finding.at.roomId === '0.17' &&
        finding.at.oz === '1.02.0010',
    );
    expect(outlier?.evidence).toContainEqual({ label: 'Vergleichsräume', value: '87' });
  });

  it('gives every finding its numbers', () => {
    expect(checked.findings.length).toBe(10);
    for (const finding of checked.findings) expect(finding.evidence.length).toBeGreaterThan(0);
  });
});

describe('GAEB X83 export and re-import of the Kita LV', () => {
  const exported = exportGaeb(lv.positions, lv.titles, {
    projectName: 'Kita Sonnenhof',
    phase: '83',
    version: '3.3',
  });
  const back = importGaeb(exported.xml, 'Kita_Sonnenhof_LV.X83');

  it('writes one Item per position and no prices', () => {
    expect(exported.positionCount).toBe(13);
    expect((exported.xml.match(/<Item RNoPart=/g) ?? []).length).toBe(13);
    expect(exported.xml).not.toContain('<UP>');
    expect(exported.xml).toContain('<Qty>2137.550</Qty>');
  });

  it('reads back project, titles, OZ, units, quantities and short texts', () => {
    expect(back.phase).toBe('83');
    expect(back.projectName).toBe('Kita Sonnenhof');
    expect(back.titles.map((title) => title.key)).toEqual(lv.titles.map((title) => title.key));
    expect(back.positions.map((entry) => entry.oz)).toEqual(lv.positions.map((entry) => entry.oz));
    back.positions.forEach((entry, index) => {
      const original = lv.positions[index] as Position;
      expect(entry.unit).toBe(original.unit);
      expect(entry.source.quantity).toBeCloseTo(quantityOf(original), 2);
      expect(entry.source.shortText).toBe(original.source.shortText);
    });
  });

  it('brings the positions back as manual ones — a GAEB file has no rooms behind it', () => {
    expect(back.positions.every((entry) => entry.manual === true)).toBe(true);
    // And the check says so, rather than trusting the numbers.
    const findings = runChecks({ positions: back.positions }).findings;
    // Once, as a hint with the count — an imported quantity is not a contradiction (0040).
    const ohne = findings.filter((finding) => finding.check === 'ohneQuelle');
    expect(ohne).toHaveLength(1);
    expect(ohne[0]?.severity).toBe('hinweis');
    expect(ohne[0]?.text).toBe('13 Positionen ohne Rechenweg (importiert)');
  });

  it('X82 carries a price per position and sums to the LV net total', () => {
    const x82 = exportGaeb(lv.positions, lv.titles, {
      projectName: 'Kita Sonnenhof',
      phase: '82',
      version: '3.3',
    });
    const reread = importGaeb(x82.xml, 'Kita_Sonnenhof_LV.X82');
    const total = round2(
      reread.positions.reduce(
        (sum, entry) => sum + (entry.unitPrice ?? 0) * entry.source.quantity,
        0,
      ),
    );
    expect(Math.abs(total - netTotal(lv.positions))).toBeLessThan(0.5);
  });
});

describe('PDF of the Kita LV', () => {
  it('renders a multi-page priced LV without embedding a font', () => {
    const pdf = buildLvPdf(
      lv.titles.map((title) => ({ oz: title.key, name: title.name })),
      lv.positions,
      {
        projectName: 'Kita Sonnenhof',
        withPrices: true,
        vat: 19,
        date: new Date('2026-10-12T12:00:00.000Z'),
        producer: 'LV-Studio Test',
      },
    );
    const text = new TextDecoder('latin1').decode(pdf.bytes);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).not.toContain('/FontFile');
    expect(pdf.pages).toBeGreaterThan(1);
  });
});

/* ------------------------------------------------------------------------ *
 * The messy variants. Each carries exactly one kind of mess.
 * ------------------------------------------------------------------------ */

/** What a variant produces, in a comparable form. */
function shapeOf(rooms: Parameters<typeof lvFrom>[0]) {
  return lvFrom(rooms).lv.positions.map((entry) => `${entry.key}=${quantityOf(entry)}`);
}
const reference = shapeOf(base.rooms);

describe('variants that must give the same LV as the reference', () => {
  it.each([
    ['Raumliste_Sonnenhof.xlsx'],
    ['Raumliste_Sonnenhof_englisch.xlsx'],
    ['Raumliste_Sonnenhof_windows1252.csv'],
  ])('%s', (name) => {
    const imported = importRooms(name);
    expect(imported.found.missing).toEqual([]);
    expect(imported.rooms).toHaveLength(117);
    expect(shapeOf(imported.rooms)).toEqual(reference);
  });

  it('Windows-1252 is recognised and named, not turned into mojibake', () => {
    const read = readCsv(bytesOf('Raumliste_Sonnenhof_windows1252.csv'));
    expect(read.encoding).toBe('windows-1252');
    expect(read.rows[0]).toContain('Öffnungen');
    expect(read.rows.some((cells) => cells.includes('Büro Leitung'))).toBe(true);
  });

  it('English headers: „Net Area [m2]" is only a partial name hit, so it asks for a look', () => {
    const imported = importRooms('Raumliste_Sonnenhof_englisch.xlsx');
    expect(imported.mapping.find((entry) => entry.column === 'Net Area [m2]')).toMatchObject({
      field: 'floorArea',
      confidence: 'medium',
    });
  });
});

describe('Raumliste_Sonnenhof_einheiten.csv — units inside the values', () => {
  const imported = importRooms('Raumliste_Sonnenhof_einheiten.csv');
  const { lv: withUnits } = lvFrom(imported.rooms);

  it('reads „46,80 m²", „27,40 m" and „3,00 m" as numbers', () => {
    const group = imported.rooms.find((room) => room.id === '0.21');
    expect(group).toMatchObject({ floorArea: 46.8, perimeter: 27.4, height: 3 });
    expect(quantityOf(position(withUnits.positions, 'paintWall'))).toBe(
      quantityOf(position(lv.positions, 'paintWall')),
    );
  });

  it('Grenze: „ca. 13,02 m²" is not a number — the room is skipped with a reason, not zeroed', () => {
    const room = imported.rooms.find((entry) => entry.id === '0.03');
    expect(room?.floorArea).toBeNull();
    expect(position(withUnits.positions, 'linoleum').skipped).toContain(
      '0.03 Elternwarteraum (Bodenfläche fehlt)',
    );
    // The total is short by exactly that room's 13,02 m² — visible, not hidden.
    expect(round2(905.46 - quantityOf(position(withUnits.positions, 'linoleum')))).toBe(13.02);
  });

  // Fixed (was a bug): `parseOpenings()` dropped „F 2,16 m² ×2" without a
  // word, so the deduction silently became smaller. The area may now carry the
  // format's own „m²", and `parseRooms` reports the reading — as it reports
  // any entry it cannot read at all.
  it('reports an openings entry it cannot read (room 0.06)', () => {
    const room = imported.rooms.find((entry) => entry.id === '0.06');
    expect(room?.openings).toHaveLength(3);
    expect(imported.warnings.some((warning) => warning.text.includes('0.06'))).toBe(true);
  });
});

describe('Raumliste_Sonnenhof_englisch_punkt.csv — English export with dot decimals', () => {
  const imported = importRooms('Raumliste_Sonnenhof_englisch_punkt.csv');

  it('detects the comma separator and every column', () => {
    expect(readCsv(bytesOf('Raumliste_Sonnenhof_englisch_punkt.csv')).delimiter).toBe(',');
    expect(imported.found.missing).toEqual([]);
  });

  // Fixed (was a bug): `parseDe()` treated every dot as a thousands
  // separator, so „46.80" became 4680 and „2.60" became 260. „2.60" cannot be
  // a German thousands group (a group has three digits), so it is not
  // ambiguous and is now read as a decimal dot.
  it('reads „46.80" as 46,80 m², not 4680', () => {
    const room = imported.rooms.find((entry) => entry.id === '0.21');
    expect(room?.floorArea).toBe(46.8);
  });

  it('gives the same rooms and the same LV as the German reference', () => {
    expect(shapeOf(imported.rooms)).toEqual(reference);
    const { lv: english } = lvFrom(imported.rooms);
    expect(english.positions.map((entry) => `${entry.key} ${quantityOf(entry)}`)).toEqual(
      lv.positions.map((entry) => `${entry.key} ${quantityOf(entry)}`),
    );
    // No three-decimal value in the file, so nothing was ambiguous.
    expect(imported.warnings.some((warning) => warning.kind === 'number')).toBe(false);
  });
});

describe('Raumliste_Sonnenhof_kopfblock.csv / .xlsx — header block above, sum row below', () => {
  it.each([['Raumliste_Sonnenhof_kopfblock.csv'], ['Raumliste_Sonnenhof_kopfblock.xlsx']])(
    '%s: finds the header in row 6 and maps the abbreviations',
    (name) => {
      const imported = importRooms(name);
      expect(imported.found.headerRow).toBe(5);
      expect(imported.found.missing).toEqual([]);
      expect(imported.mapping.find((entry) => entry.column === 'T/F')?.field).toBe('openings');
    },
  );

  it('leaves the sum row „Summe NRF" out of the rooms, and says so with its line', () => {
    const imported = importRooms('Raumliste_Sonnenhof_kopfblock.csv');
    expect(imported.rooms).toHaveLength(117);
    expect(imported.rooms.some((room) => room.id.startsWith('Summe'))).toBe(false);
    expect(imported.warnings.filter((warning) => warning.kind === 'totalRow')).toEqual([
      expect.objectContaining({
        text: 'Summenzeile nicht als Raum übernommen: „Summe NRF“ (Zeile 125, Bodenfläche 2137,55)',
      }),
    ]);
  });

  // Fixed (was a bug): the total row under the table was parsed as a room and
  // doubled every floor quantity (screed 4.275,10 m²). It is now recognised by
  // its room number („Summe …", „Gesamt …") and left out with a warning.
  it('does not count the sum row into the screed', () => {
    const imported = importRooms('Raumliste_Sonnenhof_kopfblock.csv');
    expect(quantityOf(position(lvFrom(imported.rooms).lv.positions, 'screed'))).toBe(2137.55);
  });

  // Fixed (was a bug): `parseRooms()` numbered rows as „index + 2". `toTable`
  // now keeps each row's file line, and the warnings use it.
  it('names the file line of a room without height (0.T1 is in line 69)', () => {
    const imported = importRooms('Raumliste_Sonnenhof_kopfblock.csv');
    expect(imported.warnings.map((warning) => warning.text)).toContain(
      'Lichte Höhe fehlt: 0.T1 Treppenhaus (Zeile 69)',
    );
  });
});

describe('Raumliste_Sonnenhof_verbundene_zellen.xlsx — two header rows, merged cells', () => {
  const imported = importRooms('Raumliste_Sonnenhof_verbundene_zellen.xlsx');

  it('skips the banner row above the header and reads all 117 rooms', () => {
    expect(imported.found.headerRow).toBe(1);
    expect(imported.found.missing).toEqual([]);
    expect(imported.rooms).toHaveLength(117);
    expect(shapeOf(imported.rooms)).toEqual(reference);
  });

  it('Grenze: a merged cell reaches only its first row — notes and storeys go missing, never get invented', () => {
    const first = imported.rooms.find((room) => room.id === '0.21');
    const second = imported.rooms.find((room) => room.id === '0.22');
    expect(first?.note).toBe('Gruppe 1');
    expect(second?.note).toBe('');
    // Only the first room of each storey block carries the storey.
    expect(imported.rooms.filter((room) => room.storey !== '').map((room) => room.id)).toEqual([
      'U.01',
      '0.01',
      '1.01',
      '2.01',
    ]);
  });
});

describe('Raumliste_Sonnenhof_hoehe_fehlt.csv — clear heights that are not numbers', () => {
  const imported = importRooms('Raumliste_Sonnenhof_hoehe_fehlt.csv');
  const { lv: gaps } = lvFrom(imported.rooms);

  it('treats empty, „s. Schnitt", „variabel" and „?" as missing, with a warning per room', () => {
    const missing = imported.warnings
      .filter((warning) => warning.kind === 'height')
      .map((warning) => warning.text.split(' ')[3]);
    // 2.02 („0,00") is missing too: a height of zero is no height.
    expect(missing).toEqual(['0.04', '0.21', '0.T1', '1.03', '1.T1', '2.02', '2.10']);
  });

  it('skips those rooms in every wall position and says why', () => {
    const paint = position(gaps.positions, 'paintWall');
    expect(paint.skipped).toHaveLength(7);
    expect(paint.skipped).toContain('0.21 Gruppenraum (Lichte Höhe fehlt)');
    // 70,71 m² of 0.21 and the walls of the others are missing — not zero rows.
    expect(paint.contributions.some((entry) => entry.roomId === '0.21')).toBe(false);
  });

  // Fixed (was a bug): „0,00" is a number, so room 2.02 contributed a wall of
  // 25,20 × 0,00 = 0,00 m² that no check named. A clear height of zero is a
  // missing input written as a number: `parseRooms` now makes it missing and
  // warns with what was written.
  it('does not let a clear height of 0,00 m become a 0 m² wall (2.02)', () => {
    const paint = position(gaps.positions, 'paintWall');
    expect(paint.skipped.some((entry) => entry.startsWith('2.02'))).toBe(true);
    expect(imported.warnings.map((warning) => warning.text)).toContain(
      'Lichte Höhe fehlt: 2.02 Fortbildung (Zeile 109, eingetragen „0,00“)',
    );
  });

  it('2.02 leaves no zero row behind — neither in paint nor in the plaster strip', () => {
    // Before the fix the plaster row survived as the 0,30 m allowance above
    // the suspended ceiling (7,56 m²). Without a height there is no wall.
    for (const key of ['paintWall', 'plasterWall']) {
      const wall = position(gaps.positions, key);
      expect(wall.contributions.some((entry) => entry.roomId === '2.02')).toBe(false);
      expect(wall.skipped.some((entry) => entry.startsWith('2.02'))).toBe(true);
    }
    // The floor of 2.02 is still measured.
    expect(row(position(gaps.positions, 'linoleum'), '2.02').quantity).toBe(38.88);
  });
});

describe('Raumliste_Sonnenhof_doppelt.csv — duplicate room numbers', () => {
  const imported = importRooms('Raumliste_Sonnenhof_doppelt.csv');

  it('keeps both rooms, gives the second a suffix and warns with both lines', () => {
    expect(imported.rooms).toHaveLength(119);
    expect(imported.rooms.find((room) => room.id === '0.24-2')?.name).toBe('Garderobe Erweiterung');
    expect(imported.warnings.map((warning) => warning.text)).toContain(
      'Raumnummer doppelt: 0.24 (Garderobe, Zeile 43 und Garderobe Erweiterung, Zeile 44)',
    );
  });

  it('counts the duplicate rooms into the quantities — nothing silently dropped', () => {
    // + 6,00 m² Kautschuk (0.24-2) and + 4,80 m² Linoleum (1.10-2).
    const { lv: doubled } = lvFrom(imported.rooms);
    expect(quantityOf(position(doubled.positions, 'rubber'))).toBe(332.4);
    expect(quantityOf(position(doubled.positions, 'linoleum'))).toBe(910.26);
  });
});

describe('Raumliste_Sonnenhof_spalte_umbenannt.csv — „NRF [m²]" renamed to „NGF netto [m²]"', () => {
  const imported = importRooms('Raumliste_Sonnenhof_spalte_umbenannt.csv');

  // Changed (0023): „NGF" is a floor-area synonym now. „NGF netto" is a part
  // hit, so the column is mapped at medium confidence — proposed for the
  // planner to check, not silently taken as certain.
  it('detection reads „NGF netto [m²]" as the floor area, at medium confidence', () => {
    expect(imported.found.missing).toEqual([]);
    const entry = imported.mapping.find((m) => m.column === 'NGF netto [m²]');
    expect(entry?.field).toBe('floorArea');
    expect(entry?.confidence).toBe('medium');
  });

  it('a remembered profile still matches the file', () => {
    const profile = createProfile({
      id: 'p1',
      name: 'Raumbuch Sonnenhof',
      header: base.table.header,
      mapping: base.mapping,
      createdAt: '2026-10-12T08:00:00.000Z',
    });
    expect(bestProfile([profile], imported.table.header)).toBe(profile);
    const applied = applyProfile(profile, imported.table.header, imported.found.mapping);
    expect(applied.filter((entry) => entry.confidence === 'profile')).toHaveLength(10);
  });

  it('with the detected mapping, the rooms equal the reference', () => {
    expect(shapeOf(imported.rooms)).toEqual(reference);
    expect(imported.warnings.some((warning) => warning.text.includes('Bodenfläche'))).toBe(false);
  });
});

/* ------------------------------------------------------------------------ *
 * Source update: Stand 2 of the room list.
 * ------------------------------------------------------------------------ */

describe('Raumliste_Sonnenhof_Stand2.csv — source update with manual values', () => {
  const OPTIONS = { moduleKey: 'flaechen' };
  const v2 = importRooms('Raumliste_Sonnenhof_Stand2.csv');
  const result2 = generate({ rooms: v2.rooms, ...settings() });

  // The planner measured the linoleum on site and the floor tiles too.
  const linoleum = position(lv.positions, 'linoleum');
  const tiles = position(lv.positions, 'floorTiles');
  const first = setOverride(
    linoleum,
    'quantity',
    910,
    'Aufmaß vor Ort, Gruppenräume',
    '2026-10-13T09:00:00.000Z',
    nextHistoryId([]),
  );
  const second = setOverride(
    tiles,
    'quantity',
    440,
    'Aufmaß Fliesenleger',
    '2026-10-13T09:30:00.000Z',
    nextHistoryId([first.change]),
  );
  const edited = lv.positions.map((entry) =>
    entry.key === linoleum.key ? first.position : entry.key === tiles.key ? second.position : entry,
  );
  const history = [first.change, second.change];
  const plan = planUpdate(edited, base.rooms, v2.rooms, result2, OPTIONS);

  it('finds one room added, one removed and two changed', () => {
    const diff = diffRooms(base.rooms, v2.rooms);
    expect(diff.added.map((room) => room.id)).toEqual(['0.60']);
    expect(diff.removed.map((room) => room.id)).toEqual(['2.09']);
    expect(diff.changed.map((room) => room.id)).toEqual(['0.21', '1.04']);
    expect(diff.changed[0]?.fields).toEqual([
      { field: 'Fläche', before: '46,80', after: '48,10' },
      { field: 'Umfang', before: '27,40', after: '27,80' },
    ]);
    expect(diff.unchanged).toBe(114);
  });

  it('reports exactly one conflict: the linoleum, whose source moved under the manual value', () => {
    // 905,46 + 1,30 (0.21) + 2,56 (1.04) + 8,84 (0.60) − 12,80 (2.09) = 905,36 m².
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]).toMatchObject({
      id: 'flaechen:linoleum.quantity',
      manualValue: '910,00 m²',
      sourceValue: '905,36 m²',
      previousValue: '905,46 m²',
      reason: 'Aufmaß vor Ort, Gruppenräume',
    });
  });

  it('shows no new and no removed position — the finishes are all still there', () => {
    expect(plan.effects.filter((effect) => effect.kind !== 'changed')).toEqual([]);
    expect(plan.effects.map((effect) => effect.key)).toContain('flaechen:screed');
    expect(plan.effects.map((effect) => effect.key)).not.toContain('flaechen:floorTiles');
  });

  it('left undecided, both manual values stand and the conflict stays open', () => {
    const applied = applyUpdate(edited, history, plan, result2, {}, OPTIONS);
    expect(applied.openConflicts).toBe(1);
    expect(quantityOf(position(applied.positions, 'linoleum'))).toBe(910);
    expect(position(applied.positions, 'linoleum').source.quantity).toBe(905.36);
    expect(quantityOf(position(applied.positions, 'floorTiles'))).toBe(440);
    expect(position(applied.positions, 'floorTiles').conflicts.quantity).toBeUndefined();
    expect(quantityOf(position(applied.positions, 'screed'))).toBe(2137.45);
    expect(applied.manualHistory.map((change) => change.status)).toEqual(['active', 'active']);
  });

  it('taking the source value drops the override and keeps the history line', () => {
    const applied = applyUpdate(
      edited,
      history,
      plan,
      result2,
      { 'flaechen:linoleum.quantity': 'source' },
      OPTIONS,
    );
    expect(quantityOf(position(applied.positions, 'linoleum'))).toBe(905.36);
    expect(applied.manualHistory[0]).toMatchObject({ status: 'durch Quellwert ersetzt' });
    // The other manual value is untouched by a decision about the first.
    expect(quantityOf(position(applied.positions, 'floorTiles'))).toBe(440);
  });

  it('a plain regeneration (carryManual) arrives at the same conflict', () => {
    const fresh = generateInto(result2, OPTIONS);
    const carried = carryManual(fresh, edited);
    const lino = position(carried.positions, 'linoleum');
    expect(quantityOf(lino)).toBe(910);
    expect(lino.conflicts.quantity).toEqual({ source: 905.36, manual: 910 });
    expect(position(carried.positions, 'floorTiles').conflicts.quantity).toBeUndefined();
  });

  it('the Mengencheck after the update still changes nothing', () => {
    const applied = applyUpdate(edited, history, plan, result2, {}, OPTIONS);
    const before = JSON.stringify(applied.positions);
    runChecks({ positions: applied.positions });
    expect(JSON.stringify(applied.positions)).toBe(before);
  });
});

describe('the variant files really differ from the reference only where intended', () => {
  it('every room list variant has the same room numbers as the reference, or says why not', () => {
    const ids = (name: string) => importRooms(name).rooms.map((room) => room.id);
    const referenceIds = base.rooms.map((room) => room.id);
    for (const name of [
      'Raumliste_Sonnenhof.xlsx',
      'Raumliste_Sonnenhof_englisch.xlsx',
      'Raumliste_Sonnenhof_englisch_punkt.csv',
      'Raumliste_Sonnenhof_einheiten.csv',
      'Raumliste_Sonnenhof_verbundene_zellen.xlsx',
      'Raumliste_Sonnenhof_hoehe_fehlt.csv',
      'Raumliste_Sonnenhof_spalte_umbenannt.csv',
      'Raumliste_Sonnenhof_windows1252.csv',
    ]) {
      expect(ids(name), name).toEqual(referenceIds);
    }
    // The header-block file's sum row is left out (and reported), the
    // duplicate file adds two rooms.
    expect(ids('Raumliste_Sonnenhof_kopfblock.csv')).toEqual(referenceIds);
    expect(rowsOf('Raumliste_Sonnenhof_doppelt.csv')).toHaveLength(120);
  });
});
