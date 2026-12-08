import type { Message, Column, ConvertedTable } from '@lv-studio/wandler';
import { type LvSum, gaps, lvSum } from './comparison.js';
import { eur, words } from './base.js';
import {
  costGroupForComponent,
  costGroupForPosition,
  type CostGroupRule,
  type PositionComponents,
  costGroupRuleText,
} from './kg-rules.js';
import { type CostCalculation, costGroupParents, readCostGroups, costGroupBelow } from './cost-calculation.js';
import type { Lv } from './lv.js';
import {
  type AssignedPosition,
  type CostAssignment,
  type AssignmentLevel,
  type AssignmentEntry,
  assign,
  proposeAssignment,
} from './assignment.js';

/**
 * Kostengruppen nach DIN 276 for the LV (Spur 04).
 *
 * Proposals from three sources, each one the planner controls:
 *
 * - the Gewerk ↔ KG table of the Kostenberechnung (`zuordnungVorschlagen`)
 *   — LV or title level;
 * - the BIM class of a position through a planner-edited table IfcClass → KG,
 *   shipped **empty**: which group a wall belongs to is a professional choice
 *   (load-bearing or not, outside or inside), not a fact about the class;
 * - keywords the planner defines, against position short texts and title names.
 *
 * Proposals are `ZuordnungsEintrag`s with `herkunft: 'vorschlag'` and go
 * through `zuordnen()` like the planner's own entries, which beat them. Two
 * sources that disagree on one place give no proposal there; both are
 * reported. Only KG numbers are used — names come from the KB file or nowhere.
 */

export type CostGroupSource = 'kostenberechnung' | 'bim-klasse' | 'stichwort';

/** A proposal entry: an assignment entry plus where it came from. */
export interface CostGroupProposal extends AssignmentEntry {
  herkunft: 'vorschlag';
  quellen: CostGroupSource[];
}

/**
 * One row of the planner's IfcClass → KG table: the class, optional conditions (PredefinedType,
 * außen/innen, tragend) and the KG. See `kg-regeln.ts` for how a component is matched.
 */
export type IfcCostGroupEntry = CostGroupRule;

/** The shipped table: empty. A mapping is the planner's professional choice. */
export function emptyIfcCostGroupTable(): IfcCostGroupEntry[] {
  return [];
}

/** A planner keyword. `ebene` limits it to position texts or title names; default both. */
export interface CostGroupKeyword {
  stichwort: string;
  kg: string;
  ebene?: 'position' | 'titel';
}

/** Which IFC class a position was taken off from (the app knows; the LV does not). */
export interface PositionClass {
  lv: string;
  position: string;
  ifcKlasse: string;
}

export interface CostGroupInput {
  lvs: readonly Lv[];
  kb?: CostCalculation;
  /** The planner's own entries; they beat every proposal. */
  tabelle?: readonly AssignmentEntry[];
  ifcKlassen?: readonly PositionClass[];
  ifcTabelle?: readonly IfcCostGroupEntry[];
  /** The components each position's rows name, with their facts. */
  bauteile?: readonly PositionComponents[];
  /** The rules came from an example file nobody has checked yet: proposals say so. */
  regelnBeispiel?: boolean;
  stichworte?: readonly CostGroupKeyword[];
}

export interface CostGroupContradiction {
  lv: string;
  ebene: AssignmentLevel;
  schluessel: string;
  vorschlaege: { kg: string; quelle: CostGroupSource; grund: string }[];
}

export interface CostGroupProposals {
  eintraege: CostGroupProposal[];
  /** Names fitting several KB Gewerke — no proposal. */
  mehrdeutig: { lv: string; schluessel: string; text: string; kandidaten: string[] }[];
  /** Sources that disagree on one place — no KG proposal there. */
  widersprueche: CostGroupContradiction[];
  /** Table rows that are not a three-digit KG — not used. */
  ungueltig: string[];
  /** IFC classes of positions that the table does not name. */
  ohneKlassenTreffer: string[];
  /** Positions whose components gave no single KG under the rules, and why. */
  bauteilOffen: { lv: string; position: string; text: string }[];
}

