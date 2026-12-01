import type { Message } from '@lv-studio/wandler';
import { words } from './base.js';
import type { CostCalculation } from './cost-calculation.js';
import type { Lv, CostLvPosition } from './lv.js';

/**
 * LV ↔ Kostenberechnung: which cost group and which Gewerk a position counts in.
 *
 * The planner edits a table of entries, per position, per title or for a
 * whole LV. A proposal (by Gewerk name) is an entry like any other but marked
 * `vorschlag`, so the comparison can say how much of it rests on a guess.
 */

export type AssignmentLevel = 'position' | 'titel' | 'lv';
export type AssignmentOrigin = 'planer' | 'vorschlag';

export interface AssignmentEntry {
  ebene: AssignmentLevel;
  /** `Lv.name`. */
  lv: string;
  /** Position key, title key, or `''` for the whole LV. */
  schluessel: string;
  /** `null` says nothing about the KG (silence is not „clear it"). */
  kg: string | null;
  gewerk: string | null;
  herkunft: AssignmentOrigin;
  grund?: string;
}

/** Where a resolved value came from. */
export interface FoundAt {
  ebene: 'feld' | AssignmentLevel;
  herkunft: AssignmentOrigin;
}

export interface AssignedPosition {
  lv: string;
  position: CostLvPosition;
  kg: string | null;
  gewerk: string | null;
  kgAus: FoundAt | null;
  gewerkAus: FoundAt | null;
}

export interface CostAssignment {
  positionen: AssignedPosition[];
  /** Positions without a cost group — listed, never booked anywhere. */
  ohneKg: AssignedPosition[];
  ohneGewerk: AssignedPosition[];
  bericht: Message[];
}

const RANK: Record<AssignmentLevel, number> = { position: 0, titel: 1, lv: 2 };

function entriesFor(
  table: readonly AssignmentEntry[],
  lv: string,
  p: CostLvPosition,
): AssignmentEntry[] {
  return table
    .filter(
      (e) =>
        e.lv === lv &&
        ((e.ebene === 'position' && e.schluessel === p.key) ||
          (e.ebene === 'titel' && p.titel !== null && e.schluessel === p.titel) ||
          e.ebene === 'lv'),
    )
    .sort(
      (a, b) =>
        RANK[a.ebene] - RANK[b.ebene] ||
        (a.herkunft === b.herkunft ? 0 : a.herkunft === 'planer' ? -1 : 1),
    );
}

/**
 * Resolve every position. Order per field: a value on the position itself,
 * then position entry, title entry, LV entry; within one level the planner's
 * entry beats a proposal.
 */
export function assign(
  lvs: readonly Lv[],
  table: readonly AssignmentEntry[],
  kb?: CostCalculation,
): CostAssignment {
  const report: Message[] = [];
  const positionList: AssignedPosition[] = [];
  for (const lv of lvs) {
    for (const p of lv.positionen) {
      const candidates = entriesFor(table, lv.name, p);
      let kg: string | null = p.kg ?? null;
      let costGroupFrom: FoundAt | null = kg ? { ebene: 'feld', herkunft: 'planer' } : null;
      let trade: string | null = p.gewerk ?? null;
      let tradeFrom: FoundAt | null = trade ? { ebene: 'feld', herkunft: 'planer' } : null;
      for (const e of candidates) {
        if (kg === null && e.kg) {
          kg = e.kg;
          costGroupFrom = { ebene: e.ebene, herkunft: e.herkunft };
        }
        if (trade === null && e.gewerk) {
          trade = e.gewerk;
          tradeFrom = { ebene: e.ebene, herkunft: e.herkunft };
        }
      }
      positionList.push({ lv: lv.name, position: p, kg, gewerk: trade, kgAus: costGroupFrom, gewerkAus: tradeFrom });
    }
  }
  if (kb) {
    const kgs = new Set(kb.gruppen.map((g) => g.kg));
    const trades = new Set(kb.gewerke.map((g) => g.gewerk));
    const foreignCostGroups = new Set(
      positionList.map((z) => z.kg).filter((k): k is string => !!k && !kgs.has(k)),
    );
    const foreignTrades = new Set(
      positionList.map((z) => z.gewerk).filter((g): g is string => !!g && !trades.has(g)),
    );
    if (foreignCostGroups.size > 0) {
      report.push({
        art: 'unklar',
        text: `Zugeordnete KG nicht in der Kostenberechnung: ${[...foreignCostGroups].join(', ')}.`,
      });
    }
    if (foreignTrades.size > 0) {
      report.push({
        art: 'unklar',
        text: `Zugeordnete Gewerke nicht in der Kostenberechnung: ${[...foreignTrades].map((g) => `„${g}“`).join(', ')}.`,
      });
    }
  }
  const withoutCostGroup = positionList.filter((z) => z.kg === null);
  const withoutTrade = positionList.filter((z) => z.gewerk === null);
  if (withoutCostGroup.length > 0) {
    report.push({
      art: 'unklar',
      text: `${withoutCostGroup.length} Position(en) ohne Kostengruppe: ${withoutCostGroup.map((z) => z.position.oz).join(', ')}.`,
    });
  }
  return { positionen: positionList, ohneKg: withoutCostGroup, ohneGewerk: withoutTrade, bericht: report };
}

