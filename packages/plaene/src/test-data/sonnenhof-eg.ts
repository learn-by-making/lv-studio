import { buildPdf } from './pdf-build.js';
import { dimensionText } from './sonnenhof.js';

/**
 * Fictional **Werkplan** (Ausführungsplanung, LPH 5): Kita Sonnenhof, Grundriss Erdgeschoss,
 * 1:50, on an oversize sheet 1600 × 900 mm. Hand-written vector PDF, written to
 * `beispiele/Grundriss_Sonnenhof_EG_1-50_Werkplan.pdf` (`sonnenhof-eg.test.ts` keeps file and
 * generator identical). It is the dense counterpart of the small `sonnenhof.ts` excerpt: what an
 * office's CAD export of a ground floor carries, so plan tools are tested against a full sheet.
 *
 * What is on the sheet, after the research note of 03.11.2026 (German Werkplan practice; the
 * norm texts themselves were not read, so details marked „unsicher" there are drawn the common
 * way and explained in the legend instead of claimed):
 * - every EG room of `Raumliste_Sonnenhof.csv` as a rectangle of exactly its listed width and depth
 *   (NRF and perimeter agree to the centimetre; `sonnenhof-eg.test.ts` checks this against the
 *   list), with a room stamp „0.21 Gruppenraum", „NRF 46,80 m²", „U 27,40 m", „LRH 3,00 m",
 *   „BB: Linoleum", wall and ceiling finish, and a level mark OK FFB / OK RFB;
 * - walls as the space between rooms: masonry (KS) hatched at 45°, the stairwell in reinforced
 *   concrete (grey), external insulation as a zig-zag band, light partitions where rooms are 11,5
 *   apart; grid axes 1–8 and A–F with circles; four outer dimension chains (openings, projections,
 *   axes, total) on every side, Rohbau, millimetres superscript as their own text run, openings as
 *   width over / height under the line, „BRH 90";
 * - doors with leaf, swing, number „T0.21" and fire class „T30-RS", Rohbaumaß „1,01" over
 *   „2,13⁵"; windows „F 0.01" (office style, with a space), French windows of the groups;
 * - stair with steps and walking line „20 STG 17,5/28", shafts with cross „S 0.4", wall openings
 *   „WD 30/30", floor drains „BA DN 100", children's WCs, washing troughs, changing tables,
 *   kitchen and cloakroom fittings „EB 01…", columns, a dashed downstand beam in the hall;
 * - Bodentanks and Steckdosen as blocks (`/BTK`, `/SD`) — and the same blocks in the legend,
 *   which a symbol count must recognise as legend and leave out;
 * - section lines A–A and B–B, north arrow, key plan, legend, notes, revision table, title block.
 *
 * **Where plan and lists disagree, on purpose** (a plan tool must report this, never merge):
 * - room 0.20 „Flur Verwaltung" exists only in the plan (revision B), so doors T0.04–T0.06,
 *   T0.09, T0.10 and T0.19 open from 0.20, while the door list still says 0.02;
 * - the door list names T0.18 twice; the plan has only T0.18 to 0.17 — the stair is reached
 *   from the hall (T0.08) only;
 * - T0.92 leads to a room 0.99 that does not exist: not drawn;
 * - T0.54 has no width in the door list; the plan dimensions it (88⁵);
 * - window F 0.06 of 0.06 Personalraum is 1,01 × 1,80 = 1,82 m², the Raumliste says F 2,16;
 * - 0.T1 has no clear height in the Raumliste; the stamp says „LRH s. Schnitt".
 * Everything is fictional: client, office, address, people.
 */

export const M50 = 56.6929134; // pt per metre at 1:50
const MM = 72 / 25.4; // pt per millimetre on paper
export const SHEET = { breite: 1600 * MM, hoehe: 900 * MM };

const k = 0.5522847;
const f = (n: number) => String(Math.round(n * 1e4) / 1e4);

/* ---------- Räume ---------- */

