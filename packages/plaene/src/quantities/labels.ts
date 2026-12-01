import type { Message } from '@lv-studio/wandler';
import { corners, hasCurves, isClosed, liesIn } from '../view/geometry.js';
import type { Point, PageModel, PlanTextRun } from '../view/types.js';
import { readGermanNumber } from './count.js';

/**
 * Text in plans → structured labels, by **rules the office can edit**.
 *
 * A rule is a regular expression over the whole (trimmed) text run with named
 * groups. The first rule that matches decides; a text no rule matches stays
 * plain text (`art: 'text'`) — never guessed. Rules ship `vorbelegt`: they
 * describe common German plan conventions, not a standard.
 *
 * Labels whose rule says `zuordnen` are placed in the closed, straight-edged
 * path their origin lies in (room stamp → room polygon). A label in no such
 * path, or in several, is reported and stays unassigned — the innermost path
 * is not picked, because nested outlines (a room inside a fire compartment
 * inside the building) make „the innermost" a guess about the drawing's
 * layers.
 */

export type LabelKind =
  | 'raum'
  | 'flaeche'
  | 'hoehe'
  | 'bodenbelag'
  | 'tuer'
  | 'fenster'
  | 'brandschutz'
  | 'mass'
  | 'achse'
  | 'plannummer'
  | 'index'
  | 'massstab'
  | 'datum'
  | 'planverfasser';

export interface LabelRule {
  id: string;
  art: LabelKind;
  /** Regular expression source, anchored by the rule itself; named groups become values. */
  muster: string;
  /** Flags for the expression (`u` is always added). */
  flags?: string;
  beschreibung: string;
  /** Place the label in its surrounding closed path. */
  zuordnen: boolean;
  quelle: 'vorbelegt' | 'eigene';
}

