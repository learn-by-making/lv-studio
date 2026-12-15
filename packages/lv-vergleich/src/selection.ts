/**
 * Übernehmen: a working selection over template positions, and
 * the target structure built from it.
 *
 * The planner marks positions of a template (the office's own LV, a foreign
 * LV) as übernehmen / prüfen / verwerfen, with a note. An unmarked position is
 * not chosen — silence is not „übernehmen". `gliederungAus()` turns what is
 * marked „übernehmen" into titles and positions **as proposals for the core**:
 * texts from the template, quantities empty (`null`, never 0 — a template has
 * no quantity for this project), and every proposal says where it came from.
 */

import {
  compareOz,
  longTextOf,
  looksLikeProduct,
  type Position,
  shortTextOf,
} from '@lv-studio/lv-model';
import { type ParsedOzMask, formatOz, readOzMask } from './oz-mask.js';
import { similarity, textNormal } from './text.js';
import type { ComparedLv } from './comparison.js';

export type Decision = 'uebernehmen' | 'pruefen' | 'verwerfen';

export interface SelectionEntry {
  /** Name of the template, e.g. „Eigenes Standard-LV Maler". */
  vorlage: string;
  /** Key of the position in the template. */
  key: string;
  oz: string;
  titelKey: string;
  titelName: string;
  kurztext: string;
  langtext: string;
  einheit: string;
  entscheidung: Decision;
  notiz: string;
}

/** Immutable: every change returns a new selection. */
export interface Selection {
  eintraege: readonly SelectionEntry[];
}

export function emptySelection(): Selection {
  return { eintraege: [] };
}

/**
 * Mark one template position. Marking it again replaces the decision and the
 * note (the last word counts); the position's place in the selection stays.
 */
export function mark(
  selection: Selection,
  template: ComparedLv,
  positionKey: string,
  decision: Decision,
  note = '',
): Selection {
  const p = template.positions.find((x) => x.key === positionKey);
  if (!p) throw new Error(`Position „${positionKey}" gibt es in „${template.name}" nicht.`);
  const entry = entryFrom(template, p, decision, note);
  const i = selection.eintraege.findIndex((e) => e.vorlage === template.name && e.key === positionKey);
  if (i === -1) return { eintraege: [...selection.eintraege, entry] };
  const entries = [...selection.eintraege];
  entries[i] = entry;
  return { eintraege: entries };
}

/** Remove a mark: the position is back to „not chosen". */
export function clearMark(
  selection: Selection,
  template: string,
  positionKey: string,
): Selection {
  return {
    eintraege: selection.eintraege.filter((e) => !(e.vorlage === template && e.key === positionKey)),
  };
}

function entryFrom(
  template: ComparedLv,
  p: Position,
  decision: Decision,
  note: string,
): SelectionEntry {
  return {
    vorlage: template.name,
    key: p.key,
    oz: p.oz,
    titelKey: p.title,
    titelName: template.titles.find((t) => t.key === p.title)?.name ?? '',
    kurztext: shortTextOf(p),
    langtext: longTextOf(p),
    einheit: p.unit,
    entscheidung: decision,
    notiz: note,
  };
}

/**
 * A position proposal for the core, shaped like `PositionProposal` of
 * module-api with one deliberate difference: `quantity` is `null`. The
 * contract's `quantity: number` would force a 0 here, and a 0 from a template
 * is an invented quantity. The contract (or core's merge) needs an „empty
 * quantity" before these proposals can be merged.
 */
export interface StructureProposal {
  key: string;
  titleKey: string;
  titleName: string;
  positionNumber: string;
  /** The full OZ in the target mask. */
  oz: string;
  unit: string;
  shortText: string;
  longText: string;
  quantity: null;
  unitPrice: null;
  contributions: [];
  skipped: string[];
  formula: string;
  /** „aus <Vorlage> <OZ>". */
  provenance: string;
  note: string;
  /** Names removed by the neutraliser, where one was given. */
  removedNames: string[];
}

