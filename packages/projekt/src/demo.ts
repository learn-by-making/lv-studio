import type { ProjectInfo } from './fields.js';

/**
 * Entirely fictional master data, for the demo and the tests.
 *
 * Two fields are deliberately left empty — the award procedure and the end of
 * the construction period — so the „fehlt auf dem Deckblatt" path is visible
 * in the demo rather than only in a test.
 */
export function demoProjectInfo(): ProjectInfo {
  return {
    bauvorhaben: 'Bürohaus Lindenhof',
    bauort: 'Lindenstraße 14, 10969 Musterstadt',
    bauabschnitt: 'Los 3',
    gewerk: 'Maler- und Lackiererarbeiten',
    beschreibung:
      'Umbau und Sanierung eines dreigeschossigen Bürogebäudes aus den 1970er Jahren. Erdgeschoss, 1. und 2. Obergeschoss werden neu ausgebaut; das Treppenhaus wird instand gesetzt.',
    auftraggeber: 'Lindenhof Immobilien GmbH',
    auftraggeberAnschrift: 'Am Alten Hafen 3\n10969 Musterstadt',
    vergabestelle: 'Zentrale Vergabestelle Musterstadt',
    planer: 'Büro Muster Architekten',
    planerAnschrift: 'Werkstraße 7\n10997 Musterstadt',
    bearbeiter: 'J. Beispiel',
    vergabenummer: 'VG-2027-0412',
    angebotsfrist: '2026-12-15',
    ausfuehrungBeginn: '2027-03-01',
  };
}

export const DEMO_PROJECT_INFO_NAME = 'Bürohaus Lindenhof';
