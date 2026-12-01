/**
 * „Fehlende Nebenleistungen": the mechanism, without the content.
 *
 * Which topics an LV of a trade should mention is read out of VOB/C by
 * somebody holding it — the office. This app ships **no** list (docs/invariants.md:
 * „no standard's topic list"): one recalled from memory and labelled after an
 * ATV would be trusted as complete. So the check takes the checklist of the own settings
 * per Gewerk — topic → keywords, with the source it was read from — and with
 * none it reports „nicht geprüft: keine Liste", never „nichts gefunden".
 *
 * A topic none of whose keywords appears in any text is a `hinweis`: the
 * keywords are the office's, and a topic worded differently is not missing.
 */

import { longTextOf, type Position, shortTextOf } from '@lv-studio/lv-model';
import type { QualityFinding } from './finding.js';

export interface AncillaryServiceTopic {
  /** The office's name for the topic. */
  thema: string;
  /** Any of them in any text counts as „erwähnt". Case-insensitive, part of a word is enough. */
  stichwoerter: string[];
}

export interface AncillaryServiceList {
  /** The trade the list belongs to, as the project names it („Trockenbau"). */
  gewerk: string;
  /** Where the topics were read: standard, clause, edition. A citation, never the wording. */
  quelle: { reference: string; clause: string; edition: string };
  themen: AncillaryServiceTopic[];
}

/** Empty in the default settings. The planner fills it in the own settings. */
export const ANCILLARY_SERVICE_LISTS: readonly AncillaryServiceList[] = [];

export interface AncillaryServiceInput {
  listen: readonly AncillaryServiceList[];
  /** The trade of the LV. Without it, a single list is used; several lists need it. */
  gewerk?: string;
  /** Further texts that count (Vorbemerkungen, Baubeschreibung). */
  zusatztexte?: readonly string[];
}

export interface AncillaryServiceResult {
  befunde: QualityFinding[];
  /** `null` when the check ran; otherwise why not. */
  nichtGeprueft: string | null;
}

function normaliseTrade(s: string): string {
  return s.trim().toLowerCase();
}

export function listFor(input: AncillaryServiceInput): AncillaryServiceList | string {
  const lists = input.listen.filter((l) => l.themen.length > 0);
  if (lists.length === 0) return 'nicht geprüft: keine Liste';
  if (input.gewerk == null || input.gewerk.trim() === '') {
    if (lists.length === 1) return lists[0] as AncillaryServiceList;
    return 'nicht geprüft: mehrere Listen, aber kein Gewerk angegeben';
  }
  const list = lists.find((l) => normaliseTrade(l.gewerk) === normaliseTrade(input.gewerk ?? ''));
  return list ?? `nicht geprüft: keine Liste für das Gewerk „${input.gewerk}"`;
}

export function checkAncillaryServices(
  positions: readonly Position[],
  input: AncillaryServiceInput | undefined,
): AncillaryServiceResult {
  if (!input) return { befunde: [], nichtGeprueft: 'nicht geprüft: keine Liste' };
  const list = listFor(input);
  if (typeof list === 'string') return { befunde: [], nichtGeprueft: list };

  const live = positions.filter((p) => !p.flags.isRemoved);
  const texts = [
    ...live.map((p) => `${shortTextOf(p)}\n${longTextOf(p)}`),
    ...(input.zusatztexte ?? []),
  ]
    .join('\n')
    .toLowerCase();
  const q = list.quelle;
  const foundAt =
    [q.reference, q.clause, q.edition].filter((s) => s.trim() !== '').join(', ') ||
    'nicht angegeben';

  const findings: QualityFinding[] = [];
  for (const topic of list.themen) {
    const words = topic.stichwoerter.map((w) => w.trim()).filter((w) => w !== '');
    if (words.some((w) => texts.includes(w.toLowerCase()))) continue;
    findings.push({
      id: `nebenleistungFehlt:${list.gewerk}:${topic.thema}`,
      check: 'nebenleistungFehlt',
      quelle: 'text',
      severity: 'hinweis',
      text: `Thema „${topic.thema}" in keinem Text erwähnt`,
      hint: 'Laut eigener Liste der Nebenleistungen sollte das LV dieses Thema ansprechen. Vielleicht steht es mit anderen Worten da — dann die Stichwörter der Liste ergänzen.',
      at: { positionKey: `gewerk:${list.gewerk}`, oz: '' },
      evidence: [
        { label: 'Gewerk', value: list.gewerk },
        {
          label: 'Gesucht nach',
          value: words.length > 0 ? words.map((w) => `„${w}"`).join(', ') : 'keine Stichwörter',
        },
        {
          label: 'Durchsucht',
          value: `${live.length} Positionen, ${input.zusatztexte?.length ?? 0} weitere Texte`,
        },
        { label: 'Liste nach', value: foundAt },
      ],
    });
  }
  return { befunde: findings, nichtGeprueft: null };
}
