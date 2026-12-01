import { liesIn, pointsOf } from '../view/geometry.js';
import type { Point, Frame, PageModel, PlanTextRun } from '../view/types.js';
import type { SymbolCandidate } from '../quantities/symbols.js';

/**
 * „Beispiel zeigen", step A (concept of 02.11.2026): the planner draws a
 * frame around **one** window dimension of their office's plans; LV-Studio reads the text runs in
 * it, proposes their roles and makes a **pattern** of how they sit to each other. The pattern then
 * finds every equal group on the page. Exact, from the vector text — no image recognition.
 *
 * Everything is measured in the label's own frame: offsets are divided by the font size and
 * turned by the text angle, so the pattern holds for a façade in any direction and at any scale.
 * A superscript millimetre is its own, smaller, raised run in a CAD export („1,26" + „5"); it is
 * read as part of the figure and never as a figure of its own.
 *
 * A group is **sicher** when every role of the example is found where the pattern expects it,
 * **unsicher** when a role is missing or off; nothing is guessed in. Confirming is the planner's.
 */

export type ExampleRole = 'nummer' | 'breite' | 'hoehe' | 'brh' | 'sonstiges';

export interface DimensionNumber {
  /** Metres, from „1,26" + „5" or „88" + „5" (cm below one metre). */
  wert: number;
  text: string;
  /** The main run; the superscript (if any) is `hoch`. */
  lauf: PlanTextRun;
  hoch: PlanTextRun | null;
}

export interface Role {
  rolle: ExampleRole;
  text: string;
  lauf: PlanTextRun;
  wert: number | null;
}

export interface Pattern {
  /** The roles of the example with their offset from the width figure, in font sizes. */
  rollen: { rolle: ExampleRole; dx: number; dy: number; muster: string }[];
  /** Font size of the width figure (page units) and the angle class of the example. */
  groesse: number;
  /** A regular expression for the number, made from the example („F 0.21" → ^F \d\.\d\d$). */
  nummer: string | null;
  /** Where the example came from, for the report. */
  satz: string;
}

/* ---------- Masszahlen ---------- */

/** A run that is a figure as a CAD export writes one: „1,26", „88", „2,13". */
const FIGURE = /^(\d{1,3}(?:\.\d{3})*,\d{2}|\d{1,3})$/;

function local(p: Point, around: PlanTextRun): Point {
  const w = (-around.winkel * Math.PI) / 180;
  const dx = p.x - around.x;
  const dy = p.y - around.y;
  return { x: (dx * Math.cos(w) - dy * Math.sin(w)) / around.groesse, y: (dx * Math.sin(w) + dy * Math.cos(w)) / around.groesse };
}

/** Superscript: smaller (< 0,8), right after the run, raised by a third of its size or more. */
function isSuperscript(raised: PlanTextRun, main: PlanTextRun): boolean {
  if (raised.groesse >= main.groesse * 0.8 || !/^\d$/.test(raised.text)) return false;
  if (Math.abs(raised.winkel - main.winkel) > 1) return false;
  const p = local(raised, main);
  const width = main.breite !== null ? main.breite / main.groesse : main.text.length * 0.55;
  return p.y > 0.25 && p.y < 0.9 && p.x > width - 0.3 && p.x < width + 0.6;
}

/** Every dimension figure of the page, the superscript joined to its run. */
export function dimensionNumbers(texts: readonly PlanTextRun[]): DimensionNumber[] {
  const out: DimensionNumber[] = [];
  const raisedIds = new Set<number>();
  for (const t of texts) {
    if (!FIGURE.test(t.text)) continue;
    const raised = texts.find((h) => h.id !== t.id && isSuperscript(h, t)) ?? null;
    if (raised) raisedIds.add(raised.id);
    const number = Number(t.text.replace(/\./g, '').replace(',', '.'));
    const mm = raised ? Number(raised.text) : 0;
    // with a comma it is metres („1,26" + „5" = 1,265); without, centimetres („88" + „5" = 0,885)
    const value = t.text.includes(',') ? number + mm / 1000 : (number * 10 + mm) / 1000;
    out.push({ wert: value, text: raised ? `${t.text}${raised.text}` : t.text, lauf: t, hoch: raised });
  }
  return out.filter((m) => !raisedIds.has(m.lauf.id));
}

