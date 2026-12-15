/**
 * Write the example project „Realschule Am Kiebitzhang“ (NE4) into `beispiele/realschule-kiebitzhang/`:
 * one Vergabeeinheit „Bodenbelagsarbeiten“ with Linoleum, Kautschuk and Teppich in a school of three
 * storeys. The room list of the tender (51 rooms with area, perimeter, covering, skirting, Untergrund,
 * levelling thickness and the preparing and finishing works per room), the door list (Zarge,
 * Leibung, from and to room for the transition profiles) and a list of the stair flights (the covering
 * as an abbreviation, NE13). Everything
 * is invented: the school, the place, the office, the rooms, the doors and the stairs.
 *
 * Run with `npx vite-node beispiele/_kiebitzhang_erzeugen.ts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const folder = join(here, 'realschule-kiebitzhang');
mkdirSync(folder, { recursive: true });

type Covering = 'Linoleum' | 'Kautschuk' | 'Teppich';

/** A room of the tender: number, name, storey, width and depth (m), covering, levelling thickness (mm). */
interface Room {
  nr: string;
  name: string;
  storey: string;
  w: number;
  d: number;
  covering: Covering;
  levelling: 2 | 7;
}

/** The skirting that goes with each covering (column „Sockel“). */
const SKIRTING: Record<Covering, string> = {
  Linoleum: 'Hohlkehlsockel aus Linoleum, Höhe 100 mm',
  Kautschuk: 'Sockelleiste aus Kautschuk, Höhe 100 mm',
  Teppich: 'Teppichsockelleiste, Kante gekettelt, Höhe 60 mm',
};

const room = (
  nr: string,
  name: string,
  storey: string,
  w: number,
  d: number,
  covering: Covering,
  levelling: 2 | 7 = 2,
): Room => ({
  nr,
  name,
  storey,
  w,
  d,
  covering,
  levelling,
});

const ROOMS: Room[] = [
  // Erdgeschoss: Foyer, Verwaltung, Mensa, Bibliothek.
  room('0.01', 'Foyer', 'EG', 12, 9.5, 'Kautschuk', 7),
  room('0.02', 'Flur EG', 'EG', 36, 2.8, 'Kautschuk', 7),
  room('0.03', 'Treppenhaus Nord, EG', 'EG', 6.2, 5.4, 'Kautschuk'),
  room('0.04', 'Treppenhaus Süd, EG', 'EG', 6.2, 5.4, 'Kautschuk'),
  room('0.05', 'Mensa', 'EG', 14.5, 9.8, 'Linoleum', 7),
  room('0.06', 'Sekretariat', 'EG', 6, 4.8, 'Teppich'),
  room('0.07', 'Schulleitung', 'EG', 5.2, 4.8, 'Teppich'),
  room('0.08', 'Stellvertretende Schulleitung', 'EG', 4.2, 4.8, 'Teppich'),
  room('0.09', 'Lehrerzimmer', 'EG', 10.5, 6.4, 'Teppich'),
  room('0.10', 'Besprechungsraum', 'EG', 5.6, 4.8, 'Teppich'),
  room('0.11', 'Kopierraum', 'EG', 3.6, 4.8, 'Linoleum'),
  room('0.12', 'Bibliothek', 'EG', 9.8, 7.2, 'Teppich'),
  room('0.13', 'Sanitätsraum', 'EG', 3.4, 4.2, 'Linoleum'),
  room('0.14', 'Hausmeister', 'EG', 3.8, 4.2, 'Linoleum'),
  room('0.15', 'Mehrzweckraum', 'EG', 8.4, 7.2, 'Linoleum'),
  room('0.16', 'Elternsprechzimmer', 'EG', 3.6, 4.2, 'Teppich'),
  // 1. Obergeschoss: Klassenräume, Kunst und Werken.
  room('1.01', 'Flur 1. OG', '1. OG', 36, 2.8, 'Kautschuk', 7),
  room('1.02', 'Treppenhaus Nord, 1. OG', '1. OG', 6.2, 5.4, 'Kautschuk'),
  room('1.03', 'Treppenhaus Süd, 1. OG', '1. OG', 6.2, 5.4, 'Kautschuk'),
  room('1.04', 'Klassenraum 5a', '1. OG', 8.4, 7.6, 'Linoleum'),
  room('1.05', 'Klassenraum 5b', '1. OG', 8.4, 7.6, 'Linoleum'),
  room('1.06', 'Klassenraum 5c', '1. OG', 8.4, 7.6, 'Linoleum'),
  room('1.07', 'Klassenraum 6a', '1. OG', 8.4, 7.6, 'Linoleum'),
  room('1.08', 'Klassenraum 6b', '1. OG', 8.4, 7.6, 'Linoleum'),
  room('1.09', 'Klassenraum 6c', '1. OG', 8.4, 7.6, 'Linoleum'),
  room('1.10', 'Klassenraum 7a', '1. OG', 8.4, 7.6, 'Linoleum'),
  room('1.11', 'Klassenraum 7b', '1. OG', 8.4, 7.6, 'Linoleum'),
  room('1.12', 'Differenzierungsraum 1', '1. OG', 4.2, 3.8, 'Linoleum'),
  room('1.13', 'Differenzierungsraum 2', '1. OG', 4.2, 3.8, 'Linoleum'),
  room('1.14', 'Lehrmittelraum', '1. OG', 4.2, 3.2, 'Linoleum'),
  room('1.15', 'Fachraum Kunst', '1. OG', 10.2, 7.6, 'Linoleum'),
  room('1.16', 'Werkraum', '1. OG', 10.2, 7.6, 'Kautschuk'),
  room('1.17', 'Materialraum Werken', '1. OG', 4.2, 3.6, 'Kautschuk'),
  // 2. Obergeschoss: Klassenräume, Naturwissenschaften, Informatik, Musik.
  room('2.01', 'Flur 2. OG', '2. OG', 36, 2.8, 'Kautschuk'),
  room('2.02', 'Treppenhaus Nord, 2. OG', '2. OG', 6.2, 5.4, 'Kautschuk'),
  room('2.03', 'Treppenhaus Süd, 2. OG', '2. OG', 6.2, 5.4, 'Kautschuk'),
  room('2.04', 'Klassenraum 8a', '2. OG', 8.4, 7.6, 'Linoleum'),
  room('2.05', 'Klassenraum 8b', '2. OG', 8.4, 7.6, 'Linoleum'),
  room('2.06', 'Klassenraum 9a', '2. OG', 8.4, 7.6, 'Linoleum'),
  room('2.07', 'Klassenraum 9b', '2. OG', 8.4, 7.6, 'Linoleum'),
  room('2.08', 'Klassenraum 10a', '2. OG', 8.4, 7.6, 'Linoleum'),
  room('2.09', 'Klassenraum 10b', '2. OG', 8.4, 7.6, 'Linoleum'),
  room('2.10', 'Fachraum Physik', '2. OG', 10.2, 7.6, 'Kautschuk'),
  room('2.11', 'Vorbereitung Physik', '2. OG', 4.2, 3.6, 'Kautschuk'),
  room('2.12', 'Fachraum Chemie', '2. OG', 10.2, 7.6, 'Kautschuk'),
  room('2.13', 'Vorbereitung Chemie', '2. OG', 4.2, 3.6, 'Kautschuk'),
  room('2.14', 'Informatikraum 1', '2. OG', 8.4, 7.6, 'Linoleum'),
  room('2.15', 'Informatikraum 2', '2. OG', 8.4, 7.6, 'Linoleum'),
  room('2.16', 'Musikraum', '2. OG', 10.2, 7.6, 'Linoleum'),
  room('2.17', 'Instrumentenraum', '2. OG', 4.2, 3.6, 'Linoleum'),
  room('2.18', 'Selbstlernzentrum', '2. OG', 9.8, 7.2, 'Teppich'),
];

