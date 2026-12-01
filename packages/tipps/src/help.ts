import { ALL_PHASES as PHASES } from '@lv-studio/stapel';
import { type Anchor, anchorFor, HELP_CHAPTER_IDS, type HelpChapterId } from './anchors.js';
import { fitsLayout, phaseHeading, TIPS } from './catalogue.js';
import type { Layout, Tip } from './types.js';

/**
 * The Hilfe page model (0044 §4): the long texts grouped by area, so the
 * ≡ Hilfe entry (Stapel) and the „hilfe“ panel (Reiter) and every „mehr“ link
 * have one target. The layouts render it; the content is the catalogue.
 */

export interface HelpEntry {
  tippId: string;
  /** The anchor the entry explains; also the scroll target for „mehr“. */
  target: Anchor;
  title: string;
  text: string;
  /** Sub-heading inside a chapter (a Spur for steps and blocks), or null. */
  group: string | null;
}

export interface HelpChapter {
  id: HelpChapterId;
  anchor: Anchor;
  title: string;
  intro: string;
  entries: HelpEntry[];
}

const CHAPTERS: Readonly<Record<HelpChapterId, { title: string; intro: string }>> = {
  arbeitsweise: {
    title: 'Workflows und Bausteine',
    intro:
      'Ein Projekt besteht aus Workflows je Gewerk, die sich gegenseitig speisen. Jeder kann eigene Workflows bauen; im Projekt sind schon folgende angelegt:',
  },
  ansichten: {
    title: 'Ansichten und Bedienung',
    intro:
      'Wo was steht: Projektansichten, Schalter und Reiter. Beide Layouts zeigen dasselbe Projekt.',
  },
  lv: {
    title: 'Das LV',
    intro: 'Die Tabelle, ihre Markierungen und Statuswörter. Jeder Wert sagt, woher er kommt.',
  },
  bausteine: {
    title: 'Bausteine',
    intro:
      'Was jeder Baustein des Baukastens tut und was er nie tut. Geplante Bausteine stehen mit Grund dabei.',
  },
  werkzeuge: {
    title: 'Werkzeuge',
    intro: 'Werkzeuge der Projektebene, keines Workflows zugeordnet.',
  },
  ki: {
    title: 'KI',
    intro:
      'Was KI-Bausteine dürfen: lesen und vorschlagen. Übernommen wird nur, was ein Mensch annimmt.',
  },
  dateien: {
    title: 'Dateien',
    intro: 'Speichern, Einlesen, Ausgeben und Ablage. Dateien werden nicht hochgeladen.',
  },
};

function groupOf(tip: Tip): string | null {
  if (tip.area !== 'arbeitsweise' && tip.area !== 'bausteine') return null;
  if (!tip.track) return tip.area === 'bausteine' ? 'In jedem Workflow' : null;
  const phase = PHASES.find((p) => p.key === tip.track);
  return phase ? phaseHeading(phase) : null;
}

/**
 * The chapters in fixed order, entries in catalogue order; with a layout, only
 * what that layout shows. Chapters without entries are left out.
 */
export function helpChapters(layout?: Layout): HelpChapter[] {
  return HELP_CHAPTER_IDS.map((id) => ({
    id,
    anchor: anchorFor.hilfe(id),
    ...CHAPTERS[id],
    entries: TIPS.filter((t) => t.area === id && fitsLayout(t, layout)).map((t) => ({
      tippId: t.id,
      target: t.target,
      title: t.title,
      text: t.long,
      group: groupOf(t),
    })),
  })).filter((k) => k.entries.length > 0);
}

/**
 * Resolves a „mehr“ target to a place on the Hilfe page: the chapter and,
 * for an anchor, the entry. Null when the target exists nowhere.
 */
export function helpTarget(
  target: string,
  layout?: Layout,
): { chapter: HelpChapterId; entry: string | null } | null {
  for (const k of helpChapters(layout)) {
    if (k.anchor === target) return { chapter: k.id, entry: null };
    const e = k.entries.find((x) => x.target === target);
    if (e) return { chapter: k.id, entry: e.tippId };
  }
  return null;
}
