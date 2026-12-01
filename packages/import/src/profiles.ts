import type { ColumnMapping } from '@lv-studio/lv-model';
import { normaliseHeader } from './synonyms.js';

/**
 * Mapping profiles.
 *
 * An office sends the same shape of room book every time. Having confirmed the
 * mapping once, the planner should never be asked again — and a remembered
 * mapping is *better* than detection, because a human checked it.
 *
 * A profile is matched on the normalised header row, so the same file with
 * different capitalisation or a changed unit in brackets still matches.
 */

export interface MappingProfile {
  id: string;
  name: string;
  /** Normalised header cells this profile was built from. */
  signature: string[];
  mapping: ColumnMapping[];
  createdAt: string;
}

export function signatureOfHeader(header: readonly string[]): string[] {
  return header.map(normaliseHeader);
}

export function createProfile(args: {
  id: string;
  name: string;
  header: readonly string[];
  mapping: readonly ColumnMapping[];
  createdAt: string;
}): MappingProfile {
  return {
    id: args.id,
    name: args.name,
    signature: signatureOfHeader(args.header),
    mapping: args.mapping.map((entry) => ({ ...entry })),
    createdAt: args.createdAt,
  };
}

/**
 * How well a profile fits a header, from 0 to 1.
 *
 * Order matters a little but not absolutely: a column inserted in the middle
 * should still leave the profile recognisable.
 */
export function profileScore(profile: MappingProfile, header: readonly string[]): number {
  const actual = signatureOfHeader(header);
  if (profile.signature.length === 0 || actual.length === 0) return 0;

  const inPlace = profile.signature.filter((cell, index) => actual[index] === cell).length;
  const present = profile.signature.filter((cell) => cell !== '' && actual.includes(cell)).length;
  const span = Math.max(profile.signature.length, actual.length);
  return (inPlace / span) * 0.6 + (present / profile.signature.length) * 0.4;
}

/** The best profile for this header, if any is close enough to be useful. */
export function bestProfile(
  profiles: readonly MappingProfile[],
  header: readonly string[],
  threshold = 0.7,
): MappingProfile | null {
  let best: { profile: MappingProfile; score: number } | null = null;
  for (const profile of profiles) {
    const score = profileScore(profile, header);
    if (score >= threshold && (!best || score > best.score)) best = { profile, score };
  }
  return best?.profile ?? null;
}

/**
 * Apply a profile to a header.
 *
 * Columns the profile knows are marked `profile` — a confidence of its own,
 * so the planner can see the mapping was remembered rather than guessed.
 * Columns it does not know keep whatever detection made of them.
 */
export function applyProfile(
  profile: MappingProfile,
  header: readonly string[],
  detected: readonly ColumnMapping[],
): ColumnMapping[] {
  const known = new Map(
    profile.mapping.map((entry, index) => [profile.signature[index] ?? entry.column, entry.field]),
  );

  return header.map((cell, index) => {
    const field = known.get(normaliseHeader(cell));
    if (field === undefined) {
      return detected[index] ?? { column: cell, field: '', confidence: 'none' as const };
    }
    return { column: cell, field, confidence: field === '' ? 'none' : ('profile' as const) };
  });
}
