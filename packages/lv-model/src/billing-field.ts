/**
 * The Abrechnung keeps its working state in the project's `arbeitsstand`. Until gbn/16 the field
 * was called `bau`, after the phase; the tool is called „Abrechnung“, and
 * since gbn/17 the field is too (0058 Nr. 4, 05.11.2026). Old files must open unchanged, so every
 * reader of a project — the `.gbn` migration, the `.lvprojekt` reader for the content of each Spur —
 * passes it through here once. Only the name changes; the state itself is untouched. Old links with
 * `werkzeug=bauphase` are a different thing and keep working (0058 Nr. 5).
 */

/** The field's name before gbn/17. */
export const OLD_BILLING_FIELD = 'bau';

/**
 * A project (or a Spur's content) with `arbeitsstand.bau` renamed to `arbeitsstand.abrechnung`.
 * Returns the same object where there is nothing to rename. A file that has both keeps the new one.
 */
export function billingInsteadOfBau<T>(project: T): T {
  if (typeof project !== 'object' || project === null || Array.isArray(project)) return project;
  const a = (project as { arbeitsstand?: unknown }).arbeitsstand;
  if (typeof a !== 'object' || a === null || Array.isArray(a) || !(OLD_BILLING_FIELD in a)) return project;
  const { [OLD_BILLING_FIELD]: alt, ...rest } = a as Record<string, unknown>;
  const workState = 'abrechnung' in rest ? rest : { ...rest, abrechnung: alt };
  return { ...project, arbeitsstand: workState } as T;
}
