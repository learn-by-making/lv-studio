import {
  type BuildingOpening,
  type Contribution,
  type Fixture,
  type Room,
  round2,
} from '@lv-studio/lv-model';
import type { PositionProposal, ProposalResult, Warning } from '@lv-studio/module-api';
import {
  calcRoom,
  contributionMeasure,
  deductionLabel,
  formulaFor,
  isSkip,
  totalOf,
  doorListDoors,
} from './calc.js';
import { DEFINITIONS, matches, type PositionDefinition, TITLES } from './definitions.js';
import { recognitionNote, resolveFinishes } from './finishes.js';
import { MODULE_KEY } from './manifest.js';
import { MEASURES } from './measures.js';
import { generateRelations, RELATIONS, relationKey, type RelationUnits } from './relations.js';
import type { RuleSet, TradeKey } from './rules.js';
import type { PriceSet, TemplateSet } from './templates.js';
import { defaultUnits, measureFor, type UnitSet } from './units.js';

export interface GenerateInput {
  rooms: readonly Room[];
  rules: RuleSet;
  prices: PriceSet;
  templates: TemplateSet;
  /**
   * Which measure each position is billed in. Optional so a caller that does
   * not care gets the defaults — the units a position had before the choice
   * existed.
   */
  units?: UnitSet;
  /**
   * The building model's openings. Without them the relation positions simply
   * do not appear — they are not estimated from room data.
   */
  openings?: readonly BuildingOpening[];
  /**
   * The building model's fixtures. Without them the fixture positions do not
   * appear — a floor drain cannot be inferred from a room book.
   */
  fixtures?: readonly Fixture[];
  relationUnits?: RelationUnits;
  /**
   * The Gewerke the block calculates for (its property „Gewerk“, NE4): only their surface and
   * relation positions are proposed, and their titles are numbered from 01 in LV order, as an LV of
   * these Gewerke numbers them. Absent: every Gewerk, with the titles of all five.
   */
  trades?: readonly TradeKey[];
}

/** Position keys are namespaced by module so two modules can't collide. */
export function proposalKey(definitionKey: string): string {
  return `${MODULE_KEY}:${definitionKey}`;
}

function fillPlaceholders(
  text: string,
  definition: PositionDefinition,
  contributions: readonly Contribution[],
  rules: RuleSet,
): string {
  const rooms = contributions.map((c) => c.roomId).join(', ');
  const storeys = [...new Set(contributions.map((c) => c.storey))].filter(Boolean).join(', ');
  return text
    .replace(/\{Räume\}/g, rooms)
    .replace(/\{Geschosse\}/g, storeys)
    .replace(/\{Abzug\}/g, deductionLabel(definition.calc, rules));
}

/**
 * Turn a room list into position proposals.
 *
 * Pure and deterministic: same rooms, rules, prices and templates give the same
 * proposals, which is what the golden tests pin down and what makes a source
 * update a comparison rather than a guess.
 *
 * A definition that matches no room produces no proposal at all — an empty
 * position would otherwise show up in the LV with quantity 0 and no rooms.
 */
export function generate(input: GenerateInput): ProposalResult {
  const { rules, prices, templates } = input;
  // Finishes are read once, tolerantly and on the record (`finishes.ts`):
  // every description that became a word, and every one that did not, is in
  // `finishes.warnings`. The rooms below carry the recognised words.
  const finishes = resolveFinishes(input.rooms);
  const rooms = finishes.rooms;
  const units = input.units ?? defaultUnits();
  const openings = input.openings ?? [];
  const fixtures = input.fixtures ?? [];
  const proposals: PositionProposal[] = [];
  const traded = (trade: TradeKey) => input.trades === undefined || input.trades.includes(trade);

  for (const definition of DEFINITIONS.filter((d) => traded(d.trade))) {
    const matched = rooms.filter((room) => matches(definition, room));
    if (matched.length === 0) continue;

    const measure = measureFor(definition.key, units);
    const basis = contributionMeasure(definition.measures, measure);

    const contributions: Contribution[] = [];
    const skipped: string[] = [];

    for (const room of matched) {
      // A lump sum still measures its rooms — that is what it covers — so the
      // per-room numbers come from the basis measure, not from the choice.
      const result =
        basis === null
          ? { reason: 'pauschal, keine Einzelmenge' }
          : calcRoom(definition.calc, basis, room, rules, fixtures, openings);
      if (isSkip(result)) {
        // A position billed as a lump sum has no per-room quantity to miss, so
        // that is not a gap the planner has to go and fix.
        if (basis !== null) skipped.push(`${room.id} ${room.name} (${result.reason})`);
        continue;
      }
      contributions.push({
        subjectKind: 'raum',
        roomId: room.id,
        roomName: room.name,
        storey: room.storey,
        floorArea: room.floorArea,
        perimeter: room.perimeter,
        height: room.height,
        effectiveHeight: result.effectiveHeight,
        base: round2(result.base),
        deduction: round2(result.deduction),
        quantity: round2(result.quantity),
        ...(room.section !== undefined ? { section: room.section } : {}),
      });
    }

    // No measurable room means no position — except for a lump sum, which is
    // 1 whether or not its rooms could be measured.
    if (contributions.length === 0 && !(measure === 'pauschal' && matched.length > 0)) continue;

    // `templates` and `prices` span the relation keys too, so a lookup by
    // a surface key can be undefined to the type system. It never is — the
    // defaults cover every key — but asserting that beats casting it away.
    const template = templates[definition.key];
    if (!template) continue;
    proposals.push({
      key: proposalKey(definition.key),
      titleKey: definition.title,
      titleName: TITLES.find((t) => t.key === definition.title)?.name ?? definition.title,
      positionNumber: definition.positionNumber,
      unit: MEASURES[measure].unit,
      shortText: fillPlaceholders(template.shortText, definition, contributions, rules),
      longText: fillPlaceholders(template.longText, definition, contributions, rules),
      quantity: round2(
        totalOf(
          measure,
          contributions.map((c) => c.quantity),
        ),
      ),
      unitPrice: prices[definition.key] ?? null,
      contributions,
      skipped,
      formula: withRecognitions(
        withDoorPath(formulaFor(definition.calc, definition.measures, measure, rules), definition.calc, matched, openings, rules),
        definition,
        finishes.recognitions,
        new Set(contributions.map((c) => c.roomId)),
      ),
    });
  }

  // Relation positions last, so they sort behind the surface positions of the
  // same title — and only when the building model has something to read.
  if (openings.length > 0 || fixtures.length > 0) {
    const relationTrade = new Map(RELATIONS.map((r) => [relationKey(r.key), r.trade]));
    proposals.push(
      ...generateRelations({
        rooms,
        openings,
        fixtures,
        rules,
        prices,
        templates,
        units: input.relationUnits ?? {},
      }).filter((p) => {
        const trade = relationTrade.get(p.key);
        return trade === undefined || traded(trade);
      }),
    );
  }

  const usedTitles = TITLES.filter((t) => proposals.some((p) => p.titleKey === t.key));
  if (input.trades === undefined) {
    return { titles: usedTitles, proposals, warnings: [...finishes.warnings, ...warningsFor(proposals)] };
  }
  // The Gewerk's own LV: its titles from 01, in the order of all titles.
  const renumbered = new Map(usedTitles.map((t, i) => [t.key, String(i + 1).padStart(t.key.length, '0')]));
  const numbered = proposals.map((p) => ({ ...p, titleKey: renumbered.get(p.titleKey) ?? p.titleKey }));
  return {
    titles: usedTitles.map((t) => ({ ...t, key: renumbered.get(t.key) ?? t.key })),
    proposals: numbered,
    warnings: [...finishes.warnings, ...warningsFor(numbered)],
  };
}

