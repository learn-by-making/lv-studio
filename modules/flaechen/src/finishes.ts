import type { Room } from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';
import { DEFINITIONS, FINISH, type SelectorField } from './definitions.js';

/**
 * Reading a finish word out of what a room book actually writes.
 *
 * The generator selects on a small vocabulary („Linoleum", „Anstrich", „Putz"),
 * and room books write descriptions („Linoleum 2,5 mm, Farbe nach
 * Bemusterung"). Exact comparison produced one position out of 37 rooms for
 * the Lindenhof list, with no message — the worst kind of result, one that
 * looks finished.
 *
 * So the comparison is tolerant, and honest about it:
 *
 * - case and whitespace are normalised;
 * - a value equal to a vocabulary word is that word;
 * - otherwise a value that **contains exactly one** vocabulary word of its
 *   field is read as that word, and the reading is written down
 *   („„Linoleum 2,5 mm …" als Linoleum erkannt") in the formula and in a
 *   warning, so a planner can see it and disagree;
 * - a value containing **two** words („Estrich mit Teppich") is ambiguous
 *   and is reported, not decided — picking one would put the cost on a trade
 *   by alphabetical accident;
 * - a value containing none is reported with its rooms: no template, not
 *   tendered. Nothing is dropped silently.
 *
 * No synonyms are invented here. „Dispersion" is a paint, but whether the
 * office means the `Anstrich` position by it is the office's decision, made
 * by writing the word or by mapping it; a synonym list would be a guess with
 * a tidy face.
 */

/**
 * Values the generator reads but does not turn into a position of their own.
 * `Abhangdecke` decides whether the wall height runs up to the slab.
 */
export const READ_WITHOUT_POSITION: Partial<Record<SelectorField, string[]>> = {
  finishCeiling: [FINISH.suspendedCeiling],
};

export const FINISH_FIELDS: readonly SelectorField[] = [
  'finishFloor',
  'finishWall',
  'finishCeiling',
  'finishSkirting',
];

/** How a field is named in a message: „Belag „Parkett" in 4 Räumen". */
export const FINISH_FIELD_LABEL: Record<SelectorField, string> = {
  finishFloor: 'Belag',
  finishWall: 'Wandoberfläche',
  finishCeiling: 'Decke',
  finishSkirting: 'Sockel',
};

/** Every word the generator recognises for a field, over all definitions. */
export function finishVocabulary(field: SelectorField): string[] {
  return [
    ...new Set([
      ...DEFINITIONS.filter((definition) => definition.selector?.field === field).map(
        (definition) => definition.selector?.value as string,
      ),
      ...(READ_WITHOUT_POSITION[field] ?? []),
    ]),
  ];
}

function normalise(value: string): string {
  return value.toLocaleLowerCase('de-DE').replace(/\s+/g, ' ').trim();
}

export type FinishReading =
  /** Nothing written, or nothing a word could be in („—", „-"). */
  | { kind: 'empty' }
  /** Equal to a vocabulary word, up to case and whitespace. */
  | { kind: 'exact'; word: string }
  /** Exactly one vocabulary word contained in a longer description. */
  | { kind: 'contained'; word: string }
  /** Two or more words contained: reported, not chosen. */
  | { kind: 'ambiguous'; candidates: string[] }
  /** No vocabulary word at all. */
  | { kind: 'unknown' };

/** Read one room-book value against the vocabulary of its field. */
export function readFinish(field: SelectorField, raw: string): FinishReading {
  const value = normalise(raw);
  if (!/\p{L}/u.test(value)) return { kind: 'empty' };
  const vocabulary = finishVocabulary(field);
  const exact = vocabulary.find((word) => normalise(word) === value);
  if (exact) return { kind: 'exact', word: exact };

  let found = vocabulary.filter((word) => value.includes(normalise(word)));
  // One mention, two words: „Wandfliesen" also contains „Fliesen". The shorter
  // word inside the longer one is the same mention, not a second candidate.
  found = found.filter(
    (word) => !found.some((other) => other !== word && normalise(other).includes(normalise(word))),
  );
  if (found.length === 1) return { kind: 'contained', word: found[0] as string };
  if (found.length > 1) return { kind: 'ambiguous', candidates: found };
  return { kind: 'unknown' };
}

