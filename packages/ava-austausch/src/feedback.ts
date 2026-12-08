import type { Position } from '@lv-studio/lv-model';
import {
  type AvaFile,
  readAvaFile,
  type ReimportComparison,
  type ComparisonLine,
  compare,
} from '@lv-studio/rueckimport';
import { textHash } from './fingerprint.js';
import type { DeviationField, AvaPhase, Feedback, ReturnValue } from './types.js';

/**
 * Reading a file that came back from an AVA — through `packages/rueckimport`,
 * not a second parser. `leseAvaDatei` reads 82/84/86 (with the assumptions
 * `packages/rueckimport` states) and `vergleiche` matches it to the LV per OZ. This file only
 * keeps the compact part the exchange log needs: per position what the file
 * said (texts as hashes), so the sync status can be answered later without the
 * file.
 */

export type FeedbackRead =
  | {
      ok: true;
      datei: AvaFile;
      phase: AvaPhase;
      vergleich: ReimportComparison;
      rueckmeldung: Feedback;
      /** Every OZ of the file, for the Bezug. */
      oz: string[];
    }
  | { ok: false; fehler: string };

function fields(z: ComparisonLine): DeviationField[] {
  const out: DeviationField[] = [];
  if (z.ep.nachher !== null && z.ep.geaendert) out.push('EP');
  if (z.menge.nachher !== null && z.menge.geaendert) out.push('Menge');
  if (z.einheit.nachher !== '' && z.einheit.geaendert) out.push('Einheit');
  if (z.kurztext.nachher !== '' && z.kurztext.geaendert) out.push('Kurztext');
  if (z.langtext.nachher !== '' && z.langtext.geaendert) out.push('Langtext');
  return out;
}

/** The compact form of a comparison. A value the file does not carry stays `null` — silence is not „clear it“. */
export function feedbackFrom(comparison: ReimportComparison): Feedback {
  const values: ReturnValue[] = comparison.zeilen
    .filter((z) => z.art === 'beide')
    .map((z) => ({
      oz: z.oz,
      positionKey: z.positionKey,
      ep: z.ep.nachher,
      menge: z.menge.nachher,
      einheit: z.einheit.nachher,
      kurztext: z.kurztext.nachher === '' ? null : textHash(z.kurztext.nachher),
      langtext: z.langtext.nachher === '' ? null : textHash(z.langtext.nachher),
      bieterkommentar: z.bieterkommentar !== null,
      felder: fields(z),
    }));
  return {
    werte: values,
    nurInDatei: comparison.zeilen.filter((z) => z.art === 'nurDatei').map((z) => z.oz),
    nurImLv: comparison.zeilen.filter((z) => z.art === 'nurLv').map((z) => z.oz),
    zahlen: comparison.zahlen,
    bericht: comparison.bericht,
  };
}

/** Read a returned file and compare it with the LV as it is now. */
export function readFeedback(
  xml: string,
  fileName: string,
  lvPositions: readonly Position[],
): FeedbackRead {
  const readResult = readAvaFile(xml, fileName);
  if (!readResult.ok) return { ok: false, fehler: readResult.fehler };
  const comparison = compare(lvPositions, readResult.datei);
  return {
    ok: true,
    datei: readResult.datei,
    phase: `X${readResult.datei.phase}` as AvaPhase,
    vergleich: comparison,
    rueckmeldung: feedbackFrom(comparison),
    oz: readResult.datei.positionen.filter((p) => !p.doppelt).map((p) => p.oz),
  };
}
