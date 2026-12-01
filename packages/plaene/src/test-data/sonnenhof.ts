import { buildPdf } from './pdf-build.js';

/**
 * Fictional vector floor plan with **window dimensioning as a CAD export writes it**: Kita
 * Sonnenhof, EG, Ausschnitt Verwaltung, 1:50 on A3 landscape. Hand-written PDF, written to
 * `beispiele/Grundriss_Sonnenhof_EG_Verwaltung_1-50.pdf` (`sonnenhof.test.ts` keeps file and
 * generator identical). The rooms and doors are those of `Raumliste_Sonnenhof.csv` and
 * `Tuerliste_Sonnenhof_EG.csv`; the windows exist only here — the plan is their only source.
 *
 * The conventions (German plan practice, office-specific details noted):
 * - opening dimensions in the outer dimension chain: **width above the line, height below**,
 *   both Rohbaumaß; metres with two decimals, the millimetre **superscript as its own text run**
 *   (smaller, raised): „1,26" + „5" = 1,265 m; below one metre in centimetres: „63", „88" + „5";
 * - the sill height as a third line under the height: „BRH 90" (centimetres, over OKFF);
 * - window numbers outside the façade, with a space: „F 0.21" … „F 0.26" (office-specific —
 *   the shipped label rule expects „F0.21" and does **not** read them);
 * - doors: number „T0.03" in the room, Rohbaumaß „88" + „5" over „2,01" at the opening;
 * - room stamps: number and name, „NRF … m²", „U … m", „LRH … m", „FB: …";
 * - two symbols as CAD blocks with a legend: Bodentank /BT (6) and Steckdose /SD (9).
 *
 * What a reader should get out (and the Raumliste's „Öffnungen" column to compare with):
 *
 * | Fenster | Raum | Breite | Höhe | BRH | Raumliste |
 * |---|---|---|---|---|---|
 * | F 0.21 | 0.03 | 1,265 | 1,705 | 0,90 | F 2,16 |
 * | F 0.22, F 0.23 | 0.04 | 1,265 | 1,705 | 0,90 | F 2,16 ×2 |
 * | F 0.24 | 0.05 | 1,265 | 1,705 | 0,90 | F 2,16 |
 * | F 0.25 | 0.06 | 1,265 | 1,705 | 0,90 | F 2,16 ×2 |
 * | F 0.26 | 0.06 | 1,01 | 1,80 | 0,90 | ← 1,82 m², the Raumliste says 2,16: two documents disagree |
 *
 * 1,265 × 1,705 = 2,157 m² — the Raumliste's 2,16 is that figure rounded.
 */

export const M50 = 56.6929134; // pt per metre at 1:50
export const URSPRUNG50 = { x: 70, y: 230 };

const k = 0.5522847;
const f = (n: number) => String(Math.round(n * 1e6) / 1e6);

/** Text in metres; size in metres on the drawing (2.5 mm on paper = 0.125). */
function text(x: number, y: number, s: string, size = 0.125): string {
  return `BT /F1 ${f(size)} Tf 1 0 0 1 ${f(x)} ${f(y)} Tm (${s}) Tj ET`;
}

/** „1,26" + superscript „5", „88" + „5", „1,80": the plan's way of writing a Rohbaumaß. */
export function dimensionText(value: number): [string, string] {
  const mm = Math.round(value * 1000);
  if (mm < 1000) {
    const cm = Math.floor(mm / 10);
    const rest = mm % 10;
    return [String(cm), rest === 0 ? '' : String(rest)];
  }
  const m = Math.floor(mm / 1000);
  const cm = Math.floor((mm % 1000) / 10);
  const rest = mm % 10;
  return [`${m},${String(cm).padStart(2, '0')}`, rest === 0 ? '' : String(rest)];
}

/** A dimension figure centred at x; the superscript is its own, smaller, raised text run. */
function dimension(x: number, y: number, value: number, size = 0.125): string {
  const [main, raised] = dimensionText(value);
  // Helvetica advance widths: digits 0.556 em, comma 0.278 em
  const width = [...main].reduce((s, c) => s + (c === ',' ? 0.278 : 0.556), 0) * size;
  const left = x - width / 2;
  const pieces = [text(left, y, main, size)];
  if (raised) pieces.push(text(left + width + 0.01, y + size * 0.45, raised, size * 0.65));
  return pieces.join('\n');
}

