/** Test helpers: positions, the Nordtor demo files. Not exported from the package. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256Text } from '@lv-studio/archive';
import { exportGaeb, importGaeb } from '@lv-studio/gaeb';
import type { Position } from '@lv-studio/lv-model';
import { lvVersion } from './fingerprint.js';
import { type NewProcess, newProtocol, createProcess } from './protocol.js';
import type { ExchangeProcess, AvaProtocolData } from './types.js';

export const NORDTOR = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'beispiele',
  'feuerwache-nordtor',
);
export const X83 = '01_LV_Trockenbau_Nordtor.X83';
export const X84 = '02_Angebot_Hanseklar_Trockenbau_Nordtor.X84';
export const X86 = '03_Auftrag_Trockenbau_Nordtor.X86';
export const text = (name: string) => readFileSync(join(NORDTOR, name), 'utf8');
export const nordtorLv = () => importGaeb(text(X83), X83);

export function pos(oz: string, extra: Partial<Position> = {}): Position {
  // The key of the Gliederungspunkt is the OZ without its position part (gbn/23).
  const title = oz.split('.').length > 1 ? oz.split('.').slice(0, -1).join('.') : '1.01';
  return {
    key: `t:${oz}`,
    oz,
    title,
    unit: 'm²',
    source: { shortText: `Kurztext ${oz}`, longText: `Langtext ${oz}`, quantity: 10 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: 'von Hand',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
    ...extra,
  };
}

export async function dispatch(
  positions: readonly Position[],
  extra: Partial<NewProcess> = {},
): Promise<NewProcess> {
  return {
    richtung: 'aus',
    programm: null,
    datei: 'LV.X83',
    phase: 'X83',
    gaebVersion: '3.3',
    lvFassung: await lvVersion(positions),
    pruefsumme: await sha256Text(JSON.stringify(extra.datei ?? 'LV.X83') + (extra.am ?? '')),
    bytes: 100,
    am: '2026-10-12T09:00:00.000Z',
    wer: 'planer',
    anlass: 'Ausschreibung',
    gewerk: 'Trockenbau',
    spur: null,
    lvName: 'Feuerwache Nordtor (fiktiv)',
    ...extra,
  };
}

export function create(
  p: AvaProtocolData,
  v: NewProcess,
): { p: AvaProtocolData; v: ExchangeProcess } {
  const r = createProcess(p, v);
  if (!r.ok) throw new Error(r.grund);
  return { p: r.wert.protokoll, v: r.wert.vorgang };
}

export { newProtocol };

/* -------------------------------------------------------------- fixture 08 */

export const X83_EDITED = '08_LV_aus_AVA_bearbeitet.X83';

/**
 * The fictional „X83 back from the AVA“ of Feuerwache Nordtor, built from the
 * dispatched `01_…X83` with our own reader and exporter:
 *
 * - new title 05 „Aufenthaltsbereich“ with the new position 05.0010;
 * - new Ausführungsbeschreibung 01.0005 (no quantity, no unit — written
 *   without `<Qty>`/`<QU>`, as an AVA would);
 * - 01.0060 „Türöffnung herstellen“ renumbered to 01.0070;
 * - 02.0020 long text changed;
 * - 01.0040 quantity 74,2 → 81,6 m² (the test changes it by hand to 78 as well: Konflikt);
 * - 02.0030 „Revisionsöffnung“ deleted.
 *
 * Unvalidated GAEB, like everything our exporter writes.
 */
export function nordtorAvaEditedXml(): string {
  const lv = nordtorLv();
  const fresh = (
    oz: string,
    title: string,
    s: Partial<Position['source']>,
    unit: string,
  ): Position => ({
    ...pos(oz),
    key: `ava:${oz}`,
    title,
    unit,
    source: { shortText: '', longText: '', quantity: 0, ...s },
  });
  const positions: Position[] = lv.positions
    .filter((p) => p.oz !== '1.02.0030')
    .map((p) => {
      if (p.oz === '1.01.0060') return { ...p, oz: '1.01.0070' };
      if (p.oz === '1.01.0040') return { ...p, source: { ...p.source, quantity: 81.6 } };
      if (p.oz === '1.02.0020') {
        return {
          ...p,
          source: {
            ...p.source,
            longText: `${p.source.longText}\nDeckenplatten mit Glasvlieskaschierung, Farbe weiß, nach Bemusterung.`,
          },
        };
      }
      return p;
    });
  positions.push(
    fresh(
      '1.01.0005',
      '1.01',
      {
        shortText: 'Ausführungsbeschreibung AB 1: Metallständerwände',
        longText:
          'Für alle Metallständerwände dieses Titels gilt: Anschlüsse an Decke und Boden gleitend, Dichtungsband umlaufend, Ständerabstand 62,5 cm.',
      },
      '',
    ),
    fresh(
      '1.05.0010',
      '1.05',
      {
        shortText: 'Deckensegel Aufenthaltsraum, akustisch wirksam',
        longText: 'Frei abgehängte Deckensegel 1200 × 2400 mm, Absorberklasse A, Kante gefast.',
        quantity: 32,
      },
      'm²',
    ),
  );
  // The Ausführungsbeschreibung goes without quantity, as an AVA writes a text item.
  const from = positions.find((p) => p.oz === '1.01.0005');
  if (from) from.kind = 'ausfuehrungsbeschreibung';
  positions.sort((a, b) => a.oz.localeCompare(b.oz));
  const titles = [...lv.titles, { key: '1.05', name: 'Aufenthaltsbereich' }];
  const x = exportGaeb(positions, titles, {
    projectName: 'Feuerwache Nordtor (fiktiv)',
    phase: '83',
    version: '3.3',
    programSystem: 'AVA (fiktiv) — Testdatei, mit dem LV-Studio-Exporter erzeugt',
    date: '2026-10-22',
  }).xml;
  return x;
}
