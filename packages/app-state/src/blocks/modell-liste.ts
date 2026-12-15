import { extractRoomData, mapSpacesToRooms, typeLabel } from '@lv-studio/bim';
import type { BuildingOpening } from '@lv-studio/lv-model';
import { evaluation, type ItoDefinition } from '@lv-studio/bim-pruefung';
import { roomsAsTable } from '@lv-studio/eigene-bausteine';
import { ifcToTable, listeFromTable } from '@lv-studio/wandler';
import { type Bundle, valuesOf } from '@lv-studio/workflow';
import { type ListeOnWire, type ModelRows, modelRowsOf, onWire } from '../liste-read.js';
import { checkModel, configText, modelFor, ok, sourceToTable, tablePayload } from '../runner-helpers.js';
import type { RunnerContext } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

/** The IFC class of the doors: what „Türen“ reads unless the planner names another class. */
const DOOR_CLASS = 'IfcDoor';

/** The spaces (no `klasse`) or the elements of one IFC class, read by the Wandler (`ifcToTable`). */
function modelTable(
  context: RunnerContext,
  wanted: string | undefined,
  inputs: Bundle,
  klasse: string | undefined,
  rows: ModelRows,
): ListeOnWire {
  const source = modelFor(context, wanted, inputs);
  const text = typeof source.model === 'string' ? source.model : source.text;
  if (text === undefined) throw new Error('„Modell → Liste“ braucht den Dateitext des Modells.');
  const result = ifcToTable(text, source.name, klasse === undefined ? {} : { klassen: [klasse] });
  const tables = ok(result);
  const label = klasse === undefined ? 'Räume' : typeLabel(klasse.toUpperCase());
  const table = klasse === undefined ? tables.raeume : tables.elemente.find((entry) => entry.name === label);
  if (!table) throw new Error(`${label} kommt im Modell nicht vor.`);
  return tablePayload(table, source.name, result.bericht, rows);
}

/**
 * The model's door openings with the rooms they connect (KA2.6, NB5.3): read from the space
 * boundaries (`extractRoomData`, `mapSpacesToRooms`), each keeping `rooms` as the model has them; a
 * second room is never inferred. `null` where the model's text is not at hand: the Liste then goes on
 * without them and a reader behind it reads the table as before.
 */
function doorOpenings(context: RunnerContext, wanted: string | undefined, inputs: Bundle): BuildingOpening[] | null {
  let source: ReturnType<typeof modelFor>;
  try {
    source = modelFor(context, wanted, inputs);
  } catch {
    return null;
  }
  const text = typeof source.model === 'string' ? source.model : source.text;
  if (text === undefined) return null;
  return mapSpacesToRooms(extractRoomData(text, source.name)).openings.filter((opening) => opening.kind === 'door');
}

/**
 * A Liste of Türen with the model's openings on it (`read.openings`), and their number in its note. A
 * model without space boundaries has none: the Liste then carries no openings, so a reader behind it
 * reads the table and says what it misses, as before.
 */
function withDoorOpenings(liste: ListeOnWire, openings: BuildingOpening[] | null): ListeOnWire {
  if (openings === null) return liste;
  const related = openings.filter((opening) => opening.rooms.length > 0).length;
  const note = `${liste.note} · ${related} ${related === 1 ? 'Tür' : 'Türen'} mit Raumbezug aus dem Modell`;
  return openings.length === 0 ? { ...liste, note } : { ...liste, note, read: { ...liste.read, openings } };
}

export const modellListeBehaviour = defineBehaviour('modell-liste', {
  kind: 'planning',
  // The model loaded into the project (page Quellen), its mapped rooms and the element list picked
  // there: loading it marks this block as a reader, a new pick makes it „nicht aktuell“.
  slot: 'ifc',
  /**
   * „Modell → Liste“: one Liste of the rows the planner chose (config `rows`).
   * - Räume: the rooms as the model's spaces were mapped in the project (`read.rooms`), else the
   *   spaces as the Wandler reads them (`ifcToTable`).
   * - Türen, Bauteile: an evaluation (config `definition`, `evaluation()` builds the list with
   *   `elementTable()`), else the IFC class named (`klasse`; Türen: IfcDoor unless named), else
   *   the element list picked in the project.
   * A model on the file port comes first; without a wire the loaded one (`modelFor`, config `modell`).
   * Türen also carry the model's door openings with their rooms (`read.openings`, KA2.6), for the door
   * relations of Flächengewerke.
   */
  runner: (context) => ({ instance, inputs }) => {
    const c = instance.config;
    const rows = modelRowsOf(c);
    const wanted = configText(c, 'modell');
    // The project's own reading belongs to the loaded model: a wired or a named model is read anew.
    const fromProject = valuesOf(inputs, 'model').length === 0 && wanted === undefined;
    if (rows === 'raeume') {
      if (fromProject && context.bimRooms.length > 0) {
        const table = listeFromTable(roomsAsTable(context.bimRooms, 'Räume aus dem Modell'), 'raeume');
        return {
          list: [onWire(table, `Räume aus dem Modell · ${context.bimRooms.length} Räume`, { rooms: context.bimRooms })],
        };
      }
      return { list: [modelTable(context, wanted, inputs, undefined, rows)] };
    }
    // Türen hand the model's openings on, so that Flächengewerke get the door relations (KA2.6).
    const doors = (liste: ListeOnWire): ListeOnWire => (rows === 'tueren' ? withDoorOpenings(liste, doorOpenings(context, wanted, inputs)) : liste);
    if (c.definition !== undefined) {
      const definition = c.definition as ItoDefinition;
      if (typeof definition?.klasse !== 'string' || !Array.isArray(definition.spalten)) {
        throw new Error('Keine Auswertung festgelegt (Klasse und Spalten).');
      }
      const ito = evaluation(definition, checkModel(modelFor(context, wanted, inputs)));
      if (ito.liste.count === 0) {
        throw new Error(`Die Auswertung ergab keine Elemente (${ito.liste.note}).`);
      }
      const table = listeFromTable(sourceToTable(ito.liste.table, ito.listenName), rows);
      return { list: [doors(onWire({ ...table, hinweise: [...ito.probleme] }, ito.listenName))] };
    }
    const klasse = configText(c, 'klasse');
    const picked = context.bimTable;
    if (
      klasse === undefined &&
      fromProject &&
      picked &&
      (rows === 'bauteile' || picked.type?.toUpperCase() === DOOR_CLASS.toUpperCase())
    ) {
      const table = listeFromTable(sourceToTable(picked.table, picked.note), rows);
      return { list: [doors(onWire(table, picked.note))] };
    }
    const chosen = klasse ?? (rows === 'tueren' ? DOOR_CLASS : undefined);
    if (chosen === undefined) {
      throw new Error('Keine IFC-Klasse gewählt: für Bauteile im Baustein eine Klasse wählen (z. B. IfcWall).');
    }
    return { list: [doors(modelTable(context, wanted, inputs, chosen, rows))] };
  },
});
