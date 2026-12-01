import { QUANTITY_MISSING_NOTE } from '@lv-studio/gaeb';
import {
  compareOz,
  longTextOf,
  type Position,
  quantityMissing,
  quantityOf,
  round2,
  shortTextOf,
  totalOf,
} from '@lv-studio/lv-model';
import { pairPositions } from '@lv-studio/lv-vergleich';
import type { ConvertedTable } from '@lv-studio/wandler';
import { ozIndex, ozKey } from './oz.js';
import {
  type AvaFile,
  type FilePosition,
  DRAFT_HINT,
  type StoredAssignment,
  type Meldung,
  PHASE_NAME,
  type ReimportComparison,
  type ComparisonLine,
  type ValuePair,
  type RowAssignment,
} from './types.js';

/**
 * The comparison of a returned file against the own LV, per OZ.
 *
 * It reports; it changes nothing. „vorher" is the value the planner has now
 * (manual values included, via `value()`), „nachher" what the file says.
 * Texts are compared after normalising line ends and surrounding blanks only —
 * a changed word is a changed text.
 */

function normalText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((z) => z.trim())
    .join('\n')
    .trim();
}

function pair<T>(before: T, afterwards: T, same: (a: T, b: T) => boolean): ValuePair<T> {
  return { vorher: before, nachher: afterwards, geaendert: !same(before, afterwards) };
}

function sameNumber(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) < 0.0005;
}

function sameMoney(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return round2(a) === round2(b);
}

function fileTotalPrice(p: FilePosition): { wert: number | null; quelle: 'datei' | 'berechnet' | null } {
  if (p.gp !== null) return { wert: p.gp, quelle: 'datei' };
  if (p.ep !== null && p.menge !== null)
    return { wert: round2(p.ep * p.menge), quelle: 'berechnet' };
  return { wert: null, quelle: null };
}

/**
 * The planner's quantity, or `null` where there is none: an imported position without one (0023)
 * or a position whose quantity is missing in the LV („fehlt“) — never 0.
 */
export function quantityFrom(p: Position): number | null {
  if (quantityMissing(p)) return null;
  if (p.overrides.quantity === undefined && p.skipped.includes(QUANTITY_MISSING_NOTE)) return null;
  return quantityOf(p);
}

function active(positions: readonly Position[]): Position[] {
  return positions.filter((p) => !p.flags.isRemoved);
}

/** Whether a stored confirmation still describes this file position (0064 B). */
export function storedFits(g: Pick<StoredAssignment, 'dateiOz' | 'dateiKurztext'>, dp: Pick<FilePosition, 'oz' | 'kurztext'>): boolean {
  return ozKey(g.dateiOz) === ozKey(dp.oz) && normalText(g.dateiKurztext) === normalText(dp.kurztext);
}

/**
 * Which file position is which LV position (0064). Stored confirmations first; then the OZ as
 * before (full, else title and position when exactly one LV position has it) — that OZ is handed
 * to the shared pairing of `lv-vergleich`, which keeps a like text certain and makes a match over
 * the short text, or a rewritten text under the same OZ, a proposal.
 */