/** A dimension chain along y with 45° ticks at every point. */
function chain(y: number, points: readonly number[]): string {
  const strokes = points
    .map((x) => `${f(x - 0.06)} ${f(y - 0.06)} m ${f(x + 0.06)} ${f(y + 0.06)} l`)
    .join(' ');
  const helperLines = points
    .map((x) => `${f(x)} ${f(y - 0.15)} m ${f(x)} ${f(y + 0.1)} l`)
    .join(' ');
  return `0.01 w ${f(points[0] as number)} ${f(y)} m ${f(points.at(-1) as number)} ${f(y)} l ${helperLines} S\n0.02 w ${strokes} S`;
}

function doorSwing(x: number, y: number, b: number): string {
  // hinge at (x, y), leaf straight up into the room, swing down to (x + b, y)
  return `0.012 w ${f(x)} ${f(y)} m ${f(x)} ${f(y + b)} l ${f(x + b)} ${f(y)} m ${f(x + b)} ${f(y + b * k)} ${f(x + b * k)} ${f(y + b)} ${f(x)} ${f(y + b)} c S`;
}

/** Façade: inner face y = 6, outer face y = 6.365. Windows as [from, to, number, height]. */
const WINDOWS: readonly [number, number, string, number][] = [
  [1.83, 3.095, 'F 0.21', 1.705],
  [5.2, 6.465, 'F 0.22', 1.705],
  [7.095, 8.36, 'F 0.23', 1.705],
  [10.16, 11.425, 'F 0.24', 1.705],
  [13.3, 14.565, 'F 0.25', 1.705],
  [16.2, 17.21, 'F 0.26', 1.8],
];
const OUTSIDE = 18.475;
const INSIDE = 6;
const OUTER_AREA = 6.365;

/** Rooms: [number, name, x, y, width, depth, NRF, U, LRH, floor]. */
const ROOMS: readonly [
  string,
  string,
  number,
  number,
  number,
  number,
  string,
  string,
  string,
  string,
][] = [
  ['0.03', 'Elternwarteraum', 0.365, 2.9, 4.2, 3.1, '13,02', '14,60', '3,00', 'Linoleum'],
  ['0.04', 'B\xfcro Leitung', 4.68, 2.2, 4.2, 3.8, '15,96', '16,00', '3,00', 'Teppich'],
  ['0.05', 'B\xfcro Stellvertretung', 8.995, 2.2, 3.6, 3.8, '13,68', '14,80', '3,00', 'Teppich'],
  ['0.06', 'Personalraum', 12.71, 1.8, 5.4, 4.2, '22,68', '19,20', '3,00', 'Linoleum'],
];

/** Doors in the hall-side wall of each room: [number, x of the hinge, y of the room's lower face]. */
const DOORS: readonly [string, number, number][] = [
  ['T0.03', 1.0, 2.9],
  ['T0.04', 5.2, 2.2],
  ['T0.05', 9.5, 2.2],
  ['T0.06', 13.2, 1.8],
];
const DOOR_B = 0.885;
const DOOR_H = 2.01;

const FLOOR_BOXES: readonly [number, number][] = [
  [6.0, 4.0],
  [7.8, 4.0],
  [10.8, 4.0],
  [14.2, 3.6],
  [15.8, 3.6],
  [17.0, 3.0],
];
const SOCKETS: readonly number[] = [1.2, 4.0, 5.0, 8.5, 9.3, 12.2, 13.0, 15.0, 17.8];

function facade(): string {
  // wall faces with gaps at the windows, jambs, and two glass lines per window
  const gaps = [0, ...WINDOWS.flatMap(([a, b]) => [a, b]), OUTSIDE];
  const lineList: string[] = [];
  for (let i = 0; i < gaps.length; i += 2) {
    const a = gaps[i] as number;
    const b = gaps[i + 1] as number;
    lineList.push(
      `${f(a)} ${INSIDE} m ${f(b)} ${INSIDE} l ${f(a)} ${OUTER_AREA} m ${f(b)} ${OUTER_AREA} l`,
    );
  }
  const windowEntry = WINDOWS.map(
    ([a, b]) =>
      `${f(a)} ${INSIDE} m ${f(a)} ${OUTER_AREA} l ${f(b)} ${INSIDE} m ${f(b)} ${OUTER_AREA} l ` +
      `${f(a)} 6.15 m ${f(b)} 6.15 l ${f(a)} 6.215 m ${f(b)} 6.215 l`,
  );
  return ['0.035 w', lineList.join(' '), 'S', '0.015 w', windowEntry.join(' '), 'S'].join('\n');
}

