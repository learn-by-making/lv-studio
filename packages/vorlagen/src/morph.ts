/**
 * LV-Morph: restructure, renumber and convert an imported LV by a declarative
 * plan.
 *
 * A plan says, for every source title, which target title its positions go
 * to (merge = two rules to one target, split = rules with a filter, rename =
 * a name on the rule, move = a different target number), which OZ mask the
 * source was written in and which the target uses, and whether positions are
 * renumbered with a step or keep their numbers.
 *
 * Nothing is resolved behind the planner's back: a title without a rule, a
 * position two rules claim, two positions on one new OZ, a number that does not fit the mask — each is a `MorphBefund` that
 * **blocks** the apply. The planner changes the plan; the morph never picks.
 *
 * `vorschau()` shows the result first, as an lv-vergleich comparison of old and
 * new. `anwenden()` returns the new LV in the shape of every other LV action
 * (`ok`, `lv`, `text`, `keys`) plus one undo step (`verlaufsSchritt`), so the
 * store logs it and undo takes it back as one step. Renumbering is
 * `nummeriereNeu` from `packages/core`. Positions keep their key, texts,
 * quantity, price, Positionsart and source link — only OZ and title change.
 *
 * The OZ map old → new travels with the result and can be exported, so
 * answers and comments that name an old OZ can still be followed.
 */

import { type Lv, renumber, historyStep } from '@lv-studio/core';
import { writeCsv, writeXlsx } from '@lv-studio/datei';
import {
  kindOf,
  compareOz,
  composeOz,
  headingKeyOf,
  type OzMask,
  POSITION_KIND_LABEL,
  type Position,
  readOz,
  positionNumber,
  shortTextOf,
  type Title,
  TOP_LEVEL_DEFAULT_NAME,
  type HistoryEntry,
} from '@lv-studio/lv-model';
import {
  asLvModelMask,
  type LvComparison,
  type ParsedOzMask,
  formatOz,
  readOzMask,
  ozKey,
  standardThresholds,
  type TitleDifference,
  compareLv,
} from '@lv-studio/lv-vergleich';

/* ---------- the plan ---------- */

export interface TitleRule {
  /** Source title number (compared numerically: „1" = „01"). */
  von: string;
  /** Target title number. */
  nach: string;
  /** Name of the target title; default the source title's name. */
  name?: string;
  /**
   * Split: only these positions of the source title. `ozs` are old OZ as the
   * source mask writes them (or the internal OZ); `kurztextEnthaelt` matches
   * case-insensitively. A position matched by a filtered rule is not taken by
   * an unfiltered one of the same title.
   */
  nur?: { ozs?: readonly string[]; kurztextEnthaelt?: string };
}

export interface MorphPlan {
  /** How the source numbers its positions, e.g. „01.0010" (two levels). */
  quellMaske: string;
  /** Target mask with three levels, e.g. „1.01.0010". */
  zielMaske: string;
  /** Lot of the target; default the first part of `zielMaske`. */
  los?: string;
  titel: readonly TitleRule[];
  /** `schritt`: renumber per title (default step: the target mask's). `behalten`: keep position numbers. */
  nummerierung: { art: 'schritt'; schritt?: number } | { art: 'behalten' };
}

export type MorphFindingKind =
  | 'maske'
  | 'ohneRegel'
  | 'mehrereRegeln'
  | 'titelName'
  | 'titelNummer'
  | 'ozKollision'
  | 'nummerierung'
  | 'alteOzDoppelt'
  | 'regelOhneTitel'
  | 'regelOhnePosition';

export interface MorphFinding {
  art: MorphFindingKind;
  /** Blocks `anwenden` until the plan is changed. */
  blockiert: boolean;
  text: string;
  /** Position keys concerned. */
  keys: string[];
}

export interface AssignmentRow {
  key: string;
  /** Old OZ as the source mask writes it („01.0070"). */
  ozAlt: string;
  /** Old OZ in the data model („1.01.0070"). */
  ozAltIntern: string;
  ozNeu: string;
  titelAlt: string;
  titelNeu: string;
  kurztext: string;
  positionsart: string;
  entfernt: boolean;
  /** The old OZ occurs more than once — a reference to it cannot be followed to one position. */
  mehrdeutig: boolean;
}

