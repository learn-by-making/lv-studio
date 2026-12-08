import { pickSheet, readCsv, readXlsx } from '@lv-studio/import';
import { type ComponentDetails, detailsFromFeatures, type PositionComponents } from '@lv-studio/kosten';
import type { Position, SourceTable } from '@lv-studio/lv-model';
import type { ProjectStack } from '@lv-studio/stapel';
import {
  HEADINGS,
  normaliseHeading,
  readConstructionPlanPlan,
  readConstructionSchedule,
  SCHEDULE_FORMAT,
  type Schedule,
} from '@lv-studio/termine';
import {
  type ConstructionTime,
  constructionTimePerTrade,
  type Facade,
  facadesFromList,
  type OverarchingResult,
  positionNumber,
  type Process as UebVorgang,
  sameName,
} from '@lv-studio/uebergeordnet';
import type { GenerationResult } from '@lv-studio/core';
import { type Runners, valuesOf } from '@lv-studio/workflow';
import type { ModuleFile, ModuleContext } from '../module-results.js';
import type { ConstructionTimeInput, OverarchingBlock, OverarchingPayload } from './overarching.js';

/*
 * What the runners of the Übergeordnet blocks, the Kostengruppen DIN 276, „Termine lesen“ and the
 * Vergabeterminplan (`blocks/<id>.ts`) share, and what the store actions in overarching.ts use of
 * it. A leaf: overarching.ts imports blocks/index.ts at runtime (`behaviourOf`), so a block file
 * that imported these from there would close a cycle.
 */

/** The project stack the run sees, or null. */
export function stackOf(context: ModuleContext) {
  return context.stack?.() ?? null;
}

/** The files a block holds; none is an empty list. */
export function heldFilesOf(context: ModuleContext, id: string) {
  return context.fileList?.(id) ?? [];
}

/** A run of one Übergeordnet block, numbered in its own range, with the Bauzeit it rests on. */
export function overarchingPayload(
  block: OverarchingBlock,
  instance: string,
  e: OverarchingResult,
  bz: { bauzeit: ConstructionTime | null; text: string },
  extra: Partial<OverarchingPayload> = {},
): OverarchingPayload {
  return {
    ...numberRange(e, block),
    kind: 'uebergeordnet',
    block,
    instanz: instance,
    bauzeit: bz.bauzeit,
    bauzeitText: bz.text,
    ...extra,
  };
}

const AREA: Record<OverarchingBlock, number> = {
  baustelleneinrichtung: 0,
  geruest: 50,
  stundenlohn: 70,
};

export function inputsFrom<T>(config: Record<string, unknown>): Partial<T> {
  const e = config.eingaben;
  return typeof e === 'object' && e !== null ? (e as Partial<T>) : {};
}

export function tradeFrom(context: ModuleContext, config: Record<string, unknown>): string {
  const g = typeof config.gewerk === 'string' && config.gewerk.trim() ? config.gewerk : null;
  const trade = g ?? context.trade ?? null;
  if (!trade) {
    throw new Error(
      'Kein Gewerk — Übergeordnete Positionen gehören in das LV eines Gewerks (Baustein im Workflow eines Gewerks verwenden).',
    );
  }
  return trade;
}

function isSchedule(x: unknown): x is Schedule {
  return (
    typeof x === 'object' &&
    x !== null &&
    (x as { format?: unknown }).format === SCHEDULE_FORMAT &&
    Array.isArray((x as { vorgaenge?: unknown }).vorgaenge)
  );
}

/** The project's Terminplan, or null. */
export function scheduleFrom(stack: ProjectStack | null | undefined): Schedule | null {
  const t = stack?.tools.dates;
  return isSchedule(t) ? t : null;
}

/**
 * The Bauzeit of one Gewerk: the planner's override, else the project's
 * Terminplan, else none (with the reason).
 */