export function normalIfcClass(k: string): string {
  const t = k.trim().toUpperCase();
  return t.startsWith('IFC') ? t : `IFC${t}`;
}

function containsKeyword(text: string, keyword: string): boolean {
  const s = words(keyword).join(' ');
  if (s === '') return false;
  return ` ${words(text).join(' ')}`.includes(` ${s}`);
}

/** All proposals, conflicts removed. Pure: reads the inputs, returns entries. */
export function proposeCostGroups(e: CostGroupInput): CostGroupProposals {
  const raw: CostGroupProposal[] = [];
  const invalid: string[] = [];
  const ambiguous: CostGroupProposals['mehrdeutig'] = [];

  if (e.kb) {
    const v = proposeAssignment(e.lvs, e.kb);
    ambiguous.push(...v.mehrdeutig);
    for (const x of v.eintraege)
      raw.push({ ...x, herkunft: 'vorschlag', quellen: ['kostenberechnung'] });
  }

  // The rules: valid KG only; the same class and conditions with two KGs is no rule at all.
  const rules: CostGroupRule[] = [];
  const seen = new Map<string, string>();
  for (const z of e.ifcTabelle ?? []) {
    const kg = readCostGroups(z.kg).kg;
    if (!kg) {
      invalid.push(`IFC-Klasse ${z.ifcKlasse}: „${z.kg}“ ist keine dreistellige KG`);
      continue;
    }
    const r = { ...z, ifcKlasse: normalIfcClass(z.ifcKlasse), kg };
    const keyText = costGroupRuleText(r);
    const already = seen.get(keyText);
    if (already !== undefined && already !== kg) {
      invalid.push(`Regel ${keyText} doppelt mit KG ${already} und ${kg} — nicht verwendet`);
      seen.set(keyText, '');
      continue;
    }
    if (already === undefined) seen.set(keyText, kg);
  }
  for (const z of e.ifcTabelle ?? []) {
    const kg = readCostGroups(z.kg).kg;
    if (!kg) continue;
    const r = { ...z, ifcKlasse: normalIfcClass(z.ifcKlasse), kg };
    const k = costGroupRuleText(r);
    if (seen.get(k) !== kg) continue;
    if (!rules.some((x) => costGroupRuleText(x) === k)) rules.push(r);
  }

  const withoutClassHit = new Set<string>();
  const componentOpen: CostGroupProposals['bauteilOffen'] = [];
  for (const pk of e.ifcKlassen ?? []) {
    // Only the class is known here: a rule with conditions cannot be decided.
    const k = normalIfcClass(pk.ifcKlasse);
    const r = costGroupForComponent(rules, {
      ifcKlasse: k,
      predefinedType: null,
      aussen: null,
      tragend: null,
    });
    if (r.stand === 'kein') {
      withoutClassHit.add(k);
      continue;
    }
    if (r.stand !== 'treffer') {
      componentOpen.push({ lv: pk.lv, position: pk.position, text: r.text });
      continue;
    }
    raw.push({
      ebene: 'position',
      lv: pk.lv,
      schluessel: pk.position,
      kg: r.kg,
      gewerk: null,
      herkunft: 'vorschlag',
      quellen: ['bim-klasse'],
      grund: `Vorschlag: IFC-Klasse ${k} → KG ${r.kg} (${e.regelnBeispiel ? 'Beispielregeln, vom Planer zu prüfen' : 'Zuordnungstabelle des Planers'}).`,
    });
  }
  for (const pb of e.bauteile ?? []) {
    const r = costGroupForPosition(rules, pb);
    if (r.stand !== 'treffer') {
      componentOpen.push({ lv: pb.lv, position: pb.position, text: r.text });
      for (const b of pb.bauteile)
        if (costGroupForComponent(rules, b).stand === 'kein')
          withoutClassHit.add(normalIfcClass(b.ifcKlasse));
      continue;
    }
    raw.push({
      ebene: 'position',
      lv: pb.lv,
      schluessel: pb.position,
      kg: r.kg,
      gewerk: null,
      herkunft: 'vorschlag',
      quellen: ['bim-klasse'],
      grund: `Vorschlag: ${r.text} (${e.regelnBeispiel ? 'Beispielregeln, vom Planer zu prüfen' : 'Regeln des Planers'}).`,
    });
  }

  const keywords = (e.stichworte ?? []).flatMap((s) => {
    const kg = readCostGroups(s.kg).kg;
    if (!kg) {
      invalid.push(`Stichwort „${s.stichwort}“: „${s.kg}“ ist keine dreistellige KG`);
      return [];
    }
    return [{ ...s, kg }];
  });
  for (const lv of e.lvs) {
    const title = new Map<string, string>();
    for (const p of lv.positionen) {
      if (p.titel && p.titelName) title.set(p.titel, p.titelName);
      for (const s of keywords) {
        if (s.ebene === 'titel' || !containsKeyword(p.kurztext, s.stichwort)) continue;
        raw.push({
          ebene: 'position',
          lv: lv.name,
          schluessel: p.key,
          kg: s.kg,
          gewerk: null,
          herkunft: 'vorschlag',
          quellen: ['stichwort'],
          grund: `Vorschlag: Kurztext enthält „${s.stichwort}“ → KG ${s.kg} (Stichwort des Planers).`,
        });
      }
    }
    for (const [key, name] of title) {
      for (const s of keywords) {
        if (s.ebene === 'position' || !containsKeyword(name, s.stichwort)) continue;
        raw.push({
          ebene: 'titel',
          lv: lv.name,
          schluessel: key,
          kg: s.kg,
          gewerk: null,
          herkunft: 'vorschlag',
          quellen: ['stichwort'],
          grund: `Vorschlag: Titel „${name}“ enthält „${s.stichwort}“ → KG ${s.kg} (Stichwort des Planers).`,
        });
      }
    }
  }

  // One place, one answer: same KG from several sources merges, different KGs cancel.
  const places = new Map<string, CostGroupProposal[]>();
  for (const v of raw) {
    const place = `${v.lv}\u0000${v.ebene}\u0000${v.schluessel}`;
    places.set(place, [...(places.get(place) ?? []), v]);
  }
  const entries: CostGroupProposal[] = [];
  const contradictions: CostGroupContradiction[] = [];
  for (const group of places.values()) {
    const first = group[0] as CostGroupProposal;
    const kgs = new Set(group.map((v) => v.kg).filter((k): k is string => !!k));
    const trade = group.find((v) => v.gewerk)?.gewerk ?? null;
    const sources = [...new Set(group.flatMap((v) => v.quellen))];
    if (kgs.size > 1) {
      contradictions.push({
        lv: first.lv,
        ebene: first.ebene,
        schluessel: first.schluessel,
        vorschlaege: group
          .filter((v) => v.kg)
          .map((v) => ({
            kg: v.kg as string,
            quelle: v.quellen[0] as CostGroupSource,
            grund: v.grund ?? '',
          })),
      });
      if (trade) {
        entries.push({
          ...first,
          kg: null,
          gewerk: trade,
          quellen: ['kostenberechnung'],
          grund: `Gewerk „${trade}“ aus der Kostenberechnung; KG offen, Vorschläge widersprechen sich (${[...kgs].join(' / ')}).`,
        });
      }
      continue;
    }
    const kg = kgs.size === 1 ? ([...kgs][0] as string) : null;
    entries.push({
      ...first,
      kg,
      gewerk: trade,
      quellen: sources,
      grund: group
        .map((v) => v.grund)
        .filter(Boolean)
        .join(' '),
    });
  }
  return {
    eintraege: entries,
    mehrdeutig: ambiguous,
    widersprueche: contradictions,
    ungueltig: invalid,
    ohneKlassenTreffer: [...withoutClassHit],
    bauteilOffen: componentOpen,
  };
}

