/**
 * Reading the claimed properties out of a manufacturer text.
 *
 * Only what is written is read. A pattern that does not match leaves the words
 * where they are — the rest of the text stays text, and nothing here fills in a
 * class, a unit or a value the text did not state. Every Kennwert keeps the
 * exact words it was read from (`fundstelle`), so the planner can see why.
 *
 * The patterns are a vocabulary of *names of properties* (Dicke, Rutschhemmung,
 * Brandverhalten …), never thresholds or the wording of a standard.
 */

export interface KeyFigure {
  /** The property, as this reader names it, e.g. „Rutschhemmung". */
  merkmal: string;
  /** The value as written, e.g. „R9", „3,0 mm", „stumpfmatt". */
  wert: string;
  /** The number inside the value, where there is exactly one readable. */
  zahl: number | null;
  /** The unit as written next to the number, where there is one. */
  einheit: string | null;
  /** The words the value was read from, exactly as in the text. */
  fundstelle: string;
  /**
   * Whether this property describes *performance* a product has to meet.
   *
   * Colour and consumption are read but are not criteria: „Farbe Anthrazit"
   * selects, it does not say what makes a product equivalent. A text whose only
   * Kennwerte are of this kind is a text without criteria.
   */
  kriterium: boolean;
}

const NUMBER = String.raw`\d+(?:[.,]\d+)?`;
const LENGTH = '(?:mm|cm|m)';

function numberFrom(text: string): number | null {
  const m = /\d+(?:[.,]\d+)?/.exec(text);
  if (!m) return null;
  return Number(m[0].replace(',', '.'));
}

interface Pattern {
  merkmal: string;
  re: RegExp;
  /** Group holding the value; default the whole match. */
  gruppe?: number;
  /** Group holding the unit, where there is one. */
  einheit?: number;
  kriterium?: boolean;
}

/**
 * The vocabulary. Order matters: earlier patterns claim their words first, so
 * „Gesamtdicke 3,0 mm" is read once, as Dicke, and not again by a later one.
 */
const PATTERNS: Pattern[] = [
  {
    merkmal: 'Dicke',
    re: new RegExp(
      String.raw`\b(?:Gesamt|Nutzschicht|Belag)?dicke\s*:?\s*(${NUMBER})\s*(${LENGTH})\b`,
      'gi',
    ),
    gruppe: 1,
    einheit: 2,
  },
  {
    merkmal: 'Höhe',
    re: new RegExp(String.raw`\bHöhe\s*:?\s*(${NUMBER})\s*(${LENGTH})\b`, 'gi'),
    gruppe: 1,
    einheit: 2,
  },
  {
    merkmal: 'Breite',
    re: new RegExp(String.raw`\b(?:Bahnen)?breite\s*:?\s*(${NUMBER})\s*(${LENGTH})\b`, 'gi'),
    gruppe: 1,
    einheit: 2,
  },
  {
    merkmal: 'Format',
    re: new RegExp(
      String.raw`\b(?:Format\s*:?\s*)?(${NUMBER}\s*[x×]\s*${NUMBER}(?:\s*[x×]\s*${NUMBER})?)\s*(${LENGTH})\b`,
      'gi',
    ),
    gruppe: 1,
    einheit: 2,
  },
  { merkmal: 'Rutschhemmung', re: /\b(?:Rutschhemmung\s*:?\s*)?(R(?:9|1[0-3]))\b/g, gruppe: 1 },
  {
    merkmal: 'Brandverhalten',
    re: /\b(?:Brandverhalten\s*:?\s*)?((?:A1|A2|B|C|D|E|F)fl(?:-s[12])?|(?:A2|B|C|D)-s[123],\s?d[012])(?![\w-])/g,
    gruppe: 1,
  },
  {
    merkmal: 'Emissionsklasse',
    re: /\b(?:Emissionsklasse\s*:?\s*([A-Z0-9+]+(?:\s?PLUS)?)|(EC\s?1(?:\s?PLUS|\s?R)?))\b/g,
  },
  { merkmal: 'Abriebgruppe', re: /\bAbriebgruppe\s*:?\s*([TPMF])\b/g, gruppe: 1 },
  { merkmal: 'Nassabriebklasse', re: /\bNassabriebklasse\s*:?\s*(\d)\b/g, gruppe: 1 },
  { merkmal: 'Deckvermögen', re: /\bDeckvermögen\s*:?\s*(Klasse\s*\d)\b/g, gruppe: 1 },
  {
    merkmal: 'Ergiebigkeit',
    re: new RegExp(String.raw`\bbei\s+(${NUMBER})\s*(m²/l)`, 'g'),
    gruppe: 1,
    einheit: 2,
  },
  {
    merkmal: 'Nutzungsklasse',
    re: /\bNutzungsklasse\s*:?\s*(\d{2}(?:\s*\/\s*\d{2})?)\b/g,
    gruppe: 1,
  },
  {
    merkmal: 'Eindruckverhalten',
    re: new RegExp(
      String.raw`\b(?:Rest)?[Ee]indruck(?:verhalten)?\s*:?\s*((?:unter|bis|max\.|<|≤)?\s*${NUMBER})\s*(mm)\b`,
      'g',
    ),
    gruppe: 1,
    einheit: 2,
  },
  {
    merkmal: 'Trittschallverbesserung',
    re: new RegExp(String.raw`\bTrittschall\w*\s*:?\s*(${NUMBER})\s*(dB)\b`, 'g'),
    gruppe: 1,
    einheit: 2,
  },
  {
    merkmal: 'Glanzgrad',
    re: /\bGlanzgrad\s*:?\s*(stumpfmatt|matt|seidenmatt|seidenglänzend|glänzend|hochglänzend)\b/gi,
    gruppe: 1,
  },
  {
    merkmal: 'Verbrauch',
    re: new RegExp(String.raw`(${NUMBER})\s*((?:ml|l|g|kg)/m²)`, 'g'),
    gruppe: 1,
    einheit: 2,
    kriterium: false,
  },
  {
    merkmal: 'Farbe',
    re: /\bFarb(?:e|ton)\s*:?\s*([A-ZÄÖÜ][\wäöüß]*(?:\s+\d+)?)/g,
    gruppe: 1,
    kriterium: false,
  },
  // Claims written as one word: phthalatfrei, PVC-frei, lösemittelfrei, emissionsarm.
  {
    merkmal: 'Eigenschaft',
    re: /(?<![\wäöüÄÖÜß-])((?:[A-Za-zÄÖÜäöüß]+-)?[a-zäöüß]*(?:frei|arm))(?![\wäöüß])/g,
    gruppe: 1,
  },
];

