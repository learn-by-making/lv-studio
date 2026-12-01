import { ALL_PHASES as PHASES, LV_CREATION_PHASE, OLD_LV_KINDS, type PhaseDefinition, type PhaseKey } from '@lv-studio/stapel';
import { BLOCKS, isAiBlock, MODULE_BLOCKS, moduleOfBlock, workflowKind } from '@lv-studio/workflow';
import { type Anchor, type AnchorKind, anchorFor, anchorParts, type HelpChapterId } from './anchors.js';
import { BLOCK_TEXTS } from './texts-blocks.js';
import { FIXED_TIPS } from './texts-fixed.js';
import { STEP_TEXTS, TRACK_TEXTS } from './texts-tracks.js';
import type { Tip } from './types.js';

/** Which Hilfe chapter an anchor kind belongs to. */
const CHAPTER_BY_KIND: Readonly<Record<AnchorKind, HelpChapterId>> = {
  spur: 'arbeitsweise',
  schritt: 'arbeitsweise',
  zustand: 'arbeitsweise',
  begriff: 'arbeitsweise',
  ansicht: 'ansichten',
  schalter: 'ansichten',
  reiter: 'ansichten',
  lv: 'lv',
  status: 'lv',
  block: 'bausteine',
  werkzeug: 'werkzeuge',
  ki: 'ki',
  datei: 'dateien',
  hilfe: 'ansichten',
};

export function areaOf(anchor: string): HelpChapterId {
  const parts = anchorParts(anchor);
  return parts ? CHAPTER_BY_KIND[parts.kind] : 'ansichten';
}

/** `spur:mengen` → `spur-mengen`, `schritt:mengen/quellen` → `schritt-mengen-quellen`. */
export function tipIdOf(anchor: string): string {
  return anchor.replace(/[:/]/g, '-');
}

/**
 * An old LV kind (Produkte, Vorlagen, Mengen & Preise …) is a workflow of the LV-Erstellung since
 * `lvprojekt/4`: its name there, else null.
 */
export function workflowNameOf(phase: PhaseKey): string | null {
  const kind = OLD_LV_KINDS[phase];
  return kind ? workflowKind(kind).label : null;
}

/** Where a phase stands in the help: „LV-Erstellung“ for the workflows in it, else „Grundlagen“ (no number shown). */
export function phaseHeading(phase: PhaseDefinition): string {
  const inLv = workflowNameOf(phase.key) !== null;
  return inLv ? LV_CREATION_PHASE.label : phase.label;
}

function trackTips(): Tip[] {
  const out: Tip[] = [];
  for (const phase of PHASES) {
    const text = TRACK_TEXTS[phase.key];
    if (text) {
      const target = anchorFor.spur(phase.key);
      out.push({
        id: tipIdOf(target),
        target: target,
        kind: 'beides',
        title: workflowNameOf(phase.key) ? `${phaseHeading(phase)} · ${workflowNameOf(phase.key)}` : (phase.langLabel ?? phase.label),
        ...text,
        module: 'stapel',
        track: phase.key,
        area: 'arbeitsweise',
      });
    }
    for (const step of phase.steps) {
      const stepText = STEP_TEXTS[`${phase.key}/${step.id}`];
      if (!stepText) continue;
      const target = anchorFor.schritt(phase.key, step.id);
      out.push({
        id: tipIdOf(target),
        target: target,
        kind: 'hover',
        title: `${workflowNameOf(phase.key) ?? phase.label} · ${step.label}`,
        ...stepText,
        module: 'stapel',
        track: phase.key,
        step: step.id,
        area: 'arbeitsweise',
      });
    }
  }
  return out;
}

/** Per-module switch key of a block: its module (0025), else the Baukasten as a whole. */
export function moduleForBlock(blockId: string): string {
  if (isAiBlock(blockId)) return 'ki';
  return moduleOfBlock(blockId)?.id ?? 'baukasten';
}

function blockTips(): Tip[] {
  const out: Tip[] = [];
  for (const block of BLOCKS) {
    const text = BLOCK_TEXTS[block.id];
    if (!text) continue;
    const target = anchorFor.block(block.id);
    out.push({
      id: tipIdOf(target),
      target: target,
      // Hover on the catalogue card and the chain node; the popup on the first
      // opening of the block's workspace.
      kind: 'beides',
      title: block.name,
      ...text,
      module: moduleForBlock(block.id),
      ...(block.phase ? { track: block.phase } : {}),
      ...(block.replacedBy ? { more: anchorFor.block(block.replacedBy) } : {}),
      area: 'bausteine',
    });
  }
  return out;
}

function fixedTips(): Tip[] {
  return FIXED_TIPS.map((f) => ({
    id: tipIdOf(f.target),
    ...f,
    area: areaOf(f.target),
  }));
}

/**
 * The one catalogue. Spur, step and block tips are generated from `PHASES`
 * and `BLOCKS` plus their texts; nothing is invented for an entry without a
 * text — `tipCoverage()` reports it instead.
 */
export const TIPS: readonly Tip[] = [...trackTips(), ...fixedTips(), ...blockTips()];

const BY_TARGET = new Map<string, Tip[]>();
for (const t of TIPS) {
  const list = BY_TARGET.get(t.target) ?? [];
  list.push(t);
  BY_TARGET.set(t.target, list);
}

/** All tips on one anchor (more than one only with layout variants). */
export function tipsAt(anchor: string): readonly Tip[] {
  return BY_TARGET.get(anchor) ?? [];
}

export function tipById(id: string): Tip | undefined {
  return TIPS.find((t) => t.id === id);
}

/** Labels of the module keys tips can be switched off by. */
const MODULE_LABEL: Readonly<Record<string, string>> = {
  stapel: 'Workflows und Stapel',
  lv: 'Leistungsverzeichnis',
  baukasten: 'Baukasten',
  werkzeuge: 'Werkzeuge',
  ki: 'KI',
  dateien: 'Dateien',
  hilfe: 'Hilfe und Darstellung',
};

/** Every module key that appears in the catalogue, with a German name, in a stable order. */
export function tipModules(): { id: string; name: string; count: number }[] {
  const counter = new Map<string, number>();
  for (const t of TIPS) counter.set(t.module, (counter.get(t.module) ?? 0) + 1);
  return [...counter.entries()]
    .map(([id, count]) => ({
      id,
      name: MODULE_LABEL[id] ?? MODULE_BLOCKS[id]?.name ?? id,
      count: count,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** True when a tip is meant for this layout. */
export function fitsLayout(tip: Tip, layout: Tip['layout'] | undefined): boolean {
  if (!layout || layout === 'beide') return true;
  return tip.layout === undefined || tip.layout === 'beide' || tip.layout === layout;
}

/** Where „mehr“ leads: the explicit target, else the tip's Hilfe chapter. */
export function moreTarget(tip: Tip): Anchor {
  return tip.more ?? anchorFor.hilfe(tip.area);
}
