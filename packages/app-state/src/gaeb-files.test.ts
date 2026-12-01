// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { checkGaebStructure, type GaebVersion } from '@lv-studio/gaeb';
import { beforeEach, describe, expect, it } from 'vitest';
import { EXAMPLE_PROJECTS, type ExampleId, loadExample } from './examples.js';
import { downloadFilesNow, type ResultFormat, resultContextNow, resultFilesNow } from './result-files.js';
import { projectFrom, useStack } from './stack-store.js';
import { type ExportFormat, stationsFile, useStore } from './store.js';

/**
 * Every GAEB file the app writes, checked („GAEB gegen
 * XSD“): the result files of each example's run (`resultFilesOf`, LV as X83 and
 * as X81) and the Export-Station's X81/X82/X83 in 3.3 and 3.2 for every LV of every example.
 *
 * Positions without quantity are written with the override: the files the gate lets
 * through on purpose must be schema-valid too.
 *
 * Always: `checkGaebStructure` (the part of the XSD our writers use). With `GAEB_XSD_DIR` set to a
 * folder with the unpacked GAEB schema ZIPs, also the official XSD through
 * `scripts/gaeb-xsd-pruefen.py` (Python 3 with lxml) — the schemas are not in the repository.
 * `GAEB_PROBE_OUT` keeps the files in a folder of one's choice.
 */

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/', import.meta.url));
const SCRIPT = fileURLToPath(new NodeURL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));

function allFiles(): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const dir of readdirSync(ROOT)) {
    if (dir.startsWith('_') || !statSync(join(ROOT, dir)).isDirectory()) continue;
    for (const name of readdirSync(join(ROOT, dir))) {
      if (statSync(join(ROOT, dir, name)).isDirectory()) continue;
      if (!/\.(xlsx|x8[1-6]|ifc|ids|csv|txt|md|pdf|json)$/i.test(name) || /^LIESMICH/i.test(name)) continue;
      out[`${dir}/${name}`] = new Uint8Array(readFileSync(join(ROOT, dir, name)));
    }
  }
  for (const name of ['Raumliste_Sonnenhof.csv', 'Tuerliste_Sonnenhof_EG.csv', 'Einbauten_Sonnenhof_EG.csv']) {
    out[`sonnenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
  }
  return out;
}

const FILES = allFiles();
const text = (b: Uint8Array | string) => (typeof b === 'string' ? b : new TextDecoder().decode(b));

/** What the app writes for one example, file name → XML. */
async function gaebFilesOf(id: ExampleId): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await loadExample(id, FILES);
  const safe = (s: string) => s.replace(/[^\w.-]+/g, '_');
  // Result files of the open track's run: the LV in its default (X81 or X82 by its prices) and
  // in each GAEB format chosen at ⤓. Positions without quantity never stop a result file.
  const report = useStore.getState().runReport;
  for (const block of report?.ran ?? []) {
    const files = resultFilesNow(block);
    for (const f of files) if (/^x8\d$/.test(f.kind)) out.set(`${id}_ergebnis_${safe(f.block)}_${f.name}`, text(f.bytes));
    if (files.some((f) => f.port === 'lv')) {
      for (const format of ['x81', 'x82', 'x83'] as ResultFormat[]) {
        for (const { file: f } of downloadFilesNow(block, resultContextNow(), format)) {
          if (f.kind === format) out.set(`${id}_ergebnis_${safe(f.block)}_${f.name}`, text(f.bytes));
        }
      }
    }
  }
  // The Export-Station's files for every LV of the project.
  const ctx = resultContextNow(new Date(2026, 10, 8));
  for (const track of useStack.getState().stack?.tracks ?? []) {
    if (!track.content) continue;
    const project = projectFrom(track.content);
    if (project.positions.length === 0) continue;
    for (const format of ['x83', 'x81', 'x82'] as ExportFormat[]) {
      for (const version of ['3.3', '3.2'] as GaebVersion[]) {
        const f = stationsFile(project, project, {
          format,
          version,
          sourceRefs: true,
          pdfPrices: false,
          pdfVat: 19,
          stamp: ctx.date,
          summenRegel: ctx.summenRegel,
          allowMissingQuantity: true,
        });
        if ('blocked' in f) throw new Error('the override lets every GAEB file through');
        out.set(`${id}_station_${safe(track.id)}_${version}.${format.toUpperCase()}`, text(f.content));
      }
    }
  }
  return out;
}

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  useStore.getState().newProject();
});

describe('every GAEB file the app writes', () => {
  it('passes the structural check; with GAEB_XSD_DIR also the official XSD', async () => {
    const all = new Map<string, string>();
    for (const example of EXAMPLE_PROJECTS) {
      for (const [name, xml] of await gaebFilesOf(example.id)) all.set(name, xml);
    }
    // Lindenhof's result files are among them: the main LV as X82 (its default, it has prices), X81 and X83.
    expect([...all.keys()].filter((n) => n.startsWith('lindenhof_ergebnis_') && /\.x82$/i.test(n)).length).toBeGreaterThan(0);
    expect([...all.keys()].filter((n) => n.startsWith('lindenhof_ergebnis_') && /\.x83$/i.test(n)).length).toBeGreaterThan(0);
    expect([...all.keys()].filter((n) => n.startsWith('lindenhof_ergebnis_') && /\.x81$/i.test(n)).length).toBeGreaterThan(0);
    expect(all.size).toBeGreaterThan(40);

    const problems: string[] = [];
    for (const [name, xml] of all) {
      const r = checkGaebStructure(xml);
      for (const e of r.errors) problems.push(`${name}: ${e}`);
    }
    expect(problems).toEqual([]);

    const keep = process.env.GAEB_PROBE_OUT;
    const xsd = process.env.GAEB_XSD_DIR;
    if (!keep && !xsd) return;
    const dir = keep ?? mkdtempSync(join(tmpdir(), 'lv-studio-gaeb-'));
    mkdirSync(dir, { recursive: true });
    for (const [name, xml] of all) writeFileSync(join(dir, name), xml, 'utf8');
    if (!xsd) return;
    const run = spawnSync('python', [SCRIPT, xsd, join(dir, '*')], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML/);
    expect(run.status, run.stdout).toBe(0);
  });
});
