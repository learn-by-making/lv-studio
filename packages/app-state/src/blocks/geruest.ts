import { parseSpf, type SpfModel } from '@lv-studio/bim';
import type { SourceTable } from '@lv-studio/lv-model';
import {
  type Facade,
  type FacadesFromIfc,
  facadesFromIfc,
  facadesFromList,
  proposeScaffolding,
} from '@lv-studio/uebergeordnet';
import { valuesOf } from '@lv-studio/workflow';
import {
  constructionTimeFor,
  facadesFromTable,
  heldFilesOf,
  inputsFrom,
  overarchingPayload,
  stackOf,
  textFrom,
  tradeFrom,
} from '../areas/overarching-run.js';
import type { ScaffoldingInputs } from '../areas/overarching.js';
import { listenAt, listeTable } from '../liste-read.js';
import { defineBehaviour } from './behaviour.js';

export const geruestBehaviour = defineBehaviour('geruest', {
  // Proposals into the LV.
  wireTo: ['lv'],
  takesOverarchingInputs: true,
  runner: (context) => ({ instance, inputs }) => {
    const trade = tradeFrom(context, instance.config);
    const e = inputsFrom<ScaffoldingInputs>(instance.config);
    const bz = constructionTimeFor(trade, stackOf(context), e.bauzeit);
    let facades: Facade[];
    let source: string;
    let ifc: FacadesFromIfc | undefined;
    const lists = listenAt(inputs).map((l) => ({ table: listeTable(l) }));
    const ifcFile = heldFilesOf(context, instance.id).find((d) => /\.ifc$/i.test(d.name));
    // A model on the file port stands before the file the block holds.
    const atWire = valuesOf<{ name: string; model: SpfModel | string }>(inputs, 'model')[0];
    const model: SpfModel | null = context.state?.().bim.model ?? null;
    if (lists.length > 0) {
      const r = facadesFromTable(lists[0]?.table as SourceTable);
      if ('fehler' in r) throw new Error(r.fehler);
      facades = r;
      source = 'Liste am Eingang';
    } else if (atWire) {
      ifc = facadesFromIfc(typeof atWire.model === 'string' ? parseSpf(atWire.model) : atWire.model);
      facades = ifc.fassaden;
      source = `IFC ${atWire.name} (am Eingang)`;
    } else if (ifcFile) {
      ifc = facadesFromIfc(parseSpf(textFrom(ifcFile)));
      facades = ifc.fassaden;
      source = `IFC ${ifcFile.name}`;
    } else if (e.fassaden && e.fassaden.length > 0) {
      facades = facadesFromList(e.fassaden);
      source = 'Fassadenliste im Baustein';
    } else if (model) {
      ifc = facadesFromIfc(model);
      facades = ifc.fassaden;
      source = `IFC ${context.state?.().bim.fileName ?? 'Modell'} (geladenes Modell)`;
    } else {
      throw new Error(
        'Keine Fassaden: IFC im Baustein laden, eine Liste (Fassade, Länge, Höhe) anschließen oder Fassaden eintragen.',
      );
    }
    if (facades.length === 0) {
      throw new Error(
        `Keine Außenwand gefunden (${source})${ifc ? `: ${ifc.bericht.join(' ')}` : ''}.`,
      );
    }
    const { bauzeit: _o, fassaden: _f, ...rest } = e;
    const r = proposeScaffolding({ ...rest, gewerk: trade, fassaden: facades, bauzeit: bz.bauzeit });
    return {
      positions: [
        overarchingPayload('geruest', instance.id, r, bz, {
          geruest: {
            quelle: source,
            ...(ifc ? { ifc } : {}),
            flaechen: r.flaechen,
            gesamtflaeche: r.gesamtflaeche,
            nichtAngewendet: r.nichtAngewendet,
          },
        }),
      ],
    };
  },
});
