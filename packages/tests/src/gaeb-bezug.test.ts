import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkGaebStructure, exportGaeb, importGaeb } from '@lv-studio/gaeb';
import { longTextOf, type OzMask, type Position, TEXT_REF_MISSING, textRefToken, type Title } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * NE11.2 · A reference in a position's text („Ausführung wie Pos. …, jedoch …“) in GAEB DA XML 3.3.
 *
 * Read before building (10.12.2026, XSD 3.3 2021-05 and Fachdokumentation 3.3, Ausgabe 2023-01): the text
 * types (`tgFText`, `tgp`, `tgspan`, `tgMLText`, `tgTextComplement`) have no element for a reference to
 * another position inside a text. The Item has one of its own: `RefDescr` (`tgRefDescr`, `Ref` | `Rep`,
 * „Kennzeichen Bezugs-/Wiederholungsbeschreibung“) and `RefRNo` (`tgRefItem`, an `IDRef`, „Verweis auf
 * Bezugsposition“), FD 4.4.4 S. 30–32: the AVA program writes „Bezugsbeschreibung“ and „Wiederholungs-
 * beschreibung zu …, jedoch“ from them. That is an Item mark, not a reference in the text; whether to
 * write it is an open question (docs/open-questions-gaeb.md). So the reference is written as the words it
 * resolves to, the target's OZ at the moment of writing. Golden file below; with `GAEB_XSD_DIR` (the
 * unpacked GAEB ZIPs, outside the repository) it is checked against the official XSD 3.3. Fictional data.
 */

const GOLDEN = './__golden__/bezug/bezugsposition.X83';
const GOLDEN_FILE = fileURLToPath(new URL(GOLDEN, import.meta.url));
const SCRIPT = fileURLToPath(new URL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));

function pos(key: string, oz: string, short: string, longText: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.slice(0, oz.lastIndexOf('.')),
    unit: 'm',
    source: { shortText: short, longText, quantity: 42.5 },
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

const mask: OzMask = { headings: [1, 2], position: 4, step: 10 };
const titles: Title[] = [
  { key: '1', name: 'Haus Ahornweg (fiktiv)' },
  { key: '1.01', name: 'Sockel und Leisten' },
];
const base = pos('k:buche', '1.01.0010', 'Sockelleiste Buche', 'Sockelleiste aus Buche massiv, 60 x 16 mm, geschliffen, auf Wand geklebt.');
const referring = pos(
  'k:eiche',
  '1.01.0020',
  'Sockelleiste Eiche',
  `Ausführung wie Pos. ${textRefToken('k:buche')}, jedoch Eiche statt Buche.`,
);
const options = { projectName: 'Bezugsposition fiktiv', phase: '83' as const, version: '3.3' as const, date: '2026-12-10', mask };

describe('NE11.2: a reference in a text goes into GAEB as the words it resolves to', () => {
  it('writes the target’s OZ in the long text, no stored link and no Item mark', async () => {
    const r = exportGaeb([base, referring], titles, options);
    expect(r.xml).toContain('Ausführung wie Pos. 1.01.0010, jedoch Eiche statt Buche.');
    expect(r.xml).not.toContain('{{Pos:');
    expect(r.xml).not.toMatch(/RefDescr|RefRNo/);
    expect(checkGaebStructure(r.xml).errors).toEqual([]);
    await expect(r.xml).toMatchFileSnapshot(GOLDEN);
  });

  it('after a renumbering the file carries the new OZ', () => {
    const moved = { ...base, oz: '1.01.0030' };
    const r = exportGaeb([referring, moved], titles, options);
    expect(r.xml).toContain('Ausführung wie Pos. 1.01.0030, jedoch');
  });

  it('a deleted target is written in words and warned, never left out', () => {
    const r = exportGaeb([{ ...base, flags: { isRemoved: true }, deleted: { at: '2026-12-10T10:00:00.000Z' } }, referring], titles, options);
    expect(r.xml).toContain(`Ausführung wie Pos. [${TEXT_REF_MISSING}], jedoch Eiche statt Buche.`);
    expect(r.warnings.some((w) => w.includes('1.01.0020'))).toBe(true);
  });

  it('reads back as the words, the way any other program sees it', () => {
    const r = exportGaeb([base, referring], titles, options);
    const read = importGaeb(r.xml, 'bezugsposition.X83');
    const back = read.positions.find((p) => p.oz === '1.01.0020') as Position;
    expect(longTextOf(back)).toContain('Ausführung wie Pos. 1.01.0010, jedoch Eiche statt Buche.');
  });

  it('the golden file passes the official XSD 3.3 when GAEB_XSD_DIR is set', () => {
    const xsd = process.env.GAEB_XSD_DIR;
    if (!xsd) return;
    const run = spawnSync(process.env.GAEB_PYTHON ?? 'python', [SCRIPT, xsd, GOLDEN_FILE], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML|SKIP/);
    expect(run.stdout.match(/GUELTIG /g)).toHaveLength(1);
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });
});