/**
 * The calculation path, plus how the selecting finish was read where it was
 * not written as the word itself — the provenance of „these rooms are in this
 * position".
 */
function withRecognitions(
  formula: string,
  definition: PositionDefinition,
  recognitions: ReturnType<typeof resolveFinishes>['recognitions'],
  contributing: ReadonlySet<string>,
): string {
  const selector = definition.selector;
  if (!selector) return formula;
  const notes = recognitions
    .filter((r) => r.field === selector.field && r.word === selector.value)
    .map((r) => ({ ...r, rooms: r.rooms.filter((id) => contributing.has(id)) }))
    .filter((r) => r.rooms.length > 0)
    .map(recognitionNote);
  return notes.length === 0 ? formula : `${formula}; ${notes.join('; ')}`;
}

/** Warnings derived from the result itself, on top of the ones room parsing found. */
function warningsFor(proposals: readonly PositionProposal[]): Warning[] {
  const warnings: Warning[] = [];

  const skipped = proposals.filter((p) => p.skipped.length > 0);
  for (const p of skipped) {
    warnings.push({
      kind: 'skipped',
      text: `${p.shortText.slice(0, 60)}: ${p.skipped.length} Raum/Räume nicht berechnet`,
      hint: `Nicht enthalten: ${p.skipped.join('; ')}.`,
    });
  }

  const unpriced = proposals.filter((p) => p.unitPrice == null);
  if (unpriced.length > 0) {
    warnings.push({
      kind: 'price',
      // Missing unit prices are counted from the LV itself; this line is not a second count.
      role: 'fehlt',
      missing: 'preis',
      text: `${unpriced.length} Position(en) ohne Einheitspreis`,
      hint: 'Für GAEB X82 und das bepreiste PDF wird je Position ein Einheitspreis gebraucht.',
    });
  }

  return warnings;
}

/**
 * For a painted wall: which rooms took their doors from the door list and which from the room
 * book — the formula says the path, so a planner can tell the numbers apart („Measured beats flat").
 */
function withDoorPath(formula: string, calc: string, matchedRooms: readonly Room[], openings: readonly BuildingOpening[], rules: RuleSet): string {
  if (calc !== 'wallPaint' || !openings.some((o) => o.source === 'tuerliste')) return formula;
  let fromDoorList = 0;
  let withoutDimension = 0;
  for (const r of matchedRooms) {
    const t = doorListDoors(r, openings);
    if (t.length > 0) fromDoorList += 1;
    withoutDimension += t.filter((x) => x.area == null && (x.width == null || x.height == null)).length;
  }
  const rest = matchedRooms.length - fromDoorList;
  const parts = [`Türen: lichte Breite × lichte Höhe aus der Türliste in ${fromDoorList} ${fromDoorList === 1 ? 'Raum' : 'Räumen'}`];
  if (rest > 0) parts.push(`„T“ aus dem Raumbuch in ${rest} ${rest === 1 ? 'Raum' : 'Räumen'}`);
  if (withoutDimension > 0) parts.push(`${withoutDimension} ${withoutDimension === 1 ? 'Tür' : 'Türen'} ohne Maß nicht abgezogen`);
  // The reveal rule ships empty; set or not, nothing is added yet — the formula says which.
  parts.push(rules.paintRevealMinDepth.value == null ? 'Leibungen nicht hinzugerechnet (Regel nicht gesetzt)' : 'Leibungen noch nicht gerechnet (Frage offen, siehe offene Fragen)');
  return `${formula}; ${parts.join(', ')}`;
}
