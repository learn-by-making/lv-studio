import type { PortKind } from './catalogue.js';

/**
 * The Rolle of a plug of IN (NE14, 09.12.2026): what the file or the cable at that plug is for,
 * chosen by the planner from a short fixed list — never guessed, least of all from a file name. A GAEB
 * file is an LV whatever it holds; only its plug's Rolle says whether it is the LV that went out to
 * tender (Ausschreibung), an offer that came back (Angebot), a template to take positions from (Vorlage)
 * or the other side of a comparison (Vergleich). A plug without a Rolle behaves as before.
 *
 * Keep the two words apart: a plug's Rolle (`PlugRole`) is not a block's Art (`roleOf()`, `BlockRole`).
 *
 * The Rolle travels with the value along the wire (`plugRole` on the value, set by the run where IN hands
 * it on), so a block further down tells the tendered LV from an offer. A block's input may ask for a
 * Rolle in its definition (`inputRoles`); `connectionProblem()` reads it and gives the German reason.
 */

/** The four Rollen, in the order the planner chooses from. Stored values are German, as every stored value. */
export const PLUG_ROLES = ['ausschreibung', 'angebot', 'vorlage', 'vergleich'] as const;

export type PlugRole = (typeof PLUG_ROLES)[number];

/**
 * The Rolle in words, as the interface says it: the field is called „Verwendung“ there (14.12.2026),
 * its values below; the stored values stay as they are.
 */
export const PLUG_ROLE_NAME: Readonly<Record<PlugRole, string>> = {
  ausschreibung: 'Ausschreibungs-LV',
  angebot: 'Angebot',
  vorlage: 'Vorlagen-LV',
  vergleich: 'Vergleichs-LV',
};

/** A plug without a Rolle in words: its Verwendung is „Standard“ (preselected). */
export const PLUG_ROLE_NONE = 'Standard';

export function isPlugRole(v: unknown): v is PlugRole {
  return typeof v === 'string' && (PLUG_ROLES as readonly string[]).includes(v);
}

/**
 * What an input of a block asks of the Rolle of a plug of IN wired into it: the Rollen it takes
 * (`roles`), and whether a plug without a Rolle is refused (`required`). Without an entry an input
 * takes every plug, with or without a Rolle.
 */
export interface InputRoles {
  roles: readonly PlugRole[];
  required: boolean;
}

/** The Rollen in words, joined („Ausschreibung oder Angebot“). */
export function plugRoleNames(roles: readonly PlugRole[]): string {
  const words = roles.map((r) => PLUG_ROLE_NAME[r]);
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} oder ${words.at(-1)}`;
}

/** Where the planner sets a Rolle, said once for every reason that asks for one. */
export const PLUG_ROLE_WHERE = 'Die Verwendung wird an IN gesetzt: „Eigenschaften“ von IN, bei den Steckern.';

/**
 * Why a plug with Rolle `role` (null: none) does not fit the input `kind` of a block that asks `asked`,
 * in German; null when it fits. `plug` and `block` are the names shown in the sentence.
 */
export function plugRoleProblem(asked: InputRoles | undefined, role: PlugRole | null, plug: string, block: string, kind: string): string | null {
  if (!asked || asked.roles.length === 0) return null;
  if (role === null) {
    return asked.required
      ? `„${block}“ nimmt am Eingang ${kind} nur ${plugRoleNames(asked.roles)}; der Stecker „${plug}“ von IN hat die Verwendung ${PLUG_ROLE_NONE}. ${PLUG_ROLE_WHERE}`
      : null;
  }
  if (asked.roles.includes(role)) return null;
  return `„${block}“ nimmt am Eingang ${kind} nur ${plugRoleNames(asked.roles)}, der Stecker „${plug}“ von IN hat die Verwendung ${PLUG_ROLE_NAME[role]}. ${PLUG_ROLE_WHERE}`;
}

/** The Rolle a value carries on the wire (set where IN handed it on), or null. */
export function plugRoleOf(value: unknown): PlugRole | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = (value as { plugRole?: unknown }).plugRole;
  return isPlugRole(r) ? r : null;
}

/** The values with Rolle `role` on each (an object value only; anything else passes as it is). */
export function withPlugRole(values: readonly unknown[], role: PlugRole): unknown[] {
  return values.map((v) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? { ...(v as Record<string, unknown>), plugRole: role } : v));
}

/** The values of `kind` in a bundle-like record, each with Rolle `role`. */
export function bundleWithRole<B extends Partial<Record<PortKind, unknown[]>>>(bundle: B, kind: PortKind, role: PlugRole): B {
  const values = bundle[kind];
  return values && values.length > 0 ? { ...bundle, [kind]: withPlugRole(values, role) } : bundle;
}