export interface MorphPlanning {
  /** No blocking finding. */
  ok: boolean;
  befunde: MorphFinding[];
  zuordnung: AssignmentRow[];
  /** The target LV, `null` when blocked. */
  ziel: Lv | null;
  zielMaske: OzMask | null;
}

/* ---------- planning ---------- */

const n = (s: string) => ozKey(s);
/**
 * The title part of a Gliederungspunkt's key (`1.02` → `02`): LV-Morph reads and writes
 * Los.Titel.Position, and since gbn/23 the lot is the level-1 Gliederungspunkt in the key.
 */
const own = (key: string) => key.split('.').at(-1) ?? key;

function previousOz(p: Position, sourceMask: ParsedOzMask | null): string {
  const parts = readOz(p.oz);
  if (!parts || !sourceMask) return p.oz;
  const all = [...parts.title.split('.'), parts.position].map(Number);
  const levels = sourceMask.levels.length;
  if (levels > all.length) return p.oz;
  return formatOz(all.slice(all.length - levels), sourceMask) ?? p.oz;
}

function titleText(key: string, name: string | undefined): string {
  return name ? `${key} ${name}` : key;
}

function ruleFits(r: TitleRule, p: Position, old: string): boolean {
  if (!r.nur) return true;
  const { ozs, kurztextEnthaelt: shortTextContains } = r.nur;
  if (ozs && !ozs.some((o) => n(o) === n(old) || n(o) === n(p.oz))) return false;
  if (
    shortTextContains !== undefined &&
    !shortTextOf(p).toLocaleLowerCase('de-DE').includes(shortTextContains.toLocaleLowerCase('de-DE'))
  ) {
    return false;
  }
  return true;
}

