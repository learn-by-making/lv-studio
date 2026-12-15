import { type ListType, listeFromRows, listeFromTable, listeWithLegends } from '@lv-studio/wandler';
import { roomsAsTable } from '@lv-studio/eigene-bausteine';
import { type BlockInstance, NothingToReadYet } from '@lv-studio/workflow';
import { sheetRowsOf as rowsOf } from '../runner-helpers.js';
import { legendsOf } from '../legends.js';
import { columnChoicesOf, LIST_TYPE_NAME, type ListeOnWire, listenAt, listTypeOf, onWire } from '../liste-read.js';
import type { BlockFile, RunnerContext } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

/**
 * Until KA3 a Liste without a file of its own reads the list of its kind that is loaded into the
 * project (room list, door list, fixtures, through the page Quellen): the records as the planner
 * mapped them, so they are not read again by a guessed mapping.
 */
function fromProject(context: RunnerContext, listType: ListType): ListeOnWire | null {
  if (listType === 'raeume' && context.rooms.length > 0) {
    const table = listeFromTable(roomsAsTable(context.rooms, 'Raumliste des Projekts'), 'raeume');
    return onWire(table, `Raumliste des Projekts · ${context.rooms.length} Räume`, { rooms: context.rooms });
  }
  if (listType === 'tueren' && context.openings.length > 0) {
    const table = listeFromTable({ name: 'Türliste des Projekts', spalten: [], zeilen: [], hinweise: [] }, 'tueren');
    return onWire(table, `Türliste des Projekts · ${context.openings.length} Türen`, { openings: context.openings });
  }
  if (listType === 'bauteile' && context.fixtures.length > 0) {
    const table = listeFromTable({ name: 'Einbauten des Projekts', spalten: [], zeilen: [], hinweise: [] }, 'bauteile');
    return onWire(table, `Einbauten des Projekts · ${context.fixtures.length} Einbauten`, { fixtures: context.fixtures });
  }
  return null;
}

export const listeBehaviour = defineBehaviour('liste', {
  kind: 'planning',
  /**
   * „Liste“: the spreadsheet the block holds → one Liste with its Listenart. The heading row, one
   * or two heading rows and the planner's choice per column come from the config (`headerRow`,
   * `headerRows`, `columns`); what the reading reported travels with the Liste (`hinweise`). NE13: the
   * planner's Legenden (`legenden`) go beside their columns; the cells stay as the file had them.
   */
  runner: (context) => ({ instance, inputs }) => {
    const listType = listTypeOf(instance.config);
    const legends = legendsOf(instance.config);
    // KA3: what the wire brings first — a table loaded at IN is read again with this block's choices.
    const atWire = wireListe(instance, listenAt(inputs));
    if (atWire && !atWire.file) {
      return { list: [listeWithLegends(onWire(listeFromTable(atWire, listType), atWire.note), legends)] };
    }
    const file = atWire?.file ?? context.files?.(instance.id);
    if (!file) {
      const held = fromProject(context, listType);
      if (held) return { list: [held] };
      // A door list while the project has no doors (a template placed it, KB6.4): a Hinweis, not an
      // error. It gives nothing: no doors is not „zero doors“.
      if (listType === 'tueren') {
        throw new NothingToReadYet('Keine Türliste geladen. Hat das Projekt Türen, an IN eine xlsx- oder CSV-Datei laden.');
      }
      throw new Error(`Keine Tabelle am Eingang (Liste der Art ${LIST_TYPE_NAME[listType]}): an IN eine xlsx- oder CSV-Datei laden.`);
    }
    return { list: [listeWithLegends(readTable(instance, file, listType), legends)] };
  },
});

/** The one Liste on the wire this block reads: the one of its chosen file (`datei`), else the only one. */
function wireListe(instance: BlockInstance, all: readonly ListeOnWire[]): ListeOnWire | null {
  if (all.length === 0) return null;
  const wished = typeof instance.config.datei === 'string' ? instance.config.datei : null;
  const found = wished ? all.find((l) => (l.file?.name ?? l.name) === wished) : all.length === 1 ? all[0] : undefined;
  if (found) return found;
  throw new Error(
    wished
      ? `„${wished}“ kommt nicht am Eingang an.`
      : `Mehrere Listen am Eingang (${all.map((l) => l.file?.name ?? l.name).join(', ')}) — je Liste einen Stecker an IN.`,
  );
}

/** A spreadsheet read into one Liste with the block's heading rows, sheet and columns. */
function readTable(instance: BlockInstance, file: BlockFile, listType: ReturnType<typeof listTypeOf>): ListeOnWire {
  const c = instance.config;
  const { rows, sheet } = rowsOf(file, c.blatt);
  const read = listeFromRows(rows, {
    name: file.name,
    listType,
    ...(typeof c.headerRow === 'number' ? { headerRow: c.headerRow } : {}),
    headerRows: c.headerRows === 2 ? 2 : 1,
    columns: columnChoicesOf(c),
  });
  if (read.liste.zeilen.length === 0) {
    throw new Error(`„${file.name}“: keine Zeile unter der Überschrift.`);
  }
  const notes = read.report.map((m) => m.text);
  if (sheet !== undefined) notes.unshift(`Blatt „${sheet}“ gelesen.`);
  const liste = { ...read.liste, hinweise: notes };
  return onWire(liste);
}
