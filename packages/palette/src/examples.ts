/**
 * Example workflows („Beispiel-Workflows“): shown in the palette under „Beispiele“,
 * read only, put in like any entry. Built only from blocks the engine has, through `addBlock()` and
 * `connect()`, so `connectionProblem()` stays the one authority on what connects. The start
 * workflows of a new Spur stay where they are (in the layout Stapel).
 */
import { addBlock, OUTPUT_NODE_ID, connect, defaultWorkflow, emptyWorkflow, type PortKind, type Workflow } from '@lv-studio/workflow';
import type { PaletteEntry } from './format.js';

function chain(name: string, defs: readonly string[], wires: readonly [string, string][], output?: readonly PortKind[]): Workflow {
  let wf = emptyWorkflow(name);
  // A „Liste“ in an example is a list of Räume (KA2).
  for (const d of defs) wf = addBlock(wf, d, d === 'liste' ? { listType: 'raeume' } : undefined).workflow;
  if (output) wf = addBlock(wf, OUTPUT_NODE_ID, { plugs: output.map((kind) => ({ kind })) }).workflow;
  for (const [a, b] of wires) wf = connect(wf, a, b);
  return wf;
}

function example(id: string, name: string, description: string, workflow: Workflow): PaletteEntry {
  return { id: `beispiel:${id}`, name, art: 'workflow', beschreibung: description, datum: '2026-11-05', inhalt: { workflow }, bausteine: [] };
}

/** The examples, fresh on every call (nobody can change the shipped ones). */
export function exampleEntries(): PaletteEntry[] {
  return [
    example('raum-lv', 'Vom Raum zum LV', 'Raumliste → Flächengewerke → LV: die Kette der Demo.', { ...defaultWorkflow(), name: 'Vom Raum zum LV' }),
    example(
      'modell-lv',
      'Aus dem Modell zum LV, mit Mengencheck',
      'IFC-Modell → Flächengewerke → LV, dahinter der Mengencheck.',
      chain('Aus dem Modell zum LV, mit Mengencheck', ['modell-liste', 'flaechengewerke', 'lv', 'mengencheck'], [
        ['modell-liste', 'flaechengewerke'],
        ['flaechengewerke', 'lv'],
        ['flaechengewerke', 'mengencheck'],
        ['lv', 'mengencheck'],
      ]),
    ),
    example('liste-lv', 'Listen → Positionen', 'Eine beliebige Liste (Fenster, Türen, Einbauten) als Positionen ins LV.', chain('Listen → Positionen', ['list2lv', 'lv'], [['list2lv', 'lv']])),
    example(
      'raum-positionen',
      'Flächen aus der Raumliste, mit Ausgang',
      'Raumliste → Flächengewerke; der Ausgang gibt die Positionen nach außen. Eingesetzt hat der Knoten einen Ausgang „Positionen“, der an ein LV angeschlossen wird.',
      chain('Flächen aus der Raumliste', ['liste', 'flaechengewerke'], [
        ['liste', 'flaechengewerke'],
        ['flaechengewerke', OUTPUT_NODE_ID],
      ], ['positions']),
    ),
  ];
}