export function constructionTimeFor(
  trade: string,
  stack: ProjectStack | null,
  override?: ConstructionTimeInput | null,
): { bauzeit: ConstructionTime | null; text: string } {
  if (override?.beginn && override.ende) {
    const r = constructionTimePerTrade([{ gewerk: trade, beginn: override.beginn, ende: override.ende }], [trade]);
    const b = r.bauzeiten[0];
    if (!b) {
      return {
        bauzeit: null,
        text: `Bauzeit vom Planer nicht lesbar: ${r.ausgelassen[0]?.grund ?? 'unbekannt'}`,
      };
    }
    const constructionTime = { ...b, formel: b.formel.replace('aus dem Bauzeitenplan', 'vom Planer') };
    return { bauzeit: constructionTime, text: 'Bauzeit vom Planer' };
  }
  const plan = scheduleFrom(stack);
  if (!plan) {
    return {
      bauzeit: null,
      text: `Bauzeit für „${trade}“ fehlt: kein Terminplan im Projekt und keine Bauzeit im Baustein`,
    };
  }
  const id = stack?.trades.find((g) => sameName(g.name, trade))?.id;
  const processes: UebVorgang[] = plan.vorgaenge.map((v) => ({
    gewerk: id !== undefined && v.gewerk === id ? trade : (v.gewerkName ?? v.gewerk),
    beginn: v.beginn,
    ende: v.ende,
  }));
  const r = constructionTimePerTrade(processes, [trade]);
  const b = r.bauzeiten[0] ?? null;
  return b
    ? {
        bauzeit: b,
        text: `Bauzeit aus dem Terminplan des Projekts (${b.vorgaenge} Vorgang/Vorgänge)`,
      }
    : {
        bauzeit: null,
        text: `Bauzeit für „${trade}“ fehlt: kein Vorgang dieses Gewerks im Terminplan des Projekts`,
      };
}

function numberRange(
  e: OverarchingResult,
  block: OverarchingBlock,
): OverarchingResult {
  return {
    ...e,
    proposals: e.proposals.map((p, i) => ({
      ...p,
      positionNumber: positionNumber(AREA[block] + i + 1),
    })),
  };
}

/** Rows of a CSV or the first sheet of a workbook. (Not imported from module-results: areas/ must not value-import it — module cycle.) */
function rowsFromFile(d: ModuleFile): string[][] {
  const b = typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
  return /\.xlsx$/i.test(d.name) ? pickSheet(readXlsx(b)).rows : readCsv(b).rows;
}

/**
 * The components each position's rows name (`Contribution.elementId`), with the facts a KG rule
 * may ask: from the model by GlobalId, else from the row's `merkmale`. A row whose component
 * neither knows is named as unknown — not dropped, so a position is never judged on half its
 * components.
 */
export function componentsPerPosition(
  positions: readonly Position[],
  lv: string,
  facts: ReadonlyMap<string, ComponentDetails> | null,
): PositionComponents[] {
  const out: PositionComponents[] = [];
  for (const p of positions) {
    if (p.flags.isRemoved) continue;
    const rows = p.contributions.filter((c) => c.elementId);
    if (rows.length === 0) continue;
    const components: ComponentDetails[] = [];
    const unknown: string[] = [];
    const seen = new Set<string>();
    for (const c of rows) {
      const id = c.elementId as string;
      if (seen.has(id)) continue;
      seen.add(id);
      const b = facts?.get(id) ?? detailsFromFeatures(id, c.properties);
      if (b) components.push(b);
      else unknown.push(id);
    }
    out.push({ lv, position: p.key, bauteile: components, ...(unknown.length > 0 ? { unbekannt: unknown } : {}) });
  }
  return out;
}

export function textFrom(d: ModuleFile): string {
  return typeof d.inhalt === 'string' ? d.inhalt : new TextDecoder('utf-8').decode(d.inhalt);
}