/* ------------------------------------------------------------------ *
 * Result: KG column, sums per KG, positions without KG
 * ------------------------------------------------------------------ */

export interface CostGroupColumnRow {
  lv: string;
  positionKey: string;
  oz: string;
  kurztext: string;
  kg: string | null;
  /** From the KB file only; `null` when it names none. */
  kgName: string | null;
  /** `feld` = on the position, else the level of the entry that decided. */
  ebene: 'feld' | AssignmentLevel | null;
  herkunft: 'planer' | 'vorschlag' | null;
  quellen: CostGroupSource[];
}

export interface CostGroupSum {
  kg: string;
  name: string | null;
  /** Positions booked on exactly this group. */
  direkt: LvSum;
  /** This group and every group below it (352 counts in 350 and 300). */
  gesamt: LvSum;
}

export interface CostGroupResult {
  vorschlaege: CostGroupProposals;
  zuordnung: CostAssignment;
  spalte: CostGroupColumnRow[];
  summen: CostGroupSum[];
  ohneKg: AssignedPosition[];
  bericht: Message[];
}

/** Proposals + the planner's table → a KG per position, sums, and what stays open. */
export function assignCostGroups(e: CostGroupInput): CostGroupResult {
  const proposals = proposeCostGroups(e);
  const table: AssignmentEntry[] = [...(e.tabelle ?? []), ...proposals.eintraege];
  const assignment = assign(e.lvs, table, e.kb);
  const names = new Map((e.kb?.gruppen ?? []).map((g) => [g.kg, g.name]));

  const sourceOf = (z: AssignedPosition): CostGroupSource[] => {
    if (z.kgAus?.herkunft !== 'vorschlag') return [];
    const level = z.kgAus.ebene;
    const keyText =
      level === 'position' ? z.position.key : level === 'titel' ? z.position.titel : '';
    const v = proposals.eintraege.find(
      (x) => x.lv === z.lv && x.ebene === level && x.schluessel === keyText && x.kg === z.kg,
    );
    return v?.quellen ?? [];
  };

  const column: CostGroupColumnRow[] = assignment.positionen.map((z) => ({
    lv: z.lv,
    positionKey: z.position.key,
    oz: z.position.oz,
    kurztext: z.position.kurztext,
    kg: z.kg,
    kgName: z.kg ? (names.get(z.kg) ?? null) : null,
    ebene: z.kgAus?.ebene ?? null,
    herkunft: z.kgAus?.herkunft ?? null,
    quellen: sourceOf(z),
  }));

  const withCostGroup = assignment.positionen.filter((z) => z.kg !== null);
  const all = new Set<string>();
  for (const z of withCostGroup) {
    let k: string | null = z.kg;
    while (k) {
      all.add(k);
      k = costGroupParents(k);
    }
  }
  const sums: CostGroupSum[] = [...all].sort().map((kg) => ({
    kg,
    name: names.get(kg) ?? null,
    direkt: lvSum(
      withCostGroup.filter((z) => z.kg === kg),
      'kg',
    ),
    gesamt: lvSum(
      withCostGroup.filter((z) => costGroupBelow(z.kg as string, kg)),
      'kg',
    ),
  }));

  const report: Message[] = [...assignment.bericht];
  for (const w of proposals.widersprueche) {
    report.push({
      art: 'unklar',
      text: `${w.lv} ${w.ebene} ${w.schluessel || '(ganzes LV)'}: Vorschläge widersprechen sich — ${w.vorschlaege.map((v) => `KG ${v.kg} (${v.quelle})`).join(' / ')}; keine KG vorgeschlagen.`,
    });
  }
  for (const m of proposals.mehrdeutig) {
    report.push({
      art: 'unklar',
      text: `„${m.text}“ passt zu mehreren Gewerken der Kostenberechnung (${m.kandidaten.join(', ')}) — kein Vorschlag.`,
    });
  }
  for (const u of proposals.ungueltig) report.push({ art: 'verworfen', text: u });
  if (proposals.ohneKlassenTreffer.length > 0) {
    report.push({
      art: 'info',
      text: `IFC-Klassen ohne Eintrag in der Zuordnungstabelle: ${proposals.ohneKlassenTreffer.join(', ')}.`,
    });
  }
  if ((e.ifcKlassen?.length ?? 0) > 0 && (e.ifcTabelle?.length ?? 0) === 0) {
    report.push({
      art: 'info',
      text: 'Zuordnungstabelle IFC-Klasse → KG ist leer — keine Vorschläge aus der BIM-Klasse.',
    });
  }
  return { vorschlaege: proposals, zuordnung: assignment, spalte: column, summen: sums, ohneKg: assignment.ohneKg, bericht: report };
}

