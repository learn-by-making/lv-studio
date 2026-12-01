import type { Service } from './services.js';

/**
 * A fictional starter catalogue.
 *
 * Read the wording as what it is: **made up for a demo**, by somebody who does
 * not write tenders for a living. What is worth copying here is the
 * *structure* — that a site set-up can be one lump sum or three positions, that
 * daywork needs an estimated quantity from the planner, that a Nebenleistung
 * carries its ATV citation and no text of the standard.
 *
 * Every `reference` is **empty**. Which services an ATV lists under section 4.1
 * and which under 4.2 differs per trade and is not recalled from memory here:
 * a list that looks complete and is not gets trusted. Whoever has the ATV fills
 * the citation in once, and the catalogue then travels like a rule set.
 *
 * The two Nebenleistungen below are therefore marked as the office's own
 * assumption, not as a reading of any standard — which is also why they are
 * worded as what the office intends rather than as what a standard requires.
 */
export const DEMO_SERVICES_NAME = 'Beispiel-Leistungen (fiktiv)';

export function demoServices(): Service[] {
  return [
    {
      id: 'baustelleneinrichtung',
      kind: 'standard',
      title: 'Baustelleneinrichtung',
      text: 'Einrichten, Vorhalten und Räumen der Baustelle einschließlich aller erforderlichen Geräte, Absperrungen und Beschilderungen.',
      unit: 'psch',
      quantity: 1,
      options: [
        {
          key: 'pauschal',
          label: 'Pauschal, eine Position',
          text: 'Einrichten, Vorhalten und Räumen der Baustelle einschließlich aller erforderlichen Geräte, Absperrungen und Beschilderungen.',
          unit: 'psch',
        },
        {
          key: 'getrennt',
          label: 'Getrennt: Einrichten / Vorhalten / Räumen',
          // The structural point: a long build period makes „Vorhalten" a
          // monthly quantity, and then a single lump sum hides the risk.
          text: 'Einrichten der Baustelle. Vorhalten und Räumen werden gesondert ausgeschrieben.',
          unit: 'psch',
        },
      ],
      chosen: 'pauschal',
      active: true,
      reference: '',
      clause: '',
      edition: '',
    },
    {
      id: 'werkplanung',
      kind: 'besonders',
      title: 'Werk- und Montageplanung',
      text: 'Anfertigen der Werk- und Montagepläne auf Grundlage der Ausführungsplanung, einschließlich Abstimmung und Vorlage zur Freigabe.',
      unit: 'psch',
      quantity: 1,
      options: [],
      chosen: '',
      active: true,
      reference: '',
      clause: '',
      edition: '',
    },
    {
      id: 'stundenlohn',
      kind: 'standard',
      title: 'Stundenlohnarbeiten, Facharbeiter',
      text: 'Stundenlohnarbeiten, die vom Auftraggeber gesondert angeordnet werden. Die Menge ist eine Schätzung und wird nach tatsächlichem Aufwand abgerechnet.',
      unit: 'h',
      // Deliberately empty: an estimate is still the planner's statement, and
      // the demo shows what happens when it is missing.
      quantity: null,
      options: [],
      chosen: '',
      active: true,
      reference: '',
      clause: '',
      edition: '',
    },
    {
      id: 'schutzmassnahmen',
      kind: 'neben',
      title: 'Schützen angrenzender Bauteile',
      text: 'Abdecken und Schützen von Bauteilen, Einbauten und Oberflächen im Arbeitsbereich.',
      unit: '',
      quantity: null,
      options: [],
      chosen: '',
      active: true,
      reference: '',
      clause: '',
      edition: '',
    },
    {
      id: 'entsorgung',
      kind: 'neben',
      title: 'Beseitigen des eigenen Abfalls',
      text: 'Sammeln, Abtransportieren und Entsorgen der bei der eigenen Leistung anfallenden Abfälle.',
      unit: '',
      quantity: null,
      options: [],
      chosen: '',
      active: true,
      reference: '',
      clause: '',
      edition: '',
    },
    {
      id: 'winterbau',
      kind: 'besonders',
      title: 'Winterbaumaßnahmen',
      text: 'Maßnahmen zum Schutz der Leistung gegen Frost und Niederschlag.',
      unit: 'psch',
      quantity: 1,
      options: [],
      chosen: '',
      // In the library and out of this tender: a service the office keeps for
      // projects that run through the winter.
      active: false,
      reference: '',
      clause: '',
      edition: '',
    },
  ];
}
