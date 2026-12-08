import {
  type ConversionOptions,
  convertFile,
  FILE_FORMATS,
  type FileFormat,
  formatFromFileName,
} from '@lv-studio/drehscheibe';
import { configText, fileOf, messageText, sourceToTable, tablePayload } from '../runner-helpers.js';
import { listenAt, listeTable } from '../liste-read.js';
import { defineBehaviour } from './behaviour.js';

export const wandlerBehaviour = defineBehaviour('wandler', {
  kind: 'planning',
  /**
   * Wandler: config `von` / `nach` (file formats; `von: 'tabelle'` takes
   * the table on the wire, `von` absent = from the file name). The written
   * file goes to `ablegen`; the table it passed through goes out on `list`.
   * A refused pair or an unreadable file is the block's reason, never an
   * empty result.
   */
  runner: (context) => async ({ instance, inputs }) => {
    const afterText = configText(instance.config, 'nach') ?? 'tabelle';
    const isFormat = (f: string): f is FileFormat =>
      (FILE_FORMATS as readonly string[]).includes(f);
    if (afterText !== 'tabelle' && !isFormat(afterText)) {
      throw new Error(
        `„Wandler“: Zielformat „${afterText}“ unbekannt (${FILE_FORMATS.join(', ')}).`,
      );
    }
    const after = afterText as FileFormat | 'tabelle';
    const fromText = configText(instance.config, 'von');
    const c = instance.config;
    const options: ConversionOptions = {
      datum: new Date(context.now?.() ?? new Date().toISOString()),
    };
    if (typeof c.blatt === 'string' || typeof c.blatt === 'number') options.blatt = c.blatt;
    if (typeof c.wordTabelle === 'number') options.wordTabelle = c.wordTabelle;
    const ifcTable = configText(c, 'ifcTabelle');
    if (ifcTable) options.ifcTabelle = ifcTable;
    if (typeof c.quer === 'boolean') options.quer = c.quer;
    if (c.phase === '82' || c.phase === '83') options.phase = c.phase;
    if (c.preise === 'mit' || c.preise === 'ohne') options.preise = c.preise;

    let result: Awaited<ReturnType<typeof convertFile>>;
    let source: string;
    if (fromText === 'tabelle') {
      const tables = listenAt(inputs);
      if (tables.length !== 1) {
        throw new Error(
          tables.length === 0
            ? 'Keine Tabelle angekommen.'
            : `${tables.length} Tabellen angekommen — der Wandler wandelt eine.`,
        );
      }
      const payload = tables[0] as (typeof tables)[number];
      source = payload.note;
      result = await convertFile(
        'tabelle',
        after,
        { tabelle: sourceToTable(listeTable(payload), payload.note) },
        options,
      );
    } else {
      const file = fileOf(context, instance.id);
      const from = fromText ?? formatFromFileName(file.name);
      if (from === null || from === undefined || !isFormat(from)) {
        throw new Error(
          `„Wandler“: Ausgangsformat von „${file.name}“ nicht erkannt — bitte „von“ wählen.`,
        );
      }
      source = file.name;
      result = await convertFile(from, after, file, options);
    }
    if (!result.ok) throw new Error(result.fehler);
    const { datei: file, tabelle: table } = result.ergebnis;
    const report = result.bericht.map(
      (m) => (m.schritt ? `${m.schritt} · ` : '') + messageText(m),
    );
    if (file) {
      if (!context.ablegen) throw new Error('Keine Ablage für die erzeugte Datei vorhanden.');
      context.ablegen(instance.id, {
        name: file.name,
        inhalt: file.inhalt,
        bericht: report,
        mime: file.mime,
      });
    }
    return { list: [tablePayload(table, source, result.bericht)] };
  },
});
