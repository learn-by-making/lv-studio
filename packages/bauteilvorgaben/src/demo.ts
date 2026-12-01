import type { ComponentCatalogue } from './catalogue.js';

/**
 * A fictional catalogue and a fictional document to read.
 *
 * The values are made up. What is worth looking at is the **shape**: one entry
 * per designation, every requirement with a comparator that matters, one entry
 * carrying a lead product that is deliberately *not* tendered, and one whose
 * requirement is still empty.
 */
export const DEMO_CATALOGUE_NAME = 'Beispiel-Katalog (fiktiv)';

function value(unit: string, number: number | null, label: string) {
  return { label, value: number, unit, source: 'vorbelegt' as const, confirmed: false };
}

export function demoCatalogue(): ComponentCatalogue {
  return [
    {
      designation: 'STB-Wand 25',
      note: 'Tragende Innenwand, Ortbeton.',
      requirements: [
        {
          key: 'feuer',
          label: 'Feuerwiderstand',
          comparator: 'ist',
          value: value('', null, 'Feuerwiderstand'),
          text: 'REI 90',
          origin: null,
        },
        {
          key: 'schall',
          label: "Schallschutz R'w",
          // „≥ 53 dB" and „= 53 dB" are different requirements: a bidder
          // offering 57 dB meets one and misses the other.
          comparator: 'mindestens',
          value: value('dB', 53, "Schallschutz R'w"),
          text: '',
          origin: null,
        },
        {
          key: 'oberflaeche',
          label: 'Betonoberfläche',
          comparator: 'ist',
          value: value('', null, 'Betonoberfläche'),
          text: 'SB2',
          origin: null,
        },
      ],
      product: null,
    },
    {
      designation: 'T30-1',
      note: 'Einflügelige Brandschutztür.',
      requirements: [
        {
          key: 'feuer',
          label: 'Feuerwiderstand',
          comparator: 'ist',
          value: value('', null, 'Feuerwiderstand'),
          text: 'EI2 30-C',
          origin: null,
        },
        {
          key: 'schall',
          label: "Schallschutz R'w",
          comparator: 'mindestens',
          value: value('dB', 32, "Schallschutz R'w"),
          text: '',
          origin: null,
        },
      ],
      // Recorded, and deliberately not tendered: the criteria are what the
      // position asks for, the name is what the office designed around.
      product: {
        key: 'Leitfabrikat',
        name: 'Hörmann HPL 30',
        tender: false,
        criteria:
          'Stahlzarge, Türblatt mit Wabeneinlage, dreiseitig umlaufende Dichtung, Obentürschließer',
      },
    },
    {
      designation: 'Attika',
      note: 'Aufgehendes Dachrandbauteil.',
      requirements: [
        {
          key: 'daemmung',
          label: 'Wärmedurchgangskoeffizient U',
          comparator: 'hoechstens',
          // Left empty on purpose: an empty requirement describes nothing, and
          // the demo should show that being reported rather than tidied away.
          value: value('W/(m²K)', null, 'Wärmedurchgangskoeffizient U'),
          text: '',
          origin: null,
        },
      ],
      product: null,
    },
  ];
}

export const DEMO_DOCUMENT_NAME = 'Ausschreibungszuarbeit_Tragwerk.txt';

/**
 * A fictional excerpt from a tender brief, in the shape such documents have.
 *
 * Numbered headings, a few lines that are requirements, and a lot that is not —
 * which is the point: the reader should say how many lines it made nothing of,
 * so the planner knows how much of the document they still have to read.
 */
export const demoDocument = `Ausschreibungszuarbeit Tragwerksplanung
Bürohaus Lindenhof, Los 3

1 Allgemeines
Die nachstehenden Angaben ergänzen die Ausführungsplanung. Bei Widersprüchen
gilt die Ausführungsplanung.

2 Stahlbetonwände
Feuerwiderstand: REI 90
Schallschutz R'w ≥ 53 dB
Betonoberfläche: SB2
Expositionsklasse XC1
Die Wände sind in Ortbeton herzustellen. Fertigteile sind nur nach Abstimmung
mit der Tragwerksplanung zulässig.

3 Brandschutztüren
Feuerwiderstand: EI2 30-C
Schallschutz R'w ≥ 32 dB
Die Türen sind in Brandschutzqualität auszuführen und regelmäßig zu warten.

4 Dachrand
U-Wert ≤ 0,24 W/(m²K)
Die Attika ist umlaufend zu dämmen.
`;
