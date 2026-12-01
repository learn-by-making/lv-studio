/**
 * The three levels of settings are called `default · eigene · projekt` (since
 * 05.11.2026). Before, the middle one was „Büro“ and files wrote `'buero'`. Old files must
 * open unchanged, so every reader passes what it parsed through here once: the old word
 * becomes the new one, nothing else is touched.
 */

/** Fields whose value says where a value came from; `'buero'` there meant the own settings. */
const PROVENANCE_FIELDS = new Set(['source', 'quelle', 'herkunft', 'origin']);

/** Keys that were renamed with the levels. */
const RENAMED_KEYS: Readonly<Record<string, string>> = {
  vorlaufBuero: 'vorlaufEigene',
  bueroVergleichsregeln: 'eigeneVergleichsregeln',
};

/** The value of a provenance field as it reads today (`'buero'` → `'eigene'`). */
export function currentProvenance<T>(value: T): T | 'eigene' {
  return value === 'buero' ? 'eigene' : value;
}

/**
 * Parsed data with the old names of the own-settings level replaced, deep. Returns the same
 * object where nothing changed, so a file without old names costs nothing but the walk.
 */
export function ownInsteadOfOffice<T>(data: T): T {
  return renameKeys(data) as T;
}

function renameKeys(x: unknown): unknown {
  if (Array.isArray(x)) {
    let changed = false;
    const updated = x.map((e) => {
      const n = renameKeys(e);
      if (n !== e) changed = true;
      return n;
    });
    return changed ? updated : x;
  }
  if (typeof x !== 'object' || x === null) return x;
  let changed = false;
  const updated: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    const key = RENAMED_KEYS[k] ?? k;
    const value = PROVENANCE_FIELDS.has(k) && v === 'buero' ? 'eigene' : renameKeys(v);
    if (key !== k || value !== v) changed = true;
    // A file that has both names keeps the new one.
    if (key !== k && key in (x as Record<string, unknown>)) continue;
    updated[key] = value;
  }
  return changed ? updated : x;
}

/**
 * The label shown next to a value for where it came from: the stored words stay
 * (`vorbelegt`, `planer`), the screen says the level — `default · eigene · projekt` — and the two
 * that are no level as they are (`ATV`, `KI`). An unknown word is shown unchanged.
 */
export function provenanceLabel(source: string): string {
  switch (currentProvenance(source)) {
    case 'vorbelegt':
      return 'default';
    case 'eigene':
      return 'eigene';
    case 'planer':
      return 'projekt';
    case 'atv':
      return 'ATV';
    case 'ki':
      return 'KI';
    default:
      return source;
  }
}