/* ------------------------------------------------------------------ *
 * Tables
 * ------------------------------------------------------------------ */

const s = (key: string, label: string, unit?: string): Column =>
  unit ? { key, label, einheit: unit } : { key, label };

const SOURCE: Record<CostGroupSource, string> = {
  kostenberechnung: 'Kostenberechnung',
  'bim-klasse': 'BIM-Klasse',
  stichwort: 'Stichwort',
};

/**
 * The KG column for the LV: one row per position, with its GP (Menge × EP; empty when either is
 * missing, never 0) and the Gewerk the assignment found.
 */
export function costGroupColumnTable(r: CostGroupResult): ConvertedTable {
  const assigned = new Map(r.zuordnung.positionen.map((z) => [`${z.lv}\u0000${z.position.key}`, z]));
  return {
    name: 'KG je Position',
    spalten: [
      s('lv', 'LV'),
      s('oz', 'OZ'),
      s('kurztext', 'Kurztext'),
      s('gp', 'GP', '€'),
      s('kg', 'KG'),
      s('kg_name', 'Bezeichnung (aus der Kostenberechnung)'),
      s('gewerk', 'Gewerk'),
      s('herkunft', 'Herkunft'),
      s('quelle', 'Quelle'),
    ],
    zeilen: r.spalte.map((z) => {
      const a = assigned.get(`${z.lv}\u0000${z.positionKey}`);
      const p = a?.position;
      return {
        lv: z.lv,
        oz: z.oz,
        kurztext: z.kurztext,
        gp: p && p.menge !== null && p.ep !== null ? p.menge * p.ep : null,
        kg: z.kg,
        kg_name: z.kgName,
        gewerk: a?.gewerk ?? null,
        herkunft:
          z.herkunft === null
            ? null
            : `${z.herkunft === 'planer' ? 'Planer' : 'Vorschlag'} (${z.ebene === 'feld' ? 'Position' : z.ebene === 'lv' ? 'ganzes LV' : z.ebene === 'titel' ? 'Titel' : 'Position'})`,
        quelle: z.quellen.length > 0 ? z.quellen.map((q) => SOURCE[q]).join(', ') : null,
      };
    }),
    hinweise: ['Vorschläge sind nicht bestätigt; die Einträge des Planers haben Vorrang.'],
  };
}

