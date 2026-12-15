import {
  compareOz,
  fmt,
  hasQuantityAndPrice,
  type Position,
  parentTitleKey,
  shortTextOf,
  type Title,
} from '@lv-studio/lv-model';
import type { Finding } from './finding.js';
import type { CheckRules } from './rules.js';

/**
 * Checks on the structure of an LV rather than on its quantities.
 *
 * They matter most for an LV this app did not write — a foreign X83, an office
 * template — where nothing guarantees that the OZ are unique, that a title
 * holds anything or that a position says what it is. Like every check here
 * they read and never change: a duplicate OZ is reported, not renumbered.
 *
 * Each is switched by its rule in `rules.ts`; `value: null` means not applied.
 */

function evidence(label: string, value: string) {
  return { label, value };
}

function live(positions: readonly Position[]): Position[] {
  return positions.filter((position) => !position.flags.isRemoved);
}

/**
 * An OZ split into the key of its Gliederungspunkt as written (`prefix`), that key as numbers
 * (`group`, so `1.01` and `1.1` are one) and the position part; `null` for one that is not dotted
 * numbers with at least one level (gbn/23: one to four levels, no Los of its own).
 */
function partsOf(oz: string): { prefix: string; group: string; position: string } | null {
  const parts = oz.trim().split('.');
  if (parts.length < 2 || parts.some((x) => !/^[0-9]+$/.test(x))) return null;
  const head = parts.slice(0, -1);
  return { prefix: head.join('.'), group: head.map(Number).join('.'), position: parts.at(-1) as string };
}

/* ------------------------------------------------------------------ *
 * Duplicate OZ.
 * ------------------------------------------------------------------ */

/**
 * Two positions with one OZ. That is not a judgement — an AVA matches on the
 * OZ, so the LV contradicts itself — hence `fehler`. One finding per OZ, with
 * every short text that shares it.
 */