export const DEFAULT_LABEL_RULES: readonly LabelRule[] = [
  {
    id: 'raumstempel',
    art: 'raum',
    muster: '^(?<nummer>\\d{1,2}\\.\\d{2,3})\\s+(?<name>\\S.*)$',
    beschreibung: 'Raumnummer und Raumname in einer Zeile, z. B. „0.10 Küche"',
    zuordnen: true,
    quelle: 'vorbelegt',
  },
  {
    id: 'flaeche',
    art: 'flaeche',
    muster: '^(?<kennung>NGF|NRF|NUF|BGF|F)\\s*[:=]?\\s*(?<wert>\\d[\\d.]*(?:,\\d+)?)\\s*m²$',
    beschreibung: 'Fläche mit Kennung, z. B. „NGF 24,35 m²"',
    zuordnen: true,
    quelle: 'vorbelegt',
  },
  {
    id: 'hoehe',
    art: 'hoehe',
    muster: '^(?<kennung>LH|LRH|RH)\\s*[:=]?\\s*(?<wert>\\d+(?:,\\d+)?)\\s*(?:m)?$',
    beschreibung: 'Lichte Höhe, z. B. „LH 2,75"',
    zuordnen: true,
    quelle: 'vorbelegt',
  },
  {
    id: 'bodenbelag',
    art: 'bodenbelag',
    muster: '^(?:BB|Belag|Bodenbelag)\\s*:\\s*(?<wert>\\S.*)$',
    beschreibung: 'Bodenbelag mit Kennung, z. B. „BB: Fliesen"',
    zuordnen: true,
    quelle: 'vorbelegt',
  },
  {
    id: 'tuer',
    art: 'tuer',
    muster:
      '^(?<nummer>T\\d{1,2}\\.\\d{2,3}(?:-[A-Z]+)?)(?:\\s+(?<klasse>T\\s?\\d{2}(?:-RS)?|RS|EI2?\\s?\\d{2}(?:-[A-Z]+)?))?$',
    beschreibung: 'Türnummer, optional mit Feuerschutzklasse, z. B. „T0.11 T30"',
    zuordnen: true,
    quelle: 'vorbelegt',
  },
  {
    id: 'fenster',
    art: 'fenster',
    muster: '^(?<nummer>F\\d{1,2}\\.\\d{2,3})$',
    beschreibung: 'Fensternummer, z. B. „F1.03"',
    zuordnen: true,
    quelle: 'vorbelegt',
  },
  {
    id: 'brandschutz',
    art: 'brandschutz',
    muster: '^(?<klasse>T\\s?\\d{2}(?:-RS)?|RS|EI2?\\s?\\d{2}(?:-[A-Z]+)?)$',
    beschreibung: 'Feuerschutzklasse allein, z. B. „T30"',
    zuordnen: true,
    quelle: 'vorbelegt',
  },
  {
    id: 'mass',
    art: 'mass',
    muster: '^(?<wert>\\d{1,3}(?:\\.\\d{3})*,\\d{2,3})$',
    beschreibung: 'Maßzahl in Metern mit Komma, z. B. „12,00"',
    zuordnen: false,
    quelle: 'vorbelegt',
  },
  {
    id: 'achse',
    art: 'achse',
    muster: '^(?:Achse\\s*)?(?<achse>[A-Z]|\\d{1,2})$',
    beschreibung: 'Achsbezeichnung, ein Buchstabe oder eine ein- bis zweistellige Zahl',
    zuordnen: false,
    quelle: 'vorbelegt',
  },
  {
    id: 'plannummer',
    art: 'plannummer',
    muster: '^Plan(?:nummer|-?Nr\\.?)\\s*:?\\s*(?<wert>\\S+)$',
    beschreibung: 'Plankopf: „Plannummer: GR_EG_A_101"',
    zuordnen: false,
    quelle: 'vorbelegt',
  },
  {
    id: 'index',
    art: 'index',
    muster: '^Index\\s*:?\\s*(?<wert>[A-Za-z0-9]{1,2})$',
    beschreibung: 'Plankopf: „Index: c"',
    zuordnen: false,
    quelle: 'vorbelegt',
  },
  {
    id: 'massstab',
    art: 'massstab',
    muster: '^(?:Maßstab|M\\.?)\\s*:?\\s*1\\s*:\\s*(?<wert>\\d+(?:,\\d+)?)$',
    beschreibung: 'Plankopf: „Maßstab 1:100"',
    zuordnen: false,
    quelle: 'vorbelegt',
  },
  {
    id: 'datum',
    art: 'datum',
    muster: '^(?:Datum|Stand)\\s*:?\\s*(?<wert>\\d{1,2}\\.\\d{1,2}\\.\\d{4})$',
    beschreibung: 'Plankopf: „Datum: 19.10.2026"',
    zuordnen: false,
    quelle: 'vorbelegt',
  },
  {
    id: 'planverfasser',
    art: 'planverfasser',
    muster: '^(?:Planverfasser|Verfasser|Entwurfsverfasser)\\s*:\\s*(?<wert>\\S.*)$',
    beschreibung: 'Plankopf: „Planverfasser: …"',
    zuordnen: false,
    quelle: 'vorbelegt',
  },
];

export interface PlanLabel {
  textId: number;
  text: string;
  art: LabelKind | 'text';
  regel: string | null;
  werte: Record<string, string>;
  /** The `wert` group as a number, when it is one. */
  zahl: number | null;
  ort: Point;
  /** Containing closed path, for labels whose rule asks for it. */
  flaeche: AreaId | null;
}

export interface AreaId {
  pfad: number;
  /** 1-based sub-path within the path. */
  teilpfad: number;
}

export interface PlanArea extends AreaId {
  ecken: Point[];
}

export const areaKey = (f: AreaId) => `${f.pfad}.${f.teilpfad}`;

/**
 * The closed, straight-edged sub-paths larger than a symbol: the candidates
 * a label can lie in. A sub-path with a Bézier segment is not one — its
 * outline would have to be approximated.
 */
export function areasOfPage(model: PageModel, minSize = 30): PlanArea[] {
  const out: PlanArea[] = [];
  for (const p of model.pfade) {
    p.teilpfade.forEach((t, i) => {
      if (!isClosed(t) || hasCurves(t)) return;
      const e = corners(t);
      if (e.length < 3) return;
      const xs = e.map((q) => q.x);
      const ys = e.map((q) => q.y);
      const large = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      if (large <= minSize) return;
      out.push({ pfad: p.id, teilpfad: i + 1, ecken: e });
    });
  }
  return out;
}

