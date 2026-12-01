/** A finding reports; it never changes the plan. `evidence` is never empty. */
export type ScheduleSeverity = 'fehler' | 'warnung' | 'hinweis';

export interface ScheduleFinding {
  code: string;
  schwere: ScheduleSeverity;
  text: string;
  losId?: string;
  schrittId?: string;
  evidence: Record<string, string | number | null>;
}

/** A check that did not run, with its reason. „Nicht geprüft" is not „nichts gefunden". */
export interface NotChecked {
  pruefung: string;
  grund: string;
}

export function finding(
  code: string,
  severity: ScheduleSeverity,
  text: string,
  evidence: Record<string, string | number | null>,
  place: { losId?: string; schrittId?: string } = {},
): ScheduleFinding {
  if (Object.keys(evidence).length === 0) {
    throw new Error(`Befund ${code} ohne Belege`);
  }
  const b: ScheduleFinding = { code, schwere: severity, text, evidence };
  if (place.losId !== undefined) b.losId = place.losId;
  if (place.schrittId !== undefined) b.schrittId = place.schrittId;
  return b;
}

const EUR = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

export function euro(n: number): string {
  return `${EUR.format(n)} €`;
}

export function percent(n: number): string {
  return `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(n)} %`;
}
