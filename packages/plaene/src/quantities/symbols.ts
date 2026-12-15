import type { Message } from '@lv-studio/wandler';
import { distance, liesIn, pointsOf } from '../view/geometry.js';
import type { Path, Point, Frame, PageModel } from '../view/types.js';
import type { PlanRoom } from './labels.js';

/**
 * Repeated symbols, recognised by geometry — never by guessing a meaning.
 *
 * A **candidate** is one use of a form XObject (a CAD block, nested blocks
 * counted with their outermost one) or one free path no larger than
 * `maxGroesse` page units. Its **signature** is the sorted list of all
 * pairwise distances between its defining points (end and control points),
 * divided by the largest: unchanged by moving, rotating and scaling — and by
 * mirroring, which the report says. Two candidates are the same symbol when
 * they have the same numbers of sub-paths, lines, curves and points and
 * every normalised distance agrees within `toleranz`.
 *
 * Groups come out **unnamed**, with their count. The planner names a symbol
 * by picking one instance („Bodenablauf"); then every instance of that group
 * is counted per room.
 *
 * The PDF tool's „Gleiche finden“ (PW13) does not use this grouping: it needs
 * a symbol drawn of several paths outside a block (a door's leaf and arc), and
 * the turn, scale and mirroring of each place with a quality, which a signature
 * that is blind to all three cannot give. See `symbol-search.ts`.
 */

export interface Signature {
  /** „T3 L5 K4 P13": sub-paths, lines, curves, distinct points. */
  aufbau: string;
  abstaende: number[];
}

export interface SymbolCandidate {
  /** `B3` for block instance 3, `P12` for free path 12. */
  id: string;
  art: 'block' | 'pfad';
  blockName: string | null;
  pfade: number[];
  mitte: Point;
  rahmen: Frame;
  /** Larger side of the outline in page units. */
  groesse: number;
  signatur: Signature;
}

export interface SymbolGroup {
  id: string;
  /** Set only by the planner (`benenneSymbol`). */
  name: string | null;
  kandidaten: string[];
  anzahl: number;
  /** Block names seen in this group (a drawing may reuse one block under two names). */
  bloecke: string[];
}

export interface SymbolOptions {
  /** Free paths up to this size (page units) are candidates. Default 30 (vorbelegt, ≈ 1 m at 1:100). */
  maxGroesse?: number;
  /** Agreement of normalised distances. Default 0,02 (vorbelegt). */
  toleranz?: number;
}

function signatureOf(paths: readonly Path[]): Signature {
  let pieces = 0;
  let lineList = 0;
  let curves = 0;
  const points: Point[] = [];
  const exact = (p: Point) =>
    points.some((q) => Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.y - p.y) < 1e-6);
  for (const p of paths) {
    pieces += p.teilpfade.length;
    for (const t of p.teilpfade) {
      for (const s of t.segmente) {
        if (s.art === 'linie') lineList += 1;
        else curves += 1;
      }
    }
    for (const q of pointsOf(p.teilpfade)) if (!exact(q)) points.push(q);
  }
  const d: number[] = [];
  for (let i = 0; i < points.length; i += 1)
    for (let j = i + 1; j < points.length; j += 1)
      d.push(distance(points[i] as Point, points[j] as Point));
  const max = Math.max(0, ...d);
  return {
    aufbau: `T${pieces} L${lineList} K${curves} P${points.length}`,
    abstaende: d.map((x) => (max > 0 ? x / max : 0)).sort((a, b) => a - b),
  };
}

function frameFromPaths(paths: readonly Path[]): Frame {
  return {
    minX: Math.min(...paths.map((p) => p.rahmen.minX)),
    minY: Math.min(...paths.map((p) => p.rahmen.minY)),
    maxX: Math.max(...paths.map((p) => p.rahmen.maxX)),
    maxY: Math.max(...paths.map((p) => p.rahmen.maxY)),
  };
}

function candidate(
  id: string,
  kindValue: 'block' | 'pfad',
  blockName: string | null,
  paths: Path[],
): SymbolCandidate {
  const frame = frameFromPaths(paths);
  return {
    id,
    art: kindValue,
    blockName,
    pfade: paths.map((p) => p.id),
    rahmen: frame,
    mitte: { x: (frame.minX + frame.maxX) / 2, y: (frame.minY + frame.maxY) / 2 },
    groesse: Math.max(frame.maxX - frame.minX, frame.maxY - frame.minY),
    signatur: signatureOf(paths),
  };
}

