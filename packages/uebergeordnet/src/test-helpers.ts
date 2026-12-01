/**
 * Test helpers: the demo files. Not exported from the package index; the
 * package itself takes plain rows and never reads a Bauzeitenplan (0034).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readXlsx } from '@lv-studio/import';
import type { Process } from './construction-time.js';

export const EXAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');

export const KRANHAFEN_BZP = 'kulturspeicher-kranhafen/06_Bauzeitenplan_Kranhafen.xlsx';
export const KRANHAFEN_IFC = 'kulturspeicher-kranhafen/01_Kranhafen_Modell_Stand-2026-10-05.ifc';
export const WEIDENGRUND_BZP_1 =
  'grundschule-weidengrund/03_Bauzeitenplan_Weidengrund_Stand-2026-10-01.xlsx';
export const WEIDENGRUND_BZP_2 =
  'grundschule-weidengrund/04_Bauzeitenplan_Weidengrund_Stand-2026-10-19.xlsx';

/**
 * Demo Bauzeitenplan → plain rows by the headings Gewerk / Beginn / Ende.
 * (termine's leseBauzeitenplan maps the first synonym column, which in the
 * Kranhafen plan is „Vorgang“, not „Gewerk“ — reported in 0034.)
 */
export function demoProcesses(file: string): Process[] {
  const sheet = readXlsx(new Uint8Array(readFileSync(join(EXAMPLES, file)))).sheets[0];
  if (!sheet) throw new Error('kein Blatt');
  const header = sheet.rows.findIndex((r) => r.includes('Gewerk') && r.includes('Beginn'));
  const k = sheet.rows[header] as string[];
  const [g, b, e] = ['Gewerk', 'Beginn', 'Ende'].map((h) => k.indexOf(h)) as [
    number,
    number,
    number,
  ];
  return sheet.rows
    .slice(header + 1)
    .filter((r) => (r[g] ?? '').trim() !== '')
    .map((r) => ({
      gewerk: r[g] as string,
      beginn: r[b] ?? '',
      ende: r[e]?.trim() ? (r[e] as string) : null,
    }));
}

export function ifcText(file: string): string {
  return readFileSync(join(EXAMPLES, file), 'utf8');
}
