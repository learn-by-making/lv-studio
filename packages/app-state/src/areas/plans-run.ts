import {
  type MeasurementRow,
  measurementTables,
  nameSymbol,
  areaComparison,
  type FoundationsRegister,
  calibrationFromTitleBlock,
  readLabels,
  measureArea,
  measureLength,
  planView,
  titleBlock,
  roomsFromLabels,
  type PageModel,
  pageCount,
  symbolGroups,
  symbolCandidates,
  countPerRoom,
  rowFromMeasurement,
  rowsFromCount,
} from '@lv-studio/plaene';
import type { ProjectStack } from '@lv-studio/stapel';
import type { Message } from '@lv-studio/wandler';
import type { Room } from '@lv-studio/lv-model';
import type { BlockFile } from '../runners.js';
import type { ModuleContext } from '../module-results.js';
import type { PdfMeasurementPayload, PdfMeasurementResult, PdfMeasurementState } from './plans.js';

/*
 * What the runners of the three plan blocks (`blocks/grundlagenregister.ts`, `plan-ansicht-pdf.ts`,
 * `mengen-aus-pdf.ts`) share with the store actions in plans.ts. A leaf: plans.ts reaches
 * blocks/index.ts at runtime (through kette.ts), so a block file that imported these from there
 * would close a cycle.
 */

export const EMPTY_PDF_MEASUREMENT: PdfMeasurementState = {
  seite: 1,
  kalibrierung: null,
  messungen: [],
  symbole: [],
  einheit: null,
};

/** The files a block holds; none is an empty list. */
export function heldFilesOf(context: ModuleContext, id: string): BlockFile[] {
  return context.fileList?.(id) ?? [];
}

/** The register a stack holds in `werkzeuge.register`, or null. */
export function registerFrom(stack: ProjectStack | null | undefined): FoundationsRegister | null {
  const r = stack?.tools.register as FoundationsRegister | undefined;
  return r && Array.isArray(r.eintraege) ? r : null;
}

export function bytesOf(d: BlockFile): Uint8Array {
  return typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
}

export const text = (m: Message[]) => m.map((x) => x.text);

/** Page models per held file object, so a re-run does not parse the PDF again. */
const modelCache = new WeakMap<Uint8Array, Map<number, Promise<PageModel | string>>>();

export async function modelFrom(d: BlockFile, page: number): Promise<PageModel> {
  const bytes = bytesOf(d);
  let perPage = typeof d.inhalt === 'string' ? undefined : modelCache.get(d.inhalt);
  if (!perPage && typeof d.inhalt !== 'string') {
    perPage = new Map();
    modelCache.set(d.inhalt, perPage);
  }
  let p = perPage?.get(page);
  if (!p) {
    p = planView(bytes, page).then((r) => (r.ok ? r.ergebnis : `${d.name}: ${r.fehler}`));
    perPage?.set(page, p);
  }
  const m = await p;
  if (typeof m === 'string') throw new Error(m);
  return m;
}

/** The one PDF a block holds (config `datei` names it among several). */
export function aPdf(
  files: readonly BlockFile[],
  config: Record<string, unknown>,
): BlockFile {
  const pdf = files.filter((d) => /\.pdf$/i.test(d.name));
  if (pdf.length === 0) throw new Error('Keine PDF-Datei im Baustein geladen.');
  const wished = typeof config.datei === 'string' ? config.datei : undefined;
  if (wished) {
    const f = pdf.find((d) => d.name === wished);
    if (!f) throw new Error(`„${wished}“ ist im Baustein nicht geladen.`);
    return f;
  }
  if (pdf.length > 1) {
    throw new Error(
      `Mehrere PDF-Dateien geladen (${pdf.map((d) => d.name).join(', ')}) — im Baustein eine wählen.`,
    );
  }
  return pdf[0] as BlockFile;
}

export function notEvaluatedRows(m: PageModel): string[] {
  return Object.entries(m.nichtAusgewertet).map(
    ([op, n]) => `Operator ${op}: ${n} × nicht ausgewertet`,
  );
}

