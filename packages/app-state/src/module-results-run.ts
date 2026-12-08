import type { GenerationResult } from '@lv-studio/core';
import { importGaeb } from '@lv-studio/gaeb';
import {
  priceBasisFromFile,
  type EstimatedPrice,
  type Lv as KostenLv,
  lvFromPositions,
} from '@lv-studio/kosten';
import {
  type ReadResult,
  readAnnotations,
  commentsFromCsv,
  commentsFromExcel,
} from '@lv-studio/leselv';
import type { Title, Position } from '@lv-studio/lv-model';
import type { ComparedLv } from '@lv-studio/lv-vergleich';
import { type ProjectIndexChoice, readProjectIndexChoice } from '@lv-studio/preisdatenbank';
import { neutralise } from '@lv-studio/produkte';
import { bidderNameOf, readAvaFile, type ReferencePrice } from '@lv-studio/rueckimport';
import { type Bundle, valuesOf } from '@lv-studio/workflow';
import type { ModuleFile, ModuleContext } from './module-results.js';

/*
 * What the runners of the module blocks (`blocks/<id>.ts`: Produkte, LV-Vergleich, Kosten,
 * Rückimport, Lese-LV) share, and what module-results.ts keeps using of it. A leaf: module-results.ts
 * reaches blocks/index.ts at runtime (through areas/index.ts), so a block file that imported these from
 * there would close a cycle.
 */

type Tagged = { kind: string };

export function tagged<T extends Tagged>(values: readonly unknown[], kind: T['kind']): T[] {
  return values.filter(
    (v): v is T => typeof v === 'object' && v !== null && (v as Tagged).kind === kind,
  );
}

/* ---------------- helpers ---------------- */

export function bytesOf(file: ModuleFile): Uint8Array {
  return typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
}

export function textOf(file: ModuleFile): string {
  if (typeof file.inhalt === 'string') return file.inhalt;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file.inhalt);
  } catch {
    throw new Error(`„${file.name}“ ist nicht UTF-8 — die Kodierung wird nicht geraten.`);
  }
}

/**
 * A bidder's name in the Preisspiegel: the planner's (config `bieter`, then `rolle`), else the
 * name in the X84 (`<CTR>` `Name1`), else „Angebot n (file)“.
 */
export function bidderLabel(file: ModuleFile & { rolle?: string }, index: number, names: Readonly<Record<string, string>>): string {
  const own = names[file.name] ?? file.rolle;
  if (own) return own;
  let inFile: string | null = null;
  try {
    inFile = bidderNameOf(textOf(file));
  } catch {
    /* not UTF-8: the reader says so; here the file name stands in */
  }
  return inFile ?? `Angebot ${index + 1} (${file.name})`;
}

