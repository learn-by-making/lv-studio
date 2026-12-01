import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeText, detectDelimiter, parseCsvRows, readCsv, toTable } from './csv.js';
import { detect, detectColumns, detectHeaderRow, detectionSummary, signatureOf } from './detect.js';
import { applyProfile, bestProfile, createProfile, profileScore } from './profiles.js';
import { matchByName, matchByNamePart, normaliseHeader } from './synonyms.js';

/**
 * The importer against the sample room lists in `beispiele/`.
 *
 * Those files are written by openpyxl and Python's csv module — real writers,
 * not this code — so passing them means something. Each carries a different
 * kind of mess: another separator, another encoding, abbreviated headers,
 * English headers, a title block above the table.
 */

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const bytes = (name: string) => new Uint8Array(readFileSync(join(SAMPLES, name)));

const ROOM_FIELDS = [
  'number',
  'name',
  'storey',
  'floorArea',
  'perimeter',
  'height',
  'finishFloor',
  'finishWall',
  'finishCeiling',
  'finishSkirting',
  'openings',
];

describe('decoding', () => {
  it('reads the semicolon file as UTF-8 and strips the BOM', () => {
    const result = readCsv(bytes('Raumliste_Lindenhof.csv'));
    expect(result.encoding).toBe('utf-8');
    expect(result.hadBom).toBe(true);
    expect(result.delimiter).toBe(';');
  });

  it('falls back to Windows-1252 rather than producing mojibake', () => {
    const result = readCsv(bytes('Raumliste_Lindenhof_windows1252.csv'));
    expect(result.encoding).toBe('windows-1252');
    // The decisive test: umlauts survive, so the column match still works.
    const text = result.rows.flat().join(' ');
    expect(text).toContain('Teeküche');
    expect(text).toContain('Fläche');
    expect(text).not.toContain('Ã');
  });

  it('recognises a comma-separated file', () => {
    expect(readCsv(bytes('Raumliste_Lindenhof_komma_utf8.csv')).delimiter).toBe(',');
  });

  it('prefers the separator that gives a consistent column count', () => {
    // More commas than semicolons, but the semicolon is the real separator.
    const text = 'a;b;c\n"eins, zwei, drei";"vier, fünf";sechs\n"x, y";"z, a";b';
    expect(detectDelimiter(text)).toBe(';');
  });

  it('handles quotes, doubled quotes and newlines inside a field', () => {
    const rows = parseCsvRows('a;b\n"sagt ""hallo""";"Zeile 1\nZeile 2"', { delimiter: ';' });
    expect(rows[1]).toEqual(['sagt "hallo"', 'Zeile 1\nZeile 2']);
  });

  it('drops trailing empty rows and columns', () => {
    const rows = parseCsvRows('a;b;;\nx;y;;\n;;;\n;;;\n', { delimiter: ';' });
    expect(rows).toEqual([
      ['a', 'b'],
      ['x', 'y'],
    ]);
  });

  it('keeps a last row that has no trailing newline', () => {
    expect(parseCsvRows('a;b\nx;y', { delimiter: ';' })).toHaveLength(2);
  });

  it('decodes plain text without a BOM unchanged', () => {
    const decoded = decodeText(new TextEncoder().encode('Büro'));
    expect(decoded).toMatchObject({ text: 'Büro', encoding: 'utf-8', hadBom: false });
  });
});

describe('finding the header row', () => {
  it('takes the first row when the table starts there', () => {
    const { rows } = readCsv(bytes('Raumliste_Lindenhof.csv'));
    expect(detectHeaderRow(rows)).toBe(0);
  });

  it('skips a title block above the table', () => {
    const { rows } = readCsv(bytes('Raumliste_Lindenhof_mit_vorspann.csv'));
    // Two title lines and a blank one precede the header.
    expect(detectHeaderRow(rows)).toBe(3);
    expect(rows[3]?.[0]).toBe('Nr.');
  });

  it('refuses to read a row of numbers as a header', () => {
    const rows = [
      ['1', '2', '3'],
      ['Raum-Nr.', 'Fläche', 'Umfang'],
      ['0.01', '48,60', '29,80'],
    ];
    expect(detectHeaderRow(rows)).toBe(1);
  });
});

