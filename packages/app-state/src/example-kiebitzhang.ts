/**
 * Realschule Am Kiebitzhang (NE4): the larger example of one Vergabeeinheit, „Bodenbelagsarbeiten“,
 * with Linoleum, Kautschuk and Teppich in a school of three storeys. Everything is invented: the
 * school, the place, the rooms, the doors and the stairs (`beispiele/_kiebitzhang_erzeugen.ts`).
 *
 * The LV comes through the one path (`runWorkflow`) as a planner builds it: the three files are loaded
 * at IN; „Flächengewerke“ with the Gewerk „Bodenbeläge“ as its property gives the areas per covering
 * and the transition profiles and frame work from the door list; one „Listen → Positionen“ per
 * Gliederungspunkt turns the room list, the door list and the stair list into positions with the
 * Positionsfächer (a Zulage where the sources show one: the levelling thickness, the wider Leibung).
 * The Leistungsfächer gave the services that follow from no measurement until B5.24 postponed it
 * (`kiebitzhangServices`, kept for its return; the example does not load them). The position texts are written for this example, neutral and without a product name;
 * no text says what a standard counts as included or billed separately.
 *
 * Taken out again with this file, its entry in `EXAMPLE_PROJECTS`, its loader in `examples.ts`, the
 * generator and the folder `beispiele/realschule-kiebitzhang`, and its name in `beispiele:beta`.
 */
import type { Service } from '@lv-studio/leistungsfaecher';
import type { TemplatePart } from '@lv-studio/list-lv';
import type { LegendEntry } from '@lv-studio/lv-model';

/** The name of the Vergabeeinheit: the level-1 Gliederungspunkt of the LV. */
export const KIEBITZHANG_TRADE = 'Bodenbelagsarbeiten';

/** The Gewerk of „Flächengewerke“ in this example (its property, `config.gewerk`). */
export const KIEBITZHANG_GEWERK = 'Bodenbeläge';

/** One block „Listen → Positionen“: its Gliederungspunkt, the Liste it reads and its choices. */
export interface KiebitzhangFan {
  /** The name of its Gliederungspunkt (`config.title`). */
  title: string;
  /** Which of the three files it reads. */
  list: 'rooms' | 'doors' | 'stairs';
  config: Record<string, unknown>;
}

/** Where „Flächengewerke“ stands among the Gliederungspunkte: after the first two blocks below. */
export const KIEBITZHANG_AREAS_AT = 2;

const t = (...parts: TemplatePart[]): TemplatePart[] => parts;

/**
 * NE13: the stair list writes the covering as the office's abbreviation; the block „Liste“ of the stair
 * list keeps this Legende for its column „Belag“ (config `legenden`, by column key), and the Vorlage of
 * „Treppen“ writes the value out. The legend knows the office's three coverings, the list uses one.
 */
export const KIEBITZHANG_STAIR_LEGEND: Readonly<Record<string, readonly LegendEntry[]>> = {
  belag: [
    { short: 'LIN', word: 'Linoleum' },
    { short: 'KAU', word: 'Kautschuk' },
    { short: 'TEP', word: 'Teppich' },
  ],
};

/**
 * The blocks „Listen → Positionen“, in the order of their Gliederungspunkte. A column chosen as
 * „eigene Position“ makes a position for its rows with „ja“; „trennt“ on a column that is „ja“ in every
 * row makes one position named by the column.
 */
