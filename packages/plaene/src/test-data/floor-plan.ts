import { buildPdf } from './pdf-build.js';

/**
 * Fictional vector floor plan: Kulturspeicher Kranhafen, EG, Ausschnitt Ost,
 * 1:100 on A3 landscape (page 1; page 2 is the 1. OG at 1:50, see `grundrissInhalt2`). Hand-written PDF, written to
 * `beispiele/kulturspeicher-kranhafen/07_Grundriss_EG_Vektor.pdf`
 * (`fixture.test.ts` keeps file and generator identical).
 *
 * The plan is drawn in metres under one `cm` (1 m = 10 mm on paper =
 * 28.3464567 pt), so the CTM is exercised on every vertex.
 *
 * What it holds — and what the tests expect from it:
 * - rooms as closed paths: 0.03 Café 12,00 × 9,00 = 108,00 m², 0.10 Küche and
 *   0.11 Technik 6,00 × 7,50 = 45,00 m², 0.13 Flur an L-polygon 67,125 m²;
 * - room stamps (Raumnummer + Name, NGF, LH, BB); the Café stamp says
 *   **104,50 m²** (the older Raumbuch figure) against 108,00 m² drawn;
 * - „0.02 Veranstaltungssaal" written where no room is drawn;
 * - door marks T0.10 (in the wall gap, inside no room) and „T0.11 T30";
 *   window mark F0.31; two door swings with a Bézier arc;
 * - a round column (closed Bézier path) in the Café;
 * - floor drains as form XObject /BA: 2 in the Küche, 1 rotated 45° in the
 *   Technik; Revisionsöffnung /RO: 1 in the Technik, 1 in the Flur;
 * - a 5 m scale bar, dimension texts 12,00 and (rotated) 9,00, axes 7 and 8;
 * - a plan header: Plannummer GR_EG_A_101, Index c, Maßstab 1:100,
 *   Datum 19.10.2026, Planverfasser.
 */

export const M = 28.3464567; // pt per metre at 1:100
export const ORIGIN = { x: 80, y: 120 };

const k = 0.5522847; // Bézier constant for a quarter circle

const f = (n: number) => String(Math.round(n * 1e6) / 1e6);

function circle(cx: number, cy: number, r: number, op: string): string {
  const c = r * k;
  return [
    `${f(cx + r)} ${cy} m`,
    `${f(cx + r)} ${f(cy + c)} ${f(cx + c)} ${f(cy + r)} ${cx} ${f(cy + r)} c`,
    `${f(cx - c)} ${f(cy + r)} ${f(cx - r)} ${f(cy + c)} ${f(cx - r)} ${cy} c`,
    `${f(cx - r)} ${f(cy - c)} ${f(cx - c)} ${f(cy - r)} ${cx} ${f(cy - r)} c`,
    `${f(cx + c)} ${f(cy - r)} ${f(cx + r)} ${f(cy - c)} ${f(cx + r)} ${cy} c`,
    `h ${op}`,
  ].join('\n');
}

function text(x: number, y: number, s: string, size = 0.3, matrix?: string): string {
  return `BT /F1 ${size} Tf ${matrix ?? `1 0 0 1 ${x} ${y}`} Tm (${s}) Tj ET`;
}

function stamp(x: number, y: number, lines: string[]): string {
  return lines.map((z, i) => text(x, y - i * 0.45, z)).join('\n');
}

function door(x: number, y: number): string {
  // leaf from the hinge (x, y) one metre up, swing to (x+1, y)
  return `${x} ${y} m ${x} ${f(y + 1)} l ${f(x + 1)} ${y} m ${f(x + 1)} ${f(y + k)} ${f(x + k)} ${f(y + 1)} ${x} ${f(y + 1)} c S`;
}