export function configText(config: Record<string, unknown>, key: string): string | undefined {
  const v = config[key];
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

/**
 * Budget prices per OZ from the file the planner marked: a priced GAEB (X82/X84/X86 or an X83 with
 * prices) or a table with OZ and EP. An OZ without a price has no budget — never 0.
 */
export async function budgetPrices(d: ModuleFile): Promise<Map<string, number | null>> {
  const map = new Map<string, number | null>();
  if (/\.(x8\d|xml)$/i.test(d.name)) {
    const ava = readAvaFile(textOf(d), d.name);
    if (ava.ok) {
      for (const p of ava.datei.positionen) if (!p.doppelt) map.set(p.oz, p.ep);
      return map;
    }
    for (const p of importGaeb(textOf(d), d.name).positions) map.set(p.oz, p.unitPrice);
    return map;
  }
  const r = await priceBasisFromFile(bytesOf(d), d.name);
  if (!r.ok) throw new Error(`Budget ${d.name}: ${r.fehler}`);
  for (const a of r.ergebnis.ansaetze) if (a.oz) map.set(a.oz, a.ep);
  if (map.size === 0) throw new Error(`Budget ${d.name}: keine Spalte OZ gefunden — Budgetpreise brauchen die OZ.`);
  return map;
}

/**
 * Which of the office's prices count, from a block's config: `seitJahr` (only prices dated from
 * then on — older ones water a statistic down) and `indexieren` (every price indexed to `zielJahr`,
 * default this year, with the office's Preisindex where it covers both years).
 */
export function priceFilter(config: Record<string, unknown>): { seitJahr: number | null; zielJahr: number | null } {
  const since = typeof config.seitJahr === 'number' && Number.isFinite(config.seitJahr) ? config.seitJahr : null;
  const target =
    config.indexieren === true
      ? typeof config.zielJahr === 'number'
        ? config.zielJahr
        : new Date().getFullYear()
      : null;
  return { seitJahr: since, zielJahr: target };
}

/** The Schätzpreise proposals from the Preisdatenbank as reference prices per OZ. */
export function referencePrices(proposals: readonly EstimatedPrice[]): Map<string, ReferencePrice> {
  const map = new Map<string, ReferencePrice>();
  for (const v of proposals) {
    if (v.median === null || v.min === null || v.max === null) continue;
    map.set(v.oz, { median: v.median, min: v.min, max: v.max, anzahl: v.kandidaten.length, quelle: v.grund });
  }
  return map;
}

export function configNumberOrNull(
  config: Record<string, unknown>,
  key: string,
): number | null | undefined {
  const v = config[key];
  if (v === null) return null;
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** The open project's part of the index chain, from the stack; `null` without one. */
export function projectIndex(context: ModuleContext): ProjectIndexChoice | null {
  const s = context.stack?.();
  return s ? readProjectIndexChoice(s.tools.priceIndex) : null;
}

/** The LV that arrived on the wire, else the project's own. */
export function lvFrom(inputs: Bundle, context: ModuleContext): { titles: Title[]; positions: Position[] } {
  const lv = valuesOf<GenerationResult>(inputs, 'lv');
  if (lv.length > 0) {
    return {
      titles: lv.flatMap((entry) => entry.titles),
      positions: lv.flatMap((entry) => entry.positions),
    };
  }
  return { titles: [...(context.existingTitles ?? [])], positions: [...context.existing] };
}

function withoutQuantityKeys(positions: readonly Position[]): Set<string> {
  return new Set(
    positions
      .filter((p) => p.quantityMissing === true && p.overrides.quantity === undefined)
      .map((p) => p.key),
  );
}

/** The project's positions as a GAEB-like LvStand, missing quantities kept missing. */
export function lvStateFrom(
  name: string,
  titles: readonly Title[],
  positions: readonly Position[],
): ComparedLv {
  return { name, titles, positions, missingQuantity: [...withoutQuantityKeys(positions)] };
}

/** A held GAEB file as an LvStand. */
export function lvStateFromFile(file: ModuleFile): ComparedLv {
  const lv = importGaeb(textOf(file), file.name);
  return {
    name: file.name,
    titles: lv.titles,
    positions: lv.positions,
    missingQuantity: lv.missingQuantity,
  };
}

export function costsLv(
  positions: readonly Position[],
  titles: readonly Title[],
  context: ModuleContext,
): KostenLv {
  return lvFromPositions(
    positions,
    titles,
    { name: context.lvName ?? 'LV', gewerk: context.trade ?? null },
    withoutQuantityKeys(positions),
  );
}

export async function readComments(file: ModuleFile, knownOz: string[]): Promise<ReadResult> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return readAnnotations(bytesOf(file), { bekannteOz: knownOz });
  if (lower.endsWith('.csv') || lower.endsWith('.txt'))
    return commentsFromCsv(bytesOf(file), file.name);
  if (lower.endsWith('.xlsx')) return commentsFromExcel(bytesOf(file));
  return { ok: false, fehler: `„${file.name}“: PDF, CSV oder xlsx erwartet.`, bericht: [] };
}

/** The neutraliser „Übernehmen" passes to lv-vergleich: names not ticked go. */
export function neutraliserFor(equivalent: string, name: readonly string[]) {
  return (text: string) => {
    const r = neutralise(text, { gleichwertig: equivalent, nennen: name });
    return { text: r.text, names: r.namen.filter((n) => !n.nennen).map((n) => n.name) };
  };
}

/** The own comparison rules kept in the block config; malformed rows are dropped. */
export function ownComparisonRules(raw: unknown): { kg: string; leitWort: string; notiz?: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (r): r is { kg: string; leitWort: string; notiz?: string } =>
      typeof r === 'object' && r !== null && typeof (r as { kg?: unknown }).kg === 'string' && typeof (r as { leitWort?: unknown }).leitWort === 'string',
  );
}

/** The files a block instance holds, in the order they were loaded; none is an empty list. */
export function heldFilesOf(context: ModuleContext, instanceId: string): ModuleFile[] {
  return context.fileList?.(instanceId) ?? [];
}

/** The one file a block instance holds, or the one its config names (`datei`); else it says why not. */
export function oneHeldFile(
  context: ModuleContext,
  instanceId: string,
  config: Record<string, unknown>,
  what: string,
): ModuleFile {
  const files = heldFilesOf(context, instanceId);
  if (files.length === 0) throw new Error(`Keine ${what} im Baustein geladen.`);
  const wished = configText(config, 'datei');
  if (wished !== undefined) {
    const found = files.find((d) => d.name === wished);
    if (!found) throw new Error(`„${wished}“ ist im Baustein nicht geladen.`);
    return found;
  }
  if (files.length > 1) {
    throw new Error(
      `Mehrere Dateien geladen (${files.map((d) => d.name).join(', ')}) — im Baustein eine wählen.`,
    );
  }
  return files[0] as ModuleFile;
}

/** The equivalence phrase: the block's own (`gleichwertig`), else the office's, else none. */
export function equivalencePhrase(context: ModuleContext, config: Record<string, unknown>): string {
  return configText(config, 'gleichwertig') ?? context.equivalent ?? '';
}
