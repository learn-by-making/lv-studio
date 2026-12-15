import {
  hasOverride,
  isUnlocked,
  type OverridableField,
  type Position,
  readOz,
  value,
} from '@lv-studio/lv-model';
import {
  DRAFT_HINT,
  type ReimportDecision,
  PHASE_NAME,
  type ReimportOptions,
  DEFAULT_OPTIONS,
  type ReimportComparison,
  type ComparisonLine,
} from './types.js';

/**
 * Turning a comparison into changes — without writing the LV.
 *
 * `wendeAn` returns **operations** the app carries out through the paths that
 * already exist, and **conflicts** the planner decides:
 *
 * - quantity, short text, long text → `manuellerWert`: the app calls
 *   `setOverride(position, feld, wert, grund, am, id)` of `packages/core`,
 *   which keeps the original, the reason and the timestamp and writes the
 *   history line. Where the field already has a manual value, or is locked
 *   (a generated, traceable value), it is a `Konflikt` instead — never an
 *   overwrite.
 * - unit price → `preis`. `packages/core` has **no manual-value path for the
 *   price** (`OverridableField` is shortText/longText/quantity; a price is
 *   `Position.unitPrice` or `settings.prices`). The operation therefore carries
 *   `vorher`, `grund` and `am` itself for the app's log. A price the app
 *   reports as locked or manual (`preisSperren`) becomes a `Konflikt`.
 * - a row only in the file → `PositionsVorschlag` (the shape of
 *   `PositionProposal` in `packages/module-api`, copied structurally), and only
 *   when the row was accepted explicitly **and** „Texte" and „Mengen" are both
 *   ticked: a new position consists of text and quantity.
 *
 * The reason of every change is „Rückimport <Datei> (<Phase>)".
 */

/** A price the planner has fixed: the app knows, this package does not. */
export interface ReimportPriceLock {
  grund: string;
  am?: string;
}

export interface ApplyInput {
  lvPositionen: readonly Position[];
  vergleich: ReimportComparison;
  /** Ticks; missing ones fall back to `STANDARD_OPTIONEN` (prices only). */
  optionen?: Partial<ReimportOptions>;
  /** Per row id (`Vergleichszeile.id`). Default: `annehmen` for matched rows, `ablehnen` for rows only in the file. */
  entscheidungen?: Readonly<Record<string, ReimportDecision>>;
  /** ISO timestamp for every operation. Nothing here reads a clock. */
  jetzt: string;
  /** Position key → the price is locked or manual. */
  preisSperren?: Readonly<Record<string, ReimportPriceLock>>;
}

export type Operation =
  | {
      art: 'manuellerWert';
      zeilenId: string;
      positionKey: string;
      oz: string;
      feld: OverridableField;
      wert: string | number;
      vorher: string | number | null;
      grund: string;
      am: string;
    }
  | {
      art: 'preis';
      zeilenId: string;
      positionKey: string;
      oz: string;
      wert: number;
      vorher: number | null;
      grund: string;
      am: string;
    };

export type ConflictField = OverridableField | 'unitPrice';

export interface ReimportConflict {
  zeilenId: string;
  positionKey: string;
  oz: string;
  feld: ConflictField;
  dateiWert: string | number;
  lvWert: string | number | null;
  /** Why it is not applied, in German. */
  grund: string;
  /** The manual value standing in the way, where there is one. */
  manuell?: { grund: string; am: string };
}

/** Structural copy of `PositionProposal` (`packages/module-api`). */
export interface ReimportPositionProposal {
  key: string;
  titleKey: string;
  titleName: string;
  positionNumber: string;
  unit: string;
  shortText: string;
  longText: string;
  quantity: number;
  unitPrice: number | null;
  contributions: never[];
  skipped: string[];
  formula: string;
}

export interface NotApplied {
  zeilenId: string;
  oz: string;
  text: string;
}

