/**
 * From the matrix to the neutral text: the planner's choice, and the criteria
 * that describe it without its name.
 *
 * The choice is an explicit argument — the matrix never picks. Naming the
 * chosen product in the text is a second, separate tick (`nennen`, default
 * `false`): „a product name does not reach a position unless somebody ticked
 * it". All candidate names go into `bekannt`, so a competitor's name in the
 * manufacturer text is removed as well.
 */

import type { Message } from '@lv-studio/wandler';
import type { ReferenceProduct } from './reference-products.js';
import {
  requirementText,
  CLASS_ORDERS_EMPTY,
  type ClassOrders,
  type Criterion,
  standardFeature,
  type ProductMatrix,
  VERDICT_WORD,
} from './matrix.js';
import type { NeutralOptions } from './neutralise.js';

function orderFor(k: Criterion, o: ClassOrders): readonly string[] | undefined {
  const key = Object.keys(o).find(
    (m) =>
      standardFeature(m) === standardFeature(k.merkmal) ||
      (k.aliase ?? []).some((a) => standardFeature(a) === standardFeature(m)),
  );
  return key ? o[key] : undefined;
}

/** One criterion as a line for the neutral text: „Merkmal: Anforderung". */
export function criterionRow(
  k: Criterion,
  orders: ClassOrders = CLASS_ORDERS_EMPTY,
): string {
  const a = requirementText(k.anforderung, orderFor(k, orders));
  return standardFeature(a) === standardFeature(k.merkmal) ? k.merkmal : `${k.merkmal}: ${a}`;
}

/** The minimum criteria (Pflicht) as lines for the neutral text. Wording is a list, not a clause. */
export function criteriaForNeutralText(
  matrix: ProductMatrix,
  orders: ClassOrders = CLASS_ORDERS_EMPTY,
): string[] {
  return matrix.kriterien.filter((k) => k.pflicht).map((k) => criterionRow(k, orders));
}

export interface ChoiceOptions {
  /** Tick „Leitfabrikat nennen". Default `false`: the name stays out. */
  nennen?: boolean;
  /** The office's equivalence phrase (project setting). Empty by default. */
  gleichwertig?: string;
  klassenordnungen?: ClassOrders;
}

export interface ReferenceProductChoice {
  kandidatId: string;
  /** The criteria lines for the neutral text. */
  kriterien: string[];
  /** The choice as a Leitfabrikat row, for lists and for `neutralisieren`. */
  leitfabrikat: ReferenceProduct;
  /** Ready for `neutralisieren(text, neutralOptionen)`. */
  neutralOptionen: NeutralOptions;
  meldungen: Message[];
}

/**
 * The planner chose `kandidatId`. Returns the criteria for the neutral text and
 * the options for `neutralisieren`. Where the chosen product does not meet a
 * Pflicht criterion, or the matrix cannot tell, that is reported — the choice
 * stands, it is the planner's.
 */
export function referenceProductChoice(
  matrix: ProductMatrix,
  candidateId: string,
  options: ChoiceOptions = {},
): ReferenceProductChoice | null {
  const j = matrix.kandidaten.findIndex((c) => c.id === candidateId);
  const candidate = matrix.kandidaten[j];
  if (!candidate) return null;
  const toName = options.nennen === true;
  const criteria = criteriaForNeutralText(matrix, options.klassenordnungen);
  const messages: Message[] = [];
  matrix.kriterien.forEach((k, i) => {
    const z = matrix.zellen[i]?.[j];
    if (!z || !k.pflicht || z.urteil === 'erfuellt') return;
    messages.push({
      art: 'unklar',
      text: `Gewähltes Produkt ${candidate.produkt}: ${criterionRow(k, options.klassenordnungen)} — ${VERDICT_WORD[z.urteil]} (${z.grund}).`,
    });
  });
  if (criteria.length === 0) {
    messages.push({
      art: 'unklar',
      text: 'Keine Pflicht-Kriterien — der Name kann entfernt, aber nicht neutral ersetzt werden.',
    });
  }
  const referenceProduct: ReferenceProduct = {
    zeile: null,
    gewerk: '',
    oz: '',
    bauteil: '',
    hersteller: candidate.hersteller,
    produkt: candidate.produkt,
    kriterien: criteria,
    kennwerte: [],
    nennen: toName,
    begruendung: 'Wahl aus der Produktmatrix',
  };
  const names = matrix.kandidaten;
  return {
    kandidatId: candidateId,
    kriterien: criteria,
    leitfabrikat: referenceProduct,
    neutralOptionen: {
      bekannt: {
        hersteller: names.map((c) => c.hersteller).filter((h) => h !== ''),
        produkte: names.map((c) => c.produkt).filter((p) => p !== ''),
      },
      leitfabrikate: [referenceProduct],
      nennen: toName ? [candidate.produkt] : [],
      gleichwertig: options.gleichwertig ?? '',
    },
    meldungen: messages,
  };
}
