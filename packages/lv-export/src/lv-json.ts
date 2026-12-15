import { parseProject } from '@lv-studio/core';
import { costGroupPerPosition, type AssignmentEntry } from '@lv-studio/kosten';
import {
  kindOf,
  quantityMissing,
  quantityOrNull,
  type Project,
  readOz,
  SCHEMA_VERSION,
  shortTextOf,
} from '@lv-studio/lv-model';
import { fileKind, parse as parseStapel, STACK_FORMAT, trackTitle } from '@lv-studio/stapel';
import { type ContractInput, priceSource } from './contract.js';
import {
  LV_JSON_FORMAT,
  type LvJson,
  type LvJsonCostGroup,
  type LvJsonLv,
  type LvJsonQuantityRow,
  type LvJsonPosition,
} from './format.js';

/**
 * One LV to export: a Spur of an `.lvstudio`, or a single `.gbn` project. `lvName` is the name
 * the app gives the LV in the Kosten blocks (`spurTitel`, or the project name) — the planner's
 * KG entries are stored under it.
 */
export interface ExportLv {
  spur: string | null;
  lvName: string;
  gewerk: string | null;
  losNr: string | null;
  projekt: Project;
}

export interface ExportSource {
  name: string;
  datei: string;
  projektformat: string;
  lvs: ExportLv[];
}

export type SourceResult = { ok: true; quelle: ExportSource } | { ok: false; grund: string };

/**
 * Read a project file's text — `.lvstudio` or `.lvprojekt` (every Spur with an LV) or `.gbn` — through the
 * app's own readers, which migrate older formats. Never throws.
 */
export function readSource(text: string, file: string): SourceResult {
  const kind = fileKind(text);
  try {
    if (kind === 'gbn') {
      const project = parseProject(text);
      return {
        ok: true,
        quelle: {
          name: project.name,
          datei: file,
          projektformat: SCHEMA_VERSION,
          lvs: [
            {
              spur: null,
              lvName: project.name,
              gewerk: project.info.gewerk?.trim() || null,
              losNr: null,
              projekt: project,
            },
          ],
        },
      };
    }
    if (kind === 'lvstudio') {
      const stack = parseStapel(text);
      const lvs: ExportLv[] = [];
      for (const track of stack.tracks) {
        if (track.content === undefined) continue;
        const project = parseProject(JSON.stringify(track.content));
        const trade = stack.trades.find((g) => g.id === track.trade);
        lvs.push({
          spur: track.id,
          lvName: trackTitle(stack, track),
          gewerk: trade?.name ?? null,
          losNr: trade?.lot?.trim() || null,
          projekt: project,
        });
      }
      return {
        ok: true,
        quelle: {
          name: stack.name,
          datei: file,
          projektformat: `${STACK_FORMAT} · ${SCHEMA_VERSION}`,
          lvs,
        },
      };
    }
  } catch (e) {
    return { ok: false, grund: e instanceof Error ? e.message : String(e) };
  }
  return {
    ok: false,
    grund: `${file} ist weder eine LV-Studio-Projektdatei (.lvstudio, .lvprojekt) noch ein Projekt (.gbn).`,
  };
}

function costAssignmentOf(project: Project): AssignmentEntry[] {
  const raw = project.workState.kostenZuordnung;
  if (!Array.isArray(raw)) return [];
  // Only the planner's entries: a proposal in the file is not a decision.
  return raw.filter(
    (e): e is AssignmentEntry =>
      typeof e === 'object' && e !== null && (e as AssignmentEntry).herkunft === 'planer',
  );
}

function quantityRows(p: Project['positions'][number]): LvJsonQuantityRow[] {
  const sum = p.contributions.reduce((s, c) => s + (Number.isFinite(c.quantity) ? c.quantity : 0), 0);
  return p.contributions.map((c) => ({
    bezug: c.subjectKind,
    id: c.roomId,
    name: c.roomName,
    geschoss: c.storey,
    menge: c.quantity,
    ...(c.elementId !== undefined ? { elementId: c.elementId } : {}),
    ...(c.section !== undefined ? { bauabschnitt: c.section } : {}),
    ...(c.properties !== undefined ? { merkmale: { ...c.properties } } : {}),
    ...(sum > 0 && Number.isFinite(c.quantity) ? { anteil: Math.round((c.quantity / sum) * 1e6) / 1e6 } : {}),
  }));
}

/** The Abrechnung's Auftrags-LV of a Spur, read defensively from the Arbeitsstand. */
interface ConstructionContract {
  auftragnehmer: string;
  datum: string | null;
  quelle: string;
  art?: 'preisspiegel' | 'x86';
  positionen: { oz: string; ep: number | null }[];
}
function contractOf(project: Project): ConstructionContract | null {
  const v = (project.workState as { abrechnung?: { vertrag?: unknown } }).abrechnung?.vertrag as ConstructionContract | null | undefined;
  return v && typeof v.auftragnehmer === 'string' && Array.isArray(v.positionen) ? v : null;
}

export interface LvJsonOptions {
  auftrag?: ContractInput;
}

export type LvJsonResult = { ok: true; lv: LvJson } | { ok: false; grund: string };

