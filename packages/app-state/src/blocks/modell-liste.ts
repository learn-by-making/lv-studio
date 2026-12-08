import { typeLabel } from '@lv-studio/bim';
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
      return { list: [onWire({ ...table, hinweise: [...ito.probleme] }, ito.listenName)] };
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
      return { list: [onWire(table, picked.note)] };
    }
    const chosen = klasse ?? (rows === 'tueren' ? DOOR_CLASS : undefined);
    if (chosen === undefined) {
      throw new Error('Keine IFC-Klasse gewählt: für Bauteile im Baustein eine Klasse wählen (z. B. IfcWall).');
    }
    return { list: [modelTable(context, wanted, inputs, chosen, rows)] };
  },
});