export function checkOzDuplicate(positions: readonly Position[], rules: CheckRules): Finding[] {
  if (rules.ozDuplicate.value == null) return [];
  const byOz = new Map<string, Position[]>();
  for (const position of live(positions)) {
    const key = position.oz.trim();
    byOz.set(key, [...(byOz.get(key) ?? []), position]);
  }
  const out: Finding[] = [];
  for (const [oz, group] of byOz) {
    if (group.length < 2) continue;
    const first = group[0] as Position;
    out.push({
      id: `ozDoppelt:${oz}`,
      check: 'ozDoppelt',
      severity: 'fehler',
      text: `OZ ${oz} kommt ${group.length}-mal vor`,
      hint: 'Eine AVA ordnet Angebote über die OZ zu; zwei Positionen mit derselben Nummer kann sie nicht auseinanderhalten. Eine der beiden neu nummerieren.',
      at: { positionKey: first.key, oz },
      evidence: [
        evidence('OZ', oz),
        evidence('Anzahl', String(group.length)),
        ...group.map((position, index) =>
          evidence(`Kurztext ${index + 1}`, position.source.shortText || '—'),
        ),
      ],
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * OZ gaps against the title's own step.
 * ------------------------------------------------------------------ */

/**
 * The step a title's OZ were written in, read off the title itself.
 *
 * The step that occurs most often between neighbouring numbers, provided it
 * accounts for at least `minShare` % of the steps and is not tied with
 * another. Otherwise `null`: a title numbered 10, 20, 25, 40 has no step a
 * gap could be measured against, and a verdict from it would be a guess.
 */
export function inferStep(
  numbers: readonly number[],
  minShare: number,
): { step: number; count: number; of: number } | null {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const steps: number[] = [];
  for (let i = 1; i < sorted.length; i++)
    steps.push((sorted[i] as number) - (sorted[i - 1] as number));
  if (steps.length === 0) return null;
  const counts = new Map<number, number>();
  for (const step of steps) counts.set(step, (counts.get(step) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const [step, count] = ranked[0] as [number, number];
  if (ranked.length > 1 && (ranked[1] as [number, number])[1] === count) return null;
  if ((count / steps.length) * 100 < minShare) return null;
  return { step, count, of: steps.length };
}

/**
 * A number missing between two neighbours, measured against the step of the
 * title. „auffällig", not „fehler": a gap is often a position deleted on
 * purpose, and only the planner knows. The numbers on either side and the
 * missing ones are the evidence, and so is how the step was found.
 *
 * Only gaps *between* existing numbers — a title that starts at 0030 may have
 * lost its first two, or may simply start there.
 */
export function checkOzGap(positions: readonly Position[], rules: CheckRules): Finding[] {
  const minShare = rules.ozStepMajority.value;
  if (minShare == null) return [];

  const groups = new Map<string, { width: number; prefix: string; numbers: number[] }>();
  for (const position of live(positions)) {
    const parts = partsOf(position.oz);
    if (!parts) continue;
    const group = parts.group;
    const entry = groups.get(group) ?? {
      width: parts.position.length,
      prefix: parts.prefix,
      numbers: [],
    };
    entry.numbers.push(Number(parts.position));
    groups.set(group, entry);
  }

  const out: Finding[] = [];
  for (const { width, prefix, numbers } of groups.values()) {
    const inferred = inferStep(numbers, minShare);
    if (!inferred || inferred.step <= 0) continue;
    const { step } = inferred;
    const sorted = [...new Set(numbers)].sort((a, b) => a - b);
    const oz = (n: number) => `${prefix}.${String(n).padStart(width, '0')}`;

    for (let i = 1; i < sorted.length; i++) {
      const before = sorted[i - 1] as number;
      const after = sorted[i] as number;
      if (after - before <= step) continue;
      const missing: number[] = [];
      for (let n = before + step; n < after; n += step) missing.push(n);
      if (missing.length === 0) continue;

      const at = live(positions).find((position) => position.oz === oz(after));
      out.push({
        id: `ozLuecke:${prefix}:${before}`,
        check: 'ozLuecke',
        severity: 'auffaellig',
        text: `OZ-Lücke in Gliederungspunkt ${prefix}: ${missing.map(oz).join(', ')} fehlt`,
        hint: 'Gegen die Schrittweite des Gliederungspunkts fehlen Nummern. Oft ist eine Position bewusst entfallen — dann ist nichts zu tun; sonst fehlt eine Leistung.',
        at: { positionKey: at?.key ?? `titel:${prefix}`, oz: oz(after) },
        evidence: [
          evidence('Vorher', oz(before)),
          evidence('Nachher', oz(after)),
          evidence('Fehlt', missing.map(oz).join(', ')),
          evidence(
            'Schrittweite',
            `${step} (aus ${inferred.count} von ${inferred.of} Schritten im Gliederungspunkt abgelesen)`,
          ),
        ],
      });
    }
  }
  return out.sort((a, b) => compareOz(a.at.oz, b.at.oz));
}

/* ------------------------------------------------------------------ *
 * A title without positions.
 * ------------------------------------------------------------------ */

/**
 * Needs the title list: positions alone cannot show a title that holds none.
 * `runChecks` reports this check as not run when no titles were passed.
 */
export function checkEmptyTitle(
  positions: readonly Position[],
  titles: readonly Title[],
  rules: CheckRules,
): Finding[] {
  const minimum = rules.titleMinPositions.value;
  if (minimum == null) return [];
  const out: Finding[] = [];
  for (const title of titles) {
    // A Gliederungspunkt that holds Gliederungspunkte holds no positions of its own (gbn/23).
    if (titles.some((t) => parentTitleKey(t.key) === title.key)) continue;
    const count = live(positions).filter((position) => position.title === title.key).length;
    if (count >= minimum) continue;
    out.push({
      id: `titelLeer:${title.key}`,
      check: 'titelLeer',
      severity: 'hinweis',
      text: `Gliederungspunkt ${title.key} ${title.name}: ${count === 0 ? 'keine Position' : `nur ${count} Position(en)`}`,
      hint: 'Ein Gliederungspunkt ohne Inhalt ist meist ein Rest aus einer Vorlage. Entfernen oder befüllen.',
      at: { positionKey: `titel:${title.key}`, oz: title.key },
      evidence: [
        evidence('Gliederungspunkt', `${title.key} ${title.name}`),
        evidence('Positionen', String(count)),
        evidence('Grenzwert', `weniger als ${fmt(minimum)}`),
      ],
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * A position that does not say what it is, or what it is measured in.
 * ------------------------------------------------------------------ */

export function checkWithoutShortText(positions: readonly Position[], rules: CheckRules): Finding[] {
  const minimum = rules.shortTextMinLength.value;
  if (minimum == null) return [];
  const out: Finding[] = [];
  for (const position of live(positions)) {
    const text = shortTextOf(position).trim();
    if (text.length >= minimum) continue;
    out.push({
      id: `ohneKurztext:${position.key}`,
      check: 'ohneKurztext',
      severity: 'auffaellig',
      text: text === '' ? `Kein Kurztext: ${position.oz}` : `Kurztext sehr kurz: ${position.oz}`,
      hint: 'Ohne Kurztext weiß der Bieter nicht, was er anbieten soll, und die Position ist in keiner Übersicht zu finden.',
      at: { positionKey: position.key, oz: position.oz },
      evidence: [
        evidence('Kurztext', text === '' ? '—' : `„${text}"`),
        evidence('Zeichen', String(text.length)),
        evidence('Grenzwert', `mindestens ${fmt(minimum)}`),
      ],
    });
  }
  return out;
}

export function checkWithoutUnit(positions: readonly Position[], rules: CheckRules): Finding[] {
  if (rules.unitRequired.value == null) return [];
  const out: Finding[] = [];
  for (const position of live(positions)) {
    if (position.unit.trim() !== '') continue;
    // A kind without quantity has no unit to miss.
    if (!hasQuantityAndPrice(position)) continue;
    out.push({
      id: `ohneEinheit:${position.key}`,
      check: 'ohneEinheit',
      severity: 'auffaellig',
      text: `Keine Einheit: ${position.oz}`,
      hint: 'Ohne Einheit ist die Menge eine Zahl ohne Bedeutung und die Position nicht zu bepreisen. Die Einheit ist die Abrechnungsregel — sie wird nicht geraten.',
      at: { positionKey: position.key, oz: position.oz },
      evidence: [evidence('Einheit', '—'), evidence('Kurztext', position.source.shortText || '—')],
    });
  }
  return out;
}
