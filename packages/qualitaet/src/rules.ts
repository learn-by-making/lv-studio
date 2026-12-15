/**
 * The rule values of the text checks.
 *
 * Same contract as `packages/check/src/rules.ts`: every value ships
 * `vorbelegt` and unconfirmed, `value: null` means the check is **not
 * applied** and the report says so. Several checks have no threshold; their
 * value is only the switch („an (leer = aus)").
 *
 * The Kurztext limit is the one that is a format question rather than a
 * plausibility band: how many characters a GAEB Kurztext may have is a GAEB
 * question (docs/open-questions-gaeb.md). It ships
 * `null` — no number is recalled from memory — and the citation fields
 * (`reference`, `clause`, `edition`) are there for whoever reads it out of the
 * documentation.
 */

import type { CheckRules } from '@lv-studio/check';

/** `ConfirmableValue` of module-api, reached through check's rules (no extra dependency). */
export type RuleValue = CheckRules['ozDuplicate'];

export type QualityRuleKey =
  | 'kurzLangZahl'
  | 'kurzLangMaterial'
  | 'kurztextMaxLaenge'
  | 'platzhalter'
  | 'einheitMengenart'
  | 'langtextDoppeltMinLaenge'
  | 'zulageOhneGrund'
  | 'zulageEinheit'
  | 'bedarfWahlOhneKennung'
  | 'wahlGruppeGrund'
  | 'ausfuehrungWieOhneAb'
  | 'bezugOhneZiel'
  | 'bedarfOhneGp';

export type QualityRules = Record<QualityRuleKey, RuleValue>;

const onTo = (label: string): RuleValue => ({
  label,
  value: 1,
  unit: 'an (leer = aus)',
  source: 'vorbelegt',
  confirmed: false,
});

export function defaultQualityRules(): QualityRules {
  return {
    kurzLangZahl: onTo('Maße im Kurztext gegen den Langtext prüfen'),
    kurzLangMaterial: onTo('Materialwörter im Kurztext gegen den Langtext prüfen'),
    kurztextMaxLaenge: {
      label: 'Kurztext höchstens',
      value: null,
      unit: 'Zeichen',
      // Left empty on purpose: the limit belongs to the exchange format and is
      // filled in with its citation, never from memory.
      reference: '',
      clause: '',
      edition: '',
      source: 'vorbelegt',
      confirmed: false,
    },
    platzhalter: onTo('Platzhalter in Texten melden'),
    einheitMengenart: onTo('Einheit gegen die Art der Menge prüfen'),
    langtextDoppeltMinLaenge: {
      label: 'Gleiche Langtexte vergleichen ab',
      value: 40,
      unit: 'Zeichen',
      source: 'vorbelegt',
      confirmed: false,
    },
    zulageOhneGrund: onTo('Zulagen ohne Grundposition melden'),
    zulageEinheit: onTo('Einheit der Zulage gegen die Grundposition prüfen'),
    bedarfWahlOhneKennung: onTo('Bedarfs-/Wahlpositionen ohne Gruppe oder Kennung melden'),
    wahlGruppeGrund: onTo('Wahlgruppen ohne oder mit zwei Grundpositionen melden'),
    ausfuehrungWieOhneAb: onTo('„Ausführung wie" ohne Ausführungsbeschreibung melden'),
    bezugOhneZiel: onTo('Verweise auf Bezugspositionen ohne Ziel melden'),
    bedarfOhneGp: onTo('Bedarfspositionen ohne GP erklären'),
  };
}

export const QUALITY_RULE_NOTE: Record<QualityRuleKey, string> = {
  kurzLangZahl:
    'Ein Maß, das nur im Kurztext steht, oder dort anders als im Langtext, ist für den Bieter widersprüchlich.',
  kurzLangMaterial:
    'Ein Material, das der Kurztext nennt und der Langtext nicht, ist meist ein Rest.',
  kurztextMaxLaenge:
    'Die Höchstlänge ist eine Frage des Austauschformats (GAEB). Leer = nicht geprüft; mit Fundstelle und Ausgabe eintragen.',
  platzhalter: 'Platzhalter wie [[…]], XX oder ??? gehören nicht in ein versandtes LV.',
  einheitMengenart:
    'Gefragt werden die Zahlen der Mengenermittlung, nicht der Text: eine Zählung in m² oder Bruchteile in Stück.',
  langtextDoppeltMinLaenge:
    'Kurze Langtexte („wie vor") wiederholen sich zu Recht; erst ab dieser Länge werden Preise verglichen.',
  zulageOhneGrund: 'Eine Zulage ohne Grundposition kann der Bieter nicht bepreisen.',
  zulageEinheit:
    'Eine Zulage wird je Einheit ihrer Grundposition gerechnet: gleiche Einheit, und nie auf eine pauschale Grundposition.',
  wahlGruppeGrund:
    'Je Wahlgruppe steht genau eine Grundposition in der Summe; die Alternativen nicht (0047).',
  ausfuehrungWieOhneAb:
    'Ein Verweis „Ausführung wie AB …" ohne die Ausführungsbeschreibung lässt die Position ohne Beschreibung.',
  bezugOhneZiel:
    'Ein Text „wie Pos. …“, dessen Bezugsposition gelöscht ist, lässt die Position ohne die Beschreibung, auf die sie sich stützt.',
  bedarfOhneGp: 'Ohne GP wird kein Gesamtpreis gebildet; der Betrag steht in keiner Summe (0047).',
  bedarfWahlOhneKennung:
    'Die Positionsart geht heute nicht in die GAEB-Datei (0025); der Text muss sie deshalb selbst sagen.',
};

/** Merge passed rules over the defaults: a rule set saved before a key existed still runs. */
export function rulesWithDefault(rules?: Partial<QualityRules>): QualityRules {
  return { ...defaultQualityRules(), ...rules };
}