/** A German number with two decimals, as a room book writes it. */
const de = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
const area = (r: Room) => de(r.w * r.d);
const perimeter = (r: Room) => de(2 * (r.w + r.d));
const yes = (on: boolean) => (on ? 'ja' : 'nein');

const csv = (rows: string[][]) => `﻿${rows.map((r) => r.join(';')).join('\r\n')}\r\n`;

writeFileSync(
  join(folder, '01_Raumliste_Kiebitzhang.csv'),
  csv([
    [
      'Raum-Nr.',
      'Raumbezeichnung',
      'Geschoss',
      'NRF [m²]',
      'Umfang [m]',
      'LRH [m]',
      'Belag Boden',
      'Sockel',
      'Untergrund',
      'Spachteldicke [mm]',
      'Untergrund reinigen',
      'Untergrund anschleifen und absaugen',
      'Grundierung',
      'Untergrund spachteln',
      'Randdämmstreifen abschneiden',
      'Bauschlussreinigung',
      'Ersteinpflege',
      'Schutzabdeckung',
    ],
    ...ROOMS.map((r) => [
      r.nr,
      r.name,
      r.storey,
      area(r),
      perimeter(r),
      '3,00',
      r.covering,
      SKIRTING[r.covering],
      'Zementestrich',
      String(r.levelling),
      'ja',
      'ja',
      'ja',
      'ja',
      'ja',
      'ja',
      // A textile covering is not given a first care like an elastic one.
      yes(r.covering !== 'Teppich'),
      'ja',
    ]),
  ]),
);

/** A door: number, storey, from room, to room, width (m), height (m), Zarge, Leibung, fire rating, remark. */
type Door = [string, string, string, string, string, string, string, string, string, string];

const corridorOf: Record<string, string> = { EG: '0.02', '1. OG': '1.01', '2. OG': '2.01' };
const steelFrame = new Set(['0.14', '1.16', '1.17', '2.10', '2.11', '2.12', '2.13']);
const wide = new Set(['0.05', '0.12', '0.15', '1.15', '1.16', '2.10', '2.12', '2.16', '2.18']);