/** Plan a morph: target LV, OZ map and every finding. Pure; changes nothing. */
export function planMorph(lv: Lv, plan: MorphPlan): MorphPlanning {
  const findings: MorphFinding[] = [];
  const blocked = (kindValue: MorphFindingKind, text: string, keys: string[] = []) =>
    findings.push({ art: kindValue, blockiert: true, text, keys });
  const hint = (kindValue: MorphFindingKind, text: string, keys: string[] = []) =>
    findings.push({ art: kindValue, blockiert: false, text, keys });

  const sourceRead = readOzMask(plan.quellMaske);
  const targetRead = readOzMask(plan.zielMaske);
  const sourceMask = 'maske' in sourceRead ? sourceRead.maske : null;
  if (!sourceMask) blocked('maske', `Quellmaske: ${(sourceRead as { fehler: string }).fehler}`);
  else if (sourceMask.levels.length > 3)
    blocked('maske', `Quellmaske „${plan.quellMaske}" hat mehr als drei Stufen.`);
  let target: OzMask | null = null;
  if (!('maske' in targetRead)) blocked('maske', `Zielmaske: ${targetRead.fehler}`);
  else {
    target = asLvModelMask(targetRead.maske);
    if (!target) {
      blocked(
        'maske',
        `Zielmaske „${plan.zielMaske}" hat ${targetRead.maske.levels.length} Stufen; das LV-Modell kennt genau drei (Los.Titel.Position).`,
      );
    }
  }
  if (target && plan.nummerierung.art === 'schritt' && plan.nummerierung.schritt !== undefined) {
    const s = plan.nummerierung.schritt;
    if (!Number.isInteger(s) || s < 1)
      blocked('nummerierung', `Schritt ${s} ist keine positive ganze Zahl.`);
    else target = { ...target, step: s };
  }
  const lot = plan.los ?? plan.zielMaske.split('.')[0] ?? '1';
  if (target && (!/^\d+$/.test(lot) || String(Number(lot)).length > (target.headings[0] ?? 1))) {
    blocked('maske', `Los „${lot}" passt nicht in die Zielmaske (${target.headings[0] ?? 1} Stelle(n)).`);
  }

  // The titles that hold positions, by their title part; the level-1 Gliederungspunkt above is the lot.
  const held = new Set(lv.positions.map((p) => p.title));
  const titleName = new Map(lv.titles.filter((t) => held.has(t.key) || !lv.titles.some((c) => c.key.startsWith(`${t.key}.`))).map((t) => [n(own(t.key)), t.name]));

  // Rules: target names and numbers.
  for (const r of plan.titel) {
    if (
      !lv.titles.some((t) => n(own(t.key)) === n(r.von)) &&
      !lv.positions.some((p) => n(own(p.title)) === n(r.von))
    ) {
      hint('regelOhneTitel', `Regel für Titel ${r.von}: diesen Gliederungspunkt gibt es im LV nicht.`);
    }
    if (target && (!/^\d+$/.test(r.nach) || String(Number(r.nach)).length > (target.headings[1] ?? 2))) {
      blocked(
        'titelNummer',
        `Zieltitel „${r.nach}" passt nicht in die Zielmaske (${target.headings[1] ?? 2} Stellen).`,
      );
    }
  }
  // A name written on a rule wins over the source titles' names; two different
  // written names, or (with none written) two different source names, are a
  // decision the planner has to make.
  const targetName = new Map<string, string>();
  const targets = [...new Set(plan.titel.map((r) => n(r.nach)))];
  for (const key of targets) {
    const rules = plan.titel.filter((r) => n(r.nach) === key);
    const written = [...new Set(rules.map((r) => r.name?.trim() ?? '').filter(Boolean))];
    const names =
      written.length > 0
        ? written
        : [...new Set(rules.map((r) => titleName.get(n(r.von)) || r.nach))];
    if (names.length > 1) {
      blocked(
        'titelName',
        `Zieltitel ${key} bekäme ${names.length} Namen (${names.map((x) => `„${x}"`).join(', ')}) — in einer Regel einen Namen festlegen.`,
      );
    }
    targetName.set(key, names[0] ?? key);
  }

  // Positions → rules.
  const assignment = new Map<string, { regel: number; alt: string }>();
  const withoutRule = new Map<string, Position[]>();
  const ruleUsed = new Set<number>();
  for (const p of [...lv.positions].sort((a, b) => compareOz(a.oz, b.oz))) {
    const old = previousOz(p, sourceMask);
    const fitting = plan.titel
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => n(r.von) === n(own(p.title)) && ruleFits(r, p, old));
    const filtered = fitting.filter(({ r }) => r.nur);
    const candidates = filtered.length > 0 ? filtered : fitting;
    if (candidates.length === 0) {
      const list = withoutRule.get(p.title) ?? [];
      list.push(p);
      withoutRule.set(p.title, list);
      continue;
    }
    if (candidates.length > 1) {
      blocked(
        'mehrereRegeln',
        `${old} ${shortTextOf(p)}: ${candidates.length} Regeln treffen zu (nach ${candidates.map(({ r }) => r.nach).join(', ')}) — eine Regel genauer fassen.`,
        [p.key],
      );
      continue;
    }
    const k = candidates[0] as { r: TitleRule; i: number };
    ruleUsed.add(k.i);
    assignment.set(p.key, { regel: k.i, alt: old });
  }
  for (const [title, list] of withoutRule) {
    const isShared = plan.titel.some((r) => n(r.von) === n(own(title)));
    blocked(
      'ohneRegel',
      isShared
        ? `Gliederungspunkt ${titleText(own(title), titleName.get(n(own(title))))}: ${list.length} Position(en) von keiner Regel erfasst (${list.map((p) => previousOz(p, sourceMask)).join(', ')}).`
        : `Gliederungspunkt ${titleText(own(title), titleName.get(n(own(title))))} hat keine Regel (${list.length} Position(en)).`,
      list.map((p) => p.key),
    );
  }
  plan.titel.forEach((r, i) => {
    if (!ruleUsed.has(i) && lv.positions.some((p) => n(own(p.title)) === n(r.von))) {
      hint(
        'regelOhnePosition',
        `Regel ${r.von} → ${r.nach}${r.nur ? ' (mit Filter)' : ''} erfasst keine Position.`,
      );
    }
  });

  // Old OZ occurring twice.
  const previousCounter = new Map<string, Position[]>();
  for (const p of lv.positions) {
    const k = n(previousOz(p, sourceMask));
    previousCounter.set(k, [...(previousCounter.get(k) ?? []), p]);
  }
  const ambiguous = new Set<string>();
  for (const list of previousCounter.values()) {
    if (list.length < 2) continue;
    for (const p of list) ambiguous.add(p.key);
    hint(
      'alteOzDoppelt',
      `Alte OZ ${previousOz(list[0] as Position, sourceMask)} kommt ${list.length}-mal vor — Hinweise zu dieser OZ lassen sich nicht eindeutig einer neuen OZ zuordnen.`,
      list.map((p) => p.key),
    );
  }

  const empty = (): MorphPlanning => ({
    ok: false,
    befunde: findings,
    zuordnung: [],
    ziel: null,
    zielMaske: target,
  });
  if (findings.some((b) => b.blockiert) || !target) return empty();
  const mask = target;
  const lotKey = String(Number(lot)).padStart(mask.headings[0] ?? 1, '0');
  const fullKey = (title: string) => headingKeyOf(lotKey, title, mask);

  // Target titles and the order of positions in them: rule order, then source OZ.
  const targetTitle: Title[] = [...targetName.entries()]
    .filter(([key]) =>
      [...assignment.values()].some((z) => n((plan.titel[z.regel] as TitleRule).nach) === key),
    )
    .map(([key, name]) => {
      const newKey = fullKey(String(Number(key)).padStart(mask.headings[1] ?? 2, '0'));
      // A generated title keeps its generator key, so new positions of it still land here (as lvedit does).
      const sources = [
        ...new Set(plan.titel.filter((r) => n(r.nach) === key).map((r) => n(r.von))),
      ];
      const source =
        sources.length === 1 ? lv.titles.find((t) => held.has(t.key) && n(own(t.key)) === sources[0]) : undefined;
      const provenance =
        source && !source.manual && source.key !== newKey
          ? (source.origin ?? source.key)
          : source?.origin;
      return { key: newKey, name, ...(provenance ? { origin: provenance } : {}) };
    })
    .sort((a, b) => compareOz(a.key, b.key));
  // The lot of the target mask is its level-1 Gliederungspunkt, named as in the source when it had it.
  targetTitle.unshift({ key: lotKey, name: lv.titles.find((t) => t.key === lotKey)?.name ?? TOP_LEVEL_DEFAULT_NAME });
  const row = new Map<string, Position[]>();
  const sorted = [...lv.positions]
    .filter((p) => assignment.has(p.key))
    .sort(
      (a, b) =>
        (assignment.get(a.key)?.regel ?? 0) - (assignment.get(b.key)?.regel ?? 0) ||
        compareOz(a.oz, b.oz),
    );
  for (const p of sorted) {
    const r = plan.titel[(assignment.get(p.key) as { regel: number }).regel] as TitleRule;
    const key = String(Number(r.nach)).padStart(mask.headings[1] ?? 2, '0');
    row.set(key, [...(row.get(key) ?? []), p]);
  }

  // Provisional OZ: kept numbers, or the order (1, 2, 3 …) for renumbering.
  const keep = plan.nummerierung.art === 'behalten';
  const provisional: Position[] = [];
  for (const [title, list] of row) {
    const taken = new Map<string, Position>();
    // Live first, so a removed position does not take a number the printed LV shows.
    const ordered = [
      ...list.filter((p) => !p.flags.isRemoved),
      ...list.filter((p) => p.flags.isRemoved),
    ];
    ordered.forEach((p, i) => {
      const number = keep ? positionNumber(p.oz) : i + 1;
      if (keep && String(number).length > mask.position) {
        blocked(
          'ozKollision',
          `${previousOz(p, sourceMask)}: Positionsnummer ${number} passt nicht in ${mask.position} Stellen.`,
          [p.key],
        );
        return;
      }
      const oz = composeOz({ lot: lot, title, position: String(number) }, mask);
      const already = taken.get(oz);
      if (already) {
        blocked(
          'ozKollision',
          `${previousOz(already, sourceMask)} und ${previousOz(p, sourceMask)} bekämen beide ${oz} — anders nummerieren oder die Gliederungspunkte nicht zusammenlegen.`,
          [already.key, p.key],
        );
        return;
      }
      taken.set(oz, p);
      provisional.push({ ...p, oz, title: fullKey(title) });
    });
  }
  if (findings.some((b) => b.blockiert)) return empty();

  let result: Lv = {
    titles: targetTitle,
    positions: provisional.sort((a, b) => compareOz(a.oz, b.oz)),
  };
  if (!keep) {
    const r = renumber(result, { mask: mask });
    if (!r.ok) {
      blocked('nummerierung', `Neu nummerieren nicht möglich: ${r.grund}`);
      return empty();
    }
    result = r.lv;
  }
  const old = new Map(lv.positions.map((p) => [p.key, p]));

  // Generated positions whose OZ changed keep it on the next regeneration (as lvedit does).
  result = {
    ...result,
    positions: result.positions.map((p) => {
      const before = old.get(p.key) as Position;
      const changed = p.oz !== before.oz || p.title !== before.title;
      if (p.manual) return p;
      const { ozSet: _g, ...without } = p;
      return changed || before.ozSet ? { ...without, ozSet: true } : without;
    }),
  };

  const newName = new Map(result.titles.map((t) => [t.key, t.name]));
  const lines: AssignmentRow[] = [...result.positions]
    .sort((a, b) => compareOz((old.get(a.key) as Position).oz, (old.get(b.key) as Position).oz))
    .map((p) => {
      const before = old.get(p.key) as Position;
      return {
        key: p.key,
        ozAlt: previousOz(before, sourceMask),
        ozAltIntern: before.oz,
        ozNeu: p.oz,
        titelAlt: titleText(own(before.title), titleName.get(n(own(before.title)))),
        titelNeu: titleText(own(p.title), newName.get(p.title)),
        kurztext: shortTextOf(p),
        positionsart: POSITION_KIND_LABEL[kindOf(p)],
        entfernt: p.flags.isRemoved === true,
        mehrdeutig: ambiguous.has(p.key),
      };
    });
  return { ok: true, befunde: findings, zuordnung: lines, ziel: result, zielMaske: mask };
}