describe('matching columns by name', () => {
  it('normalises units, brackets and case away', () => {
    expect(normaliseHeader('Fläche [m²]')).toBe('fläche');
    expect(normaliseHeader('Umfang (m)')).toBe('umfang');
    expect(normaliseHeader('  RAUM-NR.  ')).toBe('raum-nr');
  });

  it('knows the usual spellings', () => {
    expect(matchByName('Raum-Nr.')).toBe('number');
    expect(matchByName('Fläche [m²]')).toBe('floorArea');
    expect(matchByName('LRH')).toBe('height');
    expect(matchByName('OB-Boden')).toBe('finishFloor');
    expect(matchByName('Clear Height')).toBe('height');
  });

  it('falls back to a partial match for an unusual spelling', () => {
    expect(matchByName('Bodenbelag neu')).toBeNull();
    expect(matchByNamePart('Bodenbelag neu')).toBe('finishFloor');
  });

  it('does not match on a fragment too short to mean anything', () => {
    expect(matchByNamePart('x')).toBeNull();
  });
});

describe('matching columns by content', () => {
  const { rows } = readCsv(bytes('Raumliste_Lindenhof.csv'));
  const body = rows.slice(1);

  it('recognises the openings notation', () => {
    expect(signatureOf(body, 10).openings).toBeGreaterThan(0.9);
  });

  it('recognises room numbers', () => {
    expect(signatureOf(body, 0).roomNumbers).toBeGreaterThan(0.9);
  });

  it('recognises a column of finishes', () => {
    expect(signatureOf(body, 6).finishes).toBeGreaterThan(0.9);
  });

  it('measures how numeric a column is, and its magnitude', () => {
    const area = signatureOf(body, 3);
    expect(area.numeric).toBeGreaterThan(0.9);
    expect(area.median).toBeGreaterThan(15);

    const height = signatureOf(body, 5);
    expect(height.median).toBeGreaterThan(2);
    expect(height.median).toBeLessThan(4);
  });
});

describe('the plain German file', () => {
  const { rows } = readCsv(bytes('Raumliste_Lindenhof.csv'));
  const result = detect(rows, ROOM_FIELDS);

  it('maps every field, and misses none', () => {
    expect(result.missing).toEqual([]);
    const byField = Object.fromEntries(
      result.mapping.filter((m) => m.field).map((m) => [m.field, m.column]),
    );
    expect(byField).toMatchObject({
      number: 'Raum-Nr.',
      name: 'Raumbezeichnung',
      storey: 'Geschoss',
      floorArea: 'Fläche [m²]',
      perimeter: 'Umfang [m]',
      height: 'LH',
      finishFloor: 'Belag Boden',
      openings: 'Öffnungen [m²]',
    });
  });

  it('leaves the columns it has no field for alone', () => {
    const extra = result.mapping.filter((m) => m.field === '').map((m) => m.column);
    expect(extra).toEqual(['Nutzungsart', 'Bemerkung']);
  });

  it('is confident where the name is unambiguous', () => {
    const area = result.mapping.find((m) => m.field === 'floorArea');
    expect(area?.confidence).toBe('high');
  });
});

describe('the abbreviated header', () => {
  const { rows } = readCsv(bytes('Raumliste_Lindenhof_mit_vorspann.csv'));
  const result = detect(rows, ROOM_FIELDS);

  it('still finds every field, past the title block', () => {
    expect(result.headerRow).toBe(3);
    expect(result.missing).toEqual([]);
  });

  it('flags the ones a planner should check', () => {
    const summary = detectionSummary(result.mapping);
    expect(summary.mapped).toBe(11);
    // Abbreviations are matched, but not with full confidence.
    expect(summary.needsCheck).toBeGreaterThan(0);
  });

  it('never maps two columns to the same field', () => {
    const fields = result.mapping.map((m) => m.field).filter(Boolean);
    expect(new Set(fields).size).toBe(fields.length);
  });
});

