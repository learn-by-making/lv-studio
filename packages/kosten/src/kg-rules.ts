import { readCostGroups } from './cost-calculation.js';

/**
 * Kostengruppen rules per model component (0054, J 28 Oct: „Die Tabelle lernt Bedingungen
 * (Bauteiltyp, außen/innen, tragend), und die Regeln aus bauablauf-4d kommen als gekennzeichnete
 * Beispieldatei dazu").
 *
 * The planner's IFC class → KG table (0034) gains three optional conditions: the
 * `PredefinedType`, outside/inside (`Pset_*Common.IsExternal`) and load-bearing
 * (`Pset_*Common.LoadBearing`). The table still ships **empty**: whether a wall is 331 or 341 is
 * the office's call, not a fact of the class.
 *
 * Matching one component:
 * - only rules of its class count;
 * - a rule **fits** when every condition it sets equals the component's fact, does not fit when
 *   one contradicts a known fact, and is **unklar** when a condition asks for a fact the model does
 *   not have — a missing `IsExternal` is not „innen" (a missing value is not a „no");
 * - the most specific rule wins (most conditions). If a rule at least as specific is unklar, the
 *   answer is unklar too: the more specific rule might have applied. Two fitting rules of the same
 *   specificity with different KGs are a contradiction — no KG.
 */

export interface CostGroupRule {
  /** `IfcWall`, `IFCWALL` — matched exactly, no subtype inference. */
  ifcKlasse: string;
  /** `CURTAIN_PANEL`, `SPRINKLER` … — case does not matter. */
  predefinedType?: string;
  /** `Pset_*Common.IsExternal`. */
  aussen?: boolean;
  /** `Pset_*Common.LoadBearing`. */
  tragend?: boolean;
  kg: string;
  /** Why, in the office's words (shown, never evaluated). */
  notiz?: string;
}

/** What a rule may ask about one component (from the model or from a row's `merkmale`). */
export interface ComponentDetails {
  elementId?: string;
  ifcKlasse: string;
  predefinedType: string | null;
  aussen: boolean | null;
  tragend: boolean | null;
}

export type ComponentCostGroup =
  | { stand: 'treffer'; kg: string; regel: CostGroupRule; text: string }
  | { stand: 'unklar'; fehlt: string[]; text: string }
  | { stand: 'widerspruch'; kgs: string[]; text: string }
  | { stand: 'kein'; text: string };

function normalClass(k: string): string {
  const t = k.trim().toUpperCase();
  return t.startsWith('IFC') ? t : `IFC${t}`;
}

const CONDITION_WORD = {
  predefinedType: 'Bauteiltyp',
  aussen: 'außen/innen',
  tragend: 'tragend',
} as const;

/** The rule in words: „IfcWall, außen, tragend". */
export function costGroupRuleText(r: CostGroupRule): string {
  const pieces = [r.ifcKlasse.trim()];
  if (r.predefinedType) pieces.push(r.predefinedType.trim().toUpperCase());
  if (r.aussen !== undefined) pieces.push(r.aussen ? 'außen' : 'innen');
  if (r.tragend !== undefined) pieces.push(r.tragend ? 'tragend' : 'nicht tragend');
  return pieces.join(', ');
}

function conditions(r: CostGroupRule): (keyof typeof CONDITION_WORD)[] {
  return (['predefinedType', 'aussen', 'tragend'] as const).filter((k) =>
    k === 'predefinedType' ? !!r.predefinedType?.trim() : r[k] !== undefined,
  );
}

/** The KG of one component under the rules. Pure. */
export function costGroupForComponent(rules: readonly CostGroupRule[], b: ComponentDetails): ComponentCostGroup {
  const ifcClass = normalClass(b.ifcKlasse);
  const candidates = rules.filter((r) => normalClass(r.ifcKlasse) === ifcClass);
  if (candidates.length === 0) return { stand: 'kein', text: `keine Regel für ${ifcClass}` };

  const fits: { r: CostGroupRule; n: number }[] = [];
  const unclear: { r: CostGroupRule; n: number; fehlt: string[] }[] = [];
  for (const r of candidates) {
    const cond = conditions(r);
    const missing: string[] = [];
    let contradicts = false;
    for (const k of cond) {
      const fact = b[k];
      if (fact === null) {
        missing.push(CONDITION_WORD[k]);
        continue;
      }
      const targetValue = k === 'predefinedType' ? r.predefinedType?.trim().toUpperCase() : r[k];
      const actual = k === 'predefinedType' ? String(fact).toUpperCase() : fact;
      if (targetValue !== actual) contradicts = true;
    }
    if (contradicts) continue;
    if (missing.length > 0) unclear.push({ r, n: cond.length, fehlt: missing });
    else fits.push({ r, n: cond.length });
  }

  const bestFits = Math.max(-1, ...fits.map((p) => p.n));
  const open = unclear.filter((u) => u.n >= bestFits);
  if (open.length > 0) {
    const missing = [...new Set(open.flatMap((u) => u.fehlt))];
    return {
      stand: 'unklar',
      fehlt: missing,
      text: `${ifcClass}: ${missing.join(', ')} fehlt im Modell — Regel „${costGroupRuleText(open[0]?.r as CostGroupRule)}" nicht entscheidbar`,
    };
  }
  if (fits.length === 0)
    return { stand: 'kein', text: `keine Regel für ${ifcClass} passt zu diesem Bauteil` };
  const best = fits.filter((p) => p.n === bestFits);
  const kgs = [...new Set(best.map((p) => p.r.kg))];
  if (kgs.length > 1)
    return {
      stand: 'widerspruch',
      kgs,
      text: `Regeln widersprechen sich (${best.map((p) => `${costGroupRuleText(p.r)} → ${p.r.kg}`).join(' / ')})`,
    };
  const rule = (best[0] as { r: CostGroupRule }).r;
  return { stand: 'treffer', kg: rule.kg, regel: rule, text: `${costGroupRuleText(rule)} → KG ${rule.kg}` };
}

