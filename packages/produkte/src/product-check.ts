/**
 * Produktcheck: the planned check block over finished position texts.
 *
 * A check reports, it never changes — nothing here writes a text. Findings
 * say „auffällig" or „Hinweis", never „falsch": whether a named product is
 * justified is a question about the project (the Leitfabrikat list's
 * „Begründung" column exists for that). Every finding carries the words it was
 * found by, and a check that could not run says so in `notRun` — „nichts
 * gefunden" and „nicht geprüft" stay apart.
 *
 * The finding shape follows `Finding` of `packages/check` (id, check, severity,
 * text, hint, at, evidence) so the check block can show both; the check ids
 * are this package's own until the Produktcheck moves there (decision 0027).
 */

import { longTextOf, type Position, shortTextOf } from '@lv-studio/lv-model';
import { readKeyFigures, criteriaOf } from './key-figures.js';
import type { ReferenceProduct } from './reference-products.js';
import { findNames, summariseNames, normalName } from './names.js';
import { knownFrom } from './neutralise.js';

export const productCheckIds = [
  'nameOhneGleichwertig',
  'gleichwertigOhneKriterien',
  'nameNichtInListe',
  'listeSagtNichtNennen',
] as const;
export type ProductCheckId = (typeof productCheckIds)[number];

export interface ProductFinding {
  id: string;
  check: ProductCheckId;
  severity: 'hinweis' | 'auffaellig';
  text: string;
  hint: string;
  at: { positionKey: string; oz: string };
  /** The words the finding rests on. Never empty. */
  evidence: { label: string; value: string }[];
}

export interface ProductCheckResult {
  befunde: ProductFinding[];
  ran: ProductCheckId[];
  notRun: { check: ProductCheckId; grund: string }[];
}

export interface ProductCheckOptions {
  leitfabrikate?: readonly ReferenceProduct[];
  /** The office's equivalence phrase. Empty: the check looks for the word „gleichwertig". */
  gleichwertig?: string;
}

const EQUIVALENT = /gleichwertig/i;

function quote(names: readonly string[]): string {
  return names.map((n) => `„${n}"`).join(', ');
}

export function productCheck(
  positions: readonly Position[],
  options: ProductCheckOptions = {},
): ProductCheckResult {
  const list = options.leitfabrikate ?? [];
  const phrase = (options.gleichwertig ?? '').trim();
  const hasPhrase = (text: string) =>
    phrase === '' ? EQUIVALENT.test(text) : text.toLowerCase().includes(phrase.toLowerCase());
  const phraseLabel =
    phrase === '' ? '„gleichwertig" (keine Bürofassung hinterlegt)' : `„${phrase}"`;

  const texts = positions
    .filter((p) => !p.flags.isRemoved)
    .map((p) => ({ p, text: `${shortTextOf(p)}\n${longTextOf(p)}` }));

  // Pass 1: names found anywhere in the LV become known for every position,
  // so „Weberflex" in one position is recognised in the next one too.
  const known = knownFrom(list);
  const manufacturer = [...(known.hersteller ?? [])];
  const products = [...(known.produkte ?? [])];
  for (const { text } of texts) {
    for (const n of summariseNames(findNames(text, known))) {
      (n.art === 'hersteller' ? manufacturer : products).push(n.name);
    }
  }
  const allKnown = { hersteller: manufacturer, produkte: products };

  const inList = new Set<string>();
  const productRow = new Map<string, ReferenceProduct>();
  for (const l of list) {
    if (l.produkt) {
      inList.add(normalName(l.produkt));
      productRow.set(normalName(l.produkt), l);
    }
    if (l.hersteller) inList.add(normalName(l.hersteller));
  }

  const findings: ProductFinding[] = [];
  const add = (b: Omit<ProductFinding, 'id'>) =>
    findings.push({ ...b, id: `${b.check}:${b.at.positionKey}` });

  for (const { p, text } of texts) {
    const at = { positionKey: p.key, oz: p.oz };
    const names = summariseNames(findNames(text, allKnown)).map((n) => n.name);
    const criteria = criteriaOf(readKeyFigures(text));

    if (names.length > 0 && !hasPhrase(text)) {
      add({
        check: 'nameOhneGleichwertig',
        severity: 'auffaellig',
        text: `${p.oz}: Produktname ohne Gleichwertigkeitszusatz`,
        hint: 'Name entfernen und Kriterien beschreiben, oder bewusst nennen und den Zusatz des Büros anfügen.',
        at,
        evidence: [
          { label: 'OZ', value: p.oz },
          { label: 'Gefundene Namen', value: quote(names) },
          { label: 'Gesucht nach', value: phraseLabel },
        ],
      });
    }

    if (hasPhrase(text) && criteria.length === 0) {
      add({
        check: 'gleichwertigOhneKriterien',
        severity: 'auffaellig',
        text: `${p.oz}: „gleichwertig" ohne Kriterien`,
        hint: 'Ohne genannte Eigenschaften lässt sich Gleichwertigkeit nicht prüfen.',
        at,
        evidence: [
          { label: 'OZ', value: p.oz },
          { label: 'Gefunden', value: phraseLabel },
          { label: 'Gelesene Kriterien', value: 'keine' },
          ...(names.length > 0 ? [{ label: 'Namen', value: quote(names) }] : []),
        ],
      });
    }

    if (list.length > 0) {
      const foreign = names.filter((n) => !inList.has(normalName(n)));
      if (foreign.length > 0) {
        add({
          check: 'nameNichtInListe',
          severity: 'hinweis',
          text: `${p.oz}: Name nicht in der Leitfabrikat-Liste`,
          hint: 'Ein Name, den das Büro nicht als Leitfabrikat geführt hat — bewusst gewählt?',
          at,
          evidence: [
            { label: 'OZ', value: p.oz },
            { label: 'Nicht in der Liste', value: quote(foreign) },
          ],
        });
      }
      // Only a product row decides: a manufacturer has several rows that may differ.
      const no = names
        .map((n) => productRow.get(normalName(n)))
        .filter((l): l is ReferenceProduct => l !== undefined && l.nennen === false);
      if (no.length > 0) {
        add({
          check: 'listeSagtNichtNennen',
          severity: 'auffaellig',
          text: `${p.oz}: Name steht im Text, die Liste sagt „nicht ausschreiben"`,
          hint: 'Die Leitfabrikat-Liste sieht für dieses Bauteil eine neutrale Beschreibung vor.',
          at,
          evidence: [
            { label: 'OZ', value: p.oz },
            {
              label: 'Liste',
              value: no
                .map(
                  (l) =>
                    `${l.bauteil || l.oz}: ${l.produkt || l.hersteller} (Zeile ${l.zeile ?? '?'})`,
                )
                .filter((v, i, a) => a.indexOf(v) === i)
                .join('; '),
            },
          ],
        });
      }
    }
  }

  const ran: ProductCheckId[] = ['nameOhneGleichwertig', 'gleichwertigOhneKriterien'];
  const notRun: ProductCheckResult['notRun'] = [];
  if (list.length > 0) ran.push('nameNichtInListe', 'listeSagtNichtNennen');
  else {
    const reason = 'Keine Leitfabrikat-Liste geladen — nicht geprüft.';
    notRun.push({ check: 'nameNichtInListe', grund: reason }, { check: 'listeSagtNichtNennen', grund: reason });
  }
  return { befunde: findings, ran, notRun };
}