export interface Application {
  grund: string;
  optionen: ReimportOptions;
  operationen: Operation[];
  konflikte: ReimportConflict[];
  neuePositionen: ReimportPositionProposal[];
  nichtAngewendet: NotApplied[];
  /** Bidder comments of accepted rows — for open points, never into the text. */
  bieterkommentare: { oz: string; text: string }[];
  hinweis: typeof DRAFT_HINT;
}

export const FIELD_NAME: Record<ConflictField, string> = {
  shortText: 'Kurztext',
  longText: 'Langtext',
  quantity: 'Menge',
  unitPrice: 'EP',
};

export function reimportReason(comparison: Pick<ReimportComparison, 'dateiName' | 'phase'>): string {
  return `Rückimport ${comparison.dateiName} (${PHASE_NAME[comparison.phase]})`;
}

export function defaultDecision(line: ComparisonLine): ReimportDecision {
  return line.art === 'beide' && line.zuordnung?.bestaetigt !== false ? 'annehmen' : 'ablehnen';
}

function fileValueOf(line: ComparisonLine, field: OverridableField): string | number | null {
  if (field === 'quantity') return line.menge.nachher;
  if (field === 'shortText') return line.kurztext.nachher;
  return line.langtext.nachher;
}

function changed(line: ComparisonLine, field: OverridableField): boolean {
  if (field === 'quantity') return line.menge.geaendert;
  if (field === 'shortText') return line.kurztext.geaendert;
  return line.langtext.geaendert;
}

export function apply(input: ApplyInput): Application {
  const options: ReimportOptions = { ...DEFAULT_OPTIONS, ...(input.optionen ?? {}) };
  const reason = reimportReason(input.vergleich);
  const at = input.jetzt;
  const byKey = new Map(input.lvPositionen.map((p) => [p.key, p]));
  const out: Application = {
    grund: reason,
    optionen: options,
    operationen: [],
    konflikte: [],
    neuePositionen: [],
    nichtAngewendet: [],
    bieterkommentare: [],
    hinweis: DRAFT_HINT,
  };
  const notMatching = (line: ComparisonLine, text: string) =>
    out.nichtAngewendet.push({ zeilenId: line.id, oz: line.oz, text });

  for (const line of input.vergleich.zeilen) {
    if (line.art === 'nurLv') continue;
    const decision = input.entscheidungen?.[line.id] ?? defaultDecision(line);
    if (decision === 'ablehnen') {
      if (line.art === 'nurDatei') notMatching(line, 'Nur in der Datei — nicht angenommen.');
      else if (hasChange(line, options)) notMatching(line, 'Zeile abgelehnt.');
      continue;
    }
    if (line.bieterkommentar)
      out.bieterkommentare.push({ oz: line.oz, text: line.bieterkommentar });

    if (line.art === 'nurDatei') {
      newPosition(line, options, reason, out, notMatching);
      continue;
    }

    if (line.zuordnung?.bestaetigt === false) {
      // A proposed pair is never applied, not even when ticked: confirming it is its own act.
      notMatching(line, `Zuordnung nur vorgeschlagen (${line.zuordnung.grund}) — erst bestätigen.`);
      continue;
    }
    const position = line.positionKey ? byKey.get(line.positionKey) : undefined;
    if (!position) {
      notMatching(line, 'Position nicht mehr im LV.');
      continue;
    }
    const unitDiffers = line.einheit.geaendert;

    if (options.preise && line.ep.geaendert) {
      const fileUnitPrice = line.ep.nachher;
      const lock = input.preisSperren?.[position.key];
      if (fileUnitPrice === null) notMatching(line, 'EP: Datei ohne Preis — eigener Preis bleibt.');
      else if (unitDiffers) notMatching(line, 'EP: Einheit abweichend — Preis nicht übernommen.');
      else if (lock) {
        out.konflikte.push({
          zeilenId: line.id,
          positionKey: position.key,
          oz: position.oz,
          feld: 'unitPrice',
          dateiWert: fileUnitPrice,
          lvWert: position.unitPrice,
          grund: 'Der EP ist gesperrt bzw. von Hand gesetzt — der Planer entscheidet.',
          manuell: { grund: lock.grund, am: lock.am ?? '' },
        });
      } else {
        out.operationen.push({
          art: 'preis',
          zeilenId: line.id,
          positionKey: position.key,
          oz: position.oz,
          wert: fileUnitPrice,
          vorher: position.unitPrice,
          grund: reason,
          am: at,
        });
      }
    }

    const fields: OverridableField[] = [];
    if (options.mengen) fields.push('quantity');
    if (options.texte) fields.push('shortText', 'longText');
    for (const field of fields) {
      if (!changed(line, field)) continue;
      const fileValue = fileValueOf(line, field);
      if (fileValue === null) {
        notMatching(line, `${FIELD_NAME[field]}: fehlt in der Datei — nicht übernommen.`);
        continue;
      }
      if (field === 'quantity' && unitDiffers) {
        notMatching(line, 'Menge: Einheit abweichend — nicht übernommen.');
        continue;
      }
      const now = value(position, field);
      if (hasOverride(position, field)) {
        const o = position.overrides[field]!;
        out.konflikte.push({
          zeilenId: line.id,
          positionKey: position.key,
          oz: position.oz,
          feld: field,
          dateiWert: fileValue,
          lvWert: now,
          grund: `${FIELD_NAME[field]} hat einen manuellen Wert — der Planer entscheidet.`,
          manuell: { grund: o.reason, am: o.date },
        });
        continue;
      }
      if (!isUnlocked(position, field)) {
        out.konflikte.push({
          zeilenId: line.id,
          positionKey: position.key,
          oz: position.oz,
          feld: field,
          dateiWert: fileValue,
          lvWert: now,
          grund: `${FIELD_NAME[field]} ist aus der Quelle berechnet und gesperrt — der Planer entscheidet.`,
        });
        continue;
      }
      out.operationen.push({
        art: 'manuellerWert',
        zeilenId: line.id,
        positionKey: position.key,
        oz: position.oz,
        feld: field,
        wert: fileValue,
        vorher: now,
        grund: reason,
        am: at,
      });
    }
  }
  return out;
}