export interface Rectangle {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Number, name, LRH, floor, wall, ceiling — as in `Raumliste_Sonnenhof.csv`. */
const LIST: readonly [string, string, string, string, string, string][] = [
  ['0.01', 'Windfang', '3,00', 'Fliesen', 'Anstrich', 'Putz'],
  ['0.02', 'Eingangshalle', '3,00', 'Fliesen', 'Anstrich', 'Abhangdecke'],
  ['0.03', 'Elternwarteraum', '3,00', 'Linoleum', 'Anstrich', 'Abhangdecke'],
  ['0.04', 'B\xfcro Leitung', '3,00', 'Teppich', 'Anstrich', 'Abhangdecke'],
  ['0.05', 'B\xfcro Stellvertretung', '3,00', 'Teppich', 'Anstrich', 'Abhangdecke'],
  ['0.06', 'Personalraum', '3,00', 'Linoleum', 'Anstrich', 'Abhangdecke'],
  ['0.07', 'WC Personal Damen', '2,60', 'Fliesen', 'Wandfliesen', 'Putz'],
  ['0.08', 'WC Personal Herren', '2,60', 'Fliesen', 'Wandfliesen', 'Putz'],
  ['0.09', 'WC barrierefrei', '2,60', 'Fliesen', 'Wandfliesen', 'Putz'],
  ['0.10', 'Flur Gruppen', '3,00', 'Kautschuk', 'Anstrich', 'Abhangdecke'],
  ['0.11', 'K\xfcche', '2,80', 'Fliesen', 'Wandfliesen', 'Putz'],
  ['0.12', 'Sp\xfclk\xfcche', '2,80', 'Fliesen', 'Wandfliesen', 'Putz'],
  ['0.13', 'Lager K\xfcche', '2,80', 'Fliesen', 'Anstrich', 'Putz'],
  ['0.14', 'Speiseraum', '3,00', 'Linoleum', 'Anstrich', 'Abhangdecke'],
  ['0.15', 'Mehrzweckraum', '3,50', 'Kautschuk', 'Anstrich', 'Abhangdecke'],
  ['0.16', 'Ger\xe4teraum', '3,50', 'Kautschuk', 'Anstrich', 'Putz'],
  ['0.17', 'Putzmittelraum', '2,80', 'Fliesen', 'Anstrich', 'Putz'],
  ['0.18', 'Hausmeister', '3,00', 'Linoleum', 'Anstrich', 'Abhangdecke'],
  ['0.19', 'Erste Hilfe', '3,00', 'Linoleum', 'Anstrich', 'Abhangdecke'],
  ['0.20', 'Flur Verwaltung', '3,00', 'Linoleum', 'Anstrich', 'Abhangdecke'],
  ['0.T1', 'Treppenhaus', '', 'Fliesen', 'Anstrich', 'Putz'],
];
const GROUP: readonly [string, string, string, string, string][] = [
  ['1', 'Gruppenraum', '3,00', 'Linoleum', 'Anstrich'],
  ['2', 'Nebenraum', '3,00', 'Linoleum', 'Anstrich'],
  ['3', 'Ruheraum', '3,00', 'Teppich', 'Anstrich'],
  ['4', 'Garderobe', '3,00', 'Kautschuk', 'Anstrich'],
  ['5', 'Waschraum Kinder', '2,60', 'Fliesen', 'Wandfliesen'],
  ['6', 'Wickelraum', '2,60', 'Fliesen', 'Wandfliesen'],
];

export interface PlanRoom extends Rectangle {
  nr: string;
  name: string;
  lrh: string;
  boden: string;
  wand: string;
  decke: string;
}

function buildRooms(): PlanRoom[] {
  const layer = new Map<string, Rectangle>();
  const r = (no: string, x0: number, y0: number, b: number, t: number) =>
    layer.set(no, { x0, y0, x1: Math.round((x0 + b) * 1e4) / 1e4, y1: Math.round((y0 + t) * 1e4) / 1e4 });
  // West: hall, entrance, kitchen
  r('0.02', 0.36, -1.6, 8.4, 5.6);
  r('0.01', -1.88, 1.6, 2.0, 2.4);
  r('0.T1', -5.48, -1.36, 5.6, 2.8);
  r('0.14', 0.36, 4.24, 6.2, 8.0);
  r('0.09', 6.675, 4.24, 2.2, 2.4);
  r('0.11', -4.68, 7.08, 4.8, 6.2);
  r('0.12', -3.08, 4.24, 3.2, 2.6);
  r('0.13', -5.795, 4.84, 2.6, 2.0);
  // Administration along the corridor 0.20 (revision B)
  const fx = 3.635;
  r('0.03', fx - 0.24 - 4.2, -4.94, 4.2, 3.1);
  r('0.04', fx - 0.24 - 4.2, -8.98, 4.2, 3.8);
  r('0.05', fx - 0.24 - 3.8, -12.82, 3.8, 3.6);
  r('0.06', fx - 0.24 - 5.4, -17.26, 5.4, 4.2);
  const ex = fx + 1.8 + 0.24;
  r('0.19', ex, -4.84, 2.8, 3.0);
  r('0.18', ex, -8.28, 2.8, 3.2);
  r('0.07', ex, -10.62, 2.1, 1.8);
  r('0.08', ex, -12.66, 2.1, 1.8);
  r('0.20', fx, -17.26, 1.8, 15.42);
  // Groups along the corridor 0.10: two to the north, two to the south
  r('0.10', 9.0, 0, 24.0, 2.4);
  const group = (n: number, x0: number, north: boolean, wide: boolean) => {
    const gw = wide ? 7.6 : 7.2;
    const c2 = wide ? gw + 0.115 : 7.33;
    const rr = (s: string, xa: number, b: number, d0: number, t: number) =>
      r(`0.${n}${s}`, x0 + xa, north ? 2.64 + d0 : -0.24 - d0 - t, b, t);
    rr('4', 0, 4.5, 0, 2.4);
    rr('6', wide ? 5.0 : 4.615, 2.6, 0, 2.4);
    rr('1', 0, gw, 2.515, 6.5);
    rr('5', c2, 4.2, 0, 3.6);
    rr('2', c2, 4.0, 3.715, 3.5);
    rr('3', c2, 4.0, 7.33, 5.0);
    return x0 + c2 + 4.2;
  };
  group(3, group(2, 9.0, true, false) + 0.24, true, false);
  group(5, group(4, 9.0, false, true) + 0.24, false, true);
  // East: hall, equipment, cleaning
  r('0.15', 33.24, -7.29, 12.0, 8.5);
  r('0.17', 33.24, 1.45, 1.4, 0.95);
  r('0.16', 45.48, -6.79, 3.0, 4.0);

  const data = new Map<string, [string, string, string, string, string]>();
  for (const [no, name, lrh, b, w, d] of LIST) data.set(no, [name, lrh, b, w, d]);
  for (const g of ['2', '3', '4', '5'])
    for (const [s, name, lrh, b, w] of GROUP) data.set(`0.${g}${s}`, [name, lrh, b, w, s === '5' || s === '6' ? 'Putz' : 'Abhangdecke']);
  return [...layer].map(([no, q]) => {
    const [name, lrh, floor, wall, ceiling] = data.get(no) ?? ['?', '', '', '', ''];
    return { nr: no, name, lrh, boden: floor, wand: wall, decke: ceiling, ...q };
  });
}

export const ROOMS: readonly PlanRoom[] = buildRooms();
const room = (no: string): PlanRoom => {
  const q = ROOMS.find((x) => x.nr === no);
  if (!q) throw new Error(no);
  return q;
};

/* ---------- Geometrie ---------- */

type PlanSheetPage = 'n' | 's' | 'o' | 'w';

/** The wall between two rooms: side of `a`, the overlap along it, wall thickness. */
function sharedWall(a: Rectangle, b: Rectangle): { seite: PlanSheetPage; von: number; bis: number; dicke: number } | null {
  const ox0 = Math.max(a.x0, b.x0);
  const ox1 = Math.min(a.x1, b.x1);
  const oy0 = Math.max(a.y0, b.y0);
  const oy1 = Math.min(a.y1, b.y1);
  if (ox1 - ox0 > 0.3) {
    if (b.y0 >= a.y1 && b.y0 - a.y1 < 0.5) return { seite: 'n', von: ox0, bis: ox1, dicke: b.y0 - a.y1 };
    if (a.y0 >= b.y1 && a.y0 - b.y1 < 0.5) return { seite: 's', von: ox0, bis: ox1, dicke: a.y0 - b.y1 };
  }
  if (oy1 - oy0 > 0.3) {
    if (b.x0 >= a.x1 && b.x0 - a.x1 < 0.5) return { seite: 'o', von: oy0, bis: oy1, dicke: b.x0 - a.x1 };
    if (a.x0 >= b.x1 && a.x0 - b.x1 < 0.5) return { seite: 'w', von: oy0, bis: oy1, dicke: a.x0 - b.x1 };
  }
  return null;
}

/** Stretches of a room's side that face outside (no room within half a metre). */
function outsideChunks(q: Rectangle, page: PlanSheetPage): [number, number][] {
  const long = page === 'n' || page === 's';
  let chunks: [number, number][] = [long ? [q.x0, q.x1] : [q.y0, q.y1]];
  for (const b of ROOMS) {
    if (b === q) continue;
    const near =
      page === 'n'
        ? b.y0 >= q.y1 - 1e-6 && b.y0 - q.y1 < 0.5
        : page === 's'
          ? q.y0 >= b.y1 - 1e-6 && q.y0 - b.y1 < 0.5
          : page === 'o'
            ? b.x0 >= q.x1 - 1e-6 && b.x0 - q.x1 < 0.5
            : q.x0 >= b.x1 - 1e-6 && q.x0 - b.x1 < 0.5;
    if (!near) continue;
    const [b0, b1] = long ? [b.x0 - 0.5, b.x1 + 0.5] : [b.y0 - 0.5, b.y1 + 0.5];
    chunks = chunks.flatMap(([s0, s1]): [number, number][] => {
      if (b1 <= s0 || b0 >= s1) return [[s0, s1]];
      const rest: [number, number][] = [];
      if (b0 > s0) rest.push([s0, b0]);
      if (b1 < s1) rest.push([b1, s1]);
      return rest;
    });
  }
  return chunks.filter(([a, b]) => b - a > 0.6);
}

/* ---------- Zeichnen (Inhalt in Metern) ---------- */

const DIGIT = 0.556;
/** Helvetica advance widths, roughly (digits, punctuation, letters): enough to centre a label. */
function width(s: string, g: number): number {
  let w = 0;
  for (const c of s) {
    if (/[0-9]/.test(c)) w += DIGIT;
    else if (c === ',' || c === '.' || c === ' ' || c === '/' || c === ':') w += 0.278;
    else if (c === '-' || c === '−') w += 0.333;
    else if (/[A-Z\xc4\xd6\xdc]/.test(c)) w += 0.667;
    else if (c === 'i' || c === 'l' || c === 'j' || c === 't' || c === 'f' || c === 'r') w += 0.28;
    else w += 0.53;
  }
  return w * g;
}

const pdfText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

/** Text in metres (2.5 mm on paper = 0.125 m at 1:50); `fett` uses Helvetica-Bold. */
function text(x: number, y: number, s: string, g = 0.125, isBold = false, angle = 0): string {
  const font = isBold ? '/F2' : '/F1';
  if (angle === 0) return `BT ${font} ${f(g)} Tf 1 0 0 1 ${f(x)} ${f(y)} Tm (${pdfText(s)}) Tj ET`;
  const c = Math.cos(angle);
  const s2 = Math.sin(angle);
  return `BT ${font} ${f(g)} Tf ${f(c)} ${f(s2)} ${f(-s2)} ${f(c)} ${f(x)} ${f(y)} Tm (${pdfText(s)}) Tj ET`;
}
const centred = (x: number, y: number, s: string, g = 0.125, isBold = false) => text(x - width(s, g) / 2, y, s, g, isBold);

/** A Rohbaumaß centred at (x, y), the millimetre a smaller raised run; rotated for vertical chains. */
function dimension(x: number, y: number, value: number, vertical = false, g = 0.11): string {
  const [main, raised] = dimensionText(value);
  const b = width(main, g);
  if (!vertical) {
    const l = x - b / 2;
    const t = [text(l, y, main, g)];
    if (raised) t.push(text(l + b + 0.008, y + g * 0.45, raised, g * 0.65));
    return t.join('\n');
  }
  const u = y - b / 2;
  const t = [text(x, u, main, g, false, Math.PI / 2)];
  if (raised) t.push(text(x - g * 0.45, u + b + 0.008, raised, g * 0.65, false, Math.PI / 2));
  return t.join('\n');
}

/** A dimension chain at a fixed coordinate, 45° ticks, extension stubs. */
function chain(fixed: number, points: readonly number[], horizontal: boolean): string {
  const p = [...new Set(points.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  if (p.length < 2) return '';
  const pt = (u: number, v: number) => (horizontal ? `${f(u)} ${f(v)}` : `${f(v)} ${f(u)}`);
  const line = `${pt(p[0] as number, fixed)} m ${pt(p.at(-1) as number, fixed)} l`;
  const stubs = p.map((u) => `${pt(u, fixed - 0.12)} m ${pt(u, fixed + 0.12)} l`).join(' ');
  const strokes = p
    .map((u) => (horizontal ? `${f(u - 0.06)} ${f(fixed - 0.06)} m ${f(u + 0.06)} ${f(fixed + 0.06)} l` : `${f(fixed - 0.06)} ${f(u - 0.06)} m ${f(fixed + 0.06)} ${f(u + 0.06)} l`))
    .join(' ');
  return `0.009 w ${line} ${stubs} S 0.02 w ${strokes} S`;
}

function chainTexts(fixed: number, points: readonly number[], horizontal: boolean, openings: readonly PlanOpening[]): string {
  const p = [...new Set(points.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  const t: string[] = [];
  for (let i = 0; i < p.length - 1; i += 1) {
    const a = p[i] as number;
    const b = p[i + 1] as number;
    if (b - a < 0.05) continue;
    const middle = (a + b) / 2;
    const o = openings.find((x) => Math.abs(x.von - a) < 0.002 && Math.abs(x.bis - b) < 0.002);
    if (horizontal) {
      t.push(dimension(middle, fixed + 0.05, b - a));
      if (o) {
        t.push(dimension(middle, fixed - 0.17, o.hoehe));
        if (o.brh !== null) t.push(centred(middle, fixed - 0.33, `BRH ${Math.round(o.brh * 100)}`, 0.1));
      }
    } else {
      t.push(dimension(fixed - 0.05, middle, b - a, true));
      if (o) {
        t.push(dimension(fixed + 0.17, middle, o.hoehe, true));
        if (o.brh !== null) t.push(text(fixed + 0.3, middle - 0.25, `BRH ${Math.round(o.brh * 100)}`, 0.1, false, Math.PI / 2));
      }
    }
  }
  return t.join('\n');
}

/* ---------- Öffnungen ---------- */

interface PlanOpening {
  nr: string;
  raum: string;
  seite: PlanSheetPage;
  /** Along the wall (x for n/s, y for o/w), Rohbau. */
  von: number;
  bis: number;
  hoehe: number;
  /** Sill height above OK FFB; `null` for a door. */
  brh: number | null;
  art: 'fenster' | 'fenstertuer' | 'aussentuer';
}

/** Window size per Raumliste entry „F 2,16" → width × height (Rohbau). */
const WINDOW_SIZE: Record<string, [number, number]> = {
  '2,16': [1.265, 1.705],
  '4,32': [2.51, 1.72],
  '1,20': [1.01, 1.185],
  '0,48': [0.635, 0.76],
  '3,60': [2.135, 1.685],
};

/** Which windows each room has, after the Raumliste („Öffnungen"); the side is the plan's. */
const WINDOW_PER_ROOM: readonly [string, string, number, PlanSheetPage?][] = [
  ['0.03', '2,16', 1, 'w'],
  ['0.04', '2,16', 2, 'w'],
  ['0.05', '2,16', 1, 'w'],
  ['0.06', '2,16', 2, 's'],
  ['0.07', '0,48', 1, 'o'],
  ['0.08', '0,48', 1, 'o'],
  ['0.11', '2,16', 2, 'n'],
  ['0.12', '1,20', 1, 's'],
  ['0.14', '4,32', 3, 'n'],
  ['0.15', '4,32', 4, 's'],
  ['0.18', '1,20', 1, 'o'],
  ['0.19', '1,20', 1, 'o'],
  ['0.T1', '3,60', 1, 'w'],
  ['0.01', '3,60', 2, 'w'],
];

function buildOpenings(): PlanOpening[] {
  const list: PlanOpening[] = [];
  let number = 1;
  const fnr = () => `F 0.${String(number++).padStart(2, '0')}`;
  const distribute = (q: PlanRoom, page: PlanSheetPage, widths: readonly number[]): [number, number][] => {
    const chunks = outsideChunks(q, page);
    const s = chunks.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
    if (!s) return [];
    const free = s[1] - s[0];
    const sumValue = widths.reduce((x, y) => x + y, 0);
    const gap = (free - sumValue) / (widths.length + 1);
    let x = s[0] + gap;
    return widths.map((b) => {
      const o: [number, number] = [Math.round(x * 1000) / 1000, Math.round((x + b) * 1000) / 1000];
      x += b + gap;
      return o;
    });
  };
  for (const [no, size, count, page = 's'] of WINDOW_PER_ROOM) {
    const q = room(no);
    const [b, h] = WINDOW_SIZE[size] as [number, number];
    const widths = Array.from({ length: count }, () => b);
    // 0.06: the second window is smaller than the Raumliste says (1,01 × 1,80 = 1,82 m²)
    if (no === '0.06') widths[1] = 1.01;
    if (no === '0.01') {
      // Windfang: the entrance door between two side lights
      const layer = distribute(q, 'w', [0.26, 2.2, 0.26]);
      const t = layer[1];
      if (t) list.push({ nr: 'T0.01', raum: no, seite: 'w', von: t[0], bis: t[1], hoehe: 2.1, brh: null, art: 'aussentuer' });
      continue;
    }
    distribute(q, page, widths).forEach(([from, until], i) => {
      const height = no === '0.06' && i === 1 ? 1.8 : h;
      const brh = size === '0,48' ? 1.6 : size === '1,20' ? 1.1 : size === '3,60' ? 0.9 : 0.9;
      list.push({ nr: fnr(), raum: no, seite: page, von: from, bis: until, hoehe: height, brh: no === '0.15' ? 1.6 : brh, art: 'fenster' });
    });
  }
  // Groups: two windows and the French window in the façade of each Gruppenraum, one in Neben-
  // and Ruheraum, a high window in the Waschraum
  for (const g of ['2', '3', '4', '5']) {
    const north = g === '2' || g === '3';
    const s: PlanSheetPage = north ? 'n' : 's';
    const gr = room(`0.${g}1`);
    const layer = distribute(gr, s, [2.51, 1.26, 2.51]);
    layer.forEach(([from, until], i) => {
      if (i === 1) list.push({ nr: `T0.${g}7`, raum: gr.nr, seite: s, von: from, bis: until, hoehe: 2.26, brh: null, art: 'fenstertuer' });
      else list.push({ nr: fnr(), raum: gr.nr, seite: s, von: from, bis: until, hoehe: 1.72, brh: 0.45, art: 'fenster' });
    });
    for (const [x, gr2, brh] of [
      ['2', '2,16', 0.45],
      ['3', '2,16', 0.9],
      ['5', '1,20', 1.4],
    ] as const) {
      const q = room(`0.${g}${x}`);
      const [b, h] = WINDOW_SIZE[gr2] as [number, number];
      const page: PlanSheetPage = x === '5' ? (g === '3' || g === '5' ? 'o' : 'w') : s;
      for (const [from, until] of distribute(q, page, [b])) list.push({ nr: fnr(), raum: q.nr, seite: page, von: from, bis: until, hoehe: h, brh, art: 'fenster' });
    }
  }
  // French windows of the Speiseraum and Mehrzweckraum
  for (const [no, roomNo, page] of [
    ['T0.90', '0.14', 'w'],
    ['T0.91', '0.15', 'o'],
  ] as const) {
    for (const [from, until] of distribute(room(roomNo), page, [1.26])) list.push({ nr: no, raum: roomNo, seite: page, von: from, bis: until, hoehe: 2.26, brh: null, art: 'fenstertuer' });
  }
  return list;
}

export const OPENINGS: readonly PlanOpening[] = buildOpenings();

/** Inner doors: number, from, to, Rohbau width and height, fire class — as drawn. */
const INNER_DOORS: readonly [string, string, string, number, number, string][] = [
  ['T0.02', '0.01', '0.02', 1.135, 2.135, ''],
  ['T0.03', '0.02', '0.03', 0.885, 2.01, ''],
  ['T0.04', '0.20', '0.04', 0.885, 2.01, ''],
  ['T0.05', '0.20', '0.05', 0.885, 2.01, ''],
  ['T0.06', '0.20', '0.06', 0.885, 2.01, ''],
  ['T0.07', '0.02', '0.10', 1.135, 2.135, 'T30-RS'],
  ['T0.08', '0.02', '0.T1', 1.01, 2.135, 'T30-RS'],
  ['T0.09', '0.20', '0.07', 0.76, 2.01, ''],
  ['T0.10', '0.20', '0.08', 0.76, 2.01, ''],
  ['T0.11', '0.02', '0.09', 1.01, 2.135, ''],
  ['T0.12', '0.02', '0.14', 1.135, 2.135, ''],
  ['T0.13', '0.14', '0.11', 1.01, 2.135, ''],
  ['T0.14', '0.11', '0.12', 0.885, 2.01, ''],
  ['T0.15', '0.11', '0.13', 0.885, 2.01, ''],
  ['T0.16', '0.10', '0.15', 1.135, 2.135, ''],
  ['T0.17', '0.15', '0.16', 1.26, 2.135, ''],
  ['T0.18', '0.10', '0.17', 0.76, 2.01, ''],
  ['T0.19', '0.20', '0.18', 0.885, 2.01, ''],
  ['T0.20', '0.02', '0.19', 0.885, 2.01, ''],
  ['T0.30', '0.02', '0.20', 1.01, 2.135, 'RS'],
  ...['2', '3', '4', '5'].flatMap((g): [string, string, string, number, number, string][] => [
    [`T0.${g}1`, '0.10', `0.${g}4`, 1.01, 2.135, ''],
    [`T0.${g}2`, `0.${g}4`, `0.${g}1`, 1.01, 2.135, ''],
    [`T0.${g}3`, `0.${g}1`, `0.${g}2`, 0.885, 2.01, ''],
    [`T0.${g}4`, `0.${g}1`, `0.${g}3`, 0.885, 2.01, ''],
    [`T0.${g}5`, `0.${g}1`, `0.${g}5`, 0.885, 2.01, ''],
    [`T0.${g}6`, `0.${g}5`, `0.${g}6`, 0.76, 2.01, ''],
  ]),
];

interface PlanDoor {
  nr: string;
  von: string;
  nach: string;
  b: number;
  h: number;
  klasse: string;
  /** Wall line (the face of `nach`'s neighbour side) and the opening along it. */
  seite: PlanSheetPage;
  a0: number;
  a1: number;
  /** Faces of the wall across its thickness. */
  w0: number;
  w1: number;
}

/** Where along the shared wall a door sits: off-centre towards the corner a plan would choose. */
function buildDoors(): PlanDoor[] {
  const occupied = new Map<string, [number, number][]>();
  return INNER_DOORS.map(([no, from, after, b, h, classValue]) => {
    const A = room(from);
    const B = room(after);
    const w = sharedWall(A, B);
    if (!w) throw new Error(`${no}: ${from} und ${after} haben keine gemeinsame Wand`);
    const keyText = `${from}|${w.seite}`;
    const free = occupied.get(keyText) ?? [];
    // prefer 0.2 m from the end of the shared stretch nearest the start; skip taken spots
    let a0 = w.von + 0.2;
    if (w.bis - w.von > 3) a0 = w.von + (w.bis - w.von) / 2 - b / 2;
    for (const [x0, x1] of free) if (a0 < x1 + 0.3 && a0 + b > x0 - 0.3) a0 = x1 + 0.3;
    if (a0 + b > w.bis - 0.1) a0 = w.bis - 0.1 - b;
    free.push([a0, a0 + b]);
    occupied.set(keyText, free);
    const layer =
      w.seite === 'n' ? [A.y1, A.y1 + w.dicke] : w.seite === 's' ? [A.y0 - w.dicke, A.y0] : w.seite === 'o' ? [A.x1, A.x1 + w.dicke] : [A.x0 - w.dicke, A.x0];
    return { nr: no, von: from, nach: after, b, h, klasse: classValue, seite: w.seite, a0: Math.round(a0 * 1000) / 1000, a1: Math.round(a0 * 1000) / 1000 + b, w0: layer[0] as number, w1: layer[1] as number };
  });
}

export const DOORS: readonly PlanDoor[] = buildDoors();

/* ---------- Wände ---------- */

const enlarged = (q: Rectangle, d: number) => `${f(q.x0 - d)} ${f(q.y0 - d)} ${f(q.x1 - q.x0 + 2 * d)} ${f(q.y1 - q.y0 + 2 * d)} re`;
const area = (q: Rectangle) => `${f(q.x0)} ${f(q.y0)} ${f(q.x1 - q.x0)} ${f(q.y1 - q.y0)} re`;

const MW = 0.24; // masonry around every room (interior walls are the gaps between rooms)
const INSULATION = 0.4; // outer face of the external insulation

function limits(): Rectangle {
  const xs = ROOMS.flatMap((q) => [q.x0, q.x1]);
  const ys = ROOMS.flatMap((q) => [q.y0, q.y1]);
  return { x0: Math.min(...xs) - 1, y0: Math.min(...ys) - 1, x1: Math.max(...xs) + 1, y1: Math.max(...ys) + 1 };
}

/** Parallel lines at 45° over a box, `abstand` apart, as one path (clipped by the caller). */
function hatching(g: Rectangle, distance: number, direction = 1): string {
  const pieces: string[] = [];
  const h = g.y1 - g.y0;
  for (let c = g.x0 - h; c <= g.x1; c += distance) {
    if (direction > 0) pieces.push(`${f(c)} ${f(g.y0)} m ${f(c + h)} ${f(g.y1)} l`);
    else pieces.push(`${f(c)} ${f(g.y1)} m ${f(c + h)} ${f(g.y0)} l`);
  }
  return pieces.join('\n');
}

/** Zig-zag insulation along each outer side of a room, inside the band MW…DAEMM. */
function insulationZigzag(q: Rectangle): string {
  const t: string[] = [];
  const bandValue = INSULATION - MW;
  const zigzag = (u0: number, u1: number, v0: number, horiz: boolean) => {
    const p: string[] = [];
    let topEdge = false;
    for (let u = u0; u <= u1 + 1e-9; u += bandValue / 2) {
      const v = topEdge ? v0 + bandValue : v0;
      p.push(horiz ? `${f(u)} ${f(v)}` : `${f(v)} ${f(u)}`);
      topEdge = !topEdge;
    }
    t.push(`${p[0]} m ${p.slice(1).join(' l ')} l`);
  };
  for (const s of ['n', 's', 'o', 'w'] as const) {
    for (const [a, b] of outsideChunks(q, s)) {
      if (s === 'n') zigzag(a - INSULATION, b + INSULATION, q.y1 + MW, true);
      if (s === 's') zigzag(a - INSULATION, b + INSULATION, q.y0 - INSULATION, true);
      if (s === 'o') zigzag(a - INSULATION, b + INSULATION, q.x1 + MW, false);
      if (s === 'w') zigzag(a - INSULATION, b + INSULATION, q.x0 - INSULATION, false);
    }
  }
  return t.join('\n');
}

function walls(): string {
  const g = limits();
  const all = (d: number) => ROOMS.map((q) => enlarged(q, d)).join(' ');
  const rooms = ROOMS.map(area).join(' ');
  const t1 = room('0.T1');
  return [
    '% Waende: der Raum zwischen den Raeumen. Aussenkante der Daemmung (Strich, Inneres weiss)',
    `0.05 w ${all(INSULATION)} S`,
    `1 g ${all(INSULATION)} f 0 g`,
    '% Waermedaemmung WDVS als Zickzack',
    `q ${all(INSULATION)} W n 0.006 w`,
    ROOMS.map(insulationZigzag).join('\n'),
    'S Q',
    '% Aussenkante Mauerwerk',
    `0.03 w ${all(MW)} S`,
    `1 g ${all(MW)} f 0 g`,
    '% Mauerwerk KS, Schraffur 45 Grad',
    `q ${all(MW)} W n 0.006 w`,
    hatching(g, 0.1),
    'S Q',
    '% Stahlbeton Treppenhaus',
    `0.62 g ${enlarged(t1, MW)} f 0 g`,
    '% Raeume frei, Schnittkanten der Waende',
    `1 g ${rooms} f 0 g`,
    `0.025 w ${ROOMS.map((q) => `${area(q)} S`).join(' ')}`,
  ].join('\n');
}

/* ---------- Öffnungen zeichnen ---------- */

/** Clears the wall at an opening (white) and draws jambs, frame and glass or leaf. */
function drawOpening(o: PlanOpening): string {
  const q = room(o.raum);
  const horiz = o.seite === 'n' || o.seite === 's';
  const inside = o.seite === 'n' ? q.y1 : o.seite === 's' ? q.y0 : o.seite === 'o' ? q.x1 : q.x0;
  const outside = o.seite === 'n' || o.seite === 'o' ? inside + INSULATION : inside - INSULATION;
  const [v0, v1] = inside < outside ? [inside, outside] : [outside, inside];
  const box = (a: number, b: number, c: number, d: number) => (horiz ? `${f(a)} ${f(c)} ${f(b - a)} ${f(d - c)} re` : `${f(c)} ${f(a)} ${f(d - c)} ${f(b - a)} re`);
  const line = (a: number, b: number, v: number) => (horiz ? `${f(a)} ${f(v)} m ${f(b)} ${f(v)} l` : `${f(v)} ${f(a)} m ${f(v)} ${f(b)} l`);
  const m1 = v0 + (v1 - v0) * 0.45;
  const m2 = v0 + (v1 - v0) * 0.55;
  const t = [`1 g ${box(o.von, o.bis, v0 - 0.001, v1 + 0.001)} f 0 g`, `0.02 w ${line(o.von, o.bis, v0)} ${line(o.von, o.bis, v1)} S`];
  t.push(`0.02 w ${horiz ? `${f(o.von)} ${f(v0)} m ${f(o.von)} ${f(v1)} l ${f(o.bis)} ${f(v0)} m ${f(o.bis)} ${f(v1)} l` : `${f(v0)} ${f(o.von)} m ${f(v1)} ${f(o.von)} l ${f(v0)} ${f(o.bis)} m ${f(v1)} ${f(o.bis)} l`} S`);
  if (o.art === 'fenster') t.push(`0.01 w ${line(o.von, o.bis, m1)} ${line(o.von, o.bis, m2)} S`);
  else {
    // a door leaf swinging outward-in: hinge at `von`, leaf into the room
    const r = o.bis - o.von;
    const sgn = inside > outside ? 1 : -1;
    const hx = o.von;
    if (horiz) t.push(`0.012 w ${f(hx)} ${f(inside)} m ${f(hx)} ${f(inside + sgn * r)} l ${f(hx + r)} ${f(inside)} m ${f(hx + r)} ${f(inside + sgn * r * k)} ${f(hx + r * k)} ${f(inside + sgn * r)} ${f(hx)} ${f(inside + sgn * r)} c S`);
    else t.push(`0.012 w ${f(inside)} ${f(hx)} m ${f(inside + sgn * r)} ${f(hx)} l ${f(inside)} ${f(hx + r)} m ${f(inside + sgn * r * k)} ${f(hx + r)} ${f(inside + sgn * r)} ${f(hx + r * k)} ${f(inside + sgn * r)} ${f(hx)} c S`);
  }
  // window sill inside (Fensterbank) and the number outside the façade
  if (o.art === 'fenster') t.push(`0.008 w ${line(o.von - 0.03, o.bis + 0.03, inside + (inside > outside ? -0.04 : 0.04))} S`);
  return t.join('\n');
}

function drawDoor(d: PlanDoor): string {
  const horiz = d.seite === 'n' || d.seite === 's';
  const t: string[] = [];
  const box = horiz ? `${f(d.a0)} ${f(d.w0 - 0.001)} ${f(d.b)} ${f(d.w1 - d.w0 + 0.002)} re` : `${f(d.w0 - 0.001)} ${f(d.a0)} ${f(d.w1 - d.w0 + 0.002)} ${f(d.b)} re`;
  t.push(`1 g ${box} f 0 g`);
  // jambs
  t.push(
    horiz
      ? `0.02 w ${f(d.a0)} ${f(d.w0)} m ${f(d.a0)} ${f(d.w1)} l ${f(d.a1)} ${f(d.w0)} m ${f(d.a1)} ${f(d.w1)} l S`
      : `0.02 w ${f(d.w0)} ${f(d.a0)} m ${f(d.w1)} ${f(d.a0)} l ${f(d.w0)} ${f(d.a1)} m ${f(d.w1)} ${f(d.a1)} l S`,
  );
  // leaf into `nach`: which face is `nach`'s?
  const B = room(d.nach);
  const indexAfter = horiz ? (B.y0 >= d.w1 - 1e-6 ? d.w1 : d.w0) : B.x0 >= d.w1 - 1e-6 ? d.w1 : d.w0;
  const sgn = indexAfter === d.w1 ? 1 : -1;
  const r = d.b - 0.06;
  const h0 = d.a0 + 0.03;
  if (horiz)
    t.push(
      `0.012 w ${f(h0)} ${f(indexAfter)} m ${f(h0)} ${f(indexAfter + sgn * r)} l S 0.007 w ${f(h0 + r)} ${f(indexAfter)} m ${f(h0 + r)} ${f(indexAfter + sgn * r * k)} ${f(h0 + r * k)} ${f(indexAfter + sgn * r)} ${f(h0)} ${f(indexAfter + sgn * r)} c S`,
    );
  else
    t.push(
      `0.012 w ${f(indexAfter)} ${f(h0)} m ${f(indexAfter + sgn * r)} ${f(h0)} l S 0.007 w ${f(indexAfter)} ${f(h0 + r)} m ${f(indexAfter + sgn * r * k)} ${f(h0 + r)} ${f(indexAfter + sgn * r)} ${f(h0 + r * k)} ${f(indexAfter + sgn * r)} ${f(h0)} c S`,
    );
  // Rohbaumaß at the opening: width over, height under a short line; number beside the leaf
  const middle = (d.a0 + d.a1) / 2;
  const pageAfter = indexAfter + sgn * 0.32;
  if (horiz) {
    t.push(`0.007 w ${f(d.a0)} ${f(pageAfter)} m ${f(d.a1)} ${f(pageAfter)} l S`);
    t.push(dimension(middle, pageAfter + 0.03, d.b, false, 0.09), dimension(middle, pageAfter - 0.12, d.h, false, 0.09));
    t.push(text(d.a1 + 0.08, indexAfter + sgn * 0.75 - (sgn < 0 ? 0.1 : 0), d.klasse ? `${d.nr} ${d.klasse}` : d.nr, 0.1));
  } else {
    t.push(`0.007 w ${f(pageAfter)} ${f(d.a0)} m ${f(pageAfter)} ${f(d.a1)} l S`);
    t.push(dimension(pageAfter - 0.03, middle, d.b, true, 0.09), dimension(pageAfter + 0.12, middle, d.h, true, 0.09));
    t.push(text(indexAfter + sgn * 0.45 - (sgn < 0 ? 0.6 : 0), d.a1 + 0.1, d.klasse ? `${d.nr} ${d.klasse}` : d.nr, 0.1));
  }
  return t.join('\n');
}

/* ---------- Raumstempel ---------- */

function stamp(q: PlanRoom): string {
  const b = q.x1 - q.x0;
  const h = q.y1 - q.y0;
  const small = b < 2.5 || h < 2.0;
  const g = small ? 0.09 : 0.12;
  const lines: [string, number, boolean][] = [
    [`${q.nr} ${q.name}`, small ? 0.1 : 0.15, true],
    [`NRF ${areaText(q)} m\xb2`, g, false],
    [`U ${scopeText(q)} m`, g, false],
    [q.lrh ? `LRH ${q.lrh} m` : 'LRH s. Schnitt', g, false],
    [`BB: ${q.boden}`, g, false],
    [`W: ${q.wand} \xb7 D: ${q.decke}`, g, false],
  ];
  if (q.nr === '0.17') {
    // too small: number inside, the stamp outside with a leader
    const x = q.x0 + 0.1;
    const y = q.y0 + 0.4;
    return [
      text(x, y, q.nr, 0.09, true),
      `0.006 w ${f(q.x1)} ${f(y)} m ${f(q.x1 + 0.9)} ${f(y + 0.9)} l S`,
      ...lines.map(([s, gg, isBold], i) => text(q.x1 + 0.95, y + 0.9 - i * 0.17, s, Math.min(gg, 0.1), isBold)),
    ].join('\n');
  }
  const height = lines.reduce((s, [, gg]) => s + gg * 1.35, 0);
  const widthMax = Math.max(...lines.map(([s, gg, isBold]) => width(s, gg) * (isBold ? 1.08 : 1)));
  let x = q.x0 + Math.max(0.12, (b - widthMax) / 2);
  let y = q.y0 + Math.min(h - 0.25, (h + height) / 2);
  if (q.nr === '0.20') {
    x = q.x0 + 0.1;
    y = q.y0 + h * 0.62;
  }
  const t: string[] = [];
  for (const [s, gg, isBold] of lines) {
    t.push(text(x, y - gg, s, gg, isBold));
    y -= gg * 1.35;
  }
  // level mark: OK FFB (open triangle) and OK RFB (filled), see legend
  const kx = x + widthMax + 0.35 > q.x1 - 0.2 ? x + 0.1 : x + widthMax + 0.35;
  const ky = kx === x + 0.1 ? y - 0.35 : y + height - 0.25;
  if (h > 2.2 && b > 2.2) {
    const ffb = q.boden === 'Fliesen' ? '\xb10,00' : '\xb10,00';
    t.push(`0.006 w ${f(kx)} ${f(ky)} m ${f(kx - 0.07)} ${f(ky + 0.1)} l ${f(kx + 0.07)} ${f(ky + 0.1)} l h S`);
    t.push(text(kx + 0.1, ky + 0.02, `OK FFB ${ffb}`, 0.08));
    t.push(`${f(kx)} ${f(ky - 0.2)} m ${f(kx - 0.07)} ${f(ky - 0.1)} l ${f(kx + 0.07)} ${f(ky - 0.1)} l h f`);
    t.push(text(kx + 0.1, ky - 0.18, `OK RFB −${q.boden === 'Teppich' || q.boden === 'Linoleum' ? '0,15' : '0,16'}`.replace('−', '-'), 0.08));
  }
  return t.join('\n');
}

const number2 = (n: number) => n.toFixed(2).replace('.', ',');
const areaText = (q: Rectangle) => {
  const a = (q.x1 - q.x0) * (q.y1 - q.y0);
  const s = number2(a);
  return s.length > 6 ? `${s.slice(0, -6)}.${s.slice(-6)}` : s;
};
const scopeText = (q: Rectangle) => number2(2 * (q.x1 - q.x0 + q.y1 - q.y0));

/* ---------- Ausstattung ---------- */

function wc(x: number, y: number, rotation: number, kind = false): string {
  // a WC seen from above: tank against the wall, bowl into the room (rotation in quarter turns)
  const s = kind ? 0.8 : 1;
  const c = Math.round(Math.cos((rotation * Math.PI) / 2));
  const sn = Math.round(Math.sin((rotation * Math.PI) / 2));
  return `q ${c} ${sn} ${-sn} ${c} ${f(x)} ${f(y)} cm ${s} 0 0 ${s} 0 0 cm 0.008 w -0.2 0 0.4 0.17 re S 0 0.17 m -0.18 0.17 -0.18 0.6 0 0.62 c 0.18 0.6 0.18 0.17 0 0.17 c S Q`;
}

function equipment(): string {
  const t: string[] = ['% Ausstattung: Sanitaer, Kueche, Garderobe, Treppe, Schaechte, Durchbrueche'];
  // staff WCs and the accessible WC
  for (const no of ['0.07', '0.08']) {
    const q = room(no);
    t.push(wc(q.x0 + 0.5, q.y1, 2), `0.008 w ${f(q.x1 - 0.55)} ${f(q.y0 + 0.05)} 0.5 0.4 re S`);
  }
  const bf = room('0.09');
  t.push(wc(bf.x1, bf.y0 + 0.75, 1), `0.008 w ${f(bf.x0 + 0.05)} ${f(bf.y1 - 0.6)} 0.45 0.55 re S`);
  t.push('[0.04 0.03] 0 d 0.005 w', `${f(bf.x0 + 0.2)} ${f(bf.y0 + 0.2)} 1.5 1.5 re S [] 0 d`, text(bf.x0 + 0.25, bf.y0 + 0.25, '150/150', 0.07));
  // groups: children's WCs, washing trough, changing table, cloakroom benches, shaft
  for (const g of ['2', '3', '4', '5']) {
    const north = g === '2' || g === '3';
    const wa = room(`0.${g}5`);
    const wi = room(`0.${g}6`);
    const ga = room(`0.${g}4`);
    const wall = north ? wa.y1 : wa.y0;
    for (let i = 0; i < 3; i += 1) {
      const x = wa.x0 + 0.5 + i * 0.75;
      t.push(wc(x, wall, north ? 2 : 0, true));
      t.push(`0.006 w ${f(x + 0.38)} ${f(wall)} m ${f(x + 0.38)} ${f(wall + (north ? -0.9 : 0.9))} l S`);
    }
    const ry = north ? wa.y0 + 0.05 : wa.y1 - 0.5;
    t.push(`0.008 w ${f(wa.x0 + 0.4)} ${f(ry)} 2.4 0.45 re S`, text(wa.x0 + 0.45, ry + 0.15, 'Waschrinne H 55', 0.08));
    const wy = north ? wi.y1 - 0.85 : wi.y0 + 0.05;
    t.push(`0.008 w ${f(wi.x0 + 0.05)} ${f(wy)} 1.6 0.8 re S ${f(wi.x0 + 1.2)} ${f(wy + 0.1)} 0.35 0.6 re S`, text(wi.x0 + 0.1, wy + 0.32, 'Wickeltisch', 0.08));
    const gy = north ? ga.y0 + 0.05 : ga.y1 - 0.45;
    t.push(`0.008 w ${f(ga.x0 + 0.3)} ${f(gy)} 3.6 0.4 re S`, text(ga.x0 + 0.35, gy + 0.13, 'EB 02 Garderobenbank', 0.08));
    // floor drains
    for (const q of [wa, wi]) t.push(sequence((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2 + (north ? -0.2 : 0.2)));
    // shaft beside the Waschraum
    if (g === '4' || g === '5') t.push(shaft(ga.x1 + 0.115, wi.y0 + 0.9, 0.27, 0.6, `S 0.${g}`));
    else t.push(shaft(wa.x1 - 0.5, north ? wa.y0 + 0.05 : wa.y1 - 0.55, 0.45, 0.5, `S 0.${g}`));
    // wall opening for ventilation above the corridor door
    t.push(text(ga.x0 + 0.1, north ? ga.y0 - 0.2 : ga.y1 + 0.08, `WD 30/30 OK FFB +2,60 L\xfcftung`, 0.07));
  }
  // kitchen
  const ku = room('0.11');
  t.push(`0.008 w ${f(ku.x0 + 0.05)} ${f(ku.y1 - 0.65)} 4.6 0.6 re S`, text(ku.x0 + 0.1, ku.y1 - 0.4, 'EB 01 K\xfcchenzeile, Arbeitsh\xf6he 90', 0.08));
  t.push(`[0.06 0.04] 0 d ${f(ku.x0 + 0.05)} ${f(ku.y1 - 0.4)} 4.6 0.35 re S [] 0 d`);
  t.push(`0.008 w ${f(ku.x0 + 1.5)} ${f(ku.y0 + 2.2)} 1.8 0.9 re S`, text(ku.x0 + 1.55, ku.y0 + 2.6, 'Insel', 0.08));
  t.push(sequence(ku.x0 + 2.4, ku.y0 + 1.6), sequence(room('0.12').x0 + 1.6, room('0.12').y0 + 1.3), sequence(room('0.17').x0 + 0.7, room('0.17').y0 + 0.5));
  // stair: two flights, 20 risers 17,5/28, walking line with a circle at the start
  const tr = room('0.T1');
  const run = 1.25;
  const t0 = tr.x0 + 1.0;
  const st: string[] = [];
  for (let i = 0; i <= 10; i += 1) {
    const x = t0 + i * 0.28;
    st.push(`${f(x)} ${f(tr.y0)} m ${f(x)} ${f(tr.y0 + run)} l ${f(x)} ${f(tr.y1 - run)} m ${f(x)} ${f(tr.y1)} l`);
  }
  t.push(`0.008 w ${st.join(' ')} S`, `0.012 w ${f(t0)} ${f(tr.y0 + run)} m ${f(t0 + 2.8)} ${f(tr.y0 + run)} l ${f(t0)} ${f(tr.y1 - run)} m ${f(t0 + 2.8)} ${f(tr.y1 - run)} l S`);
  const ll = tr.y0 + run / 2;
  const lo = tr.y1 - run / 2;
  t.push(`0.008 w ${f(t0 + 0.1)} ${f(ll)} m ${f(t0 + 1.6)} ${f(ll)} l S [0.06 0.04] 0 d ${f(t0 + 1.6)} ${f(ll)} m ${f(t0 + 3.0)} ${f(ll)} l ${f(t0 + 3.0)} ${f(lo)} l ${f(t0 + 0.1)} ${f(lo)} l S [] 0 d`);
  t.push(circle(t0 + 0.1, ll, 0.05, false), `${f(t0 + 0.1)} ${f(lo)} m ${f(t0 + 0.25)} ${f(lo + 0.06)} l ${f(t0 + 0.25)} ${f(lo - 0.06)} l h f`);
  t.push(`0.012 w ${f(t0 + 1.5)} ${f(tr.y0)} m ${f(t0 + 1.75)} ${f(tr.y0 + run)} l S`, text(t0 + 0.4, ll + 0.12, '20 STG 17,5/28', 0.1));
  // Mehrzweckraum: downstand beam dashed, columns, a Bodentank-free floor with sockets
  const mz = room('0.15');
  t.push('[0.12 0.06] 0 d 0.01 w', `${f(mz.x0 + 6.0 - 0.15)} ${f(mz.y0)} m ${f(mz.x0 + 6.0 - 0.15)} ${f(mz.y1)} l ${f(mz.x0 + 6.0 + 0.15)} ${f(mz.y0)} m ${f(mz.x0 + 6.0 + 0.15)} ${f(mz.y1)} l S [] 0 d`);
  t.push(text(mz.x0 + 6.25, mz.y0 + 1.2, 'UZ 30/80, UK +3,50', 0.09));
  t.push(text(mz.x0 + 0.4, mz.y0 + 0.4, 'Prallschutz H 2,00 umlaufend', 0.08));
  return t.join('\n');
}

function circle(x: number, y: number, r: number, filled: boolean): string {
  const c = r * k;
  return `${f(x + r)} ${f(y)} m ${f(x + r)} ${f(y + c)} ${f(x + c)} ${f(y + r)} ${f(x)} ${f(y + r)} c ${f(x - c)} ${f(y + r)} ${f(x - r)} ${f(y + c)} ${f(x - r)} ${f(y)} c ${f(x - r)} ${f(y - c)} ${f(x - c)} ${f(y - r)} ${f(x)} ${f(y - r)} c ${f(x + c)} ${f(y - r)} ${f(x + r)} ${f(y - c)} ${f(x + r)} ${f(y)} c h ${filled ? 'f' : 'S'}`;
}

function sequence(x: number, y: number): string {
  return `0.006 w ${circle(x, y, 0.08, false)}\n${text(x + 0.11, y - 0.03, 'BA DN 100', 0.07)}`;
}

function shaft(x: number, y: number, b: number, h: number, no: string): string {
  return `0.012 w ${f(x)} ${f(y)} ${f(b)} ${f(h)} re S 0.006 w ${f(x)} ${f(y)} m ${f(x + b)} ${f(y + h)} l ${f(x + b)} ${f(y)} m ${f(x)} ${f(y + h)} l S\n${text(x + b + 0.05, y + h / 2, no, 0.08)}`;
}

/* ---------- Symbole (Blöcke) ---------- */

const FLOOR_BOXES: readonly [string, number, number][] = [
  ['0.04', 0.8, 0.8],
  ['0.04', 3.4, 0.8],
  ['0.05', 1.9, 0.7],
  ['0.06', 0.8, 0.8],
  ['0.06', 2.7, 0.8],
  ['0.06', 4.6, 0.8],
  ['0.03', 0.7, 0.7],
  ['0.14', 3.1, 1.6],
];

function symbols(): string {
  const t = ['% Bodentanks und Steckdosen als Bloecke'];
  for (const [no, dx, dy] of FLOOR_BOXES) {
    const q = room(no);
    t.push(`q 1 0 0 1 ${f(q.x0 + dx)} ${f(q.y0 + dy)} cm /BTK Do Q`);
  }
  // sockets on the inner face of each office's outer wall, two per room
  for (const no of ['0.03', '0.04', '0.05', '0.06', '0.18', '0.19', '0.21', '0.31', '0.41', '0.51']) {
    const q = room(no);
    for (const share of [0.25, 0.75]) {
      const x = q.x0 + (q.x1 - q.x0) * share;
      t.push(`q 1 0 0 1 ${f(x)} ${f(q.y0 + 0.12)} cm /SD Do Q`);
    }
  }
  return t.join('\n');
}

/* ---------- Achsen, Bemaßung ---------- */

export const AXES_X: readonly [string, number][] = [
  ['1', -5.6],
  ['2', 0.24],
  ['3', 8.88],
  ['4', 20.795],
  ['5', 33.12],
  ['6', 45.36],
];
export const AXES_Y: readonly [string, number][] = [
  ['A', -12.69],
  ['B', -0.12],
  ['C', 2.52],
  ['D', 14.89],
];

function axes(g: Rectangle): string {
  const t = ['% Achsen: Strich-Punkt, Kreise ausserhalb der Massketten', '[0.4 0.08 0.04 0.08] 0 d 0.008 w'];
  for (const [, x] of AXES_X) t.push(`${f(x)} ${f(g.y0 - 3.4)} m ${f(x)} ${f(g.y1 + 3.4)} l S`);
  for (const [, y] of AXES_Y) t.push(`${f(g.x0 - 3.4)} ${f(y)} m ${f(g.x1 + 3.4)} ${f(y)} l S`);
  t.push('[] 0 d 0.01 w');
  for (const [n, x] of AXES_X) {
    for (const y of [g.y0 - 3.65, g.y1 + 3.65]) t.push(circle(x, y, 0.25, false), centred(x, y - 0.07, n, 0.2, true));
  }
  for (const [n, y] of AXES_Y) {
    for (const x of [g.x0 - 3.65, g.x1 + 3.65]) t.push(circle(x, y, 0.25, false), centred(x, y - 0.07, n, 0.2, true));
  }
  return t.join('\n');
}

/** Building corners and openings facing one side, for the outer chains. */
function pagePoints(page: PlanSheetPage): { ecken: number[]; oeffnungen: PlanOpening[] } {
  const corners: number[] = [];
  for (const q of ROOMS) {
    for (const [a, b] of outsideChunks(q, page)) {
      void a;
      void b;
      if (page === 'n' || page === 's') corners.push(q.x0 - (q.x0 === Math.min(...ROOMS.map((x) => x.x0)) ? INSULATION : 0), q.x1);
      else corners.push(q.y0, q.y1);
    }
  }
  const openings = OPENINGS.filter((o) => o.seite === page);
  return { ecken: [...new Set(corners)], oeffnungen: openings };
}

function dimensioning(g: Rectangle): string {
  const t = ['% Aussenmassketten: Oeffnungen, Vorspruenge, Achsen, Gesamt'];
  const outside = { x0: g.x0 + 1 - INSULATION, y0: g.y0 + 1 - INSULATION, x1: g.x1 - 1 + INSULATION, y1: g.y1 - 1 + INSULATION };
  for (const page of ['n', 's', 'o', 'w'] as const) {
    const horiz = page === 'n' || page === 's';
    const { ecken: corners, oeffnungen: openings } = pagePoints(page);
    const base = page === 'n' ? outside.y1 + 0.8 : page === 's' ? outside.y0 - 0.8 : page === 'o' ? outside.x1 + 0.8 : outside.x0 - 0.8;
    const step = page === 'n' || page === 'o' ? 0.6 : -0.6;
    const p1 = [...corners, ...openings.flatMap((o) => [o.von, o.bis])];
    const axis = (horiz ? AXES_X : AXES_Y).map(([, v]) => v);
    const total = horiz ? [outside.x0, outside.x1] : [outside.y0, outside.y1];
    const rows: [number[], PlanOpening[]][] = [
      [p1, openings],
      [[...corners, ...total], []],
      [axis, []],
      [total, []],
    ];
    rows.forEach(([points, oe], i) => {
      const fixed = base + step * i * (i === 0 ? 1 : 1) + (i > 0 ? step * 0.4 : 0);
      t.push(chain(fixed, points, horiz), chainTexts(fixed, points, horiz, oe));
    });
    // window numbers outside the façade, in a small box
    for (const o of openings) {
      if (o.art !== 'fenster') continue;
      const m = (o.von + o.bis) / 2;
      const q = room(o.raum);
      const beforeValue = page === 'n' ? q.y1 + 0.75 : page === 's' ? q.y0 - 0.95 : page === 'o' ? q.x1 + 0.75 : q.x0 - 1.5;
      if (horiz) t.push(`0.006 w ${f(m - 0.36)} ${f(beforeValue)} 0.72 0.22 re S`, text(m - 0.31, beforeValue + 0.06, o.nr, 0.1));
      else t.push(`0.006 w ${f(beforeValue)} ${f(m - 0.11)} 0.72 0.22 re S`, text(beforeValue + 0.05, m - 0.05, o.nr, 0.1));
    }
  }
  return t.join('\n');
}

/** Inner chain along the corridor: cloakrooms, changing rooms, washrooms, wall thicknesses. */
function innerDimensions(): string {
  const fl = room('0.10');
  const y = fl.y0 + 0.5;
  const points = [fl.x0, fl.x1];
  for (const q of ROOMS) if (q.y1 <= fl.y0 && q.y1 > fl.y0 - 0.5) points.push(q.x0, q.x1);
  const p = points.filter((x) => x >= fl.x0 - 1e-6 && x <= fl.x1 + 1e-6);
  return ['% Innenmasskette im Flur 0.10', chain(y, p, true), chainTexts(y, p, true, [])].join('\n');
}

/* ---------- Schnitte, Nordpfeil ---------- */

function intersections(g: Rectangle): string {
  const t = ['% Schnittlinien A-A (Gruppen 0.21/0.41) und B-B (Halle, Flur)'];
  const ax = 14.0;
  const by = 1.2;
  t.push('[0.4 0.08 0.04 0.08] 0 d 0.012 w', `${f(ax)} ${f(g.y0 - 1.6)} m ${f(ax)} ${f(g.y1 + 1.6)} l S`, `${f(g.x0 - 1.6)} ${f(by)} m ${f(g.x1 + 1.6)} ${f(by)} l S [] 0 d`);
  for (const [x, y, dx, dy, n] of [
    [ax, g.y0 - 1.6, -1, 0, 'A'],
    [ax, g.y1 + 1.6, -1, 0, 'A'],
    [g.x0 - 1.6, by, 0, 1, 'B'],
    [g.x1 + 1.6, by, 0, 1, 'B'],
  ] as const) {
    t.push(`0.04 w ${f(x)} ${f(y)} m ${f(x + dx * 0.6)} ${f(y + dy * 0.6)} l S`);
    t.push(`${f(x + dx * 0.6)} ${f(y + dy * 0.6)} m ${f(x + dx * 0.4 + dy * 0.1)} ${f(y + dy * 0.4 + dx * 0.1)} l ${f(x + dx * 0.4 - dy * 0.1)} ${f(y + dy * 0.4 - dx * 0.1)} l h f`);
    t.push(text(x + dx * 0.9 - 0.12, y + dy * 0.9 - 0.12, n, 0.3, true));
  }
  return t.join('\n');
}

/* ---------- Seite ---------- */

export function sonnenhofEgContent(): string {
  const g = limits();
  // the drawing's origin on paper: left margin 20 mm + chains, bottom margin
  const ox = 25 * MM + (-g.x0 + 5) * M50;
  const oy = 30 * MM + (-g.y0 + 5) * M50;
  return [
    '% Kita Sonnenhof (fiktiv) - Werkplan Grundriss EG 1:50',
    '% Blattrand und Heftrand',
    `0.5 w ${f(20 * MM)} ${f(10 * MM)} ${f(SHEET.breite - 30 * MM)} ${f(SHEET.hoehe - 20 * MM)} re S`,
    'q',
    `${M50} 0 0 ${M50} ${f(ox)} ${f(oy)} cm`,
    '0 G 0 g 1 J 1 j',
    walls(),
    OPENINGS.map(drawOpening).join('\n'),
    DOORS.map(drawDoor).join('\n'),
    equipment(),
    '% Raumnetz (Raumpolygone, duenn)',
    `0.45 G 0.004 w ${ROOMS.map((q) => `${area(q)} S`).join(' ')} 0 G`,
    '% Raumstempel',
    ROOMS.map(stamp).join('\n'),
    symbols(),
    axes(g),
    dimensioning(g),
    innerDimensions(),
    intersections(g),
    'Q',
    sheetTexts(g, ox, oy),
  ].join('\n');
}

/** Legend, notes, revisions, title block, key plan and north arrow — in paper points. */
function sheetTexts(g: Rectangle, ox: number, oy: number): string {
  const t: string[] = [];
  const T = (x: number, y: number, s: string, gr = 8, isBold = false) => `BT ${isBold ? '/F2' : '/F1'} ${gr} Tf 1 0 0 1 ${f(x)} ${f(y)} Tm (${pdfText(s)}) Tj ET`;
  const right = SHEET.breite - 10 * MM - 190 * MM;
  const header = { x: right, y: 10 * MM, b: 190 * MM };
  // Plankopf
  t.push('% Plankopf', `0.8 w ${f(header.x)} ${f(header.y)} ${f(header.b)} ${f(120 * MM)} re S`);
  const lines: [string, string][] = [
    ['Bauherr', 'Gemeinde Sonnenfeld (fiktiv), Am Rathaus 1, 00000 Sonnenfeld'],
    ['Projekt', 'Neubau Kita Sonnenhof, 4 Gruppen'],
    ['Planinhalt', 'Grundriss Erdgeschoss'],
    ['Planart', 'Ausf\xfchrungsplanung LPH 5 \xb7 Werkplan'],
    ['Ma\xdfstab', '1:50'],
    ['Blattgr\xf6\xdfe', '1600 \xd7 900 mm'],
    ['H\xf6henbezug', '\xb10,00 = OK FFB EG = 112,45 m \xfc. NHN (DHHN2016)'],
    ['Planverfasser', 'B\xfcro Muster Architekten (fiktiv)'],
    ['gez. / gepr.', 'AB / CD'],
    ['Datum', '28.10.2026'],
    ['Datei', 'KSH_5_A_GR_EG_001_B.pdf'],
  ];
  lines.forEach(([a, b], i) => {
    const y = header.y + 120 * MM - 14 - i * 15;
    t.push(T(header.x + 8, y, a, 7), T(header.x + 80, y, b, 8.5, i === 2));
  });
  t.push(`0.4 w ${f(header.x)} ${f(header.y + 26 * MM)} m ${f(header.x + header.b)} ${f(header.y + 26 * MM)} l S`);
  t.push(T(header.x + 8, header.y + 16 * MM, 'Plannummer: KSH-5-A-GR-EG-001', 13, true), T(header.x + 8, header.y + 8 * MM, 'Index: B', 13, true));
  t.push(T(header.x + 110 * MM, header.y + 8 * MM, 'Freigabe Bauherr: ____________', 7));
  // Index table above
  const it = header.y + 124 * MM;
  t.push('% Indextabelle', `0.5 w ${f(header.x)} ${f(it)} ${f(header.b)} ${f(28 * MM)} re S`);
  t.push(T(header.x + 8, it + 28 * MM - 12, 'Index    \xc4nderung', 8, true), T(header.x + 150 * MM, it + 28 * MM - 12, 'Datum      Name', 8, true));
  t.push(T(header.x + 8, it + 28 * MM - 28, 'A        Fenster Gruppenr\xe4ume BRH 45, Fenstert\xfcren T0.27–T0.57'.replace('–', '-'), 8));
  t.push(T(header.x + 150 * MM, it + 28 * MM - 28, '14.10.2026   AB', 8));
  t.push(T(header.x + 8, it + 28 * MM - 44, 'B        Flur Verwaltung 0.20 eingef\xfcgt; T0.04-T0.06, T0.09, T0.10, T0.19 vom Flur 0.20', 8));
  t.push(T(header.x + 150 * MM, it + 28 * MM - 44, '28.10.2026   AB', 8));
  // Legend
  const lg = { x: right, y: it + 32 * MM, b: 190 * MM, h: 330 * MM };
  t.push('% Legende', `0.5 w ${f(lg.x)} ${f(lg.y)} ${f(lg.b)} ${f(lg.h)} re S`, T(lg.x + 8, lg.y + lg.h - 16, 'Legende', 11, true));
  let y = lg.y + lg.h - 40;
  const pattern = (kindValue: 'ks' | 'stb' | 'daemm', title: string) => {
    const bx = lg.x + 10;
    t.push(`q ${f(bx)} ${f(y - 4)} 40 14 re W n 0.4 w`);
    if (kindValue === 'ks') for (let c = -14; c < 40; c += 4) t.push(`${f(bx + c)} ${f(y - 4)} m ${f(bx + c + 14)} ${f(y + 10)} l S`);
    if (kindValue === 'stb') t.push(`0.62 g ${f(bx)} ${f(y - 4)} 40 14 re f 0 g`);
    if (kindValue === 'daemm') {
      const p: string[] = [];
      for (let i = 0; i <= 10; i += 1) p.push(`${f(bx + i * 4)} ${f(y - 4 + (i % 2) * 14)}`);
      t.push(`${p[0]} m ${p.slice(1).join(' l ')} l S`);
    }
    t.push('Q', `0.6 w ${f(bx)} ${f(y - 4)} 40 14 re S`, T(bx + 52, y, title, 8));
    y -= 22;
  };
  pattern('ks', 'Mauerwerk Kalksandstein, tragend 24 / nichttragend 11,5 (Schnitt)');
  pattern('stb', 'Stahlbeton Treppenhaus F90 (Schnitt)');
  pattern('daemm', 'W\xe4rmed\xe4mmung WDVS 16 cm (Schnitt)');
  const line = (s: string, gr = 8) => {
    t.push(T(lg.x + 10, y, s, gr));
    y -= 14;
  };
  y -= 4;
  t.push(`q 1 0 0 1 ${f(lg.x + 24)} ${f(y + 3)} cm ${f(M50)} 0 0 ${f(M50)} 0 0 cm /BTK Do Q`, T(lg.x + 62, y, 'BT  Bodentank, 3\xd7 Schuko + 2\xd7 RJ45, Deckel mit Belagsaufnahme', 8));
  y -= 22;
  t.push(`q 1 0 0 1 ${f(lg.x + 24)} ${f(y + 3)} cm ${f(M50)} 0 0 ${f(M50)} 0 0 cm /SD Do Q`, T(lg.x + 62, y, 'SD  Steckdose, Wandauslass H 30', 8));
  y -= 22;
  t.push(`0.4 w ${f(lg.x + 20)} ${f(y)} m ${f(lg.x + 16)} ${f(y + 6)} l ${f(lg.x + 24)} ${f(y + 6)} l h S`, T(lg.x + 62, y, 'H\xf6henkote Ausbau: OK FFB (Dreieck offen)', 8));
  y -= 14;
  t.push(`${f(lg.x + 20)} ${f(y)} m ${f(lg.x + 16)} ${f(y + 6)} l ${f(lg.x + 24)} ${f(y + 6)} l h f`, T(lg.x + 62, y, 'H\xf6henkote Rohbau: OK RFB (Dreieck gef\xfcllt)', 8));
  y -= 18;
  for (const s of [
    'Abk\xfcrzungen',
    'NRF Netto-Raumfl\xe4che \xb7 U Umfang \xb7 LRH lichte Raumh\xf6he \xb7 BB Bodenbelag',
    'W Wandoberfl\xe4che \xb7 D Deckenoberfl\xe4che \xb7 BRH Br\xfcstungsh\xf6he \xfcber OK FFB',
    'OK FFB Oberkante Fertigfu\xdfboden \xb7 OK RFB Oberkante Rohfu\xdfboden',
    'WD Wanddurchbruch b/h \xb7 S Schacht \xb7 BA Bodenablauf \xb7 UZ Unterzug \xb7 EB Einbau',
    'STG Steigungen h/a \xb7 T30-RS feuerhemmend und rauchdicht \xb7 RS rauchdicht',
    '',
    'Hinweise',
    'Ma\xdfe in Rohbau. \xd6ffnungen: Breite \xfcber, H\xf6he unter der Ma\xdflinie.',
    'Br\xfcstungs-, Sturz- und T\xfcrh\xf6hen bezogen auf OK FFB. Millimeter hochgestellt.',
    'Alle Ma\xdfe sind am Bau zu pr\xfcfen; Unstimmigkeiten vor Ausf\xfchrung melden.',
    'Plan gilt nur zusammen mit Tragwerks- und Fachplanung.',
    'Schlitze und Durchbr\xfcche mit der Tragwerksplanung abstimmen.',
    'Kinder-WC H 35, Waschrinne H 55 \xfcber OK FFB (Gruppen 3-6 Jahre).',
    'Bewegungsfl\xe4che 150/150 vor dem WC barrierefrei gestrichelt.',
    'Fluchtwege: siehe Brandschutzplan, nicht in diesem Plan.',
    '',
    'Wandtypen',
    'AW 1  Au\xdfenwand: KS 24, WDVS 16, Innenputz 1,5',
    'IW 1  KS 24 tragend, beidseitig Putz 1,5',
    'IW 2  KS 11,5 nichttragend, Putz 1,5; Nassr\xe4ume Fliesen bis 2,00',
    'TH    Stahlbeton 24 F90, Treppenhaus',
    '',
    'Bodenaufbauten (von oben)',
    'FA 1  Linoleum 2,5 / Zementestrich 65 / Trittschall 30 = 15 cm',
    'FA 2  Teppich 7 / Zementestrich 65 / Trittschall 30 = 15 cm',
    'FA 3  Fliesen im D\xfcnnbett / Verbundabdichtung / Estrich 65 / D\xe4mmung 30 = 16 cm',
    'FA 4  Kautschuk 4 / Zementestrich 65 / Trittschall 30 = 15 cm',
    '',
    'T\xfcrtypen',
    'Holz  Innent\xfcr Holz, Stahlzarge, Rohbauma\xdf nach DIN 18100',
    'T30-RS  Stahl, feuerhemmend und rauchdicht, Obent\xfcrschlie\xdfer',
    'RS    Rauchschutzt\xfcr mit Feststellanlage',
    'Gruppen: Fingerklemmschutz an allen T\xfcren, Glas in Kinderh\xf6he VSG',
  ])
    line(s, ['Abk\xfcrzungen', 'Hinweise', 'Wandtypen', 'Bodenaufbauten (von oben)', 'T\xfcrtypen'].includes(s) ? 9 : 7.5);
  // key plan and north arrow
  const columnIndex = { x: lg.x + 10, y: lg.y + 10, s: 1.6 };
  t.push('% Schluesselplan', `q 1 0 0 1 ${f(columnIndex.x - g.x0 * columnIndex.s)} ${f(columnIndex.y - g.y0 * columnIndex.s)} cm ${columnIndex.s} 0 0 ${columnIndex.s} 0 0 cm 0.5 g`);
  t.push(ROOMS.map((q) => enlarged(q, MW)).join(' '), 'f 0 g Q');
  t.push(T(columnIndex.x, columnIndex.y - 8, 'Schl\xfcsselplan EG', 7));
  const np = { x: lg.x + lg.b - 40, y: lg.y + 40 };
  t.push('% Nordpfeil', circlePt(np.x, np.y, 18), `${f(np.x)} ${f(np.y + 24)} m ${f(np.x - 8)} ${f(np.y - 10)} l ${f(np.x)} ${f(np.y - 4)} l h f`, T(np.x - 4, np.y + 28, 'N', 11, true));
  // a second north arrow at the drawing
  const nx = ox + (g.x1 + 4) * M50;
  const ny = oy + (g.y1 + 2) * M50;
  if (nx < right - 40) t.push(circlePt(nx, ny, 22), `${f(nx)} ${f(ny + 30)} m ${f(nx - 10)} ${f(ny - 12)} l ${f(nx)} ${f(ny - 5)} l h f`, T(nx - 5, ny + 34, 'N', 12, true));
  // title under the drawing
  t.push(T(ox + (g.x0 + 1) * M50, 16 * MM, 'Grundriss Erdgeschoss  1:50', 16, true));
  return t.join('\n');
}

function circlePt(x: number, y: number, r: number): string {
  return `0.6 w ${circle(x, y, r, false)}`;
}

/* ---------- Blöcke und Datei ---------- */

const FLOOR_BOX = [
  '0.012 w -0.15 -0.15 0.3 0.3 re S',
  '-0.15 -0.15 m 0.15 0.15 l 0.15 -0.15 m -0.15 0.15 l S',
  `0.06 0 m 0.06 ${f(0.06 * k)} ${f(0.06 * k)} 0.06 0 0.06 c ${f(-0.06 * k)} 0.06 -0.06 ${f(0.06 * k)} -0.06 0 c -0.06 ${f(-0.06 * k)} ${f(-0.06 * k)} -0.06 0 -0.06 c ${f(0.06 * k)} -0.06 0.06 ${f(-0.06 * k)} 0.06 0 c h S`,
].join('\n');

const SOCKET = `0.012 w -0.12 0 m -0.12 ${f(-0.12 * k)} ${f(-0.12 * k)} -0.12 0 -0.12 c ${f(0.12 * k)} -0.12 0.12 ${f(-0.12 * k)} 0.12 0 c S -0.12 0 m 0.12 0 l 0 0 m 0 0.12 l S`;

export function sonnenhofEgPdf(): Uint8Array {
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(SHEET.breite)} ${f(SHEET.hoehe)}] /Resources << /Font << /F1 5 0 R /F2 8 0 R >> /XObject << /BTK 6 0 R /SD 7 0 R >> >> /Contents 4 0 R >>`,
    { dict: '<< >>', daten: sonnenhofEgContent() },
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    { dict: '<< /Type /XObject /Subtype /Form /BBox [-0.2 -0.2 0.2 0.2] >>', daten: FLOOR_BOX },
    { dict: '<< /Type /XObject /Subtype /Form /BBox [-0.15 -0.15 0.15 0.15] >>', daten: SOCKET },
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ]);
}