export function assign(
  positionEntries: readonly Position[],
  filePositions: readonly FilePosition[],
  stored: readonly StoredAssignment[] = [],
): { paare: Map<number, { position: Position; zuordnung: RowAssignment }>; mehrdeutig: string[] } {
  const pairs = new Map<number, { position: Position; zuordnung: RowAssignment }>();
  const taken = new Set<string>();
  const byKey = new Map(positionEntries.map((p) => [p.key, p]));
  const base = (dp: FilePosition) => ({ dateiOz: dp.oz, dateiKurztext: dp.kurztext });
  filePositions.forEach((dp, i) => {
    const g = stored.find((x) => !x.abgelehnt && storedFits(x, dp) && byKey.has(x.positionKey) && !taken.has(x.positionKey));
    if (!g) return;
    const position = byKey.get(g.positionKey) as Position;
    taken.add(position.key);
    pairs.set(i, { position, zuordnung: { wie: 'gespeichert', grund: `bestätigt am ${g.am.slice(0, 10)} (${g.grund})`, bestaetigt: true, ...base(dp) } });
  });
  const index = ozIndex(positionEntries, (p) => p.oz);
  const openFile = filePositions.map((_, i) => i).filter((i) => !pairs.has(i));
  const openLv = positionEntries.filter((p) => !taken.has(p.key));
  const overTitle = new Map<number, string>();
  const fileSides = openFile.map((i) => {
    const dp = filePositions[i] as FilePosition;
    const { treffer: hits, wie: how } = index.finde(dp.oz);
    if (hits && how === 'titelPosition') overTitle.set(i, hits.oz);
    return { oz: hits && !taken.has(hits.key) ? hits.oz : dp.oz, kurztext: dp.kurztext, einheit: dp.einheit };
  });
  const lvSides = openLv.map((p) => ({ oz: p.oz, kurztext: shortTextOf(p), einheit: p.unit }));
  const r = pairPositions(fileSides, lvSides, false);
  for (const pr of r.paare) {
    const i = openFile[pr.a] as number;
    const dp = filePositions[i] as FilePosition;
    const position = openLv[pr.b] as Position;
    const certain = pr.how === 'oz' || pr.how === 'key';
    // A proposal the planner turned down for this very position is not made again.
    if (!certain && stored.some((g) => g.abgelehnt && g.positionKey === position.key && storedFits(g, dp))) continue;
    const title = overTitle.get(i);
    const how = certain && title === position.oz ? 'titelPosition' : pr.how;
    pairs.set(i, { position, zuordnung: { wie: how, grund: pr.reason, bestaetigt: certain, ...base(dp) } });
  }
  return { paare: pairs, mehrdeutig: r.mehrdeutig };
}