/* ---------- preview ---------- */

export interface MorphPreview {
  planung: MorphPlanning;
  /** Old against new through lv-vergleich; `null` when blocked. */
  vergleich: LvComparison | null;
  titel: TitleDifference[];
  /** Positions whose OZ changes. */
  ozGeaendert: number;
}

/**
 * The preview before applying. The comparison pairs strictly (equal texts
 * only): a morph changes no text, so any pair that is not „gleich" or
 * „OZ anders" would be a defect, and is visible as such.
 */
export function preview(lv: Lv, plan: MorphPlan, name = 'LV'): MorphPreview {
  const planning = planMorph(lv, plan);
  if (!planning.ziel) return { planung: planning, vergleich: null, titel: [], ozGeaendert: 0 };
  const thresholds = standardThresholds();
  const strict = { ...thresholds.textSimilarity, value: 1 };
  const comparison = compareLv(
    { name: `${name} (vorher)`, titles: lv.titles, positions: lv.positions },
    { name: `${name} (nachher)`, titles: planning.ziel.titles, positions: planning.ziel.positions },
    { textSimilarity: strict, ozTextMinimum: { ...thresholds.ozTextMinimum, value: 1 } },
  );
  return {
    planung: planning,
    vergleich: comparison,
    titel: comparison.titles,
    ozGeaendert: planning.zuordnung.filter((z) => z.ozAltIntern !== z.ozNeu).length,
  };
}