export const KIEBITZHANG_FANS: readonly KiebitzhangFan[] = [
  {
    title: 'Untergrund vorbereiten',
    list: 'rooms',
    config: {
      quantityBy: 'NRF',
      uses: {
        'Untergrund reinigen': 'trennt',
        'Untergrund anschleifen und absaugen': 'eigene',
        Grundierung: 'eigene',
      },
      template: t(
        'Untergrund aus ',
        { field: 'Untergrund' },
        ' vor Beginn der Belagsarbeiten prüfen; grobe Verschmutzungen, Mörtelreste und haftungsmindernde Stoffe entfernen, die Fläche absaugen, den Schutt entsorgen.\nDer Untergrund muss fest, sauber und staubfrei sein.',
      ),
    },
  },
  {
    title: 'Spachtelarbeiten',
    list: 'rooms',
    config: {
      quantityBy: 'NRF',
      uses: { 'Untergrund spachteln': 'trennt', Spachteldicke: 'zulage' },
      base: { Spachteldicke: '2' },
      template: t(
        'Untergrund aus ',
        { field: 'Untergrund' },
        ' vollflächig mit zementärer, selbstverlaufender Spachtelmasse spachteln, mittlere Dicke 2 mm, für Stuhlrollen geeignet.\nNach dem Trocknen fein schleifen und absaugen.',
      ),
    },
  },
  {
    title: 'Sockel und Randstreifen',
    list: 'rooms',
    config: {
      quantityBy: 'Umfang',
      uses: { Sockel: 'trennt', 'Randdämmstreifen abschneiden': 'eigene' },
      template: t(
        { field: 'Sockel' },
        ' liefern und an der Wand befestigen, Innen- und Außenecken sauber ausbilden, Stöße dicht schließen.\nBelag im Raum: ',
        { field: 'Belag Boden' },
        '.',
      ),
    },
  },
  {
    title: 'Anschlussfugen an Türzargen',
    list: 'doors',
    config: {
      uses: { Zarge: 'trennt', Leibung: 'zulage' },
      base: { Leibung: '10 bis 15 cm' },
      template: t(
        'Dauerelastische Fuge zwischen Bodenbelag und ',
        { field: 'Zarge' },
        ' herstellen, beidseitig, Flanken vorbehandeln, Fuge hinterfüllen, Farbton passend zum Belag, je Zarge.',
      ),
    },
  },
  {
    title: 'Treppen',
    list: 'stairs',
    config: {
      quantityBy: 'Stufen',
      uses: {
        Belag: 'trennt',
        Laufbreite: 'trennt',
        'Trittkante und seitlicher Abschluss': 'eigene',
      },
      template: t(
        'Belag aus ',
        { field: 'Belag', writtenOut: true },
        ' auf Tritt- und Setzstufen gerader Treppenläufe liefern und vollflächig kleben, je Stufe.\nLaufbreite ',
        { field: 'Laufbreite' },
        ' ',
        { unit: 'Laufbreite' },
        '.',
      ),
    },
  },
  {
    title: 'Reinigung, Pflege und Schutz',
    list: 'rooms',
    config: {
      quantityBy: 'NRF',
      uses: { Bauschlussreinigung: 'trennt', Ersteinpflege: 'eigene', Schutzabdeckung: 'eigene' },
      template: t(
        'Bodenbelag nach Abschluss der eigenen Arbeiten reinigen: saugen und kehren, danach nass mit Neutralreiniger nach Angabe des Belagsherstellers.',
      ),
    },
  },
];

const service = (
  id: string,
  title: string,
  text: string,
  unit: string,
  quantity: number,
): Service => ({
  id,
  kind: 'standard',
  title,
  text,
  unit,
  quantity,
  options: [],
  chosen: '',
  active: true,
  reference: '',
  clause: '',
  edition: '',
});

/**
 * The services of the Leistungsfächer (postponed since B5.24, not loaded by the example): what follows from no measurement, each a Standardposition
 * with the quantity the (invented) planner entered. The hours of Stundenlohn are the planner's
 * estimate, said in the text. None is said to be a Nebenleistung or a Besondere Leistung.
 */
export function kiebitzhangServices(): Service[] {
  const hourly =
    'Nur auf schriftliche Anordnung der Bauleitung; Stundenzettel täglich vorlegen. Die Stundenzahl ist eine Schätzung des Planers.';
  return [
    service(
      'baustelleneinrichtung',
      'Baustelleneinrichtung',
      'Baustelle für die eigenen Leistungen einrichten, vorhalten und räumen, Lager- und Arbeitsflächen nach Abstimmung mit der Bauleitung, eigene Abfälle entsorgen.',
      'psch',
      1,
    ),
    service(
      'produktdokumentation',
      'Produktdokumentation',
      'Datenblätter, Sicherheitsdatenblätter und Nachweise aller verwendeten Materialien und Hilfsstoffe vor Beginn der Arbeiten übergeben, nach Positionen des LV geordnet, in digitaler Form.',
      'psch',
      1,
    ),
    service(
      'pflegeanleitung',
      'Dokumentation und Pflegeanleitung',
      'Datenblätter der verlegten Beläge mit Pflege- und Wartungsanleitung spätestens zur Abnahme übergeben, digital und auf Papier.',
      'psch',
      1,
    ),
    service('stundenlohn-facharbeiter', 'Stundenlohnarbeiten, Facharbeiter', hourly, 'h', 20),
    service('stundenlohn-helfer', 'Stundenlohnarbeiten, Helfer', hourly, 'h', 20),
  ];
}
