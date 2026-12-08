import { checksum } from '@lv-studio/plaene';
import { bytesOf, heldFilesOf, registerFrom } from '../areas/plans-run.js';
import type { FoundationsRegisterPayload } from '../areas/plans.js';
import { defineBehaviour } from './behaviour.js';

export const grundlagenregisterBehaviour = defineBehaviour('grundlagenregister', {
  // Files held, nothing wired. The empty list keeps it out of the generic wiring.
  wireTo: [],
  /** Reports the register and what the block holds that is not in it. Never writes. */
  runner: (context) => async ({ instance }) => {
    const stack = context.stack?.() ?? null;
    const register = registerFrom(stack);
    const files = heldFilesOf(context, instance.id);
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