function dimensioning(): string {
  const points = [0, ...WINDOWS.flatMap(([a, b]) => [a, b]), OUTSIDE];
  const y = 7.1;
  const pieces = [
    '% Aussenmasskette: Breite ueber, Hoehe unter der Masslinie, BRH darunter',
    '0 G',
    chain(y, points),
  ];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i] as number;
    const b = points[i + 1] as number;
    const middle = (a + b) / 2;
    pieces.push(dimension(middle, y + 0.07, b - a));
    const windowEntry = WINDOWS.find(([fa]) => Math.abs(fa - a) < 1e-9);
    if (windowEntry) {
      pieces.push(dimension(middle, y - 0.2, windowEntry[3]));
      pieces.push(text(middle - 0.25, y - 0.38, 'BRH 90'));
    }
  }
  pieces.push('% Gesamtmass', chain(7.9, [0, OUTSIDE]), dimension(OUTSIDE / 2, 7.97, OUTSIDE));
  pieces.push('% Fensternummern vor der Fassade');
  for (const [a, b, no] of WINDOWS) {
    const middle = (a + b) / 2;
    pieces.push(`0.01 w ${f(middle - 0.4)} 8.35 0.8 0.3 re S`, text(middle - 0.33, 8.44, no));
  }
  return pieces.join('\n');
}

function rooms(): string {
  const pieces = ['% Raeume (Netto-Umrisse)', '0.4 G 0.012 w'];
  for (const [, , x, y, b, t] of ROOMS) pieces.push(`${f(x)} ${f(y)} ${f(b)} ${f(t)} re S`);
  pieces.push('0 G', '% Innenwaende 11,5 cm und Aussenwaende');
  pieces.push(
    '0.025 w 0 0 m 0 6.365 l 18.475 0 m 18.475 6.365 l 0.365 0 m 0.365 6 l 18.11 0 m 18.11 6 l S',
  );
  pieces.push(
    '0.025 w 4.565 2.785 m 4.565 6 l 4.68 2.085 m 4.68 6 l 8.88 2.085 m 8.88 6 l 8.995 2.085 m 8.995 6 l',
  );
  pieces.push('12.595 1.685 m 12.595 6 l 12.71 1.685 m 12.71 6 l S');
  // hall-side walls with door gaps
  const bottom: string[] = [];
  for (const [, , x, y, b] of ROOMS) {
    const door = DOORS.find(([, tx, ty]) => ty === y && tx >= x && tx <= x + b);
    const t0 = door ? door[1] : x + b;
    const t1 = door ? door[1] + DOOR_B : x + b;
    bottom.push(`${f(x)} ${f(y)} m ${f(t0)} ${f(y)} l ${f(t1)} ${f(y)} m ${f(x + b)} ${f(y)} l`);
    bottom.push(
      `${f(x)} ${f(y - 0.115)} m ${f(t0)} ${f(y - 0.115)} l ${f(t1)} ${f(y - 0.115)} m ${f(x + b)} ${f(y - 0.115)} l`,
    );
  }
  pieces.push(`0.025 w ${bottom.join(' ')} S`);
  pieces.push('% Raumstempel');
  for (const [no, name, x, y, , t, nrf, u, lrh, fb] of ROOMS) {
    const sx = x + 0.3;
    const sy = y + t - 1.3;
    pieces.push(
      text(sx, sy, `${no} ${name}`, 0.15),
      text(sx, sy - 0.22, `NRF ${nrf} m\xb2`),
      text(sx, sy - 0.4, `U ${u} m`),
      text(sx + 1.2, sy - 0.4, `LRH ${lrh} m`),
      text(sx, sy - 0.58, `FB: ${fb}`),
    );
  }
  pieces.push(text(6.5, 0.7, '0.02 Eingangshalle', 0.15));
  return pieces.join('\n');
}

function doors(): string {
  const pieces = ['% Tueren: Nummer im Raum, Rohbaumass 88 5 ueber 2,01 an der Oeffnung'];
  for (const [no, x, y] of DOORS) {
    pieces.push(doorSwing(x, y, DOOR_B));
    pieces.push(chain(y + 0.25, [x, x + DOOR_B]));
    pieces.push(dimension(x + DOOR_B / 2, y + 0.32, DOOR_B), dimension(x + DOOR_B / 2, y + 0.06, DOOR_H));
    pieces.push(text(x + DOOR_B + 0.1, y + 0.55, no));
  }
  return pieces.join('\n');
}

