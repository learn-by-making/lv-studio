import { generateQuantityFan } from '@lv-studio/mengenfaecher';
import { listenAt, listeTable } from '../liste-read.js';
import { defineBehaviour } from './behaviour.js';

export const mengenfaecherBehaviour = defineBehaviour('mengenfaecher', {
  kind: 'quantities',
  slot: 'mengenfaecher',
  /**
   * Mengenfächer: one component row into several positions.
   *
   * Like „Listen → LV" it holds its own configuration — which column is a
   * quantity, in which unit, divided how — because that belongs to one
   * specific table. A table arriving with a different header is reported
   * rather than mapped by position.
   */
  runner: (context) => ({ inputs }) => {
    const { table, settings } = context.fans;
    if (!table || !settings) throw new Error('Keine Bauteilliste zugeordnet.');

    // Any Liste, whatever its Listenart: Listen → LV takes any list, a kind is only a preset.
    // A Liste the project's room, door or fixture list or a model handed on (`read`) is not a list
    // to map: before KA2 those travelled on wires of their own.
    const arrived = listenAt(inputs).filter((l) => l.read === undefined);
    // Reported only when no Liste on the wire is the mapped one (a model hands on its rooms too).
    const same = (payload: (typeof arrived)[number]) =>
      listeTable(payload).header.join('\u0000') === table.header.join('\u0000');
    const mismatched = arrived.some(same) ? [] : arrived;
    if (mismatched.length > 0) {
      throw new Error(
        `Die Spaltenzuordnung gehört zu einer anderen Liste (${mismatched[0]?.note ?? ''}). Liste im Block öffnen und Spalten neu zuordnen.`,
      );
    }

    const result = generateQuantityFan(table, settings);
    if (result.proposals.length === 0) {
      throw new Error('Die Bauteilliste ergab keine Positionen.');
    }
    return { positions: [result] };
  },
});
