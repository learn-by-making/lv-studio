/**
 * Which Bausteine are in the Beta is each block's `status` (`ready`, or `preparation` for one held
 * back; read by `inBeta` / `inPreparation` in `block-status.ts`).
 */

/**
 * The Beta's cut: what the app shows beyond the Bausteine. On, the app starts
 * in the frame without the first-start question, offers no other layout, and offers no Vergabe and no
 * Abrechnung in the plus; a project that has them opens and runs as before. Off, everything is
 * offered: for the tests of the hidden parts and for after the Beta. A block's
 * `status` is not switched by it.
 */
const cut = { on: true };

/** Whether the Beta's cut is on. */
export function betaCutOn(): boolean {
  return cut.on;
}

/** Switch the cut (tests of the hidden parts; one place to lift it after the Beta). */
export function setBetaCut(on: boolean): void {
  cut.on = on;
}

/** Workflows (phases) not offered for a new instance in the Beta: Vergabe and Abrechnung. */
export const BETA_HIDDEN_PHASES: readonly string[] = ['vergabe', 'bau'];

/** Whether a Workflow of this phase may be offered for a new instance (always, with the cut off). */
export function phaseOffered(phase: string): boolean {
  return !cut.on || !BETA_HIDDEN_PHASES.includes(phase);
}
