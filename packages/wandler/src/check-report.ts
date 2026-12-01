import { assignLvColumns } from './gaeb.js';
import type { Message, ConvertedTable, CellValue } from './types.js';

/**
 * The check list that travels next to a converted LV.
 *
 * A GAEB file has no place for „this quantity was read from a PDF and is
 * unclear", so whoever imports it into an AVA would not know which positions
 * to look at. This list says it, one row per message, ordered by OZ, and one
 * row for every position the converters said nothing about.
 *
 * „ohne Meldung" is not „sicher": it means no step reported anything for that
 * position, which is all a converter can honestly say.
 */

export const FINDING = {
  verworfen: 'nicht übernommen',
  unklar: 'zu prüfen',
  info: 'Hinweis',
  ohne: 'ohne Meldung',
} as const;

const RANK: Record<Message['art'], number> = { verworfen: 0, unklar: 1, info: 2 };

/** OZ order by their numbers: „01.0020" before „01.0100", „2" before „10". */
function compareOz(a: string, b: string): number {
  const za = a.split(/\D+/).filter(Boolean).map(Number);
  const zb = b.split(/\D+/).filter(Boolean).map(Number);
  for (let i = 0; i < Math.max(za.length, zb.length); i += 1) {
    const d = (za[i] ?? -1) - (zb[i] ?? -1);
    if (d !== 0) return d;
  }
  return a.localeCompare(b);
}

const text = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim());

/**
 * `tabelle` is the LV table the chain passed through, `bericht` every step's
 * messages, `quelle` the file name it came from.
 */
export function checkReport(table: ConvertedTable, report: readonly Message[], source: string): ConvertedTable {
  const { zuordnung: assignment } = assignLvColumns(table);
  const shortTexts = new Map<string, string>();
  for (const z of table.zeilen) {
    const oz = assignment.oz ? text(z[assignment.oz]) : '';
    if (oz !== '' && !shortTexts.has(oz)) shortTexts.set(oz, assignment.kurztext ? text(z[assignment.kurztext]) : '');
  }

  const line = (oz: string, finding: string, m: Message | null): Record<string, CellValue> => ({
    oz: oz || null,
    kurztext: shortTexts.get(oz) || null,
    befund: finding,
    schritt: m?.schritt ?? null,
    meldung: m?.text ?? null,
  });

  const general = report
    .filter((m) => !m.oz)
    .sort((a, b) => RANK[a.art] - RANK[b.art])
    .map((m) => line('', FINDING[m.art], m));

  const perOz = new Map<string, Message[]>();
  for (const m of report) if (m.oz) perOz.set(m.oz, [...(perOz.get(m.oz) ?? []), m]);
  const allOz = [...new Set([...shortTexts.keys(), ...perOz.keys()])].sort(compareOz);
  const positions = allOz.flatMap((oz) => {
    const list = [...(perOz.get(oz) ?? [])].sort((a, b) => RANK[a.art] - RANK[b.art]);
    return list.length === 0 ? [line(oz, FINDING.ohne, null)] : list.map((m) => line(oz, FINDING[m.art], m));
  });

  const countOf = (kindWord: Message['art']) =>
    [...shortTexts.keys()].filter((oz) => perOz.get(oz)?.some((m) => m.art === kindWord)).length;
  const lacking = [...shortTexts.keys()].filter((oz) => !perOz.has(oz)).length;
  return {
    name: `${source.replace(/\.[^.]+$/, '')}_Pruefbericht`,
    spalten: [
      { key: 'oz', label: 'OZ' },
      { key: 'kurztext', label: 'Kurztext' },
      { key: 'befund', label: 'Befund' },
      { key: 'schritt', label: 'Schritt' },
      { key: 'meldung', label: 'Meldung' },
    ],
    zeilen: [...general, ...positions],
    hinweise: [
      `Prüfbericht zu ${source}: was beim Umwandeln unsicher war, je Position nach OZ.`,
      `${shortTexts.size} Position(en): ${countOf('unklar')} zu prüfen, ${countOf('verworfen')} mit nicht Übernommenem, ${lacking} ohne Meldung.`,
      '„ohne Meldung“ heißt: kein Schritt hat etwas gemeldet — nicht, dass die Position geprüft ist.',
    ],
  };
}