export interface StructureTitle {
  key: string;
  name: string;
  oz: string;
  /** „aus <Vorlage> <Titel-Nr.>" for every source title merged into this one. */
  provenance: string[];
}

export interface Structure {
  mask: ParsedOzMask;
  titles: StructureTitle[];
  proposals: StructureProposal[];
  /** Marked „prüfen", or held back for a reason (`grund`) — not proposed, not lost. */
  open: (SelectionEntry & { reason: string })[];
  discarded: number;
  messages: string[];
}

export interface StructureOptions {
  /**
   * Neutralises a text (the Produkte Spur's `neutralisieren`, passed in by
   * the app). Without it, a position whose text shows a product name is held
   * back in `offen` rather than proposed with the name in it.
   */
  neutralise?: (text: string) => { text: string; names: string[] };
  /** Similarity from which two adopted positions are reported as possibly the same. */
  duplicateFrom?: number | null;
}

const QUANTITY_OPEN_NOTE = 'Menge offen — aus einer Vorlage übernommen, nicht gesetzt (keine 0)';

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'vorlage'
  );
}

/** A product name a text visibly carries: a product heading word or a ®/™ mark. */
function productSuspicion(text: string): boolean {
  return /[®™]/.test(text) || looksLikeProduct(text);
}

/**
 * The target structure from the selection.
 *
 * Titles: one per distinct title name, in order of first appearance
 * (templates in the order they were first marked, positions by source OZ),
 * numbered 1, 2, 3 … in the mask's title level. Positions: numbered by the
 * mask's step within their title. Nothing is renumbered later by this
 * function — it builds a new structure; existing LVs are not touched.
 */