/** Sums per KG, direct and with the groups below; gaps say so, never 0. */
export function costGroupSumTable(r: CostGroupResult): ConvertedTable {
  return {
    name: 'Summen je KG',
    spalten: [
      s('kg', 'KG'),
      s('name', 'Bezeichnung (aus der Kostenberechnung)'),
      s('direkt', 'Summe direkt', '€'),
      s('gesamt', 'Summe mit Untergruppen', '€'),
      s('positionen', 'Positionen'),
      s('vorschlag', 'davon nur per Vorschlag'),
      s('luecken', 'Lücken'),
    ],
    zeilen: r.summen.map((z) => ({
      kg: z.kg,
      name: z.name,
      direkt: z.direkt.positionen > 0 ? z.direkt.summe : null,
      gesamt: z.gesamt.summe,
      positionen: z.gesamt.positionen,
      vorschlag: z.gesamt.vorschlag,
      luecken: gaps(z.gesamt),
    })),
    hinweise: [
      `${r.ohneKg.length} Position(en) ohne KG — in keiner Summe.`,
      ...r.summen
        .filter((z) => z.gesamt.positionen > 0 && !z.gesamt.vollstaendig)
        .map((z) => `KG ${z.kg}: ${eur(z.gesamt.summe)} ${gaps(z.gesamt)}`),
    ],
  };
}