/* ---------- apply ---------- */

export type MorphResult =
  | {
      ok: true;
      lv: Lv;
      /** One sentence for the log. */
      text: string;
      keys: string[];
      zuordnung: AssignmentRow[];
      /** One undo step for `Project.verlauf` (core's `merkeSchritt`). */
      schritt: HistoryEntry;
      befunde: MorphFinding[];
    }
  | { ok: false; grund: string; befunde: MorphFinding[] };

/** Apply a plan. Refused while any finding blocks; nothing is resolved automatically. */
export function applyMorph(lv: Lv, plan: MorphPlan, atTime: string): MorphResult {
  const planning = planMorph(lv, plan);
  const blocking = planning.befunde.filter((b) => b.blockiert);
  if (!planning.ok || !planning.ziel) {
    return {
      ok: false,
      grund: `LV nicht umgebaut — ${blocking.length} Punkt(e) im Plan offen: ${blocking.map((b) => b.text).join(' · ')}`,
      befunde: planning.befunde,
    };
  }
  const changed = planning.zuordnung.filter((z) => z.ozAltIntern !== z.ozNeu).length;
  const titleWays = [
    ...new Set(
      planning.zuordnung.map((z) => `${z.titelAlt.split(' ')[0]}→${z.titelNeu.split(' ')[0]}`),
    ),
  ];
  const numbering =
    plan.nummerierung.art === 'behalten'
      ? 'Positionsnummern behalten'
      : `neu nummeriert, Schritt ${planning.zielMaske?.step}`;
  const text = `LV umgebaut (Maske ${plan.quellMaske} → ${plan.zielMaske}, ${numbering}): ${changed} OZ geändert; Titel ${titleWays.join(', ')}`;
  return {
    ok: true,
    lv: planning.ziel,
    text,
    keys: planning.ziel.positions.map((p) => p.key),
    zuordnung: planning.zuordnung,
    schritt: historyStep(lv, planning.ziel, 'LV umbauen', atTime),
    befunde: planning.befunde,
  };
}

