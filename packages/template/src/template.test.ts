import { describe, expect, it } from 'vitest';
import type { TemplateSource } from './build.js';
import { buildTemplate } from './build.js';
import {
  LEGACY_TEMPLATE_MARKER,
  mappingFromTemplate,
  markerLine,
  recogniseTemplate,
  ruleStamp,
  TEMPLATE_MARKER,
  TEMPLATE_VERSION,
  stripTemplateComments,
  templateConvention,
  templateCsv,
  templateInstructions,
  templateJson,
} from './template.js';

const SOURCE: TemplateSource = {
  fields: [
    {
      field: 'number',
      label: 'Raumnummer',
      required: true,
      usedBy: ['Zuordnung'],
      example: '1.02',
    },
    {
      field: 'perimeter',
      label: 'Umfang',
      unit: 'm',
      required: true,
      usedBy: ['Putz Wand'],
      example: '18,20',
    },
    {
      field: 'openings',
      label: 'Öffnungen',
      required: true,
      usedBy: ['Putz Wand'],
      note: 'T für Tür, F für Fenster.',
      example: 'T 2,15',
    },
  ],
  positions: [
    {
      key: 'wall-plaster',
      label: 'Putz Wand',
      title: 'Putzarbeiten',
      unit: 'm²',
      measure: 'Fläche',
    },
  ],
  rules: [
    {
      key: 'openingDeduction',
      trade: 'Putz',
      label: 'Öffnungsabzug',
      value: '2,50',
      unit: 'm²',
      confirmed: false,
    },
  ],
  vocabulary: [{ field: 'finishWall', label: 'Wandbelag', values: ['Anstrich', 'Fliesen'] }],
};

function template(overrides: { project?: string } = {}) {
  return buildTemplate(SOURCE, {
    module: 'flaechen',
    title: 'Flächengewerke',
    createdAt: '2026-10-06T15:10:00.000Z',
    ...overrides,
  });
}

describe('buildTemplate', () => {
  it('marks the rules as unconfirmed while any value is still a placeholder', () => {
    expect(template().meta.rulesConfirmed).toBe(false);
  });

  it('is confirmed only when every rule is', () => {
    const confirmed = buildTemplate(
      { ...SOURCE, rules: SOURCE.rules.map((rule) => ({ ...rule, confirmed: true })) },
      { module: 'flaechen', title: 'F', createdAt: '2026-10-06T00:00:00.000Z' },
    );
    expect(confirmed.meta.rulesConfirmed).toBe(true);
  });

  it('renders the same file twice for the same input', () => {
    expect(templateCsv(template())).toBe(templateCsv(template()));
  });
});

describe('ruleStamp', () => {
  it('changes when a rule value changes', () => {
    const before = ruleStamp([{ key: 'a', value: '2,50' }]);
    const after = ruleStamp([{ key: 'a', value: '3,00' }]);
    expect(after).not.toBe(before);
  });

  it('does not depend on how the list was built', () => {
    expect(ruleStamp([{ key: 'a', value: '1' }])).toBe(ruleStamp([{ key: 'a', value: '1' }]));
  });
});

describe('markerLine', () => {
  it('says out loud that the rules are not confirmed', () => {
    expect(markerLine(template().meta)).toContain('UNBESTÄTIGT');
  });

  it('carries the project when there is one', () => {
    expect(markerLine(template({ project: 'Haus Nord' }).meta)).toContain('Haus Nord');
  });
});

describe('templateCsv', () => {
  const csv = templateCsv(template());

  it('starts with a BOM so a German Excel reads the umlauts', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it('writes the unit into the column header', () => {
    expect(csv).toContain('Umfang [m]');
  });

  it('keeps the marker above the header row', () => {
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]?.startsWith('# lv-studio-Vorlage gbn-vorlage/1 · flaechen')).toBe(true);
    expect(lines.findIndex((line) => line.includes('Umfang [m]'))).toBeGreaterThan(0);
  });

  it('quotes a cell that contains the separator', () => {
    const withSemicolon = buildTemplate(
      {
        ...SOURCE,
        fields: [
          {
            field: 'openings',
            label: 'Öffnungen',
            required: true,
            usedBy: ['x'],
            example: 'T 2,15; F 3,41',
          },
        ],
      },
      { module: 'flaechen', title: 'F', createdAt: '2026-10-06T00:00:00.000Z' },
    );
    expect(templateCsv(withSemicolon)).toContain('"T 2,15; F 3,41"');
  });
});

describe('templateInstructions', () => {
  const text = templateInstructions(template({ project: 'Haus Nord' }));

  it('names who needs each field', () => {
    expect(text).toContain('Putz Wand');
  });

  it('hands over the accepted spellings', () => {
    expect(text).toContain('Anstrich · Fliesen');
  });

  it('marks an unconfirmed rule value as such', () => {
    expect(text).toContain('vom Planer zu bestätigen');
  });

  it('names the trade a rule belongs to, since two trades can share a label', () => {
    expect(text).toContain('**Putz** · Öffnungsabzug');
  });

  it('does not claim to be complete', () => {
    expect(text).toContain('Ob das Projekt weitere');
  });

  it('names the unit each position is billed in', () => {
    // A list measured by area does not fit a position settled by volume, so
    // the sheet has to say which it is rather than leaving it implied.
    expect(text).toContain('| Putzarbeiten | Putz Wand | Fläche | m² |');
  });
});