export interface LabelOptions {
  regeln?: readonly LabelRule[];
  /** Paths whose outline is at most this many page units are symbols, not areas. Default 30. */
  symbolGroesse?: number;
}

/** Where a label sits: its origin, nudged a third of the font size along its up direction. */
function placeOf(t: PlanTextRun): Point {
  const w = (t.winkel * Math.PI) / 180;
  const h = t.groesse / 3;
  return { x: t.x - Math.sin(w) * h, y: t.y + Math.cos(w) * h };
}

export function readLabels(
  model: PageModel,
  options: LabelOptions = {},
): { beschriftungen: PlanLabel[]; flaechen: PlanArea[]; bericht: Message[] } {
  const report: Message[] = [];
  const rules: { regel: LabelRule; re: RegExp }[] = [];
  for (const rule of options.regeln ?? DEFAULT_LABEL_RULES) {
    try {
      rules.push({
        regel: rule,
        re: new RegExp(rule.muster, [...new Set(`${rule.flags ?? ''}u`)].join('')),
      });
    } catch (error) {
      report.push({
        art: 'verworfen',
        text: `Regel „${rule.id}" nicht angewendet: Muster ungültig (${error instanceof Error ? error.message : String(error)}).`,
      });
    }
  }
  const areas = areasOfPage(model, options.symbolGroesse ?? 30);
  const labels: PlanLabel[] = [];
  for (const t of model.texte) {
    const text = t.text.trim();
    let hits: { regel: LabelRule; m: RegExpExecArray } | null = null;
    for (const r of rules) {
      const m = r.re.exec(text);
      if (m) {
        hits = { regel: r.regel, m };
        break;
      }
    }
    const place = placeOf(t);
    if (!hits) {
      labels.push({
        textId: t.id,
        text,
        art: 'text',
        regel: null,
        werte: {},
        zahl: null,
        ort: place,
        flaeche: null,
      });
      continue;
    }
    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries(hits.m.groups ?? {}))
      if (v !== undefined) values[k] = v.trim();
    const number = values.wert !== undefined ? readGermanNumber(values.wert) : null;
    let area: AreaId | null = null;
    if (hits.regel.zuordnen) {
      const in_ = areas.filter((f) => liesIn(place, f.ecken));
      if (in_.length === 1)
        area = { pfad: (in_[0] as PlanArea).pfad, teilpfad: (in_[0] as PlanArea).teilpfad };
      else if (in_.length === 0)
        report.push({
          art: 'unklar',
          text: `„${text}" (Text ${t.id}) liegt in keiner geschlossenen Fläche; nicht zugeordnet.`,
        });
      else
        report.push({
          art: 'unklar',
          text: `„${text}" (Text ${t.id}) liegt in ${in_.length} Flächen (Pfad ${in_.map(areaKey).join(', ')}); nicht zugeordnet.`,
        });
    }
    labels.push({
      textId: t.id,
      text,
      art: hits.regel.art,
      regel: hits.regel.id,
      werte: values,
      zahl: number,
      ort: place,
      flaeche: area,
    });
  }
  return { beschriftungen: labels, flaechen: areas, bericht: report };
}

/** What the plan header says, read only through the rules. Empty fields stay `null`. */
export interface TitleBlock {
  plannummer: string | null;
  index: string | null;
  massstab: number | null;
  datum: string | null;
  planverfasser: string | null;
}

export function titleBlock(labels: readonly PlanLabel[]): {
  kopf: TitleBlock;
  bericht: Message[];
} {
  const report: Message[] = [];
  const one = (kindValue: LabelKind): string | null => {
    const values = [
      ...new Set(labels.filter((b) => b.art === kindValue).map((b) => b.werte.wert ?? '')),
    ];
    if (values.length > 1) {
      report.push({
        art: 'unklar',
        text: `Mehrere Angaben für ${kindValue}: ${values.join(', ')}; keine übernommen.`,
      });
      return null;
    }
    return values[0] || null;
  };
  const m = one('massstab');
  return {
    kopf: {
      plannummer: one('plannummer'),
      index: one('index'),
      massstab: m === null ? null : readGermanNumber(m),
      datum: one('datum'),
      planverfasser: one('planverfasser'),
    },
    bericht: report,
  };
}

