/**
 * Which backups to keep (decision 0016).
 *
 * A thinning scheme: every save of the last hours, then one per day, then one
 * per week. The numbers are our placeholder (`quelle: 'vorbelegt'`), not a
 * standard and not the office's policy until somebody sets them. The result
 * is a **proposal**: `entfernbar` is what the app may offer to remove, after
 * asking. Nothing here deletes, and `bestaetigungNoetig` is always true.
 */

export interface BackupRule {
  /** Keep every save of this many hours … */
  stunden: number;
  /** … but at most this many of them. */
  maxInStunden: number;
  /** Then the newest save of each of this many calendar days. */
  tage: number;
  /** Then the newest save of each of this many weeks (Monday to Sunday). */
  wochen: number;
  quelle: 'vorbelegt' | 'eigene' | 'planer';
}

export const DEFAULT_BACKUP_RULE: BackupRule = {
  stunden: 24,
  maxInStunden: 20,
  tage: 14,
  wochen: 12,
  quelle: 'vorbelegt',
};

export interface BackupDecision {
  am: Date;
  /** Index in the list that was passed in. */
  index: number;
  grund: string;
}

export interface BackupPlan {
  behalten: BackupDecision[];
  /** A proposal. The app must ask before removing any of these. */
  entfernbar: BackupDecision[];
  bestaetigungNoetig: true;
  regel: BackupRule;
}

const HOUR = 3_600_000;

function dayStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function weekStart(d: Date): Date {
  const t = dayStart(d);
  const offset = (t.getDay() + 6) % 7; // Monday = 0
  return new Date(t.getFullYear(), t.getMonth(), t.getDate() - offset);
}

/** Calendar steps, not 24-hour steps: a day with a clock change is still one day. */
function daysBack(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);
}

const dayKey = (d: Date) => dayStart(d).getTime();
const weeksKey = (d: Date) => weekStart(d).getTime();

export function backupPlan(
  existingOnes: readonly Date[],
  now: Date,
  rule: BackupRule = DEFAULT_BACKUP_RULE,
): BackupPlan {
  const list = existingOnes
    .map((atTime, index) => ({ am: atTime, index }))
    .filter((s) => !Number.isNaN(s.am.getTime()))
    .sort((a, b) => b.am.getTime() - a.am.getTime() || a.index - b.index);
  const reason = new Map<number, string>();
  const invalid = existingOnes
    .map((atTime, index) => ({ am: atTime, index }))
    .filter((s) => Number.isNaN(s.am.getTime()));
  // Without a readable date nothing can be said about it: keep it.
  for (const s of invalid) reason.set(s.index, 'Datum nicht lesbar, behalten.');

  const hours = Math.max(0, rule.stunden);
  const maxInHours = Math.max(0, Math.floor(rule.maxInStunden));
  const days = Math.max(0, Math.floor(rule.tage));
  const weeks = Math.max(0, Math.floor(rule.wochen));

  // The newest backup is always kept, however old it is.
  const newest = list[0];
  if (newest) reason.set(newest.index, 'Neueste Sicherung.');

  let inHours = 0;
  for (const s of list) {
    const older = now.getTime() - s.am.getTime();
    if (older < 0) {
      reason.set(s.index, 'Zeitpunkt liegt nach jetzt (Uhr abweichend?), behalten.');
      continue;
    }
    if (older <= hours * HOUR && inHours < maxInHours) {
      inHours += 1;
      if (!reason.has(s.index)) reason.set(s.index, `Innerhalb der letzten ${hours} Stunden.`);
    }
  }

  const keepDays = new Set<number>();
  const keepWeeks = new Set<number>();
  for (const s of list) {
    if (reason.has(s.index)) {
      keepDays.add(dayKey(s.am));
      keepWeeks.add(weeksKey(s.am));
    }
  }

  const dayLimit = daysBack(dayStart(now), days - 1).getTime();
  if (days > 0) {
    for (const s of list) {
      if (reason.has(s.index) || s.am.getTime() < dayLimit) continue;
      const k = dayKey(s.am);
      if (!keepDays.has(k)) {
        keepDays.add(k);
        keepWeeks.add(weeksKey(s.am));
        reason.set(s.index, 'Letzte Sicherung des Tages.');
      }
    }
  }

  const weeksLimit = daysBack(weekStart(now), (weeks - 1) * 7).getTime();
  if (weeks > 0) {
    for (const s of list) {
      if (reason.has(s.index) || s.am.getTime() < weeksLimit) continue;
      const k = weeksKey(s.am);
      if (!keepWeeks.has(k)) {
        keepWeeks.add(k);
        reason.set(s.index, 'Letzte Sicherung der Woche.');
      }
    }
  }

  const keep: BackupDecision[] = [];
  const removable: BackupDecision[] = [];
  for (const s of [...list, ...invalid]) {
    const g = reason.get(s.index);
    if (g) keep.push({ ...s, grund: g });
    else
      removable.push({
        ...s,
        grund: 'Von der Regel nicht mehr gedeckt, Entfernen nach Rückfrage.',
      });
  }
  return { behalten: keep, entfernbar: removable, bestaetigungNoetig: true, regel: rule };
}
