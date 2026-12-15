import { checksum } from '@lv-studio/plaene';
import { type Bundle, valuesOf } from '@lv-studio/workflow';
import { bytesOf, heldFilesOf, registerFrom } from '../areas/plans-run.js';
import type { FoundationsRegisterPayload } from '../areas/plans.js';
import type { ListeOnWire } from '../liste-read.js';
import type { BlockFile, IfcModelSource } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

/**
 * The files of the Listen and Modelle on the wire (KA3.3, NB5.4): a Liste read at IN carries its
 * spreadsheet, a Modell its file text. A Liste a block made has no file; it is counted, never compared.
 */
function wiredFiles(inputs: Bundle): { files: BlockFile[]; withoutFile: string[] } {
  const files: BlockFile[] = [];
  const withoutFile: string[] = [];
  for (const liste of valuesOf<ListeOnWire>(inputs, 'list')) {
    if (liste?.file) files.push({ name: liste.file.name, inhalt: liste.file.inhalt });
    else withoutFile.push(liste?.name ?? 'Liste');
  }
  for (const model of valuesOf<IfcModelSource>(inputs, 'model')) {
    const text = typeof model?.model === 'string' ? model.model : model?.text;
    if (text !== undefined) files.push({ name: model.name, inhalt: text });
    else withoutFile.push(model?.name ?? 'Modell');
  }
  // The same file over two wires is one file.
  return { files: files.filter((f, i, all) => all.findIndex((x) => x.name === f.name) === i), withoutFile };
}

export const grundlagenregisterBehaviour = defineBehaviour('grundlagenregister', {
  // Files held or wired; the empty list keeps it out of the generic wiring.
  wireTo: [],
  /**
   * Reports the register and what the block holds or takes on a wire (Dokumente, Listen, Modelle) that
   * is not in it. Never writes.
   */
  runner: (context) => async ({ instance, inputs }) => {
    const stack = context.stack?.() ?? null;
    const register = registerFrom(stack);
    const wired = wiredFiles(inputs);
    const files = [...heldFilesOf(context, instance.id), ...wired.files];
    if (!register && files.length === 0) {
      throw new Error('Keine Pläne im Baustein und noch kein Grundlagenregister im Projekt.');
    }
    const known = new Set((register?.eintraege ?? []).map((e) => e.pruefsumme));
    const notInTheRegister: string[] = [];
    for (const d of files) {
      if (!known.has(await checksum(bytesOf(d)))) notInTheRegister.push(d.name);
    }
    const report: string[] = [];
    if (!stack) report.push('Kein Projektstapel: das Grundlagenregister gehört dem Projekt.');
    if (notInTheRegister.length > 0) {
      report.push(
        `${notInTheRegister.length} Datei(en) im Baustein, aber noch nicht im Register: ${notInTheRegister.join(', ')}.`,
      );
    }
    if (wired.withoutFile.length > 0) {
      report.push(`Ohne Datei, darum nicht mit dem Register verglichen: ${wired.withoutFile.join(', ')}.`);
    }
    const entries = register?.eintraege ?? [];
    // The PDFs it holds go on a wire, for a plan view, a takeoff or the comments.
    const pdfs = files.filter((d) => /\.pdf$/i.test(d.name));
    const payload: FoundationsRegisterPayload = {
      kind: 'grundlagenregister',
      block: instance.id,
      register,
      aktuell: entries.filter((e) => e.status === 'aktuell').length,
      ueberholt: entries.filter((e) => e.status === 'ueberholt').length,
      nichtImRegister: notInTheRegister,
      bericht: report,
    };
    // KA3: the register and the PDFs travel as one Datenart, the Dokument.
    return { pdf: [payload, ...pdfs] };
  },
});
