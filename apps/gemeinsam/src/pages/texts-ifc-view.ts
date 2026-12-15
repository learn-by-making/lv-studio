/** The page of the IFC-Ansicht (NE8.1) and an element of it in „Eigenschaften“. Visible words German, keys English. */
export const TEXTS_IFC_VIEW = {
  /** What each step shows: the tooltip of its tab. */
  leads: {
    Grundriss: 'Der Schnitt durch ein Geschoss, 1 m über dessen Höhe.',
    Axonometrie: 'Das Modell von schräg oben, parallel projiziert.',
  } as Record<string, string>,
  /** Without a model: what is missing, in a word; what to do is its tooltip. */
  noModel: 'Kein Modell',
  noModelTip: 'An IN eine IFC-Datei laden und mit dem Eingang „Modell“ verbinden.',
  unreadable: (file: string, error: string) => `„${file}“ ist kein lesbares IFC-Modell: ${error}`,
  /** The file shown and how much of it is drawn exactly. */
  file: (name: string, schema: string) => `Modell „${name}“ · ${schema}`,
  storey: 'Geschoss',
  storeyNoHeight: (name: string) => `${name} (ohne Höhe)`,
  turn: 'Blick',
  turns: {
    45: 'von Südwesten',
    135: 'von Nordwesten',
    225: 'von Nordosten',
    315: 'von Südosten',
  } as Record<number, string>,
  colourBy: 'Farbe nach',
  byClass: 'IFC-Klasse',
  /** A column of a Liste at the input; with several Listen, which one. */
  byColumn: (list: number | null, column: string) =>
    list === null ? `Spalte ${column}` : `Spalte ${column} (Liste ${list})`,
  /** The legend (its accessible name): a colour never stands alone, the word beside it. */
  legend: 'Legende',
  more: 'weitere',
  withoutValue: (n: number) => `${n} ohne Wert: neutral`,
  withoutValueTip: 'ohne Wert in der gewählten Spalte: neutral gezeichnet',
  notInList: (n: number) => `${n} nicht in der Liste: neutral`,
  notInListTip: 'nicht in der Liste: neutral gezeichnet',
  noGlobalId: 'keine Spalte „GlobalId“',
  noGlobalIdTip: 'Ohne Spalte „GlobalId“ kann die Liste nichts einfärben.',
  /** The signs of the drawing, said in words. */
  chosenSign: 'gewählt: dicke Linie',
  litSign: 'hervorgehoben: gestrichelte Linie',
  litSignTip: 'ein Befund oder eine Zeile einer Liste am Eingang',
  boxSign: 'Hüllquader: nur der Umriss',
  boxSignTip: 'Hüllquader aus der Datei',
  lit: (n: number) => `${n} hervorgehoben`,
  litTip: 'aus Befunden und Listen am Eingang',
  /** What cannot be drawn exactly is named, never approximated. */
  notDrawn: (n: number) =>
    n === 0 ? 'alles exakt gezeichnet' : `${n} ${n === 1 ? 'Objekt' : 'Objekte'} nicht exakt darstellbar`,
  notDrawnList: 'Nicht exakt darstellbar',
  noStoreyHeight: 'Geschoss ohne Höhe: kein Schnitt',
  nothingCut: 'nichts im Schnitt',
  nothingCutTip: 'Der Schnitt trifft in diesem Geschoss kein exakt lesbares Objekt.',
  nothingFaces: 'nichts exakt lesbar',
  nothingFacesTip: 'Kein Objekt des Modells ist exakt lesbar: nichts zu zeichnen.',
  /** The drawing and its zoom. */
  drawing: (view: string) =>
    `${view} des Modells: Element anklicken wählt es, Mausrad zoomt, Ziehen verschiebt`,
  zoomIn: 'Vergrößern',
  zoomOut: 'Verkleinern',
  fit: 'Einpassen',
  zoomValue: (percent: number) => `${percent} %`,
  choose: (label: string) => `${label} wählen`,
  /** „Eigenschaften“ of a chosen element. */
  element: 'Element',
  elementGone: 'Element nicht mehr im Modell',
  fieldsHead: {
    attribut: 'Attribute',
    kontext: 'Lage',
    eigenschaft: 'Eigenschaften',
    menge: 'Mengen',
  } as Record<string, string>,
  facts: {
    name: 'Name',
    klasse: 'IFC-Klasse',
    geschoss: 'Geschoss',
    globalId: 'GlobalId',
    darstellung: 'Darstellung',
  },
  status: {
    exakt: 'exakt gezeichnet',
    'nicht-exakt': 'nicht exakt darstellbar',
    'ohne-geometrie': 'ohne Geometrie',
  } as Record<string, string>,
  noFields: 'keine weiteren Werte',
  missing: 'fehlt',
  missingSign: '–',
};