export function compare(
  lvPositions: readonly Position[],
  file: AvaFile,
  stored: readonly StoredAssignment[] = [],
): ReimportComparison {
  const report: Meldung[] = [];
  const positionEntries = active(lvPositions);
  const hit = new Set<string>();
  const lines: ComparisonLine[] = [];
  const simple = file.positionen.filter((dp) => !dp.doppelt);
  const assignment = assign(positionEntries, simple, stored);
  for (const m of assignment.mehrdeutig) report.push({ art: 'unklar', text: m });
  const byFile = new Map(simple.map((dp, i) => [dp, assignment.paare.get(i)]));
  // An X84 may leave out unit and texts (FD33 S. 78, rule 7 on Item; its XSD has no `QU` and no
  // short text): an empty value there is „not stated“, never a change.
  const notGiven = (fileValue: string) => file.phase === '84' && fileValue.trim() === '';
  let withoutDetail = 0;

  for (const dp of file.positionen) {
    if (dp.doppelt) {
      report.push({
        art: 'verworfen',
        text: `${dp.oz}: OZ in der Datei doppelt — die weitere Position wird nicht verglichen.`,
      });
      continue;
    }
    const found = byFile.get(dp);
    const hits = found?.position ?? null;
    const gp = fileTotalPrice(dp);
    const hints: string[] = [];
    if (gp.quelle === 'datei' && dp.ep !== null && dp.menge !== null) {
      const calculation = round2(dp.ep * dp.menge);
      if (gp.wert !== null && Math.abs(calculation - gp.wert) > 0.01) {
        hints.push(
          `GP der Datei (${gp.wert}) weicht von Menge × EP (${calculation}) ab — beide gezeigt, keiner korrigiert.`,
        );
      }
    }
    if (dp.menge === null) hints.push('Menge fehlt in der Datei.');

    if (!hits) {
      lines.push({
        id: `datei:${dp.oz}`,
        art: 'nurDatei',
        oz: dp.oz,
        positionKey: null,
        kurztextAnzeige: dp.kurztext,
        einheit: pair('', dp.einheit, () => false),
        ep: pair<number | null>(null, dp.ep, sameMoney),
        gp: pair<number | null>(null, gp.wert, sameMoney),
        gpQuelle: gp.quelle,
        menge: pair<number | null>(null, dp.menge, sameNumber),
        kurztext: pair('', dp.kurztext, () => false),
        langtext: pair('', dp.langtext, () => false),
        bieterkommentar: dp.bieterkommentar,
        hinweise: [...hints, 'Nur in der Datei — im eigenen LV nicht vorhanden.'],
      });
      continue;
    }
    if (hit.has(hits.key)) {
      report.push({
        art: 'verworfen',
        text: `${dp.oz}: die LV-Position ${hits.oz} ist schon einer anderen Position der Datei zugeordnet — nicht verglichen.`,
      });
      continue;
    }
    hit.add(hits.key);
    const z = (found as { zuordnung: RowAssignment }).zuordnung;
    if (z.wie === 'titelPosition') {
      hints.push(
        `Über Titel und Position zugeordnet (${dp.oz} → ${hits.oz}); der Leser liest kein Los.`,
      );
    } else if (!z.bestaetigt) {
      hints.push(`Zuordnung vorgeschlagen (Datei ${dp.oz} → LV ${hits.oz}): ${z.grund} — erst bestätigen, dann wird übernommen.`);
    } else if (ozKey(dp.oz) !== ozKey(hits.oz)) {
      hints.push(`Datei ${dp.oz} → LV ${hits.oz}: ${z.grund}.`);
    }

    if (notGiven(dp.einheit) || notGiven(dp.kurztext)) withoutDetail += 1;
    const unitValue = pair(hits.unit, dp.einheit, (a, b) => notGiven(b) || a.trim() === b.trim());
    if (unitValue.geaendert) {
      hints.push(
        `Einheit abweichend: LV „${hits.unit || '—'}“, Datei „${dp.einheit || '—'}“ — Preis und Menge werden nicht übernommen.`,
      );
    }
    const quantityLv = quantityFrom(hits);
    lines.push({
      id: `oz:${hits.oz}`,
      art: 'beide',
      oz: hits.oz,
      positionKey: hits.key,
      kurztextAnzeige: shortTextOf(hits),
      einheit: unitValue,
      ep: pair(hits.unitPrice, dp.ep, sameMoney),
      gp: pair(totalOf(hits), gp.wert, sameMoney),
      gpQuelle: gp.quelle,
      menge: pair(quantityLv, dp.menge, sameNumber),
      kurztext: pair(shortTextOf(hits), dp.kurztext, (a, b) => notGiven(b) || normalText(a) === normalText(b)),
      langtext: pair(longTextOf(hits), dp.langtext, (a, b) => notGiven(b) || normalText(a) === normalText(b)),
      bieterkommentar: dp.bieterkommentar,
      hinweise: hints,
      zuordnung: z,
    });
  }

  for (const p of positionEntries) {
    if (hit.has(p.key)) continue;
    lines.push({
      id: `oz:${p.oz}`,
      art: 'nurLv',
      oz: p.oz,
      positionKey: p.key,
      kurztextAnzeige: shortTextOf(p),
      einheit: pair(p.unit, '', () => false),
      ep: pair<number | null>(p.unitPrice, null, () => true),
      gp: pair<number | null>(totalOf(p), null, () => true),
      gpQuelle: null,
      menge: pair<number | null>(quantityFrom(p), null, () => true),
      kurztext: pair(shortTextOf(p), '', () => true),
      langtext: pair(longTextOf(p), '', () => true),
      bieterkommentar: null,
      hinweise: ['Nur im eigenen LV — in der Datei nicht enthalten. Bleibt unverändert.'],
    });
  }

  lines.sort((a, b) => compareOz(a.oz, b.oz));
  const both = lines.filter((z) => z.art === 'beide');
  const numbers = {
    beide: both.length,
    nurDatei: lines.filter((z) => z.art === 'nurDatei').length,
    nurLv: lines.filter((z) => z.art === 'nurLv').length,
    epGeaendert: both.filter((z) => z.ep.geaendert).length,
    mengeGeaendert: both.filter((z) => z.menge.geaendert).length,
    kurztextGeaendert: both.filter((z) => z.kurztext.geaendert).length,
    langtextGeaendert: both.filter((z) => z.langtext.geaendert).length,
    einheitAbweichend: both.filter((z) => z.einheit.geaendert).length,
    bieterkommentare: lines.filter((z) => z.bieterkommentar !== null).length,
  };
  if (withoutDetail > 0) {
    report.push({
      art: 'info',
      text: `${withoutDetail} Position(en) der X84 ohne Einheit oder Texte — in X84 erlaubt; Einheit und Texte bleiben die des eigenen LV.`,
    });
  }
  if (numbers.nurDatei > 0) {
    report.push({
      art: 'unklar',
      text: `${numbers.nurDatei} Position(en) nur in der Datei — werden nur auf ausdrückliche Annahme als neue Position vorgeschlagen.`,
    });
  }
  if (numbers.nurLv > 0) {
    report.push({
      art: 'unklar',
      text: `${numbers.nurLv} Position(en) des LV fehlen in der Datei — bleiben unverändert im LV.`,
    });
  }

  return {
    dateiName: file.dateiName,
    phase: file.phase,
    zeilen: lines,
    zahlen: numbers,
    bericht: [...file.bericht, ...report],
    hinweis: DRAFT_HINT,
  };
}