const DOORS: Door[] = [];
for (const r of ROOMS) {
  // Corridors, the foyer and the stairwells are reached otherwise; every other room has its door to
  // the corridor of its storey (the rooms of the ground floor's west wing to the foyer).
  if (/^(Flur|Foyer|Treppenhaus)/.test(r.name)) continue;
  const corridor = ['0.05', '0.15', '0.16'].includes(r.nr)
    ? '0.01'
    : (corridorOf[r.storey] as string);
  const steel = steelFrame.has(r.nr);
  DOORS.push([
    `T${r.nr}`,
    r.storey,
    corridor,
    r.nr,
    wide.has(r.nr) ? '1,26' : '1,01',
    '2,135',
    steel ? 'Stahlumfassungszarge' : 'Holzumfassungszarge',
    steel ? '16 bis 20 cm' : '10 bis 15 cm',
    steel ? 'T30' : '',
    '',
  ]);
}
// The stairwells: a fire door from each corridor, steel frame in the thicker wall.
for (const [storey, corridor, north, south] of [
  ['EG', '0.02', '0.03', '0.04'],
  ['1. OG', '1.01', '1.02', '1.03'],
  ['2. OG', '2.01', '2.02', '2.03'],
] as const) {
  for (const stair of [north, south]) {
    DOORS.push([
      `T${stair}`,
      storey,
      corridor,
      stair,
      '1,26',
      '2,135',
      'Stahlumfassungszarge',
      '16 bis 20 cm',
      'T30 RS',
      'Treppenhaus',
    ]);
  }
}
// Connecting doors inside the administration and between the preparation rooms and their labs.
DOORS.push([
  'T0.06-0.07',
  'EG',
  '0.06',
  '0.07',
  '0,885',
  '2,135',
  'Holzumfassungszarge',
  '10 bis 15 cm',
  '',
  'Verbindungstür',
]);
DOORS.push([
  'T0.07-0.08',
  'EG',
  '0.07',
  '0.08',
  '0,885',
  '2,135',
  'Holzumfassungszarge',
  '10 bis 15 cm',
  '',
  'Verbindungstür',
]);
DOORS.push([
  'T2.10-2.11',
  '2. OG',
  '2.10',
  '2.11',
  '1,01',
  '2,135',
  'Stahlumfassungszarge',
  '16 bis 20 cm',
  '',
  'Verbindungstür',
]);
DOORS.push([
  'T2.12-2.13',
  '2. OG',
  '2.12',
  '2.13',
  '1,01',
  '2,135',
  'Stahlumfassungszarge',
  '16 bis 20 cm',
  '',
  'Verbindungstür',
]);
// The foyer opens to the corridor of the ground floor through a wide double door.
DOORS.push([
  'T0.01-0.02',
  'EG',
  '0.01',
  '0.02',
  '2,01',
  '2,26',
  'Holzumfassungszarge',
  '16 bis 20 cm',
  '',
  'zweiflügelig',
]);

writeFileSync(
  join(folder, '02_Tuerliste_Kiebitzhang.csv'),
  csv([
    [
      'Tür-Nr.',
      'Geschoss',
      'von Raum',
      'nach Raum',
      'Breite [m]',
      'Höhe [m]',
      'Zarge',
      'Leibung',
      'Feuerschutz',
      'Bemerkung',
    ],
    ...DOORS,
  ]),
);

/**
 * The stair flights: two stairwells, two flights per storey, ten steps each. The covering is written as
 * the office's abbreviation („KAU“, NE13); the Legende of the block „Liste“ says what it means, and the
 * Positionsvorlage writes the full word.
 */
const FLIGHTS: string[][] = [];
for (const [stair, width] of [
  ['Treppenhaus Nord', '1,50'],
  ['Treppenhaus Süd', '1,25'],
] as const) {
  for (const [from, to] of [
    ['EG', '1. OG'],
    ['1. OG', '2. OG'],
  ] as const) {
    for (const flight of ['1', '2']) {
      FLIGHTS.push([
        `${stair} ${from}–${to}, Lauf ${flight}`,
        stair,
        from,
        '10',
        'KAU',
        width,
        'ja',
      ]);
    }
  }
}
writeFileSync(
  join(folder, '03_Treppenlaeufe_Kiebitzhang.csv'),
  csv([
    [
      'Lauf',
      'Treppenhaus',
      'ab Geschoss',
      'Stufen [St]',
      'Belag',
      'Laufbreite [m]',
      'Trittkante und seitlicher Abschluss',
    ],
    ...FLIGHTS,
  ]),
);

console.log(
  `Realschule Am Kiebitzhang: ${ROOMS.length} Räume, ${DOORS.length} Türen, ${FLIGHTS.length} Treppenläufe in ${folder}`,
);