/* ------------------------------------------------------------------ the shared file */

export const KG_RULES_FORMAT = 'lvstudio-kg-regeln/1' as const;
export const KG_RULES_EXTENSION = '.kgregeln.json';

/** One test case of a rule file: these facts must give this KG (or none). */
export interface CostGroupCheckCase {
  bauteil: ComponentDetails;
  /** `null`: no KG expected (unklar, kein, widerspruch). */
  kg: string | null;
  notiz?: string;
}

/**
 * The rule file both projects read (`lvstudio-kg-regeln/1`): the office's table, or an example
 * marked as such — an example is never applied without the planner taking it over, and its
 * rules come in as the office's only after that. `faelle` are a shared test set: LV-Studio and
 * bauablauf-4d run the same cases, so the two rule engines cannot drift apart unnoticed.
 */
export interface CostGroupRuleFile {
  format: typeof KG_RULES_FORMAT;
  /** Who wrote it and when: „bauablauf-4d, Übergabe 28.10.2026". */
  herkunft: string;
  /** True for an example: shown as „Beispiel — vom Planer zu prüfen". */
  beispiel: boolean;
  regeln: CostGroupRule[];
  faelle?: CostGroupCheckCase[];
}

function isYesNo(v: unknown): v is boolean | undefined {
  return v === undefined || typeof v === 'boolean';
}

/** Read a rule file. Rows that are not a rule are named; the others are kept. */
export function readCostGroupRules(
  text: string,
): { ok: true; datei: CostGroupRuleFile; verworfen: string[] } | { ok: false; grund: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, grund: 'Keine JSON-Datei.' };
  }
  const d = raw as Partial<CostGroupRuleFile> | null;
  if (d?.format !== KG_RULES_FORMAT)
    return { ok: false, grund: `Keine Regeldatei (erwartet ${KG_RULES_FORMAT}).` };
  if (!Array.isArray(d.regeln)) return { ok: false, grund: 'Angabe „regeln“ fehlt.' };
  const discarded: string[] = [];
  const rules: CostGroupRule[] = [];
  d.regeln.forEach((r: Partial<CostGroupRule>, i) => {
    const nr = i + 1;
    if (typeof r?.ifcKlasse !== 'string' || r.ifcKlasse.trim() === '') {
      discarded.push(`Regel ${nr}: IFC-Klasse fehlt`);
      return;
    }
    const kg = readCostGroups(r.kg);
    if (!kg.kg || kg.unklar || kg.rest) {
      discarded.push(`Regel ${nr} (${r.ifcKlasse}): „${String(r.kg)}“ ist keine dreistellige KG`);
      return;
    }
    if (!isYesNo(r.aussen) || !isYesNo(r.tragend)) {
      discarded.push(`Regel ${nr} (${r.ifcKlasse}): außen/tragend nur ja oder nein`);
      return;
    }
    rules.push({
      ifcKlasse: r.ifcKlasse.trim(),
      ...(typeof r.predefinedType === 'string' && r.predefinedType.trim() !== ''
        ? { predefinedType: r.predefinedType.trim().toUpperCase() }
        : {}),
      ...(r.aussen !== undefined ? { aussen: r.aussen } : {}),
      ...(r.tragend !== undefined ? { tragend: r.tragend } : {}),
      kg: kg.kg,
      ...(typeof r.notiz === 'string' && r.notiz.trim() !== '' ? { notiz: r.notiz.trim() } : {}),
    });
  });
  return {
    ok: true,
    datei: {
      format: KG_RULES_FORMAT,
      herkunft: typeof d.herkunft === 'string' ? d.herkunft : '',
      beispiel: d.beispiel === true,
      regeln: rules,
      ...(Array.isArray(d.faelle) ? { faelle: d.faelle as CostGroupCheckCase[] } : {}),
    },
    verworfen: discarded,
  };
}