/** Words that end in -frei/-arm but are not material claims. */
const NO_PROPERTY = new Set(['einwandfrei', 'barrierefrei', 'fugenfrei', 'kostenfrei']);

/**
 * Generic „Merkmal: Wert" lines of a data sheet („- Bindemittel: Kaliwasserglas …").
 * Read as they stand: the heading is the property, the rest the value.
 */
const ROW_WITH_COLON = /^\s*[-•–*]?\s*([A-ZÄÖÜ][\wäöüß]+(?:\s[\wäöüß]+)?)\s*:\s*(.+?)\s*$/;

/** Headings of a „Merkmal: Wert" line that are not properties. */
const NO_FEATURE =
  /^(hersteller|herstellerin|fabrikat|leitfabrikat|produkt|marke|modell|serie|erzeugnis|hinweis|ausschreibungstext|eigenschaften|technische angaben|alle namen frei erfunden)/i;

export interface KeyFigureFind extends KeyFigure {
  /** Character range in the text that was read. */
  von: number;
  bis: number;
}

/** Every Kennwert in a text, in reading order, each range read at most once. */
export function readKeyFigures(text: string): KeyFigureFind[] {
  const finds: KeyFigureFind[] = [];
  const occupied: [number, number][] = [];
  const free = (from: number, until: number) => occupied.every(([a, b]) => until <= a || from >= b);

  for (const pattern of PATTERNS) {
    pattern.re.lastIndex = 0;
    for (const m of text.matchAll(pattern.re)) {
      const from = m.index ?? 0;
      const until = from + m[0].length;
      if (!free(from, until)) continue;
      const raw = (pattern.gruppe ? m[pattern.gruppe] : (m[1] ?? m[2] ?? m[0])) ?? m[0];
      const unit = pattern.einheit ? (m[pattern.einheit] ?? null) : null;
      if (
        pattern.merkmal === 'Eigenschaft' &&
        (NO_PROPERTY.has(raw.toLowerCase()) || (raw.length < 7 && !raw.includes('-')))
      ) {
        continue;
      }
      const value = unit ? `${raw.trim()} ${unit}` : raw.trim();
      occupied.push([from, until]);
      finds.push({
        merkmal: pattern.merkmal,
        wert: value,
        zahl: unit || pattern.merkmal === 'Nassabriebklasse' ? numberFrom(raw) : null,
        einheit: unit,
        fundstelle: m[0].trim(),
        kriterium: pattern.kriterium !== false,
        von: from,
        bis: until,
      });
    }
  }

  // „Merkmal: Wert" lines whose value nothing above has read.
  let offset = 0;
  for (const line of text.split('\n')) {
    const m = ROW_WITH_COLON.exec(line);
    if (m && !NO_FEATURE.test(m[1] ?? '')) {
      const valueStart = offset + line.indexOf(m[2] ?? '', line.indexOf(':'));
      const valueEnd = valueStart + (m[2] ?? '').length;
      if (free(valueStart, valueEnd)) {
        occupied.push([valueStart, valueEnd]);
        finds.push({
          merkmal: (m[1] ?? '').trim(),
          wert: (m[2] ?? '').trim(),
          zahl: null,
          einheit: null,
          fundstelle: line.trim().replace(/^[-•–*]\s*/, ''),
          kriterium: true,
          von: valueStart,
          bis: valueEnd,
        });
      }
    }
    offset += line.length + 1;
  }

  return finds.sort((a, b) => a.von - b.von);
}

/** Kennwerte that count as criteria (see `Kennwert.kriterium`). */
export function criteriaOf(keyFigures: readonly KeyFigure[]): KeyFigure[] {
  return keyFigures.filter((k) => k.kriterium);
}