export function floorPlanContent(): string {
  return [
    '% Kulturspeicher Kranhafen (fiktiv) - Grundriss EG, Ausschnitt Ost, 1:100',
    'q',
    `${M} 0 0 ${M} ${ORIGIN.x} ${ORIGIN.y} cm`,
    '0 G 0.05 w',
    '% Aussenwand als offene Linienzuege',
    '0 0 m 16.5 0 l 16.5 0 m 16.5 20 l 16.5 20 m 0 20 l 0 20 m 0 0 l S',
    '0.025 w',
    '% Wand Saal / Cafe',
    '4.125 0.25 m 4.125 9.25 l S',
    '% Raeume (Netto-Umrisse)',
    '0.02 w 0.4 G',
    '4.25 0.25 12 9 re S',
    '0.25 9.5 m 16.25 9.5 l 16.25 12 l 3.75 12 l 3.75 19.75 l 0.25 19.75 l h S',
    '4 12.25 6 7.5 re S',
    '10.25 12.25 6 7.5 re S',
    '0 G 0.015 w',
    '% Tueren',
    door(5, 12.25),
    door(11, 12.25),
    '% Stuetze im Cafe',
    '0.5 g',
    circle(10.25, 4.75, 0.2, 'f'),
    '0 g',
    '% Bodenablaeufe und Revisionsoeffnungen als Bloecke',
    'q 1 0 0 1 6 15 cm /BA Do Q',
    'q 1 0 0 1 8 17 cm /BA Do Q',
    'q 0.7071068 0.7071068 -0.7071068 0.7071068 13 14 cm /BA Do Q',
    'q 1 0 0 1 14.5 17 cm /RO Do Q',
    'q 1 0 0 1 2 15 cm /RO Do Q',
    '% Massstabsleiste 5 m',
    '0.03 w 0 -1.2 m 5 -1.2 l S',
    '0.015 w 0 -1.4 m 0 -1 l 2.5 -1.3 m 2.5 -1.1 l 5 -1.4 m 5 -1 l S',
    text(5.4, -1.3, 'Ma\xdfstabsleiste 5 m', 0.25),
    '% Bemassung',
    '0.01 w 4.25 -0.5 m 16.25 -0.5 l S',
    text(9.8, -0.4, '12,00', 0.25),
    text(0, 0, '9,00', 0.25, '0 1 -1 0 17.1 4.3'),
    '% Achsen',
    circle(4.125, 21, 0.35, 'S'),
    circle(16.375, 21, 0.35, 'S'),
    text(4.05, 20.9, '7'),
    text(16.3, 20.9, '8'),
    '% Raumstempel',
    stamp(6, 6, ['0.03 Caf\xe9', 'NGF 104,50 m\xb2', 'LH 4,60', 'BB: Linoleum']),
    stamp(5, 18.5, ['0.10 K\xfcche', 'NGF 45,00 m\xb2', 'LH 4,60', 'BB: Fliesen']),
    stamp(11, 18.5, ['0.11 Technik', 'NGF 45,00 m\xb2', 'LH 4,60', 'BB: Estrich']),
    stamp(0.6, 18, ['0.13 Flur', 'NGF 67,13 m\xb2', 'LH 3,00', 'BB: Kautschuk']),
    text(0.6, 5, '0.02 Veranstaltungssaal'),
    '% Tuer- und Fensterkennzeichen',
    text(6.3, 12.05, 'T0.10', 0.2),
    text(11.3, 12.6, 'T0.11 T30', 0.2),
    text(10, 0.6, 'F0.31', 0.2),
    'Q',
    '% Plankopf',
    '0 G 0.8 w 900 30 260 160 re S',
    'BT /F1 9 Tf 1 0 0 1 910 170 Tm (Kulturspeicher Kranhafen \\(fiktiv\\)) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 155 Tm (Grundriss EG, Ausschnitt Ost) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 140 Tm (Plannummer: GR_EG_A_101) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 125 Tm (Index: c) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 110 Tm (Ma\xdfstab 1:100) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 95 Tm (Datum: 19.10.2026) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 80 Tm (Planverfasser: B\xfcro Muster Architekten) Tj ET',
  ].join('\n');
}

const FLOOR_DRAIN = [
  '0.02 w -0.15 -0.15 0.3 0.3 re S',
  circle(0, 0, 0.08, 'S'),
  '-0.15 -0.15 m 0.15 0.15 l S',
].join('\n');

const REVISION = '0.02 w -0.2 -0.2 0.4 0.4 re -0.2 -0.2 m 0.2 0.2 l 0.2 -0.2 m -0.2 0.2 l S';

/**
 * Page 2: Obergeschoss, Ausschnitt, **1:50** (page 1 is 1:100): the same file holds two sheets with
 * their own scale, so calibration and measuring have to be per page. One room 1.01 Büro 8,00 × 5,00
 * = 40,00 m² and a 4 m scale bar; plan header GR_OG1_A_102.
 */
export function floorPlanContent2(): string {
  const m2 = M * 2;
  return [
    '% Kulturspeicher Kranhafen (fiktiv) - Grundriss 1. OG, Ausschnitt, 1:50',
    'q',
    `${m2} 0 0 ${m2} 120 160 cm`,
    '0 G 0.05 w',
    '0 0 m 9 0 l 9 0 m 9 6 l 9 6 m 0 6 l 0 6 m 0 0 l S',
    '0.02 w 0.4 G',
    '0.25 0.25 8 5 re S',
    '0 G 0.015 w',
    door(2, 0.25),
    '% Massstabsleiste 4 m',
    '0.03 w 0 -1 m 4 -1 l S',
    '0.015 w 0 -1.15 m 0 -0.85 l 2 -1.1 m 2 -0.9 l 4 -1.15 m 4 -0.85 l S',
    text(4.3, -1.1, 'Maßstabsleiste 4 m', 0.2),
    '% Bemassung',
    '0.01 w 0.25 -0.4 m 8.25 -0.4 l S',
    text(3.6, -0.3, '8,00', 0.2),
    text(3.2, 3, '1.01 Büro', 0.25),
    text(3.2, 2.6, 'NGF 40,00 m²', 0.25),
    'Q',
    '% Plankopf',
    '0 G 0.8 w 900 30 260 160 re S',
    'BT /F1 9 Tf 1 0 0 1 910 170 Tm (Kulturspeicher Kranhafen \\(fiktiv\\)) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 155 Tm (Grundriss 1. OG, Ausschnitt) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 140 Tm (Plannummer: GR_OG1_A_102) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 125 Tm (Index: a) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 110 Tm (Maßstab 1:50) Tj ET',
    'BT /F1 9 Tf 1 0 0 1 910 95 Tm (Datum: 19.10.2026) Tj ET',
  ].join('\n');
}

export function floorPlanPdf(): Uint8Array {
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 8 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] /Resources << /Font << /F1 5 0 R >> /XObject << /BA 6 0 R /RO 7 0 R >> >> /Contents 4 0 R >>',
    { dict: '<< >>', daten: floorPlanContent() },
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    { dict: '<< /Type /XObject /Subtype /Form /BBox [-0.2 -0.2 0.2 0.2] >>', daten: FLOOR_DRAIN },
    { dict: '<< /Type /XObject /Subtype /Form /BBox [-0.25 -0.25 0.25 0.25] >>', daten: REVISION },
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] /Resources << /Font << /F1 5 0 R >> >> /Contents 9 0 R >>',
    { dict: '<< >>', daten: floorPlanContent2() },
  ]);
}