/* ---------- the OZ map as a file ---------- */

export const ASSIGNMENT_FORMAT = 'lvstudio-oz-zuordnung/1' as const;

const LIBRARY_COLUMNS = [
  'OZ alt',
  'OZ neu',
  'Titel alt',
  'Titel neu',
  'Kurztext',
  'Positionsart',
  'Hinweis',
];

function hintOf(z: AssignmentRow): string {
  return [z.entfernt ? 'entfernt' : '', z.mehrdeutig ? 'alte OZ mehrdeutig' : '']
    .filter(Boolean)
    .join(', ');
}

function linesOf(assignment: readonly AssignmentRow[]): (string | null)[][] {
  return assignment.map((z) => [
    z.ozAlt,
    z.ozNeu,
    z.titelAlt,
    z.titelNeu,
    z.kurztext,
    z.positionsart,
    hintOf(z) || null,
  ]);
}

/** CSV (`;`, BOM) with our marker line first, so the file is read back without guessing. */
export function assignmentAsCsv(assignment: readonly AssignmentRow[]): string {
  return writeCsv([[`# ${ASSIGNMENT_FORMAT}`], LIBRARY_COLUMNS, ...linesOf(assignment)]);
}

export function assignmentAsXlsx(assignment: readonly AssignmentRow[]): Uint8Array {
  return writeXlsx([
    {
      name: 'OZ alt → neu',
      zeilen: [[`# ${ASSIGNMENT_FORMAT}`], LIBRARY_COLUMNS, ...linesOf(assignment)],
      kopfzeile: 2,
    },
  ]);
}

export function assignmentAsJson(assignment: readonly AssignmentRow[]): string {
  return `${JSON.stringify({ format: ASSIGNMENT_FORMAT, zuordnung: assignment }, null, 2)}\n`;
}

export function readAssignment(
  text: string,
): { ok: true; zuordnung: AssignmentRow[] } | { ok: false; fehler: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, fehler: 'Keine OZ-Zuordnung: kein gültiges JSON.' };
  }
  const x = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (x.format !== ASSIGNMENT_FORMAT) {
    return {
      ok: false,
      fehler:
        typeof x.format === 'string' && x.format.startsWith('lvstudio-oz-zuordnung/')
          ? `Neueres Format ${x.format} — bitte mit einer neueren LV-Studio-Version öffnen.`
          : `Keine OZ-Zuordnung: Kennung „${ASSIGNMENT_FORMAT}" fehlt.`,
    };
  }
  if (
    !Array.isArray(x.zuordnung) ||
    !x.zuordnung.every((z) => typeof z?.ozAlt === 'string' && typeof z?.ozNeu === 'string')
  ) {
    return {
      ok: false,
      fehler: 'OZ-Zuordnung unvollständig: jede Zeile braucht OZ alt und OZ neu.',
    };
  }
  return { ok: true, zuordnung: x.zuordnung as AssignmentRow[] };
}

/**
 * Follow an old OZ (from an answer, a comment, a letter) to the new one.
 * Several results mean the old OZ was not unique — the caller shows all and
 * the planner decides; an empty result means the OZ was not in the old LV.
 */
export function newOzFor(
  assignment: readonly AssignmentRow[],
  ozOld: string,
): { neu: string[]; mehrdeutig: boolean } {
  const hits = assignment.filter((z) => n(z.ozAlt) === n(ozOld) || n(z.ozAltIntern) === n(ozOld));
  return { neu: hits.map((z) => z.ozNeu), mehrdeutig: hits.length > 1 };
}
