import type { ConfirmableValue, Warning } from '@lv-studio/module-api';
import {
  result,
  type MissingDetail,
  missingAsWarning,
  type PositionDraft,
  STANDARD_TITLE,
  slug,
  type OverarchingTitle,
  type OverarchingResult,
  count,
} from './shared.js';

/**
 * Planungs- und Stundenlohnleistungen (Spur 06).
 *
 * Hours per Lohngruppe/Qualifikation, Zulagen and material at cost are the
 * planner's values; Werk- and Montageplanung are pauschal positions. Prices
 * stay empty unless given — a Stundenverrechnungssatz is the bidder's number,
 * and an estimate would have to say so.
 */

export interface WageRow {
  /** „Facharbeiter", „Helfer", „Polier" or the office's own Lohngruppe. */
  qualifikation: string;
  /** Hours (planner value); `null` = not given → „Menge fehlt". */
  stunden: number | null;
  preis?: number | null;
}

export interface AddOn {
  bezeichnung: string;
  /** Unit as the planner names it, e.g. `h`. */
  einheit: string;
  menge: number | null;
  preis?: number | null;
}

export interface HourlyRateInput {
  gewerk: string;
  lohn?: readonly WageRow[];
  zulagen?: readonly AddOn[];
  /**
   * Material at cost (nach Nachweis zum Einstandspreis). `zuschlag` is the
   * planner's percentage; `null` = not stated and not written into the text.
   */
  material?: { betrag?: number | null; zuschlag?: ConfirmableValue } | null;
  /** Planungsleistungen as pauschal positions, e.g. Werkplanung, Montageplanung. */
  planung?: readonly { leistung: string; preis?: number | null }[];
}

/** The three common Qualifikationen with hours empty — the planner fills them in. */
export function defaultWageRows(): WageRow[] {
  return ['Facharbeiter', 'Helfer', 'Polier'].map((qualification) => ({
    qualifikation: qualification,
    stunden: null,
  }));
}

/** Werk- und Montageplanung, pauschal, without price. */
export function defaultPlanning(): { leistung: string; preis: null }[] {
  return [
    { leistung: 'Werkplanung', preis: null },
    { leistung: 'Montageplanung', preis: null },
  ];
}

/** Proposals for Stundenlohn and Planungsleistungen of one Gewerk. */
export function proposeHourlyRate(
  e: HourlyRateInput,
  options: { titel?: OverarchingTitle } = {},
): OverarchingResult {
  const title = options.titel ?? STANDARD_TITLE;
  const g = slug(e.gewerk);
  const drafts: PositionDraft[] = [];
  const missing: MissingDetail[] = [];
  const warnings: Warning[] = [];
  const keys = new Set<string>();
  const unique = (k: string): string => {
    if (keys.has(k)) throw new Error(`Doppelte Angabe: ${k}`);
    keys.add(k);
    return k;
  };
  const quantityMissing = (key: string, field: string, short: string, reason: string) => {
    const f = { position: key, feld: field, grund: `${short} („${e.gewerk}“): ${reason}` };
    missing.push(f);
    warnings.push(missingAsWarning(f, 'Position ohne Menge vorgeschlagen; Stunden eintragen.'));
  };

  for (const z of e.lohn ?? []) {
    const key = unique(`uebergeordnet:${g}:stundenlohn:${slug(z.qualifikation)}`);
    const short = `Stundenlohnarbeiten ${z.qualifikation}`;
    if (z.stunden === null) quantityMissing(key, 'stunden', short, 'Stunden nicht angegeben');
    drafts.push({
      key,
      shortText: short,
      unit: 'h',
      quantity: z.stunden,
      unitPrice: z.preis ?? null,
      formula:
        z.stunden === null
          ? 'Menge fehlt: Stunden nicht angegeben.'
          : `${count(z.stunden)} h ${z.qualifikation} (Planer)`,
      ...(z.stunden === null ? { skipped: ['Stunden nicht angegeben'] } : {}),
    });
  }
  for (const z of e.zulagen ?? []) {
    const key = unique(`uebergeordnet:${g}:zulage:${slug(z.bezeichnung)}`);
    const short = `Zulage ${z.bezeichnung}`;
    if (z.menge === null) quantityMissing(key, 'menge', short, 'Menge nicht angegeben');
    drafts.push({
      key,
      shortText: short,
      unit: z.einheit,
      quantity: z.menge,
      unitPrice: z.preis ?? null,
      formula:
        z.menge === null
          ? 'Menge fehlt: Menge nicht angegeben.'
          : `${count(z.menge)} ${z.einheit} (Planer)`,
      ...(z.menge === null ? { skipped: ['Menge nicht angegeben'] } : {}),
    });
  }
  if (e.material) {
    const surcharge = e.material.zuschlag;
    const rows: string[] = [];
    if (surcharge && surcharge.value !== null && surcharge.unit === '%') {
      rows.push(
        `Zuschlag auf den Einstandspreis: ${count(surcharge.value)} % (${surcharge.confirmed ? 'bestätigt' : 'vom Planer zu bestätigen'})`,
      );
    } else {
      warnings.push({
        kind: 'stundenlohn-zeile-weggelassen',
        text: `Material („${e.gewerk}“): Zuschlag ${surcharge && surcharge.value !== null ? `in „${surcharge.unit}“ statt % — nicht angewendet` : 'nicht gesetzt'}; Zeile weggelassen.`,
        hint: 'Der Zuschlag ist eine Planerangabe in %.',
      });
    }
    drafts.push({
      key: unique(`uebergeordnet:${g}:material`),
      shortText: 'Material nach Nachweis zum Einstandspreis',
      unit: 'psch',
      quantity: 1,
      unitPrice: e.material.betrag ?? null,
      formula: 'pauschal = 1; abgerechnet nach Nachweis',
      langtextZeilen: rows,
    });
  }
  for (const p of e.planung ?? []) {
    drafts.push({
      key: unique(`uebergeordnet:${g}:planung:${slug(p.leistung)}`),
      shortText: p.leistung,
      unit: 'psch',
      quantity: 1,
      unitPrice: p.preis ?? null,
      formula: 'pauschal = 1',
    });
  }
  return result(e.gewerk, title, drafts, warnings, missing);
}
