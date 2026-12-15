import { type ZipEntry, writeZip } from '@lv-studio/datei';
import type { FilingPlan } from './plan.js';

/**
 * The plan as one ZIP, for browsers without folder access: unpacked on the
 * server, it is the same folder the app would have written. Stored, not
 * deflated: synchronous, deterministic, and every ZIP tool on a server opens it.
 */

export interface FilingZip {
  daten: Uint8Array;
  dateiname: string;
  /** What a ZIP cannot carry out, in words. */
  hinweise: string[];
}

function date(text: string): Date | undefined {
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function filingAsZip(plan: FilingPlan): FilingZip {
  const root = plan.projektordner;
  const entries: ZipEntry[] = [];
  const hints: string[] = [];
  for (const v of plan.vorgaenge) {
    switch (v.art) {
      case 'anlegen':
      case 'ersetzen': {
        const changed = date(v.geaendert);
        entries.push({
          name: `${root}/${v.pfad}`,
          daten: v.daten,
          ...(changed ? { datum: changed } : {}),
        });
        break;
      }
      case 'anhaengen': {
        // A ZIP cannot append. The new lines go next to the log, named by
        // where they continue it, so nobody mistakes them for the whole log.
        const path = v.pfad.replace(/\.jsonl$/, `_ab_Zeile_${v.abZeile + 1}.jsonl`);
        const changed = date(v.geaendert);
        entries.push({
          name: `${root}/${path}`,
          daten: v.daten,
          ...(changed ? { datum: changed } : {}),
        });
        hints.push(`Neue Protokollzeilen liegen in ${path}; an ${v.pfad} anhängen.`);
        break;
      }
      case 'kopieren':
        hints.push(`${v.von} nach ${v.nach} kopieren (im ZIP nicht enthalten).`);
        break;
      case 'verschieben':
        hints.push(`${v.von} nach ${v.nach} verschieben (im ZIP nicht enthalten).`);
        break;
      case 'ordner-entfernen':
      case 'ueberspringen':
        break;
    }
  }
  const stamp = plan.erstellt.slice(0, 10);
  return { daten: writeZip(entries), dateiname: `${root}_Ablage_${stamp}.zip`, hinweise: hints };
}