describe('templateConvention', () => {
  it('lists the column names verbatim for a measuring tool', () => {
    const text = templateConvention(template());
    expect(text).toContain('Umfang [m]');
    expect(text).toContain('Öffnungen');
  });
});

describe('templateJson', () => {
  it('round-trips through JSON unchanged', () => {
    const built = template();
    expect(JSON.parse(templateJson(built))).toEqual(built);
  });
});

describe('recogniseTemplate', () => {
  const rows = templateCsv(template())
    .slice(1)
    .split('\r\n')
    .map((line) => line.split(';'));

  it('finds the marker in a filled-in file', () => {
    const found = recogniseTemplate(rows);
    expect(found?.module).toBe('flaechen');
    expect(found?.rulesConfirmed).toBe(false);
    expect(found?.ruleStamp).not.toBe('');
  });

  it('returns null for a foreign file', () => {
    expect(
      recogniseTemplate([
        ['Raum', 'Fläche'],
        ['1.01', '12,5'],
      ]),
    ).toBeNull();
  });

  it('does not look past the first rows, so a stray comment in the data is no marker', () => {
    const late = [
      ...Array.from({ length: 8 }, () => ['a']),
      ['# lv-studio-Vorlage gbn-vorlage/1 · flaechen'],
    ];
    expect(recogniseTemplate(late)).toBeNull();
  });

  it('writes the new marker and reads it back', () => {
    const found = recogniseTemplate(rows);
    expect(rows[0]?.[0]?.startsWith(TEMPLATE_MARKER)).toBe(true);
    expect(rows[0]?.[0]?.includes(LEGACY_TEMPLATE_MARKER)).toBe(false);
    expect(found?.version).toBe(TEMPLATE_VERSION);
  });

  it('still reads a template written with the old growbyneed marker', () => {
    const line = '# growbyneed-Vorlage · gbn-vorlage/1 · flaechen · Regelstand 18nidaf · Regeln UNBESTÄTIGT · 2026-10-06 · Bürohaus Lindenhof';
    expect(recogniseTemplate([[line], ['Raumnummer']])).toEqual({
      version: 'gbn-vorlage/1',
      module: 'flaechen',
      ruleStamp: '18nidaf',
      rulesConfirmed: false,
      line,
    });
  });

  it('reads both spellings of the same template to the same result, apart from the line', () => {
    const current = '# lv-studio-Vorlage gbn-vorlage/1 · flaechen · Regelstand abc · Regeln bestätigt · 2026-10-26';
    const legacy = '# growbyneed-Vorlage · gbn-vorlage/1 · flaechen · Regelstand abc · Regeln bestätigt · 2026-10-26';
    const { line: _a, ...a } = recogniseTemplate([[current]]) ?? { line: '' };
    const { line: _b, ...b } = recogniseTemplate([[legacy]]) ?? { line: '' };
    expect(a).toEqual(b);
    expect(a).toMatchObject({ module: 'flaechen', ruleStamp: 'abc', rulesConfirmed: true });
  });

  it('does not take another member of the marker family for a takeoff template', () => {
    expect(recogniseTemplate([['# lv-studio-Vorlage wandler/1 · lv · Muster']])).toBeNull();
    expect(recogniseTemplate([['# lv-studio-Vorlage terminplan/1 · Gantt · Weidengrund']])).toBeNull();
    expect(recogniseTemplate([['# lv-studio-Vorlage lv-export/1 · lv-preise · Muster']])).toBeNull();
  });
});

describe('mappingFromTemplate', () => {
  it('maps a returned header without guessing', () => {
    const built = template();
    const mapping = mappingFromTemplate(built, ['Raumnummer', 'Umfang [m]', 'Öffnungen']);
    expect(mapping.map((entry) => entry.field)).toEqual(['number', 'perimeter', 'openings']);
    expect(mapping.every((entry) => entry.confidence === 'profile')).toBe(true);
  });

  it('leaves a column someone added unmapped rather than forcing it somewhere', () => {
    const mapping = mappingFromTemplate(template(), ['Raumnummer', 'Bemerkung']);
    expect(mapping[1]).toEqual({ column: 'Bemerkung', field: '', confidence: 'none' });
  });

  it('tolerates different spacing and case in a header that came back from Excel', () => {
    const mapping = mappingFromTemplate(template(), ['  raumnummer  ']);
    expect(mapping[0]?.field).toBe('number');
  });
});

describe('stripTemplateComments', () => {
  it('drops the marker and hint rows, keeps the data', () => {
    const rows = [['# lv-studio-Vorlage gbn-vorlage/1'], ['# Hinweis'], ['Raumnummer'], ['1.02']];
    expect(stripTemplateComments(rows)).toEqual([['Raumnummer'], ['1.02']]);
  });
});