describe('the English header', () => {
  it('maps the fields a BIM export would write', () => {
    const header = [
      'Room No',
      'Room Name',
      'Level',
      'Area',
      'Perimeter',
      'Clear Height',
      'Floor Finish',
      'Wall Finish',
      'Ceiling Finish',
      'Skirting',
      'Openings',
    ];
    const body = [
      [
        '0.01',
        'Foyer',
        'EG',
        '48,60',
        '29,80',
        '3,00',
        'Fliesen',
        'Anstrich',
        'Abhangdecke',
        'Fliesensockel',
        'T 4,62; F 3,41 ×2',
      ],
    ];
    const mapping = detectColumns(header, body);
    const fields = mapping.map((m) => m.field);
    expect(fields).toEqual([
      'number',
      'name',
      'storey',
      'floorArea',
      'perimeter',
      'height',
      'finishFloor',
      'finishWall',
      'finishCeiling',
      'finishSkirting',
      'openings',
    ]);
  });
});

describe('turning rows into a table', () => {
  it('takes the header from the detected row and keeps the rest', () => {
    const { rows } = readCsv(bytes('Raumliste_Lindenhof.csv'));
    const table = toTable(rows, detectHeaderRow(rows));
    expect(table.header[0]).toBe('Raum-Nr.');
    expect(table.rows).toHaveLength(37);
    expect(table.rows[0]?.[1]).toBe('Foyer');
  });

  it('names an empty header cell rather than leaving it blank', () => {
    const table = toTable(
      [
        ['a', '', 'c'],
        ['1', '2', '3'],
      ],
      0,
    );
    expect(table.header).toEqual(['a', 'Spalte 2', 'c']);
  });

  it('keeps the file line of every row, past a header block and blank lines', () => {
    const table = toTable([['Titel'], [''], ['a', 'b'], ['1', '2'], ['', ''], ['3', '4']], 2);
    expect(table.rows).toEqual([
      ['1', '2'],
      ['3', '4'],
    ]);
    expect(table.lines).toEqual([4, 6]);
  });
});

describe('mapping profiles', () => {
  const { rows } = readCsv(bytes('Raumliste_Lindenhof_mit_vorspann.csv'));
  const headerRow = detectHeaderRow(rows);
  const header = rows[headerRow] as string[];
  const detected = detectColumns(header, rows.slice(headerRow + 1));

  const profile = createProfile({
    id: 'p1',
    name: 'Büro Muster, Raumbuch',
    header,
    // The planner corrected one column by hand before saving.
    mapping: detected.map((entry) =>
      entry.column === 'Anm.' ? { ...entry, field: '', confidence: 'none' as const } : entry,
    ),
    createdAt: '2026-10-06T10:00:00.000Z',
  });

  it('recognises the same header again', () => {
    expect(profileScore(profile, header)).toBeGreaterThan(0.95);
    expect(bestProfile([profile], header)?.id).toBe('p1');
  });

  it('still recognises it when a column was inserted', () => {
    const widened = [...header.slice(0, 3), 'Bauteil', ...header.slice(3)];
    expect(profileScore(profile, widened)).toBeGreaterThan(0.4);
  });

  it('does not claim a header it has never seen', () => {
    expect(bestProfile([profile], ['Pos', 'Menge', 'Einheit'])).toBeNull();
  });

  it('marks what it remembered, so the planner sees it was not guessed', () => {
    const applied = applyProfile(profile, header, detected);
    const area = applied.find((entry) => entry.field === 'floorArea');
    expect(area?.confidence).toBe('profile');
  });

  it('keeps detection for a column the profile does not know', () => {
    const widened = [...header, 'Brandschutz'];
    const detectedWide = detectColumns(widened, [[...(rows[headerRow + 1] as string[]), 'F90']]);
    const applied = applyProfile(profile, widened, detectedWide);
    expect(applied[applied.length - 1]).toMatchObject({ column: 'Brandschutz', field: '' });
  });
});

describe('Netto-Grundfläche and Netto-Raumfläche headings', () => {
  it('map to the floor area, whatever the unit in brackets says', () => {
    for (const heading of [
      'NGF [m²]',
      'NGF',
      'Netto-Grundfläche (m2)',
      'Netto Grundfläche',
      'Nettoraumfläche [m²]',
      'Netto-Raumfläche',
    ]) {
      expect(matchByName(heading), heading).toBe('floorArea');
    }
  });
});