export function structureFrom(
  selection: Selection,
  ozMask: string | ParsedOzMask,
  options: StructureOptions = {},
): Structure {
  const messages: string[] = [];
  let mask: ParsedOzMask;
  if (typeof ozMask === 'string') {
    const read = readOzMask(ozMask);
    if ('fehler' in read) {
      return {
        mask: { levels: [], step: 0, pattern: ozMask },
        titles: [],
        proposals: [],
        open: selection.eintraege
          .filter((e) => e.entscheidung !== 'verwerfen')
          .map((e) => ({ ...e, reason: read.fehler })),
        discarded: selection.eintraege.filter((e) => e.entscheidung === 'verwerfen').length,
        messages: [read.fehler],
      };
    }
    mask = read.maske;
  } else {
    mask = ozMask;
  }
  if (mask.levels.length > 3) {
    messages.push(
      `Die Maske hat ${mask.levels.length} Stufen; Titel werden auf der vorletzten gebildet, die Stufen davor sind 1.`,
    );
  }

  const templateRow = [...new Set(selection.eintraege.map((e) => e.vorlage))];
  const adopt = selection.eintraege
    .filter((e) => e.entscheidung === 'uebernehmen')
    .sort(
      (a, b) =>
        templateRow.indexOf(a.vorlage) - templateRow.indexOf(b.vorlage) ||
        compareOz(a.oz, b.oz),
    );
  const open: Structure['open'] = selection.eintraege
    .filter((e) => e.entscheidung === 'pruefen')
    .map((e) => ({ ...e, reason: 'zur Prüfung markiert — nicht übernommen' }));

  const titles: StructureTitle[] = [];
  const titleByName = new Map<string, StructureTitle>();
  const positionsPerTitle = new Map<string, number>();
  const proposals: StructureProposal[] = [];
  const source: string[] = [];
  const front = mask.levels.slice(0, -2).map(() => 1);

  for (const e of adopt) {
    let shortText = e.kurztext;
    let longText = e.langtext;
    let removed: string[] = [];
    if (productSuspicion(`${shortText}\n${longText}`)) {
      if (!options.neutralise) {
        open.push({
          ...e,
          reason: 'Produktname im Text — erst neutralisieren (Workflow Bauteilvorgaben), dann übernehmen',
        });
        continue;
      }
      const k = options.neutralise(shortText);
      const l = options.neutralise(longText);
      shortText = k.text;
      longText = l.text;
      removed = [...new Set([...k.names, ...l.names])];
    }

    const titleName = e.titelName || `Titel ${e.titelKey}`;
    const nameKey = textNormal(titleName).toLowerCase();
    let structureTitle = titleByName.get(nameKey);
    const sourceTitle = `aus ${e.vorlage} ${e.titelKey}`;
    if (!structureTitle) {
      const number = titles.length + 1;
      const parts = mask.levels.length >= 2 ? [...front, number] : [number];
      const titleOz =
        mask.levels.length >= 2
          ? formatOz(parts, { ...mask, levels: mask.levels.slice(0, -1) })
          : null;
      if (titleOz === null) {
        messages.push(`Titel ${number} passt nicht in die Maske „${mask.pattern}".`);
      }
      const titleLevel = mask.levels[mask.levels.length - 2] ?? 2;
      structureTitle = {
        key: String(number).padStart(titleLevel, '0'),
        name: titleName,
        oz: titleOz ?? String(number),
        provenance: [sourceTitle],
      };
      titles.push(structureTitle);
      titleByName.set(nameKey, structureTitle);
    } else if (!structureTitle.provenance.includes(sourceTitle)) {
      structureTitle.provenance.push(sourceTitle);
    }

    const n = (positionsPerTitle.get(structureTitle.key) ?? 0) + 1;
    positionsPerTitle.set(structureTitle.key, n);
    const number = n * mask.step;
    const titleParts = structureTitle.oz.split('.').map(Number);
    const oz = formatOz([...titleParts, number], mask);
    const positionLevel = mask.levels[mask.levels.length - 1] ?? 4;
    if (oz === null)
      messages.push(
        `Position ${number} in Titel ${structureTitle.oz} passt nicht in die Maske „${mask.pattern}".`,
      );
    const provenance = `aus ${e.vorlage} ${e.oz}`;
    source.push(e.vorlage);
    proposals.push({
      key: `vorlage:${slug(e.vorlage)}:${e.key}`,
      titleKey: structureTitle.key,
      titleName: structureTitle.name,
      positionNumber: String(number).padStart(positionLevel, '0'),
      oz: oz ?? `${structureTitle.oz}.${number}`,
      unit: e.einheit,
      shortText: shortText,
      longText: longText,
      quantity: null,
      unitPrice: null,
      contributions: [],
      skipped: [QUANTITY_OPEN_NOTE],
      formula: `${provenance}; Menge vom Planer einzutragen`,
      provenance,
      note: e.notiz,
      removedNames: removed,
    });
    if (e.einheit.trim() === '')
      messages.push(`${provenance}: Einheit fehlt in der Vorlage — nicht gesetzt.`);
  }

  // Two adopted positions that read alike are reported, not merged.
  const duplicateFrom = options.duplicateFrom === undefined ? 0.8 : options.duplicateFrom;
  if (duplicateFrom !== null) {
    for (let i = 0; i < proposals.length; i += 1) {
      for (let j = i + 1; j < proposals.length; j += 1) {
        const a = proposals[i] as StructureProposal;
        const b = proposals[j] as StructureProposal;
        // Within one template, similar positions are the template's own business.
        if (source[i] === source[j]) continue;
        if (similarity(a.shortText, b.shortText) >= duplicateFrom) {
          messages.push(
            `Möglicherweise doppelt: ${a.oz} (${a.provenance}) und ${b.oz} (${b.provenance}).`,
          );
        }
      }
    }
  }
  for (const o of open) messages.push(`${o.vorlage} ${o.oz}: ${o.reason}.`);

  return {
    mask,
    titles,
    proposals,
    open,
    discarded: selection.eintraege.filter((e) => e.entscheidung === 'verwerfen').length,
    messages,
  };
}