/* ---------- Beispiel ---------- */

const inFrame = (t: PlanTextRun, r: Frame) => t.x >= r.minX && t.x <= r.maxX && t.y >= r.minY && t.y <= r.maxY;

/** Proposes roles for the runs in the frame. The planner confirms or corrects (`rollen` in `musterAus`). */
export function rolesInFrame(model: PageModel, frame: Frame): Role[] {
  const texts = model.texte.filter((t) => inFrame(t, frame));
  const numbers = dimensionNumbers(texts);
  const raisedIds = new Set(numbers.flatMap((z) => (z.hoch ? [z.hoch.id] : [])));
  const roles: Role[] = [];
  // the figures: in the label's own frame, the highest is the width, the next the height
  const sorted = [...numbers].sort((a, b) => {
    const pa = local(a.lauf, numbers[0]?.lauf ?? a.lauf);
    const pb = local(b.lauf, numbers[0]?.lauf ?? b.lauf);
    return pb.y - pa.y;
  });
  sorted.forEach((z, i) => {
    roles.push({ rolle: i === 0 ? 'breite' : i === 1 ? 'hoehe' : 'sonstiges', text: z.text, lauf: z.lauf, wert: z.wert });
  });
  for (const t of texts) {
    if (raisedIds.has(t.id) || numbers.some((z) => z.lauf.id === t.id)) continue;
    const brh = /^BRH\s*(\d+(?:,\d+)?)$/.exec(t.text);
    if (brh) {
      const n = Number((brh[1] as string).replace(',', '.'));
      roles.push({ rolle: 'brh', text: t.text, lauf: t, wert: brh[1]?.includes(',') ? n : n / 100 });
    } else if (/^[A-Z]{1,3}\s?\d{1,2}\.\d{2,3}$/.test(t.text)) roles.push({ rolle: 'nummer', text: t.text, lauf: t, wert: null });
    else roles.push({ rolle: 'sonstiges', text: t.text, lauf: t, wert: null });
  }
  return roles;
}

/** The pattern from confirmed roles; `null` without a width figure (nothing to anchor to). */
export function patternFrom(roles: readonly Role[]): Pattern | null {
  const anchor = roles.find((r) => r.rolle === 'breite');
  if (!anchor) return null;
  const number = roles.find((r) => r.rolle === 'nummer');
  return {
    rollen: roles
      .filter((r) => r.rolle !== 'sonstiges')
      .map((r) => {
        const p = local(r.lauf, anchor.lauf);
        return { rolle: r.rolle, dx: p.x, dy: p.y, muster: r.rolle === 'brh' ? '^BRH\\s*\\d+(?:,\\d+)?$' : '' };
      }),
    groesse: anchor.lauf.groesse,
    nummer: number ? `^${number.text.replace(/[.]/g, '\\.').replace(/\d/g, '\\d').replace(/ /g, '\\s?')}$` : null,
    satz: `Beispiel: ${roles.filter((r) => r.rolle !== 'sonstiges').map((r) => `${r.rolle} „${r.text}"`).join(', ')}`,
  };
}

/* ---------- Suchen ---------- */

export interface Find {
  nummer: string | null;
  breite: number;
  hoehe: number | null;
  brh: number | null;
  /** Position of the width figure (page units). */
  ort: Point;
  sicher: boolean;
  /** What is missing or off, in words; empty when sicher. */
  fehlt: string[];
}

export interface PatternOptions {
  /** How far a role may be from where the pattern expects it, in font sizes. Default 0,6 (vorbelegt). */
  toleranz?: number;
  /** The number may sit further off (outside the façade); its tolerance across the line, default 4. */
  nummerToleranz?: number;
}

/**
 * Every group on the page that looks like the example. A width figure is a candidate when its size
 * agrees within 15 %; a group needs at least its height to be counted (a pier between two windows
 * has a width and no height, and is left out by that alone).
 */