const DE_COUNT = (s: string): number | null => {
  const t = s.trim().replace(/\s/g, '');
  if (t === '') return null;
  const n = Number(/,/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};

/** Façades from a list on the wire: headings Fassade/Bezeichnung, Länge, Höhe (no guessing beyond). */
export function facadesFromTable(table: SourceTable): Facade[] | { fehler: string } {
  const n = table.header.map((h) => normaliseHeading(h));
  const name = n.findIndex((h) => /^(fassade|bezeichnung|name|wand)/.test(h));
  const length = n.findIndex((h) => /^(länge|laenge)/.test(h));
  const height = n.findIndex((h) => /^(höhe|hoehe)/.test(h));
  if (length < 0 || height < 0) {
    return {
      fehler: `Liste ohne Spalten „Länge“ und „Höhe“ (Überschriften: ${table.header.join(', ')}).`,
    };
  }
  return facadesFromList(
    table.rows.map((r, i) => ({
      fassade: (name >= 0 ? r[name] : '')?.trim() || `Zeile ${i + 1}`,
      laenge: DE_COUNT(r[length] ?? ''),
      hoehe: DE_COUNT(r[height] ?? ''),
    })),
  );
}

export function lvOnTheWire(
  inputs: Parameters<Runners[string]>[0]['inputs'],
  context: ModuleContext,
): { titles: GenerationResult['titles']; positions: Position[] } {
  const lv = valuesOf<GenerationResult>(inputs, 'lv');
  if (lv.length > 0) {
    return { titles: lv.flatMap((e) => e.titles), positions: lv.flatMap((e) => e.positions) };
  }
  return { titles: [...(context.existingTitles ?? [])], positions: [...context.existing] };
}

/** The header row of a Bauzeitenplan: the first row with a „Beginn“ heading. */
function constructionScheduleTable(rows: string[][]): { spalten: string[]; zeilen: string[][] } {
  const start = HEADINGS.beginn;
  const head = rows.findIndex((z) => z.some((c) => start.includes(normaliseHeading(c))));
  if (head < 0) throw new Error('Keine Überschrift „Beginn“ gefunden — ist das ein Bauzeitenplan?');
  return { spalten: rows[head] ?? [], zeilen: rows.slice(head + 1) };
}

/**
 * A Bauzeitenplan file read the one way both blocks read it — the Vergabeterminplan and „Termine
 * lesen“: a plan from Bauablauf-Studio (`bauablauf-plan/1`, its current dates) or a table
 * (xlsx/csv) with a „Beginn“ heading. Throws the reason.
 */
export function constructionScheduleRead(file: ModuleFile) {
  const fromConstructionSchedule = /\.json$/i.test(file.name) ? readConstructionPlanPlan(typeof file.inhalt === 'string' ? file.inhalt : new TextDecoder().decode(file.inhalt)) : null;
  if (fromConstructionSchedule && !fromConstructionSchedule.ok) throw new Error(`${file.name}: ${fromConstructionSchedule.grund}`);
  const read = readConstructionSchedule(fromConstructionSchedule?.ok ? fromConstructionSchedule.tabelle : constructionScheduleTable(rowsFromFile(file)));
  if (read.vorgaenge.length === 0) {
    throw new Error(
      `${file.name}: keine Vorgänge gelesen (${read.ausgelassen.length} Zeile(n) ausgelassen).`,
    );
  }
  return { ausBauablauf: fromConstructionSchedule?.ok ? fromConstructionSchedule : null, gelesen: read };
}

/** The file of a block that reads one: the one named in `config.datei`, or the only one. */
export function aFile(list: readonly ModuleFile[], config: Record<string, unknown>, what: string): ModuleFile {
  if (list.length === 0) throw new Error(`Kein ${what} im Baustein geladen.`);
  const wished = typeof config.datei === 'string' ? config.datei : null;
  const file = wished ? list.find((d) => d.name === wished) : list.length === 1 ? list[0] : undefined;
  if (!file) {
    throw new Error(
      wished
        ? `„${wished}“ ist im Baustein nicht geladen.`
        : `Mehrere Dateien geladen (${list.map((d) => d.name).join(', ')}) — im Baustein eine wählen.`,
    );
  }
  return file;
}

export function todayFrom(context: ModuleContext, config: Record<string, unknown>): string {
  if (typeof config.heute === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(config.heute)) {
    return config.heute;
  }
  return (context.now?.() ?? new Date().toISOString()).slice(0, 10);
}
