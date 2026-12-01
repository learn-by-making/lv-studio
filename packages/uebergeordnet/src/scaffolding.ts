import { exactIndex, readElements, type SpfModel } from '@lv-studio/bim';
import { type Contribution, provenanceLabel } from '@lv-studio/lv-model';
import type { ConfirmableValue, ValueSource, Warning } from '@lv-studio/module-api';
import type { ConstructionTime } from './construction-time.js';
import {
  result,
  type MissingDetail,
  missingAsWarning,
  type PositionDraft,
  round2,
  STANDARD_TITLE,
  slug,
  type OverarchingTitle,
  type OverarchingResult,
  count,
} from './shared.js';

/**
 * Gerüst (Spur 06): Gerüstfläche from façade areas, with the planner's
 * Zuschläge, and Vorhaltung beyond a Grundstandzeit.
 *
 * Façade areas come from the model or from a list. From the model only what
 * is declared: an `IfcWall` whose `Pset_WallCommon.IsExternal` is true, with
 * `Qto_WallBaseQuantities.Length` and `.Height` read as exact values. No
 * geometry is measured — a wall without the flag or without both quantities is
 * counted and named, never estimated from its extrusion.
 *
 * Every Zuschlag is the planner's factor and ships `null` (not applied); the
 * Gerüst- and Breitenklasse are planner fields, never pre-filled.
 */

export const WALL_TYPES = ['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCWALLELEMENTEDCASE'] as const;
const IS_EXTERNAL = 'pset:Pset_WallCommon.IsExternal';
const LENGTH = 'qto:Qto_WallBaseQuantities.Length';
const HEIGHT = 'qto:Qto_WallBaseQuantities.Height';

export interface Facade {
  fassade: string;
  /** m; `null` = not known. */
  laenge: number | null;
  /** m; `null` = not known. */
  hoehe: number | null;
  /** Where the numbers came from, for the formula. */
  quelle: string;
  globalId?: string;
}

export interface FacadesFromIfc {
  fassaden: Facade[];
  waende: number;
  extern: number;
  nichtExtern: number;
  /** Walls without `IsExternal` (or „unbekannt") — not counted as façade, named. */
  ohneKennzeichen: string[];
  /** External walls without Length or Height — named with what is missing. */
  ohneMengen: string[];
  bericht: string[];
}

function wallName(values: Map<string, string>, id: number): string {
  const name = values.get('attr:Name') ?? `#${id}`;
  const storey = values.get('ctx:geschoss');
  const gid = values.get('attr:GlobalId');
  return `${name}${storey ? ` (${storey})` : ''}${gid ? ` [${gid}]` : ''}`;
}

/** External walls with exact Length × Height from the base quantities. */
export function facadesFromIfc(model: SpfModel): FacadesFromIfc {
  const exact = exactIndex(model);
  const facades: Facade[] = [];
  const withoutMarker: string[] = [];
  const withoutQuantities: string[] = [];
  let walls = 0;
  let external = 0;
  let notExternal = 0;
  for (const type of WALL_TYPES) {
    for (const w of readElements(model, type)) {
      walls += 1;
      const name = wallName(w.values, w.id);
      const flag = w.values.get(IS_EXTERNAL);
      if (flag === 'nein') {
        notExternal += 1;
        continue;
      }
      if (flag !== 'ja') {
        withoutMarker.push(name);
        continue;
      }
      external += 1;
      const l = exact.value(w.id, LENGTH);
      const h = exact.value(w.id, HEIGHT);
      const length = l?.kind === 'length' ? l.value : null;
      const height = h?.kind === 'length' ? h.value : null;
      if (length === null || height === null) {
        const isMissing = [length === null ? 'Length' : null, height === null ? 'Height' : null]
          .filter(Boolean)
          .join(' und ');
        withoutQuantities.push(`${name}: ohne Qto_WallBaseQuantities.${isMissing}`);
      }
      const gid = w.values.get('attr:GlobalId');
      facades.push({
        fassade: name,
        laenge: length,
        hoehe: height,
        quelle: 'IFC Qto_WallBaseQuantities',
        ...(gid ? { globalId: gid } : {}),
      });
    }
  }
  const report = [
    `${walls} Wände gelesen: ${external} mit IsExternal = ja, ${notExternal} mit nein, ` +
      `${withoutMarker.length} ohne Kennzeichen.`,
  ];
  if (withoutMarker.length > 0) {
    report.push(
      `Ohne Pset_WallCommon.IsExternal (nicht als Fassade gezählt): ${withoutMarker.join('; ')}.`,
    );
  }
  if (withoutQuantities.length > 0) {
    report.push(
      `${withoutQuantities.length} Außenwand/-wände ohne Basismengen — keine Fläche, nicht aus der Geometrie geschätzt: ${withoutQuantities.join('; ')}.`,
    );
  }
  return { fassaden: facades, waende: walls, extern: external, nichtExtern: notExternal, ohneKennzeichen: withoutMarker, ohneMengen: withoutQuantities, bericht: report };
}

