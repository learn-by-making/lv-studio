import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OzMask, Position, Title } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { checkGaebStructure } from './check.js';
import { exportGaeb, type GaebPhase } from './export.js';

/**
 * X81/X82/X83 for OZ masks with one to four outline levels (every level a `BoQLevel`, no `Lot`
 * since GL.6): the
 * `BoQBkdn` entries and the nesting follow the mask, the file passes the structural check, and
 * with `GAEB_XSD_DIR` (unpacked GAEB ZIPs, outside the repository) also the official XSD through
 * `scripts/gaeb-xsd-pruefen.py` (`GAEB_PYTHON` names the Python with lxml, default `python`).
 */

function pos(key: string, oz: string, title: string): Position {
  return {
    key,
    oz,
    title,
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: 'Langtext', quantity: 10 },
    unitPrice: 5,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    module: 'flaechen',
  };
}

const BASE: OzMask = { headings: [2], position: 4, step: 10 };
const CASES: { name: string; mask: OzMask; titles: Title[]; positions: Position[]; bkdn: string[] }[] = [
  {
    name: '1 outline level (Titel, Position)',
    mask: BASE,
    titles: [{ key: '01', name: 'Boden' }, { key: '02', name: 'Maler' }],
    positions: [pos('a', '01.0010', '01'), pos('b', '01.0020', '01'), pos('c', '02.0010', '02')],
    bkdn: ['BoQLevel', 'Item'],
  },
  {
    name: '2 levels, the default mask (what was the Los is level 1, a BoQLevel since GL.6)',
    mask: { headings: [1, 2], position: 4, step: 10 },
    titles: [{ key: '1', name: 'Ausbau' }, { key: '1.01', name: 'Boden' }],
    positions: [pos('a', '1.01.0010', '1.01'), pos('b', '1.01.0020', '1.01')],
    bkdn: ['BoQLevel', 'BoQLevel', 'Item'],
  },
  {
    name: '2 levels (Titel, Untertitel, Position)',
    mask: { headings: [2, 2], position: 4, step: 10 },
    titles: [
      { key: '01', name: 'Innen' },
      { key: '01.01', name: 'Wand' },
      { key: '01.02', name: 'Decke' },
      { key: '02', name: 'Außen' },
    ],
    positions: [pos('a', '01.01.0010', '01.01'), pos('b', '01.02.0010', '01.02'), pos('c', '02.0010', '02')],
    bkdn: ['BoQLevel', 'BoQLevel', 'Item'],
  },
  {
    name: '3 levels',
    mask: { headings: [1, 2, 2], position: 4, step: 10 },
    titles: [
      { key: '1', name: 'Ausbau' },
      { key: '1.01', name: 'Innen' },
      { key: '1.01.01', name: 'Wand' },
      { key: '1.01.02', name: 'Decke' },
    ],
    positions: [pos('a', '1.01.01.0010', '1.01.01'), pos('b', '1.01.02.0010', '1.01.02'), pos('c', '1.01.02.0020', '1.01.02')],
    bkdn: ['BoQLevel', 'BoQLevel', 'BoQLevel', 'Item'],
  },
  {
    name: '4 levels',
    mask: { headings: [1, 2, 2, 2], position: 4, step: 10 },
    titles: [
      { key: '1', name: 'Haus A' },
      { key: '1.01', name: 'Innen' },
      { key: '1.01.01', name: 'EG' },
      { key: '1.01.01.01', name: 'Wand' },
    ],
    positions: [pos('a', '1.01.01.01.0010', '1.01.01.01')],
    bkdn: ['BoQLevel', 'BoQLevel', 'BoQLevel', 'BoQLevel', 'Item'],
  },
];

const SCRIPT = fileURLToPath(new URL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));

describe('GAEB export follows the OZ mask', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const files: string[] = [];
      for (const phase of ['81', '82', '83'] as GaebPhase[]) {
        const r = exportGaeb(c.positions, c.titles, { projectName: 'Maske', phase, version: '3.3', mask: c.mask });
        expect(r.warnings.filter((w) => /OZ/.test(w))).toEqual([]);
        expect([...r.xml.matchAll(/<BoQBkdn><Type>(\w+)<\/Type>/g)].map((m) => m[1])).toEqual(c.bkdn);
        expect(r.positionCount).toBe(c.positions.length);
        const check = checkGaebStructure(r.xml);
        expect(check.errors).toEqual([]);
        const path = join(mkdtempSync(join(tmpdir(), 'lv-studio-mask-')), `${c.mask.headings.join('-')}.x${phase}`);
        writeFileSync(path, r.xml, 'utf8');
        files.push(path);
      }
      const xsd = process.env.GAEB_XSD_DIR;
      if (!xsd) return;
      const run = spawnSync(process.env.GAEB_PYTHON ?? 'python', [SCRIPT, xsd, ...files], { encoding: 'utf8' });
      expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML/);
      expect(run.status, run.stdout + run.stderr).toBe(0);
    });
  }

  it('an Untertitel nests under its Titel and the Titel holds no item list', () => {
    const c = CASES[2] as (typeof CASES)[number];
    const xml = exportGaeb(c.positions, c.titles, { projectName: 'Maske', phase: '83', version: '3.3', mask: c.mask }).xml;
    expect(xml).toMatch(/<BoQCtgy RNoPart="01"[^>]*><LblTx>.*?<\/LblTx><BoQBody>\s*<BoQCtgy RNoPart="01"/s);
    expect(xml).toContain('<BoQCtgy RNoPart="02"');
  });
});
