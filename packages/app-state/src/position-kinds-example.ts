/**
 * The demo of the Positionsarten as an AVA knows them (0047), on the
 * Feuerwache Nordtor Trockenbau LV (Mengen Spur). Everything goes through the
 * store's actions — the same path a planner's click takes — so the log and
 * the undo stack show it.
 *
 * Texts are fictional and this project's own wording.
 */
import type { Position } from '@lv-studio/lv-model';
import type { LvResult } from './lv-actions.js';
import { useStore } from './store.js';

const st = () => useStore.getState();

function afterOz(ending: string): Position | undefined {
  return st().project?.positions.find((p) => !p.flags.isRemoved && p.oz.endsWith(ending));
}

export interface PositionKindsExample {
  ok: boolean;
  /** One sentence for the demo's report. */
  text: string;
  /** What could not be done, by step. */
  error: string[];
}

/**
 * On the open Trockenbau LV of Nordtor: one Ausführungsbeschreibung
 * (Trockenbauwände) referenced by three walls, one Bedarfsposition ohne GP,
 * a Zulage with its base and the Stundenlohn positions (as Bedarf mit GP).
 * No Vortext and no Wahl pair: the example stays plain.
 */
export function nordtorPositionKinds(): PositionKindsExample {
  const error: string[] = [];
  const remember = (step: string, r: LvResult): string[] => {
    if (!r.ok) {
      error.push(`${step}: ${r.grund}`);
      return [];
    }
    return r.keys;
  };
  const wand100 = afterOz('01.0010');
  const wand125 = afterOz('01.0020');
  const wand150 = afterOz('01.0030');
  const addOn = afterOz('01.0050');
  const revision = afterOz('02.0030');
  const skilledWorker = afterOz('04.0010');
  const helper = afterOz('04.0020');
  if (!wand100 || !wand125 || !wand150 || !addOn || !revision || !skilledWorker) {
    return { ok: false, text: 'Positionsarten: das LV hat nicht die erwarteten OZ.', error };
  }

  // Ausführungsbeschreibung in front of the walls, then three walls refer to it.
  const [executionDescription] = remember(
    'Ausführungsbeschreibung',
    st().insertAusfuehrungsbeschreibung(
      { title: wand100.title, before: wand100.key },
      {
        shortText: 'Ausführungsbeschreibung Trockenbauwände',
        longText:
          'Gilt für alle Metallständerwände dieses Titels, soweit die Position nichts anderes sagt.\n' +
          'Unterkonstruktion aus verzinkten C- und U-Profilen, Achsabstand nach Systemangabe; ' +
          'Anschlüsse an Boden und Decke mit Dichtband; Plattenstöße versetzt, ' +
          'Oberfläche gespachtelt in Qualitätsstufe nach Angabe der Position.',
      },
    ),
  );
  if (executionDescription) {
    remember('Ausführung wie', st().setAusfuehrungWie([wand100.key, wand125.key, wand150.key], executionDescription));
  }
  // Bedarf ohne GP: a Revisionsöffnung is only built where the building services ask for one.
  remember('Bedarf ohne GP', st().setPositionKind([revision.key], 'bedarf', { mitGp: false }));
  // Zulage with its base.
  remember('Zulage', st().setPositionKind([addOn.key], 'zulage', { zulageZu: wand100.key }));
  // Stundenlohn: no kind of its own (gbn/12) — here Bedarfspositionen mit GP.
  remember(
    'Stundenlohn als Bedarf mit GP',
    st().setPositionKind(helper ? [skilledWorker.key, helper.key] : [skilledWorker.key], 'bedarf', {
      mitGp: true,
    }),
  );

  return {
    ok: error.length === 0,
    text:
      error.length === 0
        ? 'Positionsarten Trockenbau: Ausführungsbeschreibung (3 Verweise), Bedarf ohne GP, Zulage zu 01.0010, Stundenlohn als Bedarf mit GP.'
        : `Positionsarten Trockenbau: ${error.join(' · ')}`,
    error,
  };
}
