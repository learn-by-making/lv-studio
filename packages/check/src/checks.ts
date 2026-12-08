import {
  type Contribution,
  fmt,
  hasQuantityAndPrice,
  isLumpSumOverRooms,
  type Position,
  quantityMissing,
  quantityOf,
  round2,
  type Title,
} from '@lv-studio/lv-model';
import { type CheckId, type Finding, sortFindings } from './finding.js';
import { type CheckRules, defaultCheckRules } from './rules.js';
import {
  checkWithoutUnit,
  checkWithoutShortText,
  checkOzDuplicate,
  checkOzGap,
  checkEmptyTitle,
} from './structure.js';

/**
 * The quantity checks.
 *
 * Everything here reads `Position` and `Contribution` and returns `Finding[]`.
 * No position is touched. That is not a stylistic preference: a check that can
 * also change a number is a second place where a figure can move, and then
 * „the check ran and the quantity is different" becomes a sentence nobody can
 * resolve. The same reason selection lives in one place and evaluation in
 * another.
 *
 * Every check is written to **fail quietly rather than guess**. A missing
 * threshold means the check is not applied; a missing floor area means that row
 * is not comparable; too few comparable rooms means no outlier verdict at all.
 * A check that produces a finding from thin data is worse than one that says
 * nothing, because the planner stops reading the list.
 */

export interface CheckInput {
  positions: readonly Position[];
  rules?: CheckRules;
  /**
   * The LV's titles. Only the „Titel ohne Positionen" check needs them —
   * positions alone cannot show a title that holds none — and without them
   * that check is reported as not run, never as passed.
   */
  titles?: readonly Title[];
}

function evidence(label: string, value: string) {
  return { label, value };
}

/** Only rows about rooms are comparable; a door is not a room. */
function roomRows(position: Position): Contribution[] {
  return position.contributions.filter((row) => row.subjectKind === 'raum');
}

/**
 * Is this a quantity derived from the room perimeter?
 *
 * Asked of the numbers rather than of the formula text. A wall quantity sits at
 * or below `Umfang × wirksame Höhe` and is not simply the floor area again; a
 * ceiling quantity *is* the floor area. Reading that off the rows means a
 * module that words its formula differently is still checked, and rewording a
 * formula cannot quietly switch a check off.
 */