/** A room as the plan shows it: a polygon with a stamp in it. */
export interface PlanRoom extends PlanArea {
  nummer: string | null;
  name: string | null;
  /** Area written in the stamp (with its key, NGF …), not measured. */
  stempelFlaeche: { kennung: string; wert: number } | null;
  hoehe: number | null;
  belag: string | null;
  tueren: string[];
  fenster: string[];
  textIds: number[];
}

/**
 * Rooms = areas that hold a room-stamp label. An area with two different
 * room numbers keeps none and is reported; two area or height values in one
 * room are reported and not taken.
 */
export function roomsFromLabels(
  labels: readonly PlanLabel[],
  areas: readonly PlanArea[],
): { raeume: PlanRoom[]; bericht: Message[] } {
  const report: Message[] = [];
  const rooms: PlanRoom[] = [];
  for (const f of areas) {
    const here = labels.filter(
      (b) => b.flaeche && b.flaeche.pfad === f.pfad && b.flaeche.teilpfad === f.teilpfad,
    );
    const stamp = here.filter((b) => b.art === 'raum');
    if (stamp.length === 0) {
      const lots = here.filter(
        (b) => b.art === 'flaeche' || b.art === 'hoehe' || b.art === 'bodenbelag',
      );
      if (lots.length > 0)
        report.push({
          art: 'unklar',
          text: `Pfad ${areaKey(f)}: ${lots.map((b) => `„${b.text}"`).join(', ')} ohne Raumnummer; kein Raum gebildet.`,
        });
      continue;
    }
    const numbers = [...new Set(stamp.map((b) => b.werte.nummer))];
    const oneOf = <T>(values: T[], what: string): T | null => {
      const u = [...new Set(values.map((w) => JSON.stringify(w)))];
      if (u.length > 1) {
        report.push({
          art: 'unklar',
          text: `Pfad ${areaKey(f)}: ${u.length} verschiedene Angaben für ${what}; keine übernommen.`,
        });
        return null;
      }
      return values[0] ?? null;
    };
    if (numbers.length > 1) {
      report.push({
        art: 'unklar',
        text: `Pfad ${areaKey(f)} enthält mehrere Raumstempel (${numbers.join(', ')}); Raumnummer offen gelassen.`,
      });
    }
    const fl = here.filter((b) => b.art === 'flaeche' && b.zahl !== null);
    rooms.push({
      ...f,
      nummer: numbers.length === 1 ? (numbers[0] ?? null) : null,
      name: numbers.length === 1 ? (stamp[0]?.werte.name ?? null) : null,
      stempelFlaeche: oneOf(
        fl.map((b) => ({ kennung: b.werte.kennung ?? '', wert: b.zahl as number })),
        'die Fläche',
      ),
      hoehe: oneOf(
        here.filter((b) => b.art === 'hoehe' && b.zahl !== null).map((b) => b.zahl as number),
        'die Höhe',
      ),
      belag: oneOf(
        here.filter((b) => b.art === 'bodenbelag').map((b) => b.werte.wert ?? ''),
        'den Bodenbelag',
      ),
      tueren: here.filter((b) => b.art === 'tuer').map((b) => b.werte.nummer ?? b.text),
      fenster: here.filter((b) => b.art === 'fenster').map((b) => b.werte.nummer ?? b.text),
      textIds: here.map((b) => b.textId),
    });
  }
  const without = labels.filter((b) => b.art === 'raum' && !b.flaeche);
  if (without.length > 0) {
    report.push({
      art: 'unklar',
      text: `${without.length} Raumstempel ohne Raumumriss: ${without.map((b) => `„${b.text}"`).join(', ')}.`,
    });
  }
  return { raeume: rooms, bericht: report };
}