function hasChange(line: ComparisonLine, o: ReimportOptions): boolean {
  return (
    (o.preise && line.ep.geaendert) ||
    (o.mengen && line.menge.geaendert) ||
    (o.texte && (line.kurztext.geaendert || line.langtext.geaendert))
  );
}

function newPosition(
  line: ComparisonLine,
  options: ReimportOptions,
  reason: string,
  out: Application,
  notMatching: (z: ComparisonLine, t: string) => void,
): void {
  if (!options.texte || !options.mengen) {
    notMatching(line, 'Neue Position braucht „Texte“ und „Mengen“ — nicht vorgeschlagen.');
    return;
  }
  if (line.menge.nachher === null) {
    notMatching(line, 'Neue Position ohne Menge — nicht vorgeschlagen.');
    return;
  }
  // The whole key of its Gliederungspunkt (GL.6): one to four levels, as the file's OZ has them.
  const parts = readOz(line.oz);
  if (!parts) {
    notMatching(line, `OZ „${line.oz}“ nicht lesbar — nicht vorgeschlagen.`);
    return;
  }
  out.neuePositionen.push({
    key: `rueckimport:${line.oz}`,
    titleKey: parts.title,
    titleName: parts.title,
    positionNumber: parts.position,
    unit: line.einheit.nachher,
    shortText: line.kurztext.nachher,
    longText: line.langtext.nachher,
    quantity: line.menge.nachher,
    unitPrice: options.preise ? line.ep.nachher : null,
    contributions: [],
    skipped: [],
    formula: `${reason}: Position nur in der Datei, Menge aus der Datei`,
  });
}