/** A planner's list (Fassade, Länge, Höhe) → façades. Empty or negative stays missing. */
export function facadesFromList(
  rows: readonly { fassade: string; laenge: number | null; hoehe: number | null }[],
): Facade[] {
  const ok = (n: number | null) => (n !== null && Number.isFinite(n) && n > 0 ? n : null);
  return rows.map((z) => ({
    fassade: z.fassade,
    laenge: ok(z.laenge),
    hoehe: ok(z.hoehe),
    quelle: 'Liste',
  }));
}

/**
 * A class designation („4", „W09") the planner enters. A value, never the
 * standard's wording; reference, clause and edition only as a citation.
 */
export interface ClassValue {
  label: string;
  value: string | null;
  reference?: string;
  clause?: string;
  edition?: string;
  source: ValueSource;
  confirmed: boolean;
}

export interface ScaffoldingRules {
  /** m, added at both ends of every façade. */
  wandabstand: ConfirmableValue;
  /** m, added at both ends of every façade. */
  ueberstandSeitlich: ConfirmableValue;
  /** m, added to every façade's height. */
  ueberstandOben: ConfirmableValue;
  /** Weeks included in the Gerüst position. */
  grundstandzeit: ConfirmableValue;
  geruestklasse: ClassValue;
  breitenklasse: ClassValue;
}

const empty = (label: string, unit: string): ConfirmableValue => ({
  label,
  value: null,
  unit,
  source: 'vorbelegt',
  confirmed: false,
});

/** Shipped empty: every factor is the planner's, and `null` is „nicht angewendet". */
export function defaultScaffoldingRules(): ScaffoldingRules {
  return {
    wandabstand: empty('Wandabstand Gerüst (je Fassadenende)', 'm'),
    ueberstandSeitlich: empty('Überstand seitlich (je Fassadenende)', 'm'),
    ueberstandOben: empty('Überstand oben', 'm'),
    grundstandzeit: empty('Grundstandzeit', 'Wo'),
    geruestklasse: { label: 'Gerüstklasse', value: null, source: 'vorbelegt', confirmed: false },
    breitenklasse: { label: 'Breitenklasse', value: null, source: 'vorbelegt', confirmed: false },
  };
}

const EXPECTED: Record<
  'wandabstand' | 'ueberstandSeitlich' | 'ueberstandOben' | 'grundstandzeit',
  string
> = {
  wandabstand: 'm',
  ueberstandSeitlich: 'm',
  ueberstandOben: 'm',
  grundstandzeit: 'Wo',
};

/** A factor's value if it applies, or why not (null, or a different unit). */
function factor(
  rule: ConfirmableValue,
  unitText: string,
): { wert: number; stand: string } | { wert: null; grund: string } {
  if (rule.value === null)
    return { wert: null, grund: `${rule.label}: nicht gesetzt — nicht angewendet` };
  if (rule.unit !== unitText) {
    return {
      wert: null,
      grund: `${rule.label}: Einheit „${rule.unit}“ statt „${unitText}“ — nicht angewendet`,
    };
  }
  const provenance = provenanceLabel(rule.source);
  return {
    wert: rule.value,
    stand: `${provenance}, ${rule.confirmed ? 'bestätigt' : 'vom Planer zu bestätigen'}`,
  };
}

function quote(k: { reference?: string; clause?: string; edition?: string }): string {
  const parts = [k.reference, k.clause, k.edition ? `Ausgabe ${k.edition}` : undefined].filter(
    Boolean,
  );
  return parts.length > 0 ? `; ${parts.join(', ')}` : '';
}

/** A class line for the long text, or `null` (the line is then dropped and reported). */
function classRow(k: ClassValue): string | null {
  if (k.value === null || k.value.trim() === '') return null;
  return `${k.label}: ${k.value.trim()} (${provenanceLabel(k.source)}${quote(k)})`;
}

export interface FacadeArea {
  fassade: string;
  flaeche: number | null;
  formel: string;
  /** Height with the top allowance, for the breakdown row; `null` without area. */
  hoehe?: number | null;
  globalId?: string;
}

