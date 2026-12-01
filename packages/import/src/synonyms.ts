/**
 * What a column can be called.
 *
 * Every office names its room book differently, and the same office changes
 * its mind between projects. This table is the cheap half of column detection
 * — the half that works when the header is written in a language a human
 * would recognise. `detect.ts` adds the other half, which looks at what is
 * actually in the column.
 *
 * It is deliberately *data*, editable by the planner later: a büro-specific
 * header like `OB-Boden` belongs in a mapping profile, not in a commit.
 */

export interface FieldSynonyms {
  /** Target field key, matching the room-data fields of the module. */
  field: string;
  label: string;
  /** Alternative spellings, lower case, without units or brackets. */
  synonyms: string[];
}

export const ROOM_SYNONYMS: readonly FieldSynonyms[] = [
  {
    field: 'number',
    label: 'Raumnummer',
    synonyms: [
      'raum-nr',
      'raumnr',
      'raumnummer',
      'raum nr',
      'nr',
      'nummer',
      'raum-id',
      'raumid',
      'raum',
      'rm-nr',
      'room no',
      'room number',
      'room id',
      'nr.',
    ],
  },
  {
    field: 'name',
    label: 'Raumname',
    synonyms: [
      'raumbezeichnung',
      'bezeichnung',
      'raumname',
      'name',
      'benennung',
      'nutzung raum',
      'room name',
      'description',
      'bez',
    ],
  },
  {
    field: 'storey',
    label: 'Geschoss',
    synonyms: [
      'geschoss',
      'ebene',
      'etage',
      'stockwerk',
      'gesch',
      'eg/og',
      'storey',
      'floor',
      'level',
      'bauteil/geschoss',
    ],
  },
  {
    field: 'floorArea',
    label: 'Bodenfläche',
    synonyms: [
      'fläche',
      'flaeche',
      'bodenfläche',
      'grundfläche',
      'nrf',
      // Netto-Grundfläche and Netto-Raumfläche: room books use both headings
      // for the room's floor area. The unit is read from the heading.
      'ngf',
      'netto-grundfläche',
      'netto grundfläche',
      'nettogrundfläche',
      'nettoraumfläche',
      'netto-raumfläche',
      'netto raumfläche',
      'nuf',
      'nf',
      'raumfläche',
      'fl',
      'area',
      'floor area',
      'qm',
      'quadratmeter',
    ],
  },
  {
    field: 'perimeter',
    label: 'Umfang',
    synonyms: ['umfang', 'u', 'wandlänge', 'raumumfang', 'perimeter', 'umf'],
  },
  {
    field: 'height',
    label: 'Lichte Höhe',
    synonyms: [
      'lichte höhe',
      'lichte hoehe',
      'raumhöhe',
      'höhe',
      'hoehe',
      'lh',
      'lrh',
      'clear height',
      'height',
      'h',
      'deckenhöhe',
    ],
  },
  {
    field: 'finishFloor',
    label: 'Belag Boden',
    synonyms: [
      'belag boden',
      'boden',
      'bodenbelag',
      'ob boden',
      'ob-boden',
      'fußboden',
      'fussboden',
      'floor covering',
      'floor finish',
      'belag fb',
    ],
  },
  {
    field: 'finishWall',
    label: 'Belag Wand',
    synonyms: [
      'belag wand',
      'wand',
      'wandbelag',
      'ob wand',
      'ob-wand',
      'wandoberfläche',
      'wall covering',
      'wall finish',
      'wände',
    ],
  },
  {
    field: 'finishCeiling',
    label: 'Belag Decke',
    synonyms: [
      'belag decke',
      'decke',
      'deckenbelag',
      'deckenbekleidung',
      'ob decke',
      'ob-decke',
      'deckenoberfläche',
      'ceiling covering',
      'ceiling finish',
    ],
  },
  {
    field: 'finishSkirting',
    label: 'Sockel',
    synonyms: [
      'sockel',
      'sockelleiste',
      'sockelausbildung',
      'fußleiste',
      'fussleiste',
      'skirting',
      'skirting board',
    ],
  },
  {
    field: 'openings',
    label: 'Öffnungen',
    synonyms: [
      'öffnungen',
      'oeffnungen',
      'türen/fenster',
      'tueren/fenster',
      'öffnungen abzug',
      'abzüge',
      'openings',
      'doors/windows',
      't/f',
    ],
  },
  {
    field: 'bauabschnitt',
    label: 'Bauabschnitt',
    synonyms: ['bauabschnitt', 'ba', 'bauteil-abschnitt', 'bauteilabschnitt', 'abschnitt', 'construction section'],
  },
];

/**
 * Reduce a header cell to something comparable.
 *
 * Strips the unit in brackets (`Fläche [m²]`), punctuation and extra spaces,
 * so `Fläche [m²]`, `Flaeche(m2)` and `FLÄCHE` all meet in the middle.
 */
export function normaliseHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/[[(][^\])]*[\])]/g, ' ')
    .replace(/[²³]/g, '')
    .replace(/[_/\\]+/g, ' ')
    .replace(/[.,:;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Exact synonym hit, if there is one. */
export function matchByName(header: string): string | null {
  const needle = normaliseHeader(header);
  if (needle === '') return null;
  for (const entry of ROOM_SYNONYMS) {
    if (entry.synonyms.includes(needle)) return entry.field;
  }
  return null;
}

/**
 * A weaker hit: the header contains a synonym, or vice versa.
 *
 * Only synonyms of three characters or more take part — otherwise `h` would
 * match half the sheet.
 */
export function matchByNamePart(header: string): string | null {
  const needle = normaliseHeader(header);
  if (needle.length < 2) return null;
  let best: { field: string; length: number } | null = null;
  for (const entry of ROOM_SYNONYMS) {
    for (const synonym of entry.synonyms) {
      if (synonym.length < 3) continue;
      if (!needle.includes(synonym) && !synonym.includes(needle)) continue;
      if (!best || synonym.length > best.length)
        best = { field: entry.field, length: synonym.length };
    }
  }
  return best?.field ?? null;
}

export function labelOf(field: string): string {
  return ROOM_SYNONYMS.find((entry) => entry.field === field)?.label ?? field;
}
