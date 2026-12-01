import type { ConfirmableValue } from '@lv-studio/module-api';

/**
 * Deduction rules for surface trades.
 *
 * IMPORTANT — read before changing a number here.
 *
 * These values orient on VOB part C (ATV) but they are NOT verified normative
 * values, and this file must never present them as such. Every one of them
 * carries `source: 'vorbelegt'`, which the UI shows — a number with a DIN
 * reference beside it and a number taken out of that DIN are different things,
 * and only the planner can tell them apart if the app says which it is. Every entry ships with
 * `confirmed: false` and the UI marks it "vom Planer zu bestätigen" until the
 * planner confirms it for their project. If you are tempted to look up the
 * "right" value and set `confirmed: true` here: don't. The planner confirms per
 * project, not the code, and the ATV texts are not something to guess at.
 */

export type RuleKey =
  | 'plasterMinOpening'
  | 'plasterCeilingAllowance'
  | 'tileMinOpening'
  | 'tileHeight'
  | 'tileSkirtingPerDoor'
  | 'screedMinOpening'
  | 'screedThickness'
  | 'paintMinOpening'
  | 'paintRevealMinDepth'
  | 'floorMinOpening'
  | 'floorSkirtingPerDoor'
  | 'skirtingFrameAllowance'
  | 'floorFixtureMinArea'
  | 'paintFixtureMinArea';

export type TradeKey = 'plaster' | 'tile' | 'screed' | 'paint' | 'floorCovering';

export interface Trade {
  key: TradeKey;
  /** German label — the trade names are domain vocabulary, not UI copy. */
  label: string;
  /** The ATV this trade orients on. Informational. */
  reference: string;
  rules: readonly RuleKey[];
}

export const TRADES: readonly Trade[] = [
  {
    key: 'plaster',
    label: 'Putz',
    reference: 'DIN 18350',
    rules: ['plasterMinOpening', 'plasterCeilingAllowance'],
  },
  {
    key: 'tile',
    label: 'Fliesen',
    reference: 'DIN 18352',
    rules: ['tileMinOpening', 'tileHeight', 'tileSkirtingPerDoor'],
  },
  {
    key: 'screed',
    label: 'Estrich',
    reference: 'DIN 18353',
    rules: ['screedMinOpening', 'screedThickness'],
  },
  {
    key: 'paint',
    label: 'Maler',
    reference: 'DIN 18363',
    rules: ['paintMinOpening', 'paintRevealMinDepth', 'paintFixtureMinArea'],
  },
  {
    key: 'floorCovering',
    label: 'Bodenbeläge',
    reference: 'DIN 18365',
    rules: [
      'floorMinOpening',
      'floorSkirtingPerDoor',
      'skirtingFrameAllowance',
      'floorFixtureMinArea',
    ],
  },
];

export type RuleSet = Record<RuleKey, ConfirmableValue>;

/** Placeholder rule values. Fictional defaults, unconfirmed by design. */
export function defaultRules(): RuleSet {
  return {
    plasterMinOpening: {
      label: 'Öffnungen in Wandflächen werden abgezogen ab',
      value: 2.5,
      unit: 'm² je Öffnung',
      reference: 'DIN 18350',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    plasterCeilingAllowance: {
      label: 'Wandhöhe über Abhangdecke hinaus (bis Rohdecke)',
      value: 0.3,
      unit: 'm',
      reference: 'DIN 18350',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    tileMinOpening: {
      label: 'Öffnungen werden abgezogen ab',
      value: 0.1,
      unit: 'm² je Öffnung',
      reference: 'DIN 18352',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    tileHeight: {
      label: 'Fliesenhöhe Wand',
      value: 2.0,
      unit: 'm',
      reference: 'DIN 18352',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    tileSkirtingPerDoor: {
      // The fallback, used only where no door width is known. Where the door
      // list gives a width, that width is deducted instead.
      label: 'Abzug Fliesensockel je Tür (ohne bekannte Breite)',
      value: 1.01,
      unit: 'm',
      reference: 'DIN 18352',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    screedMinOpening: {
      label: 'Aussparungen werden abgezogen ab',
      value: 0.1,
      unit: 'm² je Aussparung',
      reference: 'DIN 18353',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    screedThickness: {
      // Only consumed when the planner bills the screed by volume. In mm
      // rather than m because that is how a build-up is written, and because
      // 0,065 m would be displayed rounded to 0,07.
      label: 'Nenndicke Estrich (für Abrechnung in m³)',
      value: 65,
      unit: 'mm',
      reference: 'DIN 18353',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    paintMinOpening: {
      label: 'Öffnungen in Wandflächen werden abgezogen ab',
      value: 2.5,
      unit: 'm² je Öffnung',
      reference: 'DIN 18363',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    // Empty on purpose. Whether and from which depth the reveals of a
    // deducted opening are added for the painter, and what a frame type changes, is an ATV
    // question (docs/open-questions-gaeb.md). Empty means not applied, and the formula says so.
    paintRevealMinDepth: {
      label: 'Leibungen abgezogener Öffnungen werden hinzugerechnet ab Tiefe',
      value: null,
      unit: 'm',
      reference: 'DIN 18363',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    floorMinOpening: {
      label: 'Aussparungen werden abgezogen ab',
      value: 0.1,
      unit: 'm² je Aussparung',
      reference: 'DIN 18365',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    floorSkirtingPerDoor: {
      label: 'Abzug Sockelleiste je Tür (ohne bekannte Breite)',
      value: 1.01,
      unit: 'm',
      reference: 'DIN 18365',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    // Empty on purpose. Whether the skirting interruption is the clear door
    // width or the width plus the frame reveal is an ATV question. Deriving a
    // value from our own old flat placeholder (1,01 − 0,89 = 0,12) would be
    // circular, so it stays empty: no allowance, clear width only.
    skirtingFrameAllowance: {
      label: 'Zuschlag je Türzarge auf die lichte Breite',
      value: null,
      unit: 'm je Tür',
      reference: 'DIN 18365',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    // Empty on purpose. The threshold above which a floor drain or a duct
    // outlet is deducted is in the ATV, it differs per trade, and a value we
    // invented would look plausible — which is precisely what makes it
    // dangerous. Empty means no deduction, and the calculation path says so.
    // See docs/open-questions-gaeb.md.
    floorFixtureMinArea: {
      label: 'Einbauten im Boden werden abgezogen ab',
      value: null,
      unit: 'm² je Einbau',
      reference: 'DIN 18365',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
    paintFixtureMinArea: {
      label: 'Einbauten in der Decke werden abgezogen ab',
      value: null,
      unit: 'm² je Einbau',
      reference: 'DIN 18363',
      // Not read out of the standard. See ValueSource in @lv-studio/module-api.
      source: 'vorbelegt',
      confirmed: false,
    },
  };
}

/**
 * How many rule values still wait for the planner's confirmation.
 *
 * Only the ones that *have* a value. An empty rule is not a placeholder
 * awaiting a nod — it is a blank nobody has filled, and lumping the two
 * together would let „alle bestätigen" appear to settle a question it cannot.
 */
export function unconfirmedCount(rules: RuleSet): number {
  return Object.values(rules).filter((rule) => rule.value != null && !rule.confirmed).length;
}

/** Rules with no value at all: nothing is deducted until someone fills them. */
export function openCount(rules: RuleSet): number {
  return Object.values(rules).filter((rule) => rule.value == null).length;
}
