/**
 * What the page of „Vergabeterminplan“ reads (NE8.6): the plan of the block's last run. Pure.
 */
import { type RunReport, valuesOf } from '@lv-studio/workflow';
import type { AwardSchedulePayload } from './areas/overarching.js';
import { tagged } from './areas/typen.js';

/** The Vergabeterminplan the block at `rid` computed in the last run, or null when it did not run. */
export function awardScheduleOf(
  report: RunReport | null,
  rid: string,
): AwardSchedulePayload | null {
  return (
    tagged<AwardSchedulePayload>(
      valuesOf(report?.outputs.get(rid), 'list'),
      'vergabeterminplan',
    )[0] ?? null
  );
}