/** Room areas of the room list in the store, as a further source for the cross-check. */
function roomListSource(rooms: readonly Room[]) {
  const merged = rooms.filter((r) => r.number.trim() !== '');
  if (merged.length === 0) return [];
  return [
    { name: 'Raumliste', flaechen: new Map(merged.map((r) => [r.number, r.floorArea] as const)) },
  ];
}

/**
 * Everything „Mengen aus PDF-Plan" derives from the PDF and the planner's
 * state. Pure apart from parsing; the runner and `pdfAufmassUebernehmen` both
 * call it, so the table handed to the list is the table the result shows.
 */
export async function pdfMeasurementEvaluate(
  block: string,
  file: BlockFile,
  state: PdfMeasurementState,
  rooms: readonly Room[] = [],
): Promise<PdfMeasurementPayload> {
  const count = await pageCount(bytesOf(file));
  const pages = count.ok ? count.ergebnis : 0;
  const model = await modelFrom(file, state.seite);
  const report: string[] = [...text(model.bericht)];
  const l = readLabels(model);
  report.push(...text(l.bericht));
  const rr = roomsFromLabels(l.beschriftungen, l.flaechen);
  report.push(...text(rr.bericht));
  const head = titleBlock(l.beschriftungen);
  report.push(...text(head.bericht));
  const { vorschlag: proposal } = calibrationFromTitleBlock(model, l.beschriftungen);
  const cal = state.kalibrierung;
  const source = `${file.name}, Seite ${model.seite}`;

  const measurements: PdfMeasurementResult[] = state.messungen.map((entry) => {
    const options = entry.toleranzMeter
      ? { abflachen: { toleranzMeter: entry.toleranzMeter } }
      : {};
    const measurement =
      entry.art === 'flaeche'
        ? measureArea(model, entry.auswahl, cal, options)
        : measureLength(model, entry.auswahl, cal, options);
    return { eintrag: entry, messung: measurement };
  });
  const rows: MeasurementRow[] = [];
  for (const { eintrag: entry, messung: measurement } of measurements) {
    if (measurement.ok) {
      rows.push(rowFromMeasurement(measurement, entry.bezeichnung, source, entry.raum));
    } else {
      report.push(`${entry.bezeichnung}: ${measurement.grund}`);
    }
  }

  const candidates = symbolCandidates(model);
  let groups = symbolGroups(candidates);
  for (const s of state.symbole) {
    const r = nameSymbol(groups, s.kandidat, s.name);
    if (r.grund) report.push(`Symbol ${s.kandidat}: ${r.grund}`);
    groups = r.gruppen;
  }
  for (const g of groups.filter((x) => x.name !== null)) {
    const z = countPerRoom(g, candidates, rr.raeume);
    report.push(...text(z.bericht));
    rows.push(...rowsFromCount(z.zeilen, source, model.seite));
  }

  const withoutQuantity = !cal
    ? 'Keine Kalibrierung: ohne Maßstab keine Menge.'
    : cal.seite !== model.seite
      ? `Die Kalibrierung gilt für Seite ${cal.seite}, nicht für Seite ${model.seite}.`
      : !cal.bestaetigt
        ? `${cal.satz} — noch nicht bestätigt, daher keine Menge.`
        : null;
  // A count needs no scale; areas and lengths without one were refused above.
  const comparison = areaComparison(model, rr.raeume, cal, roomListSource(rooms));
  return {
    kind: 'pdf-aufmass',
    block,
    datei: file.name,
    seite: model.seite,
    seiten: pages,
    kalibrierung: cal,
    ohneMenge: withoutQuantity,
    vorschlag: proposal,
    kopf: head.kopf,
    beschriftungen: l.beschriftungen,
    raeume: rr.raeume,
    gruppen: groups,
    messungen: measurements,
    zeilen: rows,
    tabellen: measurementTables(rows, file.name),
    abgleich: comparison,
    bericht: report,
    findings: comparison.befunde,
  };
}
