/**
 * German column headers for result tables (English names in code never reach the
 * screen or a file). A result table made from objects (`objectsTable` in `result-files.ts`) gets its
 * columns from the objects' field names; this module turns each into the word a person reads.
 *
 * Rooms use the words of the Raumliste import (`ROOM_FIELD_LABEL`, the mapping screen), everything
 * else the table below. A field nobody has named yet still gets a readable header (words split at
 * capitals, first letter upper case), never the bare field name.
 */
import { ROOM_FIELD_LABEL } from '@lv-studio/flaechen';
import type { PortKind } from '@lv-studio/workflow';

/** Words for the fields of what blocks give on table outputs: rooms, openings, proposals, prices, notes, findings. */
export const COLUMN_LABEL: Readonly<Record<string, string>> = {
  // Common
  id: 'Kennung',
  key: 'Schlüssel',
  name: 'Name',
  kind: 'Art',
  art: 'Art',
  type: 'Typ',
  label: 'Bezeichnung',
  value: 'Wert',
  text: 'Text',
  note: 'Bemerkung',
  notiz: 'Notiz',
  hint: 'Hinweis',
  hinweis: 'Hinweis',
  hinweise: 'Hinweise',
  source: 'Quelle',
  quelle: 'Quelle',
  reason: 'Grund',
  grund: 'Grund',
  status: 'Status',
  state: 'Zustand',
  count: 'Anzahl',
  anzahl: 'Anzahl',
  number: 'Nummer',
  nr: 'Nr.',
  at: 'Am',
  am: 'Am',
  by: 'Von',
  date: 'Datum',
  datum: 'Datum',
  datumRoh: 'Datum wie geschrieben',
  confirmed: 'Bestätigt',
  block: 'Baustein',
  datei: 'Datei',
  file: 'Datei',
  bericht: 'Bericht',
  // Rooms and openings
  storey: 'Geschoss',
  usage: 'Nutzung',
  section: 'Bauabschnitt',
  openingsRaw: 'Öffnungen wie geschrieben',
  width: 'Breite',
  height: 'Höhe',
  area: 'Fläche',
  floor: 'Boden',
  wall: 'Wand',
  ceiling: 'Decke',
  rooms: 'Räume',
  room: 'Raum',
  component: 'Bauteil',
  frame: 'Zarge',
  wallThickness: 'Wanddicke',
  // Positions and proposals
  oz: 'OZ',
  positionKey: 'Positionsschlüssel',
  positionNumber: 'Positionsnummer',
  titleKey: 'Titelschlüssel',
  titleName: 'Titel',
  title: 'Titel',
  titel: 'Titel',
  shortText: 'Kurztext',
  kurztext: 'Kurztext',
  kurztextAnzeige: 'Kurztext',
  longText: 'Langtext',
  langtext: 'Langtext',
  langtextRoh: 'Langtext wie geschrieben',
  quantity: 'Menge',
  menge: 'Menge',
  unit: 'Einheit',
  einheit: 'Einheit',
  unitPrice: 'EP',
  ep: 'EP',
  gp: 'GP',
  totalPrice: 'GP',
  formula: 'Formel',
  skipped: 'Übersprungen',
  quantityMissing: 'Menge fehlt',
  mengeFehlt: 'Menge fehlt',
  module: 'Modul',
  entries: 'Einträge',
  costGroup: 'Kostengruppe',
  kostengruppe: 'Kostengruppe',
  kg: 'KG',
  herkunft: 'Herkunft',
  origin: 'Herkunft',
  // Prices
  lv: 'LV',
  min: 'Min.',
  median: 'Median',
  max: 'Max.',
  mittelwert: 'Mittelwert',
  vorschlag: 'Vorschlag',
  bieter: 'Bieter',
  bieterkommentar: 'Kommentar des Bieters',
  schaetzpreis: 'Schätzpreis',
  budgetpreis: 'Budgetpreis',
  referenz: 'Referenz',
  eigenerEp: 'Eigener EP',
  eigenerAuffaellig: 'Eigener EP auffällig',
  auffaellig: 'Auffällig',
  abweichungProzent: 'Abweichung %',
  lage: 'Lage',
  doppelt: 'Doppelt',
  summe: 'Summe',
  ohnePreis: 'Ohne Preis',
  // Notes and findings
  severity: 'Schwere',
  check: 'Prüfung',
  seite: 'Seite',
  verfasser: 'Verfasser',
  antwort: 'Antwort',
  spur: 'Workflow',
  track: 'Workflow',
  ozHinweis: 'Hinweis zur OZ',
  ozHerkunft: 'Herkunft der OZ',
  rect: 'Stelle auf der Seite',
  zeilenId: 'Zeile',
  zeile: 'Zeile',
  feld: 'Feld',
  field: 'Feld',
  dateiWert: 'Wert in der Datei',
  lvWert: 'Wert im LV',
  manuell: 'Von Hand',
  manual: 'Von Hand',
  eps: 'EP der Bieter',
  kandidaten: 'Kandidaten',
  // Costs
  bezeichnung: 'Bezeichnung',
  gewerk: 'Gewerk',
  trade: 'Gewerk',
  los: 'Los',
  ebene: 'Ebene',
  eltern: 'Übergeordnete KG',
  stand: 'Stand',
  // Products and register
  bauteil: 'Bauteil',
  kriterien: 'Kriterien',
  kennwerte: 'Kennwerte',
  nennen: 'Name ausschreiben',
  begruendung: 'Begründung',
  manufacturer: 'Hersteller',
  hersteller: 'Hersteller',
  product: 'Produkt',
  produkt: 'Produkt',
  amount: 'Betrag',
  betrag: 'Betrag',
};

/** Words of a field nobody has named: split at capitals, first letter upper case. */
function readable(key: string): string {
  const words = key
    .replace(/([a-zäöüß0-9])([A-ZÄÖÜ])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}

function labelOf(key: string, port: PortKind | undefined): string {
  if (port === 'rooms' && key in ROOM_FIELD_LABEL) return ROOM_FIELD_LABEL[key as keyof typeof ROOM_FIELD_LABEL];
  return COLUMN_LABEL[key] ?? readable(key);
}

/**
 * The header a person reads for a field of a result table. `a.b` (one level of nesting) becomes
 * „A: B“. `port` picks the words of its kind first (rooms: the Raumliste words).
 */
export function columnLabel(key: string, port?: PortKind): string {
  const dot = key.indexOf('.');
  if (dot > 0) return `${labelOf(key.slice(0, dot), port)}: ${labelOf(key.slice(dot + 1), port)}`;
  return labelOf(key, port);
}