export function perimeterBased(rows: readonly Contribution[]): boolean {
  let envelope = 0;
  let floor = 0;
  let total = 0;
  for (const row of rows) {
    const height = row.effectiveHeight ?? row.height;
    if (row.perimeter == null || height == null || row.floorArea == null) return false;
    envelope += row.perimeter * height;
    floor += row.floorArea;
    total += row.quantity;
  }
  if (envelope <= 0 || total <= 0 || floor <= 0) return false;
  return total <= envelope * 1.02 && Math.abs(total - floor) > floor * 0.02;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/* ------------------------------------------------------------------ *
 * 1. A quantity nobody can trace.
 * ------------------------------------------------------------------ */

/**
 * Every quantity keeps its contributing rooms and a formula. A **generated**
 * position with neither is a number the module should have explained — the
 * LV contradicts its own promise, so it is a `fehler`, one per position.
 *
 * A **hand or imported** position (`manual: true` — typed, or brought in by a
 * GAEB file) without a calculation is not a contradiction: the file never had
 * one. Reporting each as „Widerspruch" would bury the real findings of a
 * foreign LV under one identical line per position. It is still not allowed to be invisible,
 * so it is said **once per LV** as a `hinweis` with the count and the first OZ.
 */
export function checkWithoutSource(positions: readonly Position[]): Finding[] {
  const out: Finding[] = [];
  const withoutCalculationPath: Position[] = [];
  for (const position of positions) {
    if (position.flags.isRemoved) continue;
    if (position.contributions.length > 0) continue;
    if (position.formula.trim() !== '') continue;

    if (position.manual === true) {
      withoutCalculationPath.push(position);
      continue;
    }
    out.push({
      id: `ohneQuelle:${position.key}`,
      check: 'ohneQuelle',
      severity: 'fehler',
      text: `Menge ohne Herkunft: ${position.oz}`,
      hint: 'Die Position hat weder beitragende Räume noch einen Rechenweg. Sie lässt sich im Nachweis nicht belegen — Quelle ergänzen oder Position aus einer Liste erzeugen.',
      at: { positionKey: position.key, oz: position.oz },
      evidence: [
        evidence('Menge', `${fmt(quantityOf(position))} ${position.unit}`),
        evidence('Herkunft', 'erzeugt'),
      ],
    });
  }
  const first = withoutCalculationPath[0];
  if (first) {
    const n = withoutCalculationPath.length;
    const examples = withoutCalculationPath.slice(0, 5).map((p) => p.oz);
    out.push({
      id: 'ohneQuelle:importiert',
      check: 'ohneQuelle',
      severity: 'hinweis',
      text: `${n} ${n === 1 ? 'Position' : 'Positionen'} ohne Rechenweg (importiert)`,
      hint: 'Von Hand angelegt oder aus einer GAEB-Datei übernommen: die Menge ist eine Angabe, kein Rechenweg. Für den Nachweis eine Quelle ergänzen, wo es darauf ankommt.',
      at: { positionKey: first.key, oz: first.oz },
      evidence: [
        evidence('Anzahl', String(n)),
        evidence('OZ', n > examples.length ? `${examples.join(', ')} …` : examples.join(', ')),
      ],
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 2. A zero that is not a lump sum.
 * ------------------------------------------------------------------ */

/**
 * Zero is almost never a tender quantity. It is a missing input that got
 * through — and it is dangerous precisely because it adds up correctly.
 *
 * `pauschal` is excluded: its quantity is 1 by definition and never zero, so a
 * zero there would mean something else entirely.
 */
export function checkZeroQuantity(positions: readonly Position[]): Finding[] {
  const out: Finding[] = [];
  for (const position of positions) {
    if (position.flags.isRemoved) continue;
    // `pauschal` is 1 by definition, so a zero there would mean something else
    // entirely and is not this check's business.
    if (isLumpSumOverRooms(position)) continue;
    // An Ausführungsbeschreibung or a text element has no quantity at all.
    if (!hasQuantityAndPrice(position)) continue;
    if (quantityOf(position) !== 0) continue;
    // An imported position whose file had no quantity: no rows, and the
    // reason in `skipped`. The 0 is the data model's placeholder, not a
    // quantity, and the finding must not call it one. The same for any
    // quantity marked missing (`quantityMissing`): a missing
    // quantity is missing, never „Menge 0“.
    const missing =
      quantityMissing(position) ||
      (position.manual === true &&
        position.contributions.length === 0 &&
        position.skipped.length > 0 &&
        position.overrides.quantity === undefined);

    out.push({
      id: `nullmenge:${position.key}`,
      check: 'nullmenge',
      severity: 'auffaellig',
      text: missing ? `Menge fehlt: ${position.oz}` : `Menge 0: ${position.oz}`,
      hint: missing
        ? 'Die Menge ist nicht gesetzt — bitte eintragen; bis dahin rechnet die Position mit nichts.'
        : `Eine Nullmenge rechnet sich sauber und beschreibt nichts. ${
            position.skipped.length > 0
              ? 'Alle beitragenden Räume wurden übersprungen — siehe Gründe.'
              : 'Entweder fehlt die Eingangsgröße, oder die Position gehört nicht ins LV.'
          }`,
      at: { positionKey: position.key, oz: position.oz },
      // A missing quantity is a missing value, said once in „Hinweise“, not a task.
      ...(missing ? { role: 'fehlt' as const, missing: 'menge' as const } : {}),
      evidence: [
        evidence('Menge', missing ? 'nicht gesetzt' : `0 ${position.unit}`),
        evidence('Beitragende Räume', String(position.contributions.length)),
        evidence(
          'Übersprungen',
          position.skipped.length === 0 ? 'keine' : position.skipped.join(', '),
        ),
      ],
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 3. Deductions eating the quantity.
 * ------------------------------------------------------------------ */

export function checkDeductionShare(positions: readonly Position[], rules: CheckRules): Finding[] {
  const limit = rules.deductionShareMax.value;
  if (limit == null) return [];

  const out: Finding[] = [];
  for (const position of positions) {
    if (position.flags.isRemoved) continue;
    for (const row of roomRows(position)) {
      if (row.base <= 0 || row.deduction <= 0) continue;
      const share = (row.deduction / row.base) * 100;
      if (share <= limit) continue;

      out.push({
        id: `abzugsanteil:${position.key}:${row.roomId}`,
        check: 'abzugsanteil',
        severity: 'auffaellig',
        text: `Abzüge ${fmt(round2(share))} % in ${row.roomId}: ${position.oz}`,
        hint: 'Meist steht eine Öffnungsfläche in der falschen Einheit, oder eine Tür ist doppelt erfasst. Die Aufgliederung zeigt, welche Öffnung es ist.',
        at: { positionKey: position.key, oz: position.oz, roomId: row.roomId },
        evidence: [
          evidence('Brutto', `${fmt(row.base)} ${position.unit}`),
          evidence('Abzug', `${fmt(row.deduction)} ${position.unit}`),
          evidence('Bleibt', `${fmt(row.quantity)} ${position.unit}`),
          evidence('Grenzwert', `${fmt(limit)} %`),
        ],
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 4. Wall area against floor area, per room.
 * ------------------------------------------------------------------ */

/**
 * The ratio a planner checks by eye in every room book: how much wall is there
 * per square metre of floor?
 *
 * Computed from the contribution's own `floorArea`, not from another position,
 * so the two numbers are certainly about the same room. A row without a floor
 * area is skipped — it is not comparable, and a ratio against a missing value
 * would be a verdict about nothing.
 */
export function checkRatio(positions: readonly Position[], rules: CheckRules): Finding[] {
  const low = rules.wallToFloorMin.value;
  const high = rules.wallToFloorMax.value;
  if (low == null && high == null) return [];

  const out: Finding[] = [];
  for (const position of positions) {
    if (position.flags.isRemoved) continue;
    if (position.unit !== 'm²') continue;
    if (!perimeterBased(roomRows(position))) continue;

    for (const row of roomRows(position)) {
      if (row.floorArea == null || row.floorArea <= 0 || row.quantity <= 0) continue;
      const ratio = row.quantity / row.floorArea;
      const tooHigh = high != null && ratio > high;
      // The lower bound only where the quantity covers at least the room's
      // full height. Tiles to 2,00 m in a large room are legitimately below
      // any sensible wall-to-floor band, and flagging them would be the kind
      // of false positive that gets a whole check switched off.
      const fullHeight =
        row.height != null && row.effectiveHeight != null && row.effectiveHeight >= row.height;
      const tooLow = low != null && fullHeight && ratio < low;
      if (!tooHigh && !tooLow) continue;

      out.push({
        id: `verhaeltnis:${position.key}:${row.roomId}`,
        check: 'verhaeltnis',
        severity: 'auffaellig',
        text: `Wand zu Boden ${fmt(round2(ratio))} in ${row.roomId}: ${position.oz}`,
        hint: tooHigh
          ? 'Der Raum ist sehr hoch oder sehr schmal. Bei Treppenhäusern und Schächten normal — sonst Höhe und Umfang prüfen.'
          : 'Weniger Wand als Boden heißt meist, dass die Höhe oder ein Teil des Umfangs fehlt.',
        at: { positionKey: position.key, oz: position.oz, roomId: row.roomId },
        evidence: [
          evidence('Wandfläche', `${fmt(row.quantity)} m²`),
          evidence('Bodenfläche', `${fmt(row.floorArea)} m²`),
          evidence(
            'Wirksame Höhe',
            row.effectiveHeight == null ? '—' : `${fmt(row.effectiveHeight)} m`,
          ),
          evidence('Verhältnis', fmt(round2(ratio))),
          evidence('Band', `${low == null ? '—' : fmt(low)} bis ${high == null ? '—' : fmt(high)}`),
        ],
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 5. Outliers against comparable rooms.
 * ------------------------------------------------------------------ */

/**
 * Quantity per m² of floor, compared within one position.
 *
 * The median rather than the mean, because the outlier itself would drag a mean
 * towards itself and hide. And no verdict at all below `outlierMinRooms`: with
 * three rooms each one is the other two's outlier, which is noise dressed as a
 * finding.
 */
export function checkOutlier(positions: readonly Position[], rules: CheckRules): Finding[] {
  const factor = rules.outlierFactor.value;
  const minimum = rules.outlierMinRooms.value;
  if (factor == null || minimum == null) return [];

  const out: Finding[] = [];
  for (const position of positions) {
    if (position.flags.isRemoved) continue;
    if (isLumpSumOverRooms(position)) continue;

    const comparable = roomRows(position).filter(
      (row) => row.floorArea != null && row.floorArea > 0 && row.quantity > 0,
    );
    if (comparable.length < minimum) continue;

    const perArea = comparable.map((row) => row.quantity / (row.floorArea as number));
    const middle = median(perArea);
    if (middle <= 0) continue;

    comparable.forEach((row, index) => {
      const value = perArea[index] as number;
      const deviation = value > middle ? value / middle : middle / value;
      if (deviation < factor) return;

      out.push({
        id: `ausreisser:${position.key}:${row.roomId}`,
        check: 'ausreisser',
        severity: 'hinweis',
        text: `${row.roomId} weicht ${fmt(round2(deviation))}-fach vom Median ab: ${position.oz}`,
        hint: 'Gegenüber den anderen Räumen derselben Position auffällig. Kann stimmen — ein Saal unter Büros ist nun einmal anders — aber es lohnt der Blick.',
        at: { positionKey: position.key, oz: position.oz, roomId: row.roomId },
        evidence: [
          evidence('Dieser Raum', `${fmt(round2(value))} ${position.unit}/m²`),
          evidence('Median', `${fmt(round2(middle))} ${position.unit}/m²`),
          evidence('Vergleichsräume', String(comparable.length)),
          evidence('Grenzwert', `${fmt(factor)}-fach`),
        ],
      });
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 6. A relation an override broke.
 * ------------------------------------------------------------------ */

/**
 * A stated relation between two quantities of the same subject.
 *
 * This is the check that manual values make necessary. The generator computes
 * a wall area *as* perimeter × height, so the relation holds by construction —
 * right up to the moment somebody overrides the quantity. After that the LV
 * contains a number that contradicts its own calculation path, which is a
 * contradiction and not a matter of taste: `fehler`.
 *
 * `tolerance` is generous on purpose. The point is to catch a decimal place or
 * a transposed digit, not to re-derive the quantity.
 */
/**
 * A geometric envelope a quantity cannot exceed.
 *
 * Not „the quantity equals this" — deductions only ever reduce it, so equality
 * would be wrong for every room with a door in it. What is certain is the
 * bound: a wall area cannot be larger than its perimeter times its height, and
 * a skirting cannot be longer than the perimeter it runs along. That is
 * geometry, with no standard involved and nothing to confirm.
 *
 * The relation is only held to be **in force** when the generated quantity
 * itself respects it. That is what makes this safe without reading the formula
 * text: the generator's own output says whether this position is the kind of
 * quantity the envelope describes.
 */
export interface QuantityEnvelope {
  id: string;
  /** What it bounds, in words, for the finding. */
  text: string;
  /** Applies to positions in this unit. */
  unit: string;
  /** The largest value this row could have, or `null` if not derivable. */
  limit: (row: Contribution) => number | null;
  /** Accepted slack, as a share. Catches a decimal place, not a rounding. */
  tolerance: number;
}

export function roomEnvelopes(): QuantityEnvelope[] {
  return [
    {
      id: 'wandflaeche',
      text: 'Eine Wandfläche kann nicht größer sein als Umfang × wirksame Höhe',
      unit: 'm²',
      limit: (row) => {
        const height = row.effectiveHeight ?? row.height;
        if (row.perimeter == null || height == null) return null;
        return row.perimeter * height;
      },
      tolerance: 0.02,
    },
    {
      id: 'sockel',
      text: 'Eine Sockellänge kann nicht länger sein als der Umfang',
      unit: 'm',
      limit: (row) => row.perimeter,
      tolerance: 0.02,
    },
  ];
}

/**
 * The check that manual values make necessary.
 *
 * The generator stays inside every envelope by construction, right up to the
 * moment somebody overrides the quantity. After that the LV can contain a
 * number that contradicts its own calculation path — a contradiction, not a
 * matter of taste, so `fehler`.
 */
export function checkRelation(
  positions: readonly Position[],
  envelopes: readonly QuantityEnvelope[] = roomEnvelopes(),
): Finding[] {
  const out: Finding[] = [];
  for (const position of positions) {
    if (position.flags.isRemoved) continue;
    // Only overridden quantities: where nothing was overridden the envelope
    // holds by construction, and a check that can never fail is noise.
    if (position.overrides.quantity === undefined) continue;

    for (const envelope of envelopes) {
      if (position.unit !== envelope.unit) continue;

      let limit = 0;
      let derivable = false;
      for (const row of roomRows(position)) {
        const value = envelope.limit(row);
        if (value == null) continue;
        derivable = true;
        limit += value;
      }
      if (!derivable || limit <= 0) continue;

      // Was this position ever the kind of quantity the envelope describes?
      // The generator's own number answers that — no formula text needed.
      const generated = position.source.quantity;
      if (generated > limit * (1 + envelope.tolerance)) continue;

      const actual = quantityOf(position);
      if (actual <= limit * (1 + envelope.tolerance)) continue;

      out.push({
        id: `relation:${position.key}:${envelope.id}`,
        check: 'relation',
        severity: 'fehler',
        text: `Manuelle Menge übersteigt das Mögliche: ${position.oz}`,
        hint: `${envelope.text}. Die eingetragene Menge liegt darüber — entweder ist sie falsch, oder sie beschreibt etwas anderes als diese Position.`,
        at: { positionKey: position.key, oz: position.oz },
        evidence: [
          evidence('Eingetragen', `${fmt(actual)} ${position.unit}`),
          evidence('Geometrisch höchstens', `${fmt(round2(limit))} ${position.unit}`),
          evidence('Gerechnet war', `${fmt(generated)} ${position.unit}`),
          evidence('Begründung', String(position.overrides.quantity?.reason ?? '—')),
        ],
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * All of them.
 * ------------------------------------------------------------------ */

export interface CheckResult {
  findings: Finding[];
  /** Which checks ran, so „nichts gefunden" can be told from „nicht geprüft". */
  ran: CheckId[];
  /** Checks whose threshold is empty, with the reason, in the planner's words. */
  notRun: { check: CheckId; reason: string }[];
}

/**
 * Run every check and report what ran.
 *
 * `ran` and `notRun` are as important as the findings. „Keine Auffälligkeiten"
 * means something entirely different depending on whether the outlier check
 * was applied or switched off, and a result that cannot tell the two apart is
 * the kind that gets trusted wrongly.
 */
export function runChecks(input: CheckInput): CheckResult {
  // Merged over the defaults: a rule set saved before a check existed has no
  // entry for it, and a missing entry must not crash the run. A rule the
  // caller set to `null` stays switched off.
  const rules: CheckRules = { ...defaultCheckRules(), ...input.rules };
  const positions = input.positions;

  const findings = [
    ...checkWithoutSource(positions),
    ...checkZeroQuantity(positions),
    ...checkDeductionShare(positions, rules),
    ...checkRatio(positions, rules),
    ...checkOutlier(positions, rules),
    ...checkRelation(positions),
    ...checkOzDuplicate(positions, rules),
    ...checkOzGap(positions, rules),
    ...(input.titles ? checkEmptyTitle(positions, input.titles, rules) : []),
    ...checkWithoutShortText(positions, rules),
    ...checkWithoutUnit(positions, rules),
  ];

  const ran: CheckId[] = ['ohneQuelle', 'nullmenge', 'relation'];
  const notRun: { check: CheckId; reason: string }[] = [];

  if (rules.deductionShareMax.value == null) {
    notRun.push({ check: 'abzugsanteil', reason: 'Kein Grenzwert für den Abzugsanteil gesetzt.' });
  } else {
    ran.push('abzugsanteil');
  }

  if (rules.wallToFloorMin.value == null && rules.wallToFloorMax.value == null) {
    notRun.push({ check: 'verhaeltnis', reason: 'Kein Band für Wand zu Boden gesetzt.' });
  } else {
    ran.push('verhaeltnis');
  }

  if (rules.outlierFactor.value == null || rules.outlierMinRooms.value == null) {
    notRun.push({
      check: 'ausreisser',
      reason: 'Kein Grenzwert oder keine Mindestanzahl Vergleichsräume gesetzt.',
    });
  } else {
    ran.push('ausreisser');
  }

  const switched: [CheckId, keyof CheckRules, string][] = [
    ['ozDoppelt', 'ozDuplicate', 'Prüfung auf doppelte OZ ist ausgeschaltet.'],
    ['ozLuecke', 'ozStepMajority', 'Kein Anteil gesetzt, ab dem eine Schrittweite gilt.'],
    ['titelLeer', 'titleMinPositions', 'Keine Mindestanzahl Positionen je Titel gesetzt.'],
    ['ohneKurztext', 'shortTextMinLength', 'Keine Mindestlänge für den Kurztext gesetzt.'],
    ['ohneEinheit', 'unitRequired', 'Prüfung auf fehlende Einheit ist ausgeschaltet.'],
  ];
  for (const [check, rule, reason] of switched) {
    if (rules[rule].value == null) notRun.push({ check, reason });
    else if (check === 'titelLeer' && !input.titles)
      notRun.push({ check, reason: 'Keine Titelliste übergeben — leere Titel nicht geprüft.' });
    else ran.push(check);
  }

  return { findings: sortFindings(findings), ran, notRun };
}