/* ------------------------------------------------------------------ *
 * Proposals by Gewerk name
 * ------------------------------------------------------------------ */

const FILLER_WORDS = new Set([
  'und',
  'oder',
  'mit',
  'ohne',
  'fuer',
  'der',
  'die',
  'das',
  'arbeiten',
]);

function significant(text: string): string[] {
  return words(text).filter((w) => w.length >= 3 && !FILLER_WORDS.has(w));
}

function covered(of: readonly string[], through: readonly string[]): boolean {
  return of.length > 0 && of.every((w) => through.some((d) => d.startsWith(w) || w.startsWith(d)));
}

/**
 * The KB Gewerke a name fits: an equal name wins alone; otherwise every one
 * whose words all appear in the name (as word or word start), or whose words
 * cover all of the name's.
 */
export function matchingTrades(name: string, kbTrades: readonly string[]): string[] {
  const n = words(name).join(' ');
  const same = kbTrades.filter((g) => words(g).join(' ') === n);
  if (same.length > 0) return same;
  const nw = significant(name);
  return kbTrades.filter((g) => {
    const gw = significant(g);
    return covered(gw, nw) || covered(nw, gw);
  });
}

export interface CostProposals {
  eintraege: AssignmentEntry[];
  /** Names that fit several KB Gewerke — no proposal, the planner decides. */
  mehrdeutig: { lv: string; schluessel: string; text: string; kandidaten: string[] }[];
}

/**
 * Proposals for the LVs: first the whole LV by its Gewerk (or name), then the
 * titles of LVs that got none. The KG is proposed only when the Gewerk's rows
 * in the KB share exactly one cost group.
 */
export function proposeAssignment(lvs: readonly Lv[], kb: CostCalculation): CostProposals {
  const kbTrades = kb.gewerke.filter((g) => g.gewerk !== 'ohne Gewerk');
  const names = kbTrades.map((g) => g.gewerk);
  const entries: AssignmentEntry[] = [];
  const ambiguous: CostProposals['mehrdeutig'] = [];
  const entry = (
    level: AssignmentLevel,
    lv: string,
    keyText: string,
    text: string,
    trade: string,
  ): AssignmentEntry => {
    const kgs = kbTrades.find((g) => g.gewerk === trade)?.kgs ?? [];
    const kg = kgs.length === 1 ? (kgs[0] as string) : null;
    const costGroupText = kg
      ? `, KG ${kg}`
      : kgs.length > 1
        ? `; KG offen (Gewerk in mehreren KG: ${kgs.join(', ')})`
        : '; KG offen';
    return {
      ebene: level,
      lv,
      schluessel: keyText,
      kg,
      gewerk: trade,
      herkunft: 'vorschlag',
      grund: `Vorschlag: „${text}“ passt zum Gewerk „${trade}“ der Kostenberechnung${costGroupText}.`,
    };
  };
  for (const lv of lvs) {
    const text = lv.gewerk ?? lv.name;
    const hits = matchingTrades(text, names);
    if (hits.length === 1) {
      entries.push(entry('lv', lv.name, '', text, hits[0] as string));
      continue;
    }
    if (hits.length > 1)
      ambiguous.push({ lv: lv.name, schluessel: '', text, kandidaten: hits });
    const title = new Map<string, string>();
    for (const p of lv.positionen) if (p.titel && p.titelName) title.set(p.titel, p.titelName);
    for (const [key, name] of title) {
      const t = matchingTrades(name, names);
      if (t.length === 1) entries.push(entry('titel', lv.name, key, name, t[0] as string));
      else if (t.length > 1)
        ambiguous.push({ lv: lv.name, schluessel: key, text: name, kandidaten: t });
    }
  }
  return { eintraege: entries, mehrdeutig: ambiguous };
}