/** The canonical word a room's field is read as, or `null`. */
export function recognisedFinish(field: SelectorField, raw: string): string | null {
  const reading = readFinish(field, raw);
  return reading.kind === 'exact' || reading.kind === 'contained' ? reading.word : null;
}

/** One description read as a vocabulary word, for the formula. */
export interface FinishRecognition {
  field: SelectorField;
  raw: string;
  word: string;
  rooms: string[];
}

export interface FinishResolution {
  /**
   * The rooms with every finish replaced by the word it was read as. An
   * ambiguous or unknown value stays as written, so it matches nothing.
   * Only for the calculation — the room list the planner sees is untouched.
   */
  rooms: Room[];
  recognitions: FinishRecognition[];
  warnings: Warning[];
}

function shortened(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.length > 40 ? `${trimmed.slice(0, 38).trimEnd()} …` : trimmed;
}

function roomCount(n: number): string {
  return n === 1 ? '1 Raum' : `${n} Räumen`;
}

/** The sentence a formula carries for one recognition. */
export function recognitionNote(recognition: FinishRecognition): string {
  return `„${shortened(recognition.raw)}" als ${recognition.word} erkannt (${recognition.rooms.join(', ')})`;
}

/**
 * Read every room's finishes, once, before generating.
 *
 * Grouped by distinct value rather than by room: a list of 37 rooms with five
 * descriptions gives five readings a person can check, not 37.
 */
export function resolveFinishes(rooms: readonly Room[]): FinishResolution {
  const recognitions: FinishRecognition[] = [];
  const warnings: Warning[] = [];
  const resolved = rooms.map((room) => ({ ...room }));

  for (const field of FINISH_FIELDS) {
    const byValue = new Map<string, { raw: string; reading: FinishReading; rooms: string[] }>();
    resolved.forEach((room) => {
      const raw = room[field];
      const key = normalise(raw);
      const entry = byValue.get(key) ?? { raw, reading: readFinish(field, raw), rooms: [] };
      entry.rooms.push(room.id);
      byValue.set(key, entry);
      if (entry.reading.kind === 'exact' || entry.reading.kind === 'contained') {
        room[field] = entry.reading.word;
      }
    });

    for (const { raw, reading, rooms: ids } of byValue.values()) {
      const label = FINISH_FIELD_LABEL[field];
      if (reading.kind === 'contained') {
        const recognition = { field, raw, word: reading.word, rooms: ids };
        recognitions.push(recognition);
        warnings.push({
          kind: 'finishRecognised',
          // A reading said for the record: plain information, no notice.
          role: 'information',
          text: `${label} „${shortened(raw)}" in ${roomCount(ids.length)} als ${reading.word} erkannt`,
          hint: `Das Wort „${reading.word}" steht in der Beschreibung; daran wurde die Position zugeordnet. Räume: ${ids.join(', ')}. Ist etwas anderes gemeint, die Raumliste anpassen.`,
        });
      } else if (reading.kind === 'ambiguous') {
        warnings.push({
          kind: 'finishAmbiguous',
          text: `${label} „${shortened(raw)}" in ${roomCount(ids.length)}: passt zu ${reading.candidates.join(' und ')} — nicht zugeordnet, nicht ausgeschrieben`,
          hint: `Die Beschreibung enthält mehrere bekannte Wörter; welches gemeint ist, entscheidet der Planer. Räume: ${ids.join(', ')}.`,
        });
      } else if (reading.kind === 'unknown') {
        warnings.push({
          kind: 'finishUnknown',
          // No position template: the entry is not tendered — a missing value, not a task.
          role: 'fehlt',
          missing: 'vorlage',
          text: `${label} „${shortened(raw)}" in ${roomCount(ids.length)}: keine Positionsvorlage — nicht ausgeschrieben`,
          hint: `Für diesen Eintrag gibt es keine Position im Generator. Räume: ${ids.join(', ')}. Bekannte Wörter: ${finishVocabulary(field).join(', ')}.`,
        });
      }
    }
  }

  return { rooms: resolved, recognitions, warnings };
}