export function symbolCandidates(
  model: PageModel,
  options: SymbolOptions = {},
): SymbolCandidate[] {
  const max = options.maxGroesse ?? 30;
  const outside = new Map<number, number>();
  const root = (id: number): number => {
    let b = model.bloecke.find((x) => x.id === id);
    while (b && b.eltern !== null) b = model.bloecke.find((x) => x.id === b?.eltern);
    return b?.id ?? id;
  };
  for (const b of model.bloecke) outside.set(b.id, root(b.id));
  const out: SymbolCandidate[] = [];
  for (const b of model.bloecke.filter((x) => x.eltern === null)) {
    const paths = model.pfade.filter((p) => p.block !== null && outside.get(p.block) === b.id);
    if (paths.length > 0) out.push(candidate(`B${b.id}`, 'block', b.name, paths));
  }
  for (const p of model.pfade) {
    if (p.block !== null) continue;
    const r = p.rahmen;
    if (Math.max(r.maxX - r.minX, r.maxY - r.minY) <= max)
      out.push(candidate(`P${p.id}`, 'pfad', null, [p]));
  }
  return out;
}

function same(a: Signature, b: Signature, tol: number): boolean {
  if (a.aufbau !== b.aufbau || a.abstaende.length !== b.abstaende.length) return false;
  return a.abstaende.every((x, i) => Math.abs(x - (b.abstaende[i] as number)) <= tol);
}

/** Candidates with the same signature, largest groups first. Single ones included (anzahl 1). */
export function symbolGroups(
  candidates: readonly SymbolCandidate[],
  options: SymbolOptions = {},
): SymbolGroup[] {
  const tol = options.toleranz ?? 0.02;
  const groups: { erster: SymbolCandidate; glieder: SymbolCandidate[] }[] = [];
  for (const k of candidates) {
    const g = groups.find((x) => same(x.erster.signatur, k.signatur, tol));
    if (g) g.glieder.push(k);
    else groups.push({ erster: k, glieder: [k] });
  }
  return groups
    .sort((a, b) => b.glieder.length - a.glieder.length)
    .map((g, i) => ({
      id: `S${i + 1}`,
      name: null,
      kandidaten: g.glieder.map((k) => k.id),
      anzahl: g.glieder.length,
      bloecke: [
        ...new Set(g.glieder.map((k) => k.blockName).filter((n): n is string => n !== null)),
      ],
    }));
}

/** The planner names the symbol of the instance they picked. Returns new groups. */
export function nameSymbol(
  groups: readonly SymbolGroup[],
  candidateId: string,
  name: string,
): { gruppen: SymbolGroup[]; gruppe: SymbolGroup | null; grund: string | null } {
  const g = groups.find((x) => x.kandidaten.includes(candidateId));
  if (!g)
    return {
      gruppen: [...groups],
      gruppe: null,
      grund: `${candidateId} gehört zu keiner Symbolgruppe.`,
    };
  const n = name.trim();
  if (n === '') return { gruppen: [...groups], gruppe: null, grund: 'Ein Symbolname fehlt.' };
  const isNew = { ...g, name: n };
  return { gruppen: groups.map((x) => (x === g ? isNew : x)), gruppe: isNew, grund: null };
}

export interface SymbolCount {
  symbol: string;
  raumnummer: string | null;
  raumname: string | null;
  anzahl: number;
  kandidaten: string[];
}

/**
 * A named group counted per room (the room polygon its centre lies in).
 * Instances in no room or in several are their own line with `raumnummer:
 * null` and are reported — never put into the nearest room.
 */
export function countPerRoom(
  group: SymbolGroup,
  candidates: readonly SymbolCandidate[],
  rooms: readonly PlanRoom[],
): { zeilen: SymbolCount[]; bericht: Message[] } {
  const report: Message[] = [];
  if (!group.name) {
    return {
      zeilen: [],
      bericht: [
        {
          art: 'verworfen',
          text: `Symbolgruppe ${group.id} (${group.anzahl}×) ist nicht benannt; nicht gezählt.`,
        },
      ],
    };
  }
  const per = new Map<string, SymbolCount>();
  const without: string[] = [];
  for (const id of group.kandidaten) {
    const k = candidates.find((x) => x.id === id);
    if (!k) continue;
    const in_ = rooms.filter((r) => liesIn(k.mitte, r.ecken));
    if (in_.length !== 1) {
      without.push(id);
      continue;
    }
    const r = in_[0] as PlanRoom;
    const key = `${r.pfad}.${r.teilpfad}`;
    const z = per.get(key) ?? {
      symbol: group.name,
      raumnummer: r.nummer,
      raumname: r.name,
      anzahl: 0,
      kandidaten: [],
    };
    z.anzahl += 1;
    z.kandidaten.push(id);
    per.set(key, z);
  }
  const lines = [...per.values()].sort((a, b) =>
    (a.raumnummer ?? '').localeCompare(b.raumnummer ?? '', 'de'),
  );
  if (without.length > 0) {
    lines.push({
      symbol: group.name,
      raumnummer: null,
      raumname: null,
      anzahl: without.length,
      kandidaten: without,
    });
    report.push({
      art: 'unklar',
      text: `${without.length} × ${group.name} in keinem oder mehreren Räumen (${without.join(', ')}); als eigene Zeile ohne Raum gezählt.`,
    });
  }
  report.push({
    art: 'info',
    text: `${group.name}: Gleichheit nach Form (verschoben, gedreht, skaliert oder gespiegelt), nicht nach Bedeutung.`,
  });
  return { zeilen: lines, bericht: report };
}
