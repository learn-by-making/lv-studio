import { generateFromList } from '@lv-studio/list-lv';
import { listenAt, listeTable } from '../liste-read.js';
import { defineBehaviour } from './behaviour.js';

export const list2lvBehaviour = defineBehaviour('list2lv', {
  kind: 'quantities',
  slot: 'liste',
  /**
   * „Listen → LV": the table the planner mapped, turned into positions.
   *
   * The column mapping belongs to one specific table — it names its
   * headings. So a table arriving on the wire is used only when its header
   * is the one that was mapped; a different header is **reported**, never
   * mapped by position. A list whose columns were silently shifted by one
   * produces a plausible LV describing the wrong work.
   */
  runner: (context) => ({ inputs }) => {
    const { table, kind, mapping, settings } = context.list;
    if (!table || !kind) throw new Error('Keine Liste zugeordnet.');

    // Any Liste, whatever its Listenart: Listen → LV takes any list, a kind is only a preset.
    // A Liste the project's room, door or fixture list or a model handed on (`read`) is not a list
    // to map: before KA2 those travelled on wires of their own.
    const arrived = listenAt(inputs).filter((l) => l.read === undefined);
    // Reported only when no Liste on the wire is the mapped one: a model hands on its rooms beside
    // its element list, and the rooms are not the list this block was mapped for.
    const same = (payload: (typeof arrived)[number]) =>
      listeTable(payload).header.join('\u0000') === table.header.join('\u0000');
    const mismatched = arrived.some(same) ? [] : arrived;
    if (mismatched.length > 0) {
      throw new Error(
        `Die Spaltenzuordnung gehört zu einer anderen Liste (${mismatched[0]?.note ?? ''}). Liste im Block öffnen und Spalten neu zuordnen.`,
      );
    }

    const result = generateFromList(table, mapping, kind, settings, 'list2lv');
    if (result.proposals.length === 0) throw new Error('Die Liste ergab keine Positionen.');
    return { positions: [result] };
  },
});
