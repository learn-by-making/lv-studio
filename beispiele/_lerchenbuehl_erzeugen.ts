/**
 * Write the example project „Kita Lerchenbühl“ (KA3) into `beispiele/kita-lerchenbuehl/`: the room
 * list, the door list and a ground-floor plan as PDF, plus the printed LV of „LV aus PDF lesen“
 * (`LV_Kita_Lerchenbuehl_gedruckt.pdf`, generator `packages/drehscheibe/src/test-data/printed-lv.ts`)
 * as a file of the Ablage. Everything is invented: the project, the office, the rooms and the doors.
 *
 * Run with `npx vite-node beispiele/_lerchenbuehl_erzeugen.ts`.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Page, render } from '@lv-studio/pdf';

const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const folder = join(here, 'kita-lerchenbuehl');
mkdirSync(folder, { recursive: true });

/** Room: number, name, NRF, perimeter, height, floor, wall, ceiling, use; and its place on the plan (m). */
interface Room {
  nr: string;
  name: string;
  area: string;
  perimeter: string;
  height: string;
  floor: string;
  wall: string;
  ceiling: string;
  use: string;
  at: [number, number, number, number];
}

const ROOMS: Room[] = [
  { nr: '0.01', name: 'Windfang', area: '8,40', perimeter: '11,80', height: '3,00', floor: 'Sauberlauf', wall: 'Anstrich', ceiling: 'Akustikdecke', use: 'Verkehrsfläche', at: [0, 0, 2.8, 3] },
  { nr: '0.02', name: 'Flur', area: '42,60', perimeter: '38,20', height: '3,00', floor: 'Linoleum', wall: 'Anstrich', ceiling: 'Akustikdecke', use: 'Verkehrsfläche', at: [2.8, 0, 14.2, 3] },
  { nr: '0.03', name: 'Gruppenraum Füchse', area: '54,20', perimeter: '30,40', height: '3,00', floor: 'Linoleum', wall: 'Anstrich', ceiling: 'Akustikdecke', use: 'Gruppenraum', at: [0, 3, 7.4, 7.3] },
  { nr: '0.04', name: 'Gruppenraum Igel', area: '52,80', perimeter: '30,00', height: '3,00', floor: 'Linoleum', wall: 'Anstrich', ceiling: 'Akustikdecke', use: 'Gruppenraum', at: [7.4, 3, 7.3, 7.2] },
  { nr: '0.05', name: 'Schlafraum', area: '24,60', perimeter: '20,20', height: '3,00', floor: 'Linoleum', wall: 'Anstrich', ceiling: 'Akustikdecke', use: 'Ruheraum', at: [14.7, 3, 4.1, 6] },
  { nr: '0.06', name: 'Waschraum Kinder', area: '18,40', perimeter: '17,60', height: '2,80', floor: 'Fliesen', wall: 'Fliesen', ceiling: 'Feuchtraumdecke', use: 'Sanitär', at: [14.7, 9, 4.6, 4] },
  { nr: '0.07', name: 'Personal', area: '16,20', perimeter: '16,40', height: '2,80', floor: 'Linoleum', wall: 'Anstrich', ceiling: 'Akustikdecke', use: 'Aufenthalt', at: [17, -4.4, 4, 4.05] },
  { nr: '0.08', name: 'Küche', area: '21,00', perimeter: '18,60', height: '2,80', floor: 'Fliesen', wall: 'Fliesen', ceiling: 'Feuchtraumdecke', use: 'Küche', at: [17, 0, 4.2, 5] },
  { nr: '0.09', name: 'Abstellraum', area: '6,30', perimeter: '10,20', height: '2,80', floor: 'Estrich', wall: 'Anstrich', ceiling: 'Sichtbeton', use: 'Lager', at: [12.5, -2.1, 3, 2.1] },
  { nr: '0.10', name: 'Büro Leitung', area: '14,40', perimeter: '15,40', height: '2,80', floor: 'Linoleum', wall: 'Anstrich', ceiling: 'Akustikdecke', use: 'Büro', at: [7.4, -3.6, 4, 3.6] },
];

