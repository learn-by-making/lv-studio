import { type StorageData, storageContext } from './storage-context.js';
import type { PositionCommandView } from './types.js';

/** A small fictional project (Bürohaus Lindenhof) for tests and the demo. Not exported from the package. */
function position(
  oz: string,
  shortText: string,
  quantity: number | null,
  unit: string,
): PositionCommandView {
  return {
    oz,
    key: `flaechen:${oz}`,
    titel: oz.slice(0, 2),
    kurztext: shortText,
    langtext: `${shortText}. Ausführung nach Angabe.`,
    menge: quantity,
    einheit: unit,
    einheitspreis: null,
    rechenweg: quantity === null ? 'Menge fehlt' : `Summe der Räume = ${quantity} ${unit}`,
    manuell: [],
    konflikte: [],
    entfernt: false,
  };
}

export function testData(): StorageData {
  return {
    offeneSpur: 'bodenbelag/mengen',
    stand: '2026-10-22T08:00:00.000Z',
    lvs: {
      'bodenbelag/mengen': {
        lv: {
          name: 'Bürohaus Lindenhof · Bodenbelag',
          titel: [{ key: '01', name: 'Bodenbelag' }],
          positionen: [
            position(
              '01.0010',
              'Bodenbelag Linoleum 2,5 mm einschließlich Untergrundvorbereitung',
              412.6,
              'm²',
            ),
            position('01.0020', 'Sockelleiste Holz, Höhe 60 mm', 288.4, 'm'),
            position('01.0030', 'Bodenbelag Teppich, Nutzschicht Polyamid', null, 'm²'),
          ],
          ohneMenge: ['01.0030'],
        },
        aufschluesselungen: {
          '01.0010': {
            oz: '01.0010',
            rechenweg: 'Bodenfläche der Räume mit Belag Linoleum',
            zeilen: [
              { art: 'raum', id: '0.02', name: 'Empfang', basis: 18.4, abzug: 0, menge: 18.4 },
            ],
            uebersprungen: [],
          },
        },
        befunde: [
          {
            id: 'verhaeltnis:01.0020',
            pruefung: 'verhaeltnis',
            schwere: 'auffaellig',
            text: 'Sockel länger als üblich',
            oz: '01.0020',
            belege: [{ label: 'Sockel / Umfang', wert: '1,4' }],
          },
        ],
        regelwerte: [
          {
            schluessel: 'kurztextMaxLaenge',
            label: 'Kurztext höchstens',
            wert: null,
            einheit: 'Zeichen',
            quelle: 'vorbelegt',
            bestaetigt: false,
          },
          {
            schluessel: 'floorOpeningMinArea',
            label: 'Öffnungen übermessen bis',
            wert: 0.1,
            einheit: 'm²',
            quelle: 'vorbelegt',
            bestaetigt: false,
          },
          {
            schluessel: 'skirtingDoorWidth',
            label: 'Sockelabzug je Tür',
            wert: 0.9,
            einheit: 'm',
            quelle: 'planer',
            bestaetigt: true,
          },
        ],
        konflikte: [],
      },
      'maler/mengen': {
        lv: {
          name: 'Bürohaus Lindenhof · Maler',
          titel: [{ key: '01', name: 'Wände' }],
          positionen: [position('01.0010', 'Dispersionsanstrich Wand, zweifach', 1210, 'm²')],
          ohneMenge: [],
        },
      },
    },
    stapel: {
      name: 'Bürohaus Lindenhof',
      gewerke: [
        { id: 'bodenbelag', name: 'Bodenbelag' },
        { id: 'maler', name: 'Maler' },
      ],
      spuren: [
        {
          id: 'bodenbelag/mengen',
          name: 'Mengen & Preise',
          phase: 'mengen',
          gewerk: 'bodenbelag',
          zustand: 'zu tun',
        },
        {
          id: 'maler/mengen',
          name: 'Mengen & Preise',
          phase: 'mengen',
          gewerk: 'maler',
          zustand: 'fertig',
        },
      ],
      aktiveSpur: 'bodenbelag/mengen',
    },
    aufgaben: [
      { gruppe: 'offen', text: 'Regelwerte bestätigen', spur: 'bodenbelag/mengen', wirkung: '' },
    ],
    punkte: [
      {
        id: 'p4',
        nr: 4,
        art: 'frage',
        thema: 'Belag im Foyer?',
        spur: 'bodenbelag/mengen',
        oz: '01.0010',
        antwort: null,
        erledigt: false,
      },
      {
        id: 'p5',
        nr: 5,
        art: 'notiz',
        thema: 'Erledigt',
        spur: null,
        oz: null,
        antwort: 'ja',
        erledigt: true,
      },
    ],
    grundlagen: {
      projekt: { bauvorhaben: 'Bürohaus Lindenhof' },
      quellen: [{ datei: 'Raumliste_Lindenhof.csv', art: 'raumliste' }],
      nichtAngewandt: ['kurztextMaxLaenge'],
    },
    importSpalten: {
      art: 'raumliste',
      datei: 'Raumliste_Lindenhof.csv',
      spalten: ['Raum-Nr.', 'Raumbezeichnung', 'Geschoss', 'Fläche [m²]', 'Bemerkung'],
      zuordnung: {},
      felder: [
        { key: 'number', label: 'Raum-Nr.' },
        { key: 'name', label: 'Raumbezeichnung' },
        { key: 'storey', label: 'Geschoss' },
        { key: 'floorArea', label: 'Bodenfläche' },
      ],
    },
    eingang: [
      { id: 'm1', art: 'mail', von: 'Bauherr (fiktiv)', text: 'Ist im Foyer Naturstein möglich?' },
    ],
    vorschlaege: [],
  };
}

export function testContext(o: { nurLesen?: boolean } = {}) {
  let clock = 0;
  return storageContext(testData(), {
    jetzt: () => `2026-10-22T09:00:${String(clock++).padStart(2, '0')}.000Z`,
    ...o,
  });
}
