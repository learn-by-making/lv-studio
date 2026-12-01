import { isGone, parseProject } from '@lv-studio/core';
import {
  longTextOf,
  quantityOrNull,
  type OverridableField,
  type Position,
  type Project,
  shortTextOf,
  subjectOf,
} from '@lv-studio/lv-model';
import { tasks, type ProjectStack, trackState } from '@lv-studio/stapel';
import { type StorageData, type StorageContext, storageContext } from './storage-context.js';
import type {
  BreakdownView,
  LvView,
  PositionCommandView,
  ItemView,
  StackView,
  CommandProposal,
} from './types.js';

/**
 * The views a model reads, built from the project and the stack — shared by
 * the app-state adapter and by any process that reads a `.lvstudio` file
 * (the MCP helper), so both answer `lv_lesen` with the same JSON.
 */

const FIELD_WORD: Record<OverridableField, string> = {
  shortText: 'kurztext',
  longText: 'langtext',
  quantity: 'menge',
};

export function positionView(p: Position): PositionCommandView {
  return {
    oz: p.oz,
    key: p.key,
    titel: p.title,
    kurztext: shortTextOf(p),
    langtext: longTextOf(p),
    // Missing stays missing: null, never 0.
    menge: quantityOrNull(p),
    einheit: p.unit,
    einheitspreis: p.unitPrice,
    rechenweg: p.formula,
    manuell: Object.keys(p.overrides).map((f) => FIELD_WORD[f as OverridableField] ?? f),
    konflikte: Object.keys(p.conflicts).map((f) => FIELD_WORD[f as OverridableField] ?? f),
    entfernt: Boolean(p.flags.isRemoved),
    ...(isGone(p) ? { entfallen: true } : {}),
  };
}

export function lvViewFrom(project: Project): LvView {
  const positions = project.positions.map(positionView);
  return {
    name: project.name,
    titel: project.titles.map((t) => ({ key: t.key, name: t.name })),
    positionen: positions,
    ohneMenge: positions.filter((p) => p.menge === null && !p.entfernt).map((p) => p.oz),
  };
}

export function breakdownFrom(p: Position): BreakdownView {
  const kindValue = subjectOf(p);
  return {
    oz: p.oz,
    rechenweg: p.formula,
    zeilen: p.contributions.map((c) => ({
      art: c.subjectKind ?? kindValue,
      id: c.roomId,
      name: c.roomName,
      basis: c.base,
      abzug: c.deduction,
      menge: c.quantity,
    })),
    uebersprungen: p.skipped,
  };
}

export function stackViewFrom(stack: ProjectStack, activeTrack: string | null): StackView {
  return {
    name: stack.name,
    gewerke: stack.trades.map((g) => ({ id: g.id, name: g.name })),
    spuren: stack.tracks.map((x) => ({
      id: x.id,
      name: x.name,
      phase: x.phase,
      gewerk: x.trade,
      zustand: trackState(stack, x.id),
    })),
    aktiveSpur: activeTrack,
  };
}

export function itemsViewFrom(stack: ProjectStack): ItemView[] {
  return stack.openItems.map((p) => ({
    id: p.id,
    nr: p.nr ?? null,
    art: p.kind,
    thema: p.topic,
    spur: p.track,
    oz: p.oz ?? null,
    antwort: p.answer ?? null,
    erledigt: p.done,
  }));
}

export interface StackContextOptions {
  /** Proposals already made (the proposal file), for dedupe and `vorschlaege_lesen`. */
  vorschlaege?: CommandProposal[];
  jetzt?: () => string;
  /** The Spur commands without `spur` work on. Default: none — every LV command then needs `spur`. */
  offeneSpur?: string | null;
}

/**
 * A read-only context over a stack as read from a `.lvstudio` file: every
 * Spur with content is readable, every change is refused, the view answers
 * „keine Seite". The MCP helper runs `fuehreAus(…, { aufrufer: 'claude-mcp',
 * ctx })` on it. A Spur whose content does not parse is left out (and its
 * commands then answer „Keine Position …"), never guessed.
 */
export function stackContext(
  stack: ProjectStack,
  o: StackContextOptions = {},
): StorageContext {
  const data: StorageData = {
    lvs: {},
    offeneSpur: o.offeneSpur ?? null,
    stand: stack.changed,
    stapel: stackViewFrom(stack, o.offeneSpur ?? null),
    aufgaben: tasks(stack).map((a) => ({
      gruppe: a.group,
      text: a.text,
      spur: a.track,
      wirkung: a.effect,
    })),
    punkte: itemsViewFrom(stack),
    vorschlaege: [...(o.vorschlaege ?? [])],
  };
  for (const track of stack.tracks) {
    if (track.content === undefined) continue;
    let projectData: Project;
    try {
      projectData = parseProject(JSON.stringify(track.content));
    } catch {
      continue;
    }
    const breakdowns: Record<string, BreakdownView> = {};
    for (const p of projectData.positions) breakdowns[p.oz] = breakdownFrom(p);
    data.lvs[track.id] = { lv: lvViewFrom(projectData), aufschluesselungen: breakdowns };
  }
  return storageContext(data, { nurLesen: true, ...(o.jetzt ? { jetzt: o.jetzt } : {}) });
}