/** The office's table as a file, for the team and for bauablauf-4d. */
export function writeCostGroupRules(rules: readonly CostGroupRule[], provenance: string): string {
  const file: CostGroupRuleFile = {
    format: KG_RULES_FORMAT,
    herkunft: provenance,
    beispiel: false,
    regeln: [...rules],
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Run a file's test cases: the ones whose result differs, in words. Empty: all pass. */
export function checkCostGroupCases(file: CostGroupRuleFile): string[] {
  return (file.faelle ?? []).flatMap((f, i) => {
    const r = costGroupForComponent(file.regeln, f.bauteil);
    const kg = r.stand === 'treffer' ? r.kg : null;
    return kg === f.kg
      ? []
      : [
          `Fall ${i + 1} (${f.bauteil.ifcKlasse}): erwartet ${f.kg ?? 'keine KG'}, ergibt ${kg ?? r.text}`,
        ];
  });
}

/* ------------------------------------------------------------------ per position */

/** The components a position's rows name, with their facts (from the model or the rows). */
export interface PositionComponents {
  lv: string;
  position: string;
  bauteile: ComponentDetails[];
  /** Rows whose component the model does not know — named, not counted as „kein". */
  unbekannt?: string[];
}

export type PositionCostGroup =
  | { stand: 'treffer'; kg: string; text: string }
  | { stand: 'offen'; text: string };

/**
 * One KG for a position from its components: only when **every** component gives the same KG.
 * Mixed results give none and say how they split — a position over components of different groups
 * is a question for the planner (split the position, or decide).
 */
export function costGroupForPosition(rules: readonly CostGroupRule[], p: PositionComponents): PositionCostGroup {
  if (p.bauteile.length === 0)
    return { stand: 'offen', text: 'keine Bauteile mit bekannten Angaben' };
  const per = p.bauteile.map((b) => costGroupForComponent(rules, b));
  const n = per.length;
  const kgs = new Map<string, number>();
  const unclear = per.filter((r) => r.stand === 'unklar');
  const others = per.filter((r) => r.stand === 'kein' || r.stand === 'widerspruch');
  for (const r of per) if (r.stand === 'treffer') kgs.set(r.kg, (kgs.get(r.kg) ?? 0) + 1);
  const unknown = p.unbekannt?.length
    ? ` · ${p.unbekannt.length} Bauteil(e) nicht im Modell`
    : '';
  if (unclear.length === 0 && others.length === 0 && kgs.size === 1 && !p.unbekannt?.length) {
    const [kg] = [...kgs.keys()] as [string];
    const rule = per[0]?.stand === 'treffer' ? per[0].text : `KG ${kg}`;
    return { stand: 'treffer', kg, text: `${n} Bauteil(e): ${rule}` };
  }
  const pieces = [
    ...[...kgs].map(([kg, z]) => `${z}× KG ${kg}`),
    unclear.length > 0 ? `${unclear.length}× unklar (${(unclear[0] as { text: string }).text})` : '',
    others.length > 0 ? `${others.length}× ${(others[0] as { text: string }).text}` : '',
  ].filter(Boolean);
  return { stand: 'offen', text: `${n} Bauteil(e): ${pieces.join(', ')}${unknown}` };
}

/* ------------------------------------------------------------------ facts from a row */

const FEATURE_KEY = {
  ifcKlasse: ['ifcklasse', 'klasse', 'ifcclass', 'ifc-klasse'],
  predefinedType: ['predefinedtype', 'bauteiltyp'],
  aussen: ['isexternal', 'aussen', 'außen'],
  tragend: ['loadbearing', 'tragend'],
};

function yesNo(v: string | undefined): boolean | null {
  if (v === undefined) return null;
  const t = v.trim().toLowerCase();
  if (['ja', 'true', 'wahr', '1', 't'].includes(t)) return true;
  if (['nein', 'false', 'falsch', '0', 'f'].includes(t)) return false;
  return null;
}

/**
 * Facts of a component from a breakdown row's `merkmale` (an outside tool's file), when there is
 * no model to read: `IfcKlasse`, `PredefinedType`, `IsExternal`, `LoadBearing` (or the German
 * words). Without a class there is nothing to match — `null`.
 */
export function detailsFromFeatures(
  elementId: string,
  features: Readonly<Record<string, string>> | undefined,
): ComponentDetails | null {
  if (!features) return null;
  const after = new Map(Object.entries(features).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const value = (k: keyof typeof FEATURE_KEY) =>
    FEATURE_KEY[k].map((s) => after.get(s)).find((v) => v !== undefined);
  const ifcClass = value('ifcKlasse');
  if (!ifcClass || ifcClass.trim() === '') return null;
  const type = value('predefinedType');
  return {
    elementId,
    ifcKlasse: ifcClass.trim(),
    predefinedType: type && type.trim() !== '' ? type.trim().toUpperCase() : null,
    aussen: yesNo(value('aussen')),
    tragend: yesNo(value('tragend')),
  };
}
