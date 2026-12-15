import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { pdfToLv } from '@lv-studio/drehscheibe';
import { checkGaebStructure, exportGaeb } from '@lv-studio/gaeb';
import { quantityMissing } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * KB6.9: the LV read from the example's printed PDF (Kita Lerchenbühl) has one position without
 * quantity and with an empty unit (02.0030; the printed LV has no lot, and none is made up). Written as X83 it is checked like every GAEB file the
 * app writes (`gaeb-files.test.ts`): always `checkGaebStructure`, and with `GAEB_XSD_DIR` (the unpacked
 * GAEB ZIPs, not in the repository) the official XSD through `scripts/gaeb-xsd-pruefen.py`.
 */
const PDF = fileURLToPath(new NodeURL('../../../beispiele/kita-lerchenbuehl/04_LV_Kita_Lerchenbuehl_gedruckt.pdf', import.meta.url));
const SCRIPT = fileURLToPath(new NodeURL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));

describe('an LV read from a PDF with a position without quantity and unit, written as X83', () => {
  it('passes the structural check; with GAEB_XSD_DIR also the official XSD 3.3', async () => {
    const read = await pdfToLv(new Uint8Array(readFileSync(PDF)), '04_LV_Kita_Lerchenbuehl_gedruckt.pdf');
    if (!read.ok) throw new Error(read.fehler);
    const { positionen: positions, titel: titles } = read.ergebnis;
    const empty = positions.filter((p) => p.unit === '');
    expect(empty.map((p) => p.oz)).toEqual(['02.0030']);
    expect(empty.every((p) => quantityMissing(p))).toBe(true);

    const x83 = exportGaeb(positions, titles, { projectName: 'Kita Lerchenbühl', phase: '83', version: '3.3', date: '2026-12-08' });
    expect(x83.positionCount).toBe(positions.length);
    // Missing stays missing: the position goes out without <Qty>, never with 0.
    const item = x83.xml.split('<Item ').find((x) => x.includes('Ausgleichsspachtel'));
    expect(item).toBeDefined();
    expect(item).not.toContain('<Qty>');
    const structure = checkGaebStructure(x83.xml);
    expect(structure.errors).toEqual([]);

    const xsd = process.env.GAEB_XSD_DIR;
    const keep = process.env.GAEB_PROBE_OUT;
    if (!xsd && !keep) return;
    const dir = keep ?? mkdtempSync(join(tmpdir(), 'lv-studio-gaeb-pdf-'));
    const file = join(dir, 'Kita_Lerchenbuehl_aus_PDF.X83');
    writeFileSync(file, x83.xml, 'utf8');
    if (!xsd) return;
    const run = spawnSync('python', [SCRIPT, xsd, file], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML/);
    expect(run.status, run.stdout).toBe(0);
  });
});
