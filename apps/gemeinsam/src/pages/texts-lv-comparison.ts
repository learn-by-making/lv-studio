/** The page of „LV-Vergleich“ (NE8.4). Visible words German, keys English. */
export const TEXTS_LV_COMPARISON = {
  /** The tooltip of the step's tab (NF8b). */
  stepTip: 'Zwei LVs Position für Position: gleich, geändert, nur links, nur rechts. Keines der beiden wird geändert.',
  none: 'Kein LV',
  noneTip: 'An IN GAEB-Dateien laden oder ein LV mit dem Eingang „LV“ verbinden.',
  one: 'Nur ein LV',
  oneTip: 'Zum Vergleich braucht es zwei.',
  left: 'Links',
  right: 'Rechts',
  automatic: 'von selbst (bei genau zwei LVs)',
  own: 'Eigenes LV',
  sameBoth: 'Links und rechts dasselbe LV',
  /** The hint when a choice puts the same LV on both sides (NF8b). */
  sameBothHint: 'Eine Seite anders wählen: verglichen wird nur ein LV mit einem anderen.',
  counts: (same: number, changed: number, left: number, right: number) =>
    `${same} gleich · ${changed} geändert · ${left} nur links · ${right} nur rechts`,
  compared: (left: string, right: string) =>
    `Verglichen: „${left}“ (links) mit „${right}“ (rechts)`,
  notApplied: (what: string) => `Nicht angewandt: ${what}`,
};
