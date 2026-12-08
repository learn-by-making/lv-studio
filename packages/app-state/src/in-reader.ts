import { type BlockRunner, type Bundle, IN_READS, INPUT_NODE_ID } from '@lv-studio/workflow';
import { listeFromRows } from '@lv-studio/wandler';
import { positionenAusDateiBehaviour } from './blocks/positionen-aus-datei.js';
import { readGaebLv } from './gaeb-read.js';
import { onWire } from './liste-read.js';
import { sheetRowsOf as rowsOf } from './runner-helpers.js';
import type { BlockFile, RunnerContext } from './runners.js';

/**
 * IN, the one loader (KA3). A plug of an Eingang that holds a file of the Ablage hands that file on
 * in the Datenart the file decided (`kindOfFile`): a table as a Liste (with the file, so a „Liste“
 * behind reads it again with its own choices), an IFC file as a Modell, a GAEB file as the LV read
 * from it (with its file), a PDF and a Bauablaufplan as the file itself (the readers behind take the file from the wire), a positions
 * file as the Positionen its reader made. The file is looked up among the files IN holds, then in
 * the Ablage of the project (`ablageFile`).
 */
export function inReader(context: RunnerContext & { ablageFile?: (name: string) => BlockFile | undefined }): BlockRunner {
  return async ({ instance, plug }): Promise<Bundle> => {
    if (!plug) return {};
    const file = (context.fileList?.(instance.id) ?? []).find((f) => f.name === plug.file) ?? context.ablageFile?.(plug.file);
    if (!file) throw new Error(`„${plug.file}“ ist nicht in der Ablage: an IN die Datei laden.`);
    const held: BlockFile = { name: file.name, inhalt: file.inhalt };
    switch (plug.kind) {
      case 'list': {
        const { rows, sheet } = rowsOf(held, undefined);
        const read = listeFromRows(rows, { name: file.name, listType: 'andere', headerRows: 1, columns: {} });
        if (read.liste.zeilen.length === 0) throw new Error(`„${file.name}“: keine Zeile unter der Überschrift.`);
        const notes = read.report.map((m) => m.text);
        if (sheet !== undefined) notes.unshift(`Blatt „${sheet}“ gelesen.`);
        return { list: [{ ...onWire({ ...read.liste, hinweise: notes }), file: held }] };
      }
      case 'model': {
        const text = typeof file.inhalt === 'string' ? file.inhalt : new TextDecoder().decode(file.inhalt);
        return { model: [{ name: file.name, model: text, text }] };
      }
      case 'positions': {
        const run = positionenAusDateiBehaviour.runner?.({ ...context, fileList: () => [held] });
        if (!run) return {};
        return run({ instance: { ...instance, definition: 'positionen-aus-datei', config: {} }, inputs: {} });
      }
      case 'lv':
        // A GAEB file is an LV (KA3): read as „LV lesen“ read it, carrying its file.
        return { lv: [readGaebLv(held)] };
      case 'pdf':
      case 'termine':
        return { [plug.kind]: [held] };
      default:
        throw new Error(`„${file.name}“ kann IN nicht lesen. ${IN_READS}`);
    }
  };
}

/** The id IN's runner is registered under (it is no catalogue block). */
export const IN_RUNNER_ID = INPUT_NODE_ID;