export function findPattern(model: PageModel, pattern: Pattern, options: PatternOptions = {}): Find[] {
  const tol = options.toleranz ?? 0.6;
  const nTol = options.nummerToleranz ?? 4;
  const numbers = dimensionNumbers(model.texte);
  const target = (r: ExampleRole) => pattern.rollen.find((x) => x.rolle === r);
  const sHeight = target('hoehe');
  const sBrh = target('brh');
  const sNumber = target('nummer');
  const numberRe = pattern.nummer ? new RegExp(pattern.nummer) : null;
  const findings: Find[] = [];
  for (const z of numbers) {
    if (Math.abs(z.lauf.groesse - pattern.groesse) > pattern.groesse * 0.15) continue;
    const nearOnes = (dx: number, dy: number, ax: number, ay: number) => (t: PlanTextRun) => {
      const p = local(t, z.lauf);
      return Math.abs(p.x - dx) <= ax && Math.abs(p.y - dy) <= ay;
    };
    const height = sHeight ? numbers.find((h) => h !== z && Math.abs(h.lauf.winkel - z.lauf.winkel) < 1 && nearOnes(sHeight.dx, sHeight.dy, tol * 2, tol)(h.lauf)) : undefined;
    if (sHeight && !height) continue;
    const isMissing: string[] = [];
    let brh: number | null = null;
    if (sBrh) {
      const b = model.texte.find((t) => /^BRH\s*\d/.test(t.text) && nearOnes(sBrh.dx, sBrh.dy, tol * 3, tol)(t));
      if (b) {
        const n = /(\d+(?:,\d+)?)/.exec(b.text)?.[1] ?? '';
        brh = n.includes(',') ? Number(n.replace(',', '.')) : Number(n) / 100;
      } else isMissing.push('BRH nicht an der erwarteten Stelle');
    }
    let number: string | null = null;
    if (sNumber && numberRe) {
      const n = model.texte.find((t) => numberRe.test(t.text) && nearOnes(sNumber.dx, sNumber.dy, nTol, tol * 2)(t));
      if (n) number = n.text;
      else isMissing.push('Nummer nicht an der erwarteten Stelle');
    }
    findings.push({ nummer: number, breite: z.wert, hoehe: height?.wert ?? null, brh, ort: { x: z.lauf.x, y: z.lauf.y }, sicher: isMissing.length === 0, fehlt: isMissing });
  }
  return findings;
}

/* ---------- Legende ---------- */

export interface Legend {
  rahmen: Frame;
  /** Symbol candidates inside the legend, with the text beside them as their name. */
  eintraege: { kandidat: string; name: string | null }[];
}

/**
 * The legend of a page: the smallest closed path around a text „Legende". Symbols inside it are
 * explanations, not occurrences — a count must leave them out (`ohneLegende`). Their name is the
 * first text to the right on about the same line. No „Legende" text, no legend: nothing is guessed.
 */
export function detectLegend(model: PageModel, candidates: readonly SymbolCandidate[]): Legend | null {
  const title = model.texte.find((t) => /^legende$/i.test(t.text.trim()));
  if (!title) return null;
  let bestOne: { flaeche: number; rahmen: Frame } | null = null;
  for (const p of model.pfade) {
    for (const t of p.teilpfade) {
      if (!t.geschlossen) continue;
      const pts = pointsOf([t]);
      if (pts.length < 3 || !liesIn({ x: title.x + 1, y: title.y + 1 }, pts)) continue;
      const xs = pts.map((q) => q.x);
      const ys = pts.map((q) => q.y);
      const r = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
      const f = (r.maxX - r.minX) * (r.maxY - r.minY);
      if (!bestOne || f < bestOne.flaeche) bestOne = { flaeche: f, rahmen: r };
    }
  }
  if (!bestOne) return null;
  const r = bestOne.rahmen;
  const inside = candidates.filter((k) => k.mitte.x >= r.minX && k.mitte.x <= r.maxX && k.mitte.y >= r.minY && k.mitte.y <= r.maxY);
  return {
    rahmen: r,
    eintraege: inside.map((k) => {
      const name = model.texte
        .filter((t) => t.x > k.mitte.x && t.x - k.mitte.x < 200 && Math.abs(t.y - k.mitte.y) < Math.max(6, k.groesse))
        .sort((a, b) => a.x - b.x)[0];
      return { kandidat: k.id, name: name?.text ?? null };
    }),
  };
}

/** The candidates without those that explain the legend. */
export function withoutLegend<T extends { id: string }>(candidates: readonly T[], legend: Legend | null): T[] {
  if (!legend) return [...candidates];
  const excluded = new Set(legend.eintraege.map((e) => e.kandidat));
  return candidates.filter((k) => !excluded.has(k.id));
}
