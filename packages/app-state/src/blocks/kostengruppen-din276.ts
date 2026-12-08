import { componentFacts, parseSpf, type SpfModel } from '@lv-studio/bim';
import { assignCostGroups, costGroupColumnTable, lvFromPositions } from '@lv-studio/kosten';
import { listeFromTable } from '@lv-studio/wandler';
import { componentsPerPosition, heldFilesOf, lvOnTheWire, textFrom } from '../areas/overarching-run.js';
import type { CostGroupsPayload } from '../areas/overarching.js';
import { costCalculationsAt, costPayloadOf, onWire } from '../liste-read.js';
import { defineBehaviour } from './behaviour.js';

export const kostengruppenDin276Behaviour = defineBehaviour('kostengruppen-din276', {
  wireFrom: ['lv', 'liste'],
  /**
   * A Kostengruppe for every position, handed on as a Liste of Kosten (one row per position:
   * OZ, Kurztext, GP, KG …). The run itself travels on the Liste (`read.costGroups`) for the
   * page and marks it as no Kostenberechnung, so a Kostenabgleich behind does not read it as one.
   */
  runner: (context) => ({ instance, inputs }) => {
    const { titles, positions } = lvOnTheWire(inputs, context);
    if (positions.length === 0) throw new Error('Kein LV angekommen.');
    const costCalculations = costCalculationsAt(inputs).map(costPayloadOf);
    if (costCalculations.length > 1)
      throw new Error(`${costCalculations.length} Kostenberechnungen angekommen — eine wählen.`);
    const costCalculation = costCalculations[0];
    const withoutQuantity = new Set(
      positions
        .filter((p) => p.quantityMissing === true && p.overrides.quantity === undefined)
        .map((p) => p.key),
    );
    const lv = lvFromPositions(
      positions,
      titles,
      { name: context.lvName ?? 'LV', gewerk: context.trade ?? null },
      withoutQuantity,
    );
    const s = context.state?.();
    // Components of each position: from an IFC the block holds, else the open model,
    // else from the rows' own merkmale (an outside tool's file).
    const ifcFile = heldFilesOf(context, instance.id).find((d) => /\.ifc$/i.test(d.name));
    const model: SpfModel | null = ifcFile
      ? parseSpf(textFrom(ifcFile))
      : (s?.bim.model ?? null);
    const components = componentsPerPosition(
      positions,
      context.lvName ?? 'LV',
      model ? componentFacts(model) : null,
    );
    const result = assignCostGroups({
      lvs: [lv],
      ...(costCalculation ? { kb: costCalculation.kb } : {}),
      tabelle: [...(context.costsAssignment ?? [])],
      ifcTabelle: s?.costGroupIfcTable ?? [],
      stichworte: s?.costGroupKeywords ?? [],
      bauteile: components,
      regelnBeispiel: s?.costGroupRulesProvenance?.example === true,
    });
    const run: CostGroupsPayload = {
      kind: 'kostengruppen',
      lv: lv.name,
      kbDatei: costCalculation?.datei ?? null,
      ergebnis: result,
      findings: result.vorschlaege.widersprueche,
    };
    const table = { ...costGroupColumnTable(result), name: `Kostengruppen ${lv.name}` };
    const open = result.ohneKg.length;
    const note = `Kostengruppen ${lv.name} · ${result.spalte.length} Position${result.spalte.length === 1 ? '' : 'en'}${open > 0 ? `, ${open} ohne KG` : ''}`;
    return { list: [onWire(listeFromTable(table, 'kosten'), note, { costGroups: run })] };
  },
});
