import type { TextBlock, TopicCatalogue } from './blocks.js';

/**
 * A fictional office library, so the mechanism can be tried out.
 *
 * Read the wording as what it is: **made up for a demo**, by somebody who does
 * not write tenders for a living. It is here to show that placeholders work and
 * that a block can be scoped to one title — not as a text anyone should send.
 * growbyneed ships no preliminary notes it expects to be used, and this file
 * says so rather than letting the demo quietly become a template.
 */
export const DEMO_LIBRARY_NAME = 'Beispiel-Bausteine (fiktiv)';

export function demoBlocks(): TextBlock[] {
  return [
    {
      id: 'buero:baustelle',
      topic: 'baustelle',
      title: 'Baustelle',
      text: 'Die Baustelle liegt {Bauort}. Der Betrieb in den nicht betroffenen Geschossen läuft während der Ausführung weiter; die Arbeiten sind darauf abzustimmen.',
      origin: 'eigene',
      active: true,
      scope: '',
    },
    {
      id: 'buero:zufahrt',
      topic: 'zufahrt',
      title: 'Zufahrt und Lagerflächen',
      text: 'Die Zufahrt erfolgt über die rückwärtige Hofeinfahrt. Lagerflächen werden auf dem Grundstück in begrenztem Umfang zur Verfügung gestellt; Art und Umfang sind vor Ausführungsbeginn mit {Auftraggeber} abzustimmen.',
      origin: 'eigene',
      active: true,
      scope: '',
    },
    {
      id: 'buero:fristen',
      topic: 'fristen',
      title: 'Fristen',
      text: 'Angebote sind bis zum {Angebotsfrist} einzureichen. Die Ausführung ist für {AusfuehrungBeginn} vorgesehen; der genaue Ablauf wird nach Zuschlag abgestimmt.',
      origin: 'eigene',
      active: true,
      scope: '',
    },
    {
      id: 'buero:geruest',
      topic: 'schutz',
      title: 'Gerüst und Schutzmaßnahmen',
      // Scoped to one title: a note about scaffolding belongs in front of the
      // scaffolding title and nowhere else.
      text: 'Das Gerüst wird bauseits gestellt. Abdeck- und Schutzmaßnahmen an angrenzenden Bauteilen sind in die Einheitspreise einzurechnen.',
      origin: 'eigene',
      active: true,
      scope: '1.02',
    },
    {
      id: 'buero:nichtbenutzt',
      topic: '',
      title: 'Winterbaumaßnahmen',
      text: 'Winterbaumaßnahmen werden gesondert vergütet.',
      origin: 'eigene',
      // In the library and out of the document: a block the office keeps for
      // other projects and does not want in this one.
      active: false,
      scope: '',
    },
  ];
}

/**
 * The topics the demo library answers.
 *
 * Deliberately **not** labelled as coming from any standard: these are four
 * plausible headings, not a reading of DIN 18299 section 0. The reference,
 * clause and edition fields are empty, which is what they should be until
 * somebody with the standard in hand fills them in.
 *
 * One topic is left unanswered on purpose, so the checklist does something
 * visible in the demo.
 */
export function demoTopics(): TopicCatalogue {
  return [
    {
      key: 'baustelle',
      label: 'Art und Lage der Baustelle',
      note: 'Wo gebaut wird und was dort währenddessen weiterläuft.',
      reference: '',
      clause: '',
      edition: '',
    },
    {
      key: 'zufahrt',
      label: 'Zufahrt, Lager- und Arbeitsflächen',
      note: 'Wie man hinkommt und wo etwas abgestellt werden darf.',
      reference: '',
      clause: '',
      edition: '',
    },
    {
      key: 'fristen',
      label: 'Fristen',
      note: 'Angebotsfrist und vorgesehene Ausführungszeit.',
      reference: '',
      clause: '',
      edition: '',
    },
    {
      key: 'schutz',
      label: 'Schutzmaßnahmen',
      note: 'Was zu schützen ist und wer das Gerüst stellt.',
      reference: '',
      clause: '',
      edition: '',
    },
    {
      key: 'versorgung',
      label: 'Baustrom und Bauwasser',
      note: 'Wer stellt was, und wird es abgerechnet.',
      reference: '',
      clause: '',
      edition: '',
    },
  ];
}