function symbols(): string {
  const pieces = ['% Bodentanks und Steckdosen als Bloecke'];
  for (const [x, y] of FLOOR_BOXES) pieces.push(`q 1 0 0 1 ${f(x)} ${f(y)} cm /BTK Do Q`);
  for (const x of SOCKETS) pieces.push(`q 1 0 0 1 ${f(x)} 5.88 cm /SD Do Q`);
  return pieces.join('\n');
}

export function sonnenhofContent(): string {
  return [
    '% Kita Sonnenhof (fiktiv) - Grundriss EG, Ausschnitt Verwaltung, 1:50',
    'q',
    `${M50} 0 0 ${M50} ${URSPRUNG50.x} ${URSPRUNG50.y} cm`,
    '0 G 0 g',
    facade(),
    rooms(),
    doors(),
    dimensioning(),
    symbols(),
    '% Massstabsleiste 2 m',
    '0.02 w 0 -0.6 m 2 -0.6 l S 0.01 w 0 -0.75 m 0 -0.45 l 1 -0.7 m 1 -0.5 l 2 -0.75 m 2 -0.45 l S',
    text(2.3, -0.65, 'Ma\xdfstabsleiste 2 m'),
    'Q',
    '% Legende',
    '0 G 0.6 w 70 40 420 110 re S',
    'BT /F1 9 Tf 1 0 0 1 80 132 Tm (Legende) Tj ET',
    `q ${M50} 0 0 ${M50} 95 110 cm /BTK Do Q`,
    'BT /F1 8 Tf 1 0 0 1 120 106 Tm (BT  Bodentank, 3\xd7 Schuko + 2\xd7 RJ45, Deckel mit Belagsaufnahme) Tj ET',
    `q ${M50} 0 0 ${M50} 95 75 cm /SD Do Q`,
    'BT /F1 8 Tf 1 0 0 1 120 71 Tm (Steckdose, Wandauslass) Tj ET',
    '% Plankopf',
    '0.8 w 860 40 300 150 re S',
    'BT /F1 9 Tf 1 0 0 1 870 172 Tm (Kita Sonnenhof \\(fiktiv\\)) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 870 158 Tm (Grundriss EG, Ausschnitt Verwaltung) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 870 144 Tm (Plannummer: GR_EG_A_102) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 870 130 Tm (Index: a) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 870 116 Tm (Ma\xdfstab 1:50) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 870 102 Tm (Datum: 02.11.2026) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 870 88 Tm (Planverfasser: B\xfcro Muster Architekten) Tj ET',
    'BT /F1 7 Tf 1 0 0 1 870 66 Tm (Ma\xdfe Rohbau. Fenster: Breite \xfcber, H\xf6he unter der Ma\xdflinie,) Tj ET',
    'BT /F1 7 Tf 1 0 0 1 870 56 Tm (BRH \xfcber OKFF in cm. T\xfcren: Rohbaurichtma\xdf nach DIN 18100.) Tj ET',
  ].join('\n');
}

const FLOOR_BOX = [
  '0.012 w -0.15 -0.15 0.3 0.3 re S',
  '-0.15 -0.15 m 0.15 0.15 l 0.15 -0.15 m -0.15 0.15 l S',
  `0.06 0 m 0.06 ${f(0.06 * k)} ${f(0.06 * k)} 0.06 0 0.06 c ${f(-0.06 * k)} 0.06 -0.06 ${f(0.06 * k)} -0.06 0 c -0.06 ${f(-0.06 * k)} ${f(-0.06 * k)} -0.06 0 -0.06 c ${f(0.06 * k)} -0.06 0.06 ${f(-0.06 * k)} 0.06 0 c h S`,
].join('\n');

// Steckdose: half circle on the wall line, a short stroke to the wall
const SOCKET = `0.012 w -0.12 0 m -0.12 ${f(-0.12 * k)} ${f(-0.12 * k)} -0.12 0 -0.12 c ${f(0.12 * k)} -0.12 0.12 ${f(-0.12 * k)} 0.12 0 c S -0.12 0 m 0.12 0 l 0 0 m 0 0.12 l S`;

export function sonnenhofPdf(): Uint8Array {
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] /Resources << /Font << /F1 5 0 R >> /XObject << /BTK 6 0 R /SD 7 0 R >> >> /Contents 4 0 R >>',
    { dict: '<< >>', daten: sonnenhofContent() },
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    { dict: '<< /Type /XObject /Subtype /Form /BBox [-0.2 -0.2 0.2 0.2] >>', daten: FLOOR_BOX },
    { dict: '<< /Type /XObject /Subtype /Form /BBox [-0.15 -0.15 0.15 0.15] >>', daten: SOCKET },
  ]);
}
