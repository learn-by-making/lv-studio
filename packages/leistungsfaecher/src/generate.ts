import type { PositionProposal, ProposalResult, Warning } from '@lv-studio/module-api';
import { KIND_LABEL, type Service } from './services.js';

/**
 * Services into positions — and into the preliminary notes.
 *
 * The split is the whole point and it is structural, not a convention:
 * `positionsOf` never sees a `neben` service, and `notesOf` never produces a
 * position. A Nebenleistung is included in the unit price; tendering it as its
 * own position means it is paid twice, and no setting, option or mistake in
 * this file can bring that about.
 */

export interface ServiceSettings {
  titleKey?: string;
  titleName?: string;
  /** First position number, so these can sit behind the measured ones. */
  startAt?: number;
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/**
 * The positions.
 *
 * `neben` is filtered out first and nothing downstream could put it back: the
 * function has no branch that makes a position from one.
 */
export function generateServices(
  services: readonly Service[],
  settings: ServiceSettings = {},
): ProposalResult {
  const titleKey = settings.titleKey ?? '00';
  const titleName = settings.titleName ?? 'Allgemeine Leistungen';
  const warnings: Warning[] = [];
  const proposals: PositionProposal[] = [];

  const billable = services.filter((service) => service.active && service.kind !== 'neben');

  let number = settings.startAt ?? 10;
  for (const service of billable) {
    if (service.unit.trim() === '') {
      warnings.push({
        kind: 'einheit',
        text: `„${service.title}“ hat keine Einheit`,
        hint: 'Ohne Einheit lässt sich die Leistung nicht abrechnen. Die Position entsteht nicht, bis eine Einheit eingetragen ist.',
      });
      continue;
    }

    if (service.quantity == null) {
      // „Stundenlohnarbeiten Facharbeiter" needs an estimate from the planner.
      // 0 is a position nobody can bid on and 1 is a number this code invented.
      warnings.push({
        kind: 'menge',
        text: `„${service.title}“ hat keine Menge`,
        hint: `${KIND_LABEL[service.kind]} ohne Menge wird nicht ausgeschrieben. Auch eine geschätzte Menge ist eine Angabe des Planers — geraten wird sie nicht.`,
      });
      continue;
    }

    proposals.push({
      key: `leistungsfaecher:${service.id}`,
      titleKey,
      titleName,
      positionNumber: pad(number, 4),
      unit: service.unit,
      shortText: service.title,
      longText: service.text,
      quantity: service.quantity,
      // A catalogue of services carries no prices.
      unitPrice: null,
      // No rooms contributed: these follow from the project, not from a
      // measurement. The calculation path says exactly that instead of
      // pretending to a breakdown.
      contributions: [],
      skipped: [],
      formula:
        service.kind === 'standard'
          ? 'Menge nach Angabe des Planers (Standardposition)'
          : 'Menge nach Angabe des Planers (Besondere Leistung)',
    });
    number += 10;
  }

  return {
    titles: proposals.length > 0 ? [{ key: titleKey, name: titleName }] : [],
    proposals,
    warnings,
  };
}

/**
 * The Nebenleistungen, as text for the preliminary notes.
 *
 * Listed so a bidder can see what the unit prices are taken to cover. That is
 * the only form in which they belong in the document — naming them is the point,
 * pricing them separately is the error.
 */
export function notesOf(services: readonly Service[]): string {
  const neben = services.filter((service) => service.active && service.kind === 'neben');
  if (neben.length === 0) return '';

  return [
    'Nebenleistungen',
    'Die folgenden Leistungen sind in die Einheitspreise einzurechnen und werden nicht gesondert vergütet:',
    ...neben.map((service) => {
      const citation = [service.reference, service.clause, service.edition]
        .filter((part) => part !== '')
        .join(', ');
      const text = service.text.trim();
      return `— ${service.title}${citation === '' ? '' : ` (${citation})`}${
        text === '' ? '' : `: ${text}`
      }`;
    }),
  ].join('\n');
}

/**
 * Everything at once, so a caller cannot take the positions without the notes.
 *
 * Deliberately one function. Generating the positions and forgetting the notes
 * would leave the Nebenleistungen nowhere — and a bidder who never reads which
 * services the unit prices are supposed to cover prices a risk premium instead.
 */
export function serviceFanResult(
  services: readonly Service[],
  settings: ServiceSettings = {},
): { positions: ProposalResult; notes: string } {
  return { positions: generateServices(services, settings), notes: notesOf(services) };
}
