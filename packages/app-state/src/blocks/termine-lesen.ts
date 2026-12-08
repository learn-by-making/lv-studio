import { aFile, constructionScheduleRead, heldFilesOf } from '../areas/overarching-run.js';
import type { DatesReadPayload } from '../areas/overarching.js';
import { defineBehaviour } from './behaviour.js';

export const termineLesenBehaviour = defineBehaviour('termine-lesen', {
  /**
   * „Termine lesen“: a Bauzeitenplan into the net. Reads the file the same way as the
   * Vergabeterminplan (`constructionScheduleRead`), reports what it found and hands the file on the
   * `termine` wire — a block behind it reads it before the file it holds.
   */
  runner: (context) => ({ instance }) => {
    const file = aFile(heldFilesOf(context, instance.id), instance.config, 'Bauzeitenplan');
    const { ausBauablauf: fromConstructionSchedule, gelesen: read } = constructionScheduleRead(file);
    const p: DatesReadPayload = {
      kind: 'termine-gelesen',
      block: instance.id,
      datei: file.name,
      format: fromConstructionSchedule ? 'bauablauf-plan/1' : 'Tabelle',
      vorgaenge: read.vorgaenge.length,
      ausgelassen: read.ausgelassen.length,
      statusdatum: fromConstructionSchedule?.statusdatum ?? null,
      basisplan: fromConstructionSchedule?.basisplan ?? null,
      bericht: [
        fromConstructionSchedule
          ? `Plan aus Bauablauf-Studio: ${fromConstructionSchedule.vorgaenge.length} Vorgänge${fromConstructionSchedule.statusdatum ? `, Statusdatum ${fromConstructionSchedule.statusdatum}` : ''}${fromConstructionSchedule.basisplan ? `, Basisplan „${fromConstructionSchedule.basisplan}“` : ', ohne Basisplan'}`
          : `${read.vorgaenge.length} Vorgänge aus ${file.name}`,
        ...(fromConstructionSchedule?.meldungen ?? []),
        ...read.spaltenWahl,
        ...(read.ausgelassen.length > 0 ? [`${read.ausgelassen.length} Zeile(n) ausgelassen, mit Grund im Vergabeterminplan`] : []),
      ],
    };
    return { termine: [file], list: [p] };
  },
});