/** The export. Pure: reads the projects and the price files, returns the document. */
export function lvJson(source: ExportSource, options: LvJsonOptions = {}): LvJsonResult {
  const contract = options.auftrag;
  const hasPrices = !!contract && ((contract.x86?.length ?? 0) > 0 || (contract.x84?.length ?? 0) > 0);
  const pq = hasPrices ? priceSource(contract) : null;
  if (pq && !pq.ok) return { ok: false, grund: pq.grund };
  const prices = pq?.ok ? pq.quelle : null;
  const hints: string[] = [...(prices?.hinweise ?? [])];
  if (source.lvs.length === 0) hints.push('Die Datei enthält kein LV.');

  const lvs: LvJsonLv[] = source.lvs.map((e) => {
    const { projekt: project } = e;
    const lvHints: string[] = [];
    const titleName = new Map(project.titles.map((t) => [t.key, t.name]));
    // The same resolution the app uses (`kgJePosition`): planner entries only.
    const kg = new Map(
      Object.entries(
        costGroupPerPosition(project.positions, project.titles, e.lvName, costAssignmentOf(project)),
      ).map(([key, k]) => [
        key,
        k ? ({ kg: k.kg, ebene: k.ebene, herkunft: 'planer' } as LvJsonCostGroup) : null,
      ]),
    );
    const withoutPrice: string[] = [];
    // Without price files the Abrechnung's Auftrags-LV is the award: the bidder chosen from
    // the Preisspiegel (an X84) or an X86. Price files given on the command line win.
    const agreement = contractOf(project);
    const contractUnitPrice = new Map((agreement?.positionen ?? []).map((x) => [x.oz, x.ep]));
    const fromContract = (oz: string): LvJsonPosition['auftragspreis'] => {
      if (prices || !agreement) return null;
      const ep = contractUnitPrice.get(oz);
      if (ep === null || ep === undefined) return null;
      const x86 = agreement.art === 'x86' || (agreement.art === undefined && /\.x86$/i.test(agreement.quelle));
      return { wert: ep, quelle: x86 ? 'x86' : 'x84', datei: agreement.quelle, bieter: agreement.auftragnehmer };
    };
    const positionList: LvJsonPosition[] = project.positions
      .filter((p) => !p.flags.isRemoved)
      .map((p) => {
        const r = prices?.preis(p.oz) ?? { preis: null, grund: null };
        if (prices && !r.preis) withoutPrice.push(`${p.oz} (${r.grund})`);
        // lvstudio-lv/1 as before gbn/23: `los` is the first part of an OZ of more than one level, `titel`
        // the Gliederungspunkt's key without it (`01` in `1.01.0010`; `01.02` in `1.01.02.0010` since GL).
        const read = readOz(p.oz);
        const lot = read?.title.includes('.') ? (read.title.split('.')[0] as string) : null;
        return {
          key: p.key,
          oz: p.oz,
          los: lot,
          titel: { key: lot !== null && p.title.startsWith(`${lot}.`) ? p.title.slice(lot.length + 1) : p.title, name: titleName.get(p.title) ?? null },
          art: kindOf(p),
          kurztext: shortTextOf(p),
          einheit: p.unit,
          menge: quantityOrNull(p),
          mengeFehlt: quantityMissing(p),
          einheitspreis: p.unitPrice,
          auftragspreis: r.preis ?? fromContract(p.oz),
          kostengruppe: kg.get(p.key) ?? null,
          mengenzeilen: quantityRows(p),
          ...(p.marks && p.marks.length > 0
            ? {
                pruefmarken: p.marks.map((m) => ({
                  id: m.id,
                  ...(m.field ? { feld: m.field } : {}),
                  ...(m.note ? { notiz: m.note } : {}),
                  am: m.at,
                  ...(m.done ? { erledigt: m.done.at } : {}),
                  ...(m.kind ? { art: m.kind } : {}),
                })),
              }
            : {}),
        };
      });
    if (withoutPrice.length > 0)
      lvHints.push(
        `${withoutPrice.length} Position(en) ohne Auftragspreis: ${withoutPrice.join(', ')}.`,
      );
    const withoutCostGroup = positionList.filter((p) => p.kostengruppe === null).length;
    if (withoutCostGroup > 0)
      lvHints.push(
        `${withoutCostGroup} Position(en) ohne vom Planer bestätigte Kostengruppe (Vorschläge werden nicht exportiert).`,
      );
    const lots = [...new Set(positionList.map((p) => p.los).filter((l): l is string => l !== null))];
    const lot = e.losNr ?? (lots.length === 1 ? (lots[0] as string) : null);
    if (e.losNr && lots.some((l) => Number(l) !== Number(e.losNr)))
      lvHints.push(
        `Losnummer des Gewerks (${e.losNr}) und Los in den OZ (${lots.join(', ')}) weichen ab.`,
      );
    return {
      spur: e.spur,
      name: e.lvName,
      gewerk: e.gewerk,
      los: lot,
      positionen: positionList,
      hinweise: lvHints,
      ...(agreement ? { auftrag: { auftragnehmer: agreement.auftragnehmer, datum: agreement.datum, quelle: agreement.quelle } } : {}),
    };
  });

  return {
    ok: true,
    lv: {
      format: LV_JSON_FORMAT,
      projekt: { name: source.name, datei: source.datei, projektformat: source.projektformat },
      waehrung: 'EUR',
      auftragsdateien: prices?.dateien ?? [],
      lvs,
      hinweise: hints,
    },
  };
}