// „Türschließer“ (ja/nein) is the Zulage column of the example (KA6.6): base execution „nein“.
const DOORS: string[][] = [
  ['T0.01', 'EG', '0.01', '', 'Außentür', 'Aluminium', '1,76', '2,26', '', 'ja', '', 'Haupteingang'],
  ['T0.02', 'EG', '0.01', '0.02', 'Innentür', 'Holz', '1,51', '2,135', '', 'nein', '', 'zweiflügelig'],
  ['T0.03', 'EG', '0.02', '0.03', 'Innentür', 'Holz', '1,01', '2,135', '', 'nein', '', ''],
  ['T0.04', 'EG', '0.02', '0.04', 'Innentür', 'Holz', '1,01', '2,135', '', 'nein', '', ''],
  ['T0.05', 'EG', '0.04', '0.05', 'Innentür', 'Holz', '0,885', '2,135', '', 'nein', '', ''],
  ['T0.06', 'EG', '0.02', '0.06', 'Innentür', 'Holz', '0,885', '2,135', '', 'nein', '', 'Feuchtraum'],
  ['T0.07', 'EG', '0.02', '0.07', 'Innentür', 'Holz', '0,885', '2,01', '', 'nein', '', ''],
  ['T0.08', 'EG', '0.02', '0.08', 'Innentür', 'Holz', '1,01', '2,135', 'T30', 'ja', '', 'Küche'],
  ['T0.09', 'EG', '0.02', '0.09', 'Innentür', 'Stahl', '0,885', '2,01', 'T30', 'ja', '', ''],
  ['T0.10', 'EG', '0.02', '0.10', 'Innentür', 'Holz', '0,885', '2,135', '', 'nein', '', ''],
];

const csv = (rows: string[][]) => `﻿${rows.map((r) => r.join(';')).join('\r\n')}\r\n`;

writeFileSync(
  join(folder, '01_Raumliste_Lerchenbuehl_EG.csv'),
  csv([
    ['Raum-Nr.', 'Raumbezeichnung', 'Geschoss', 'NRF [m²]', 'Umfang [m]', 'LRH [m]', 'Belag Boden', 'Belag Wand', 'Belag Decke', 'Nutzungsart'],
    ...ROOMS.map((r) => [r.nr, r.name, 'EG', r.area, r.perimeter, r.height, r.floor, r.wall, r.ceiling, r.use]),
  ]),
);
writeFileSync(
  join(folder, '02_Tuerliste_Lerchenbuehl_EG.csv'),
  csv([['Tür-Nr.', 'Geschoss', 'von Raum', 'nach Raum', 'Typ', 'Material', 'Breite [m]', 'Höhe [m]', 'Feuerschutz', 'Türschließer', 'Fabrikat', 'Bemerkung'], ...DOORS]),
);

/** The ground-floor plan: each room as its outline with its stamp, a title block; 1:100 on A3 landscape. */
function plan(): Uint8Array {
  const page = new Page(1, 1191, 842);
  const scale = 28.35 * 1.0; // 1:100: 1 m = 1 cm = 28,35 pt
  const left = 160;
  const top = 260;
  const x = (m: number) => left + m * scale;
  const y = (m: number) => top + m * scale;
  for (const r of ROOMS) {
    const [rx, ry, w, h] = r.at;
    page.line(x(rx), y(ry), x(rx + w), y(ry), { width: 1.2 });
    page.line(x(rx + w), y(ry), x(rx + w), y(ry + h), { width: 1.2 });
    page.line(x(rx + w), y(ry + h), x(rx), y(ry + h), { width: 1.2 });
    page.line(x(rx), y(ry + h), x(rx), y(ry), { width: 1.2 });
    const cx = x(rx + w / 2);
    const cy = y(ry + h / 2);
    page.text(cx, cy - 8, r.nr, { size: 8, bold: true, align: 'center' });
    page.text(cx, cy + 3, r.name, { size: 7, align: 'center' });
    page.text(cx, cy + 13, `${r.area} m²`, { size: 7, align: 'center' });
  }
  page.text(60, 60, 'Kita Lerchenbühl, Neubau', { size: 14, bold: true });
  page.text(60, 80, 'Grundriss Erdgeschoss · M 1:100 · Index A', { size: 10 });
  page.text(60, 96, 'Atelier Wendrich Architekten (erfunden) · Beispiel, alle Angaben erfunden', { size: 8, muted: true });
  page.line(40, 800, 1150, 800, { width: 0.6 });
  page.text(60, 815, 'Plan-Nr. KL-EG-100 · Stand 01.12.2026', { size: 8 });
  return render([page], { title: 'Kita Lerchenbühl, Grundriss EG', producer: 'Beispiel, erfunden' });
}

writeFileSync(join(folder, '03_Grundriss_EG_Lerchenbuehl.pdf'), plan());
copyFileSync(join(here, 'LV_Kita_Lerchenbuehl_gedruckt.pdf'), join(folder, '04_LV_Kita_Lerchenbuehl_gedruckt.pdf'));
console.log(`Kita Lerchenbühl: 4 Dateien in ${folder}`);