const KIND_TEXT: Record<ComparisonLine['art'], string> = {
  beide: 'in beiden',
  nurDatei: 'nur in der Datei',
  nurLv: 'nur im LV',
};

/** The comparison as a `Tabelle` (for `tabelleZuXlsx` / `tabelleZuCsv`). */
export function comparisonAsTable(comparison: ReimportComparison, name = 'Rückimport'): ConvertedTable {
  const yes = (b: boolean) => (b ? 'geändert' : null);
  return {
    name,
    spalten: [
      { key: 'oz', label: 'OZ' },
      { key: 'art', label: 'Zeile' },
      { key: 'kurztext', label: 'Kurztext' },
      { key: 'einheit', label: 'Einheit' },
      { key: 'menge_vorher', label: 'Menge LV' },
      { key: 'menge_nachher', label: 'Menge Datei' },
      { key: 'ep_vorher', label: 'EP LV', einheit: '€' },
      { key: 'ep_nachher', label: 'EP Datei', einheit: '€' },
      { key: 'gp_vorher', label: 'GP LV', einheit: '€' },
      { key: 'gp_nachher', label: 'GP Datei', einheit: '€' },
      { key: 'kurztext_geaendert', label: 'Kurztext' },
      { key: 'langtext_geaendert', label: 'Langtext' },
      { key: 'bieterkommentar', label: 'Bieterkommentar' },
      { key: 'hinweise', label: 'Hinweise' },
    ],
    zeilen: comparison.zeilen.map((z) => ({
      oz: z.oz,
      art: KIND_TEXT[z.art],
      kurztext: z.kurztextAnzeige,
      einheit:
        z.einheit.geaendert && z.art === 'beide'
          ? `${z.einheit.vorher} / ${z.einheit.nachher}`
          : z.einheit.vorher || z.einheit.nachher || null,
      menge_vorher: z.menge.vorher,
      menge_nachher: z.menge.nachher,
      ep_vorher: z.ep.vorher,
      ep_nachher: z.ep.nachher,
      gp_vorher: z.gp.vorher,
      gp_nachher: z.gp.nachher,
      kurztext_geaendert: z.art === 'beide' ? yes(z.kurztext.geaendert) : null,
      langtext_geaendert: z.art === 'beide' ? yes(z.langtext.geaendert) : null,
      bieterkommentar: z.bieterkommentar,
      hinweise: z.hinweise.length > 0 ? z.hinweise.join(' · ') : null,
    })),
    hinweise: [`${reimportName(comparison)} — ${DRAFT_HINT}`],
  };
}

function reimportName(v: Pick<ReimportComparison, 'dateiName' | 'phase'>): string {
  return `${v.dateiName} (${PHASE_NAME[v.phase]})`;
}