export interface ScaffoldingInput {
  /** The Gewerk whose LV carries the Gerüst (usually the façade's). */
  gewerk: string;
  fassaden: readonly Facade[];
  regeln?: ScaffoldingRules;
  /** Total standing time in weeks from the planner; beats the Bauzeit. */
  standzeitWochen?: number | null;
  bauzeit?: ConstructionTime | null;
  preise?: { geruest?: number | null; vorhaltung?: number | null };
}

export interface ScaffoldingResult extends OverarchingResult {
  flaechen: FacadeArea[];
  /** Σ over the façades with both dimensions; `null` when none has. */
  gesamtflaeche: number | null;
  /** Factors not applied, in words. */
  nichtAngewendet: string[];
}

/** Proposals for the Gerüst: area position (Grundstandzeit) and Vorhaltung beyond it. */
export function proposeScaffolding(
  e: ScaffoldingInput,
  options: { titel?: OverarchingTitle } = {},
): ScaffoldingResult {
  const title = options.titel ?? STANDARD_TITLE;
  const rules = e.regeln ?? defaultScaffoldingRules();
  const missing: MissingDetail[] = [];
  const warnings: Warning[] = [];
  const notApplied: string[] = [];
  const key = (kind: string) => `uebergeordnet:${slug(e.gewerk)}:geruest:${kind}`;

  const a = factor(rules.wandabstand, EXPECTED.wandabstand);
  const us = factor(rules.ueberstandSeitlich, EXPECTED.ueberstandSeitlich);
  const uo = factor(rules.ueberstandOben, EXPECTED.ueberstandOben);
  for (const f of [a, us, uo]) if (f.wert === null) notApplied.push(f.grund);

  const areas: FacadeArea[] = e.fassaden.map((f) => {
    if (f.laenge === null || f.hoehe === null) {
      const what = [f.laenge === null ? 'Länge' : null, f.hoehe === null ? 'Höhe' : null]
        .filter(Boolean)
        .join(' und ');
      return {
        fassade: f.fassade,
        flaeche: null,
        formel: `${f.fassade}: ${what} fehlt — keine Fläche`,
        ...(f.globalId ? { globalId: f.globalId } : {}),
      };
    }
    let l = f.laenge;
    let h = f.hoehe;
    const lParts = [`${count(f.laenge)} m Länge`];
    const hParts = [`${count(f.hoehe)} m Höhe`];
    if (a.wert !== null) {
      l += 2 * a.wert;
      lParts.push(`2 × ${count(a.wert)} m Wandabstand (${a.stand})`);
    }
    if (us.wert !== null) {
      l += 2 * us.wert;
      lParts.push(`2 × ${count(us.wert)} m Überstand seitlich (${us.stand})`);
    }
    if (uo.wert !== null) {
      h += uo.wert;
      hParts.push(`${count(uo.wert)} m Überstand oben (${uo.stand})`);
    }
    const area = round2(l * h);
    return {
      fassade: f.fassade,
      flaeche: area,
      formel: `${f.fassade} (${f.quelle}): (${lParts.join(' + ')}) × (${hParts.join(' + ')}) = ${count(area)} m²`,
      hoehe: h,
      ...(f.globalId ? { globalId: f.globalId } : {}),
    };
  });
  const withPart = areas.filter((f) => f.flaeche !== null);
  const without = areas.filter((f) => f.flaeche === null);
  const totalArea =
    withPart.length > 0 ? round2(withPart.reduce((s, f) => s + (f.flaeche as number), 0)) : null;
  const skipped = without.map((f) => f.formel);
  if (without.length > 0) {
    warnings.push({
      kind: 'geruest-fassade-ohne-mass',
      text: `${without.length} Fassade(n) ohne Länge oder Höhe: ${without.map((f) => f.fassade).join('; ')}.`,
      hint: 'Nicht in der Gerüstfläche; Maß eintragen oder Basismengen im Modell ergänzen.',
    });
  }
  const addition =
    notApplied.length > 0 ? ` Nicht angewendet: ${notApplied.join('; ')}.` : '';
  const areaFormula =
    withPart.length > 0
      ? `Gerüstfläche = Σ je Fassade (Länge + Zuschläge) × (Höhe + Zuschlag): ${withPart.map((f) => f.formel).join('; ')} → Summe ${count(totalArea as number)} m².${addition}`
      : `Keine Fassade mit Länge und Höhe.${addition}`;

  // Long-text lines: only what was set; a line without value is dropped and reported.
  const gz = factor(rules.grundstandzeit, EXPECTED.grundstandzeit);
  const rows: string[] = [];
  const leftOut: string[] = [];
  for (const k of [rules.geruestklasse, rules.breitenklasse]) {
    const z = classRow(k);
    if (z) rows.push(z);
    else leftOut.push(k.label);
  }
  if (gz.wert !== null) rows.push(`Grundstandzeit: ${count(gz.wert)} Wochen (${gz.stand})`);
  else leftOut.push('Grundstandzeit');
  if (leftOut.length > 0) {
    warnings.push({
      kind: 'geruest-zeile-weggelassen',
      text: `Gerüst („${e.gewerk}“): Zeile(n) ohne Wert weggelassen: ${leftOut.join(', ')}.`,
      hint: 'Planerangabe fehlt; die Zeile erscheint, sobald der Wert eingetragen ist.',
    });
  }

  const drafts: PositionDraft[] = [];
  if (totalArea === null) {
    const f = {
      position: key('flaeche'),
      feld: 'fassaden',
      grund: `Fassadengerüst („${e.gewerk}“): keine Fassade mit Länge und Höhe`,
    };
    missing.push(f);
    warnings.push(missingAsWarning(f, 'Position ohne Menge vorgeschlagen.'));
  }
  drafts.push({
    key: key('flaeche'),
    shortText: 'Fassadengerüst, Grundstandzeit',
    unit: 'm²',
    quantity: totalArea,
    unitPrice: e.preise?.geruest ?? null,
    formula: areaFormula,
    skipped,
    langtextZeilen: rows,
    // One breakdown row per façade, about a component — never under „Raum" (gbn/9).
    contributions: withPart.map(
      (f): Contribution => ({
        subjectKind: 'bauteil',
        roomId: f.globalId ?? f.fassade,
        roomName: f.fassade,
        storey: '',
        floorArea: null,
        perimeter: null,
        height: f.hoehe ?? null,
        effectiveHeight: f.hoehe ?? null,
        base: f.flaeche as number,
        deduction: 0,
        quantity: f.flaeche as number,
      }),
    ),
  });

  // Vorhaltung beyond the Grundstandzeit: area × (standing time − Grundstandzeit).
  const standingTime =
    e.standzeitWochen != null
      ? { wert: e.standzeitWochen, formel: `Standzeit ${count(e.standzeitWochen)} Wochen (Planer)` }
      : e.bauzeit
        ? { wert: e.bauzeit.wochen, formel: e.bauzeit.formel }
        : null;
  const provisionKey = key('vorhaltung');
  const provisionMissing = (field: string, reason: string) => {
    const f = {
      position: provisionKey,
      feld: field,
      grund: `Gerüstvorhaltung („${e.gewerk}“): ${reason}`,
    };
    missing.push(f);
    warnings.push(missingAsWarning(f, 'Position ohne Menge vorgeschlagen.'));
    drafts.push({
      key: provisionKey,
      shortText: 'Fassadengerüst, Vorhaltung über die Grundstandzeit',
      unit: 'm²Wo',
      quantity: null,
      unitPrice: e.preise?.vorhaltung ?? null,
      formula: `Menge fehlt: ${reason}.`,
      skipped: [reason],
    });
  };
  if (gz.wert === null) provisionMissing('grundstandzeit', gz.grund);
  else if (standingTime === null)
    provisionMissing('standzeit', 'Standzeit fehlt (keine Planerangabe, keine Bauzeit)');
  else if (totalArea === null) provisionMissing('fassaden', 'keine Gerüstfläche');
  else {
    const over = round2(standingTime.wert - gz.wert);
    if (over <= 0) {
      warnings.push({
        kind: 'geruest-keine-vorhaltung',
        text: `Gerüst („${e.gewerk}“): Standzeit ${count(standingTime.wert)} Wochen liegt in der Grundstandzeit ${count(gz.wert)} Wochen — keine Vorhaltung darüber, keine Position.`,
        hint: 'Ergebnis der Rechnung, kein fehlender Wert.',
      });
    } else {
      drafts.push({
        key: provisionKey,
        shortText: 'Fassadengerüst, Vorhaltung über die Grundstandzeit',
        unit: 'm²Wo',
        quantity: totalArea * over,
        unitPrice: e.preise?.vorhaltung ?? null,
        formula:
          `Gerüstfläche ${count(totalArea)} m² × (Standzeit ${count(standingTime.wert)} Wo − ` +
          `Grundstandzeit ${count(gz.wert)} Wo (${gz.stand})) = ${count(totalArea)} × ${count(over)} = ` +
          `${count(round2(totalArea * over))} m²Wo. Standzeit: ${standingTime.formel}.`,
      });
    }
  }
  return {
    ...result(e.gewerk, title, drafts, warnings, missing),
    flaechen: areas,
    gesamtflaeche: totalArea,
    nichtAngewendet: notApplied,
  };
}
