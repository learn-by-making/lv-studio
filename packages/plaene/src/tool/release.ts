/**
 * Whether „Schwärzen“ (PW12) is released in this edition of the PDF tool (standalone, both builds) and of LV-Studio's
 * plan view: ONE switch in ONE place.
 *
 * Who decides: the maintainer. Since 10 Dec 2026 the redaction is built and has passed five independent reviews, but
 * whether it ships as usable in the next release, or is shown as „in Vorbereitung“, is her decision; until she takes it,
 * it is NOT released. Why a switch and not a branch: the redaction stays built, tested and documented, so that releasing
 * it is a small, deliberate and visible act.
 *
 * Off: the tool „Schwärzen“ stays visible in the strip of „Markieren“ but cannot be chosen and says why; the search
 * panel offers no „Alle Treffer schwärzen“ and no „Schwärzen“ per hit, only one line that it is in preparation; the
 * panel „Schwärzen“ never opens and no tip of it shows; marks of a loaded marking file stay in the state and are
 * written back unchanged, not shown. Nothing in the app reaches the writer (`writeRedacted` of pdf-aendern).
 *
 * Flipping it: set `REDACTION_RELEASED` to `true` — the only code change. Then remove the one line „In dieser Ausgabe
 * ist das Schwärzen noch in Vorbereitung …“ under „Grenzen“ in `docs/pdf-werkzeug-anleitung.md`, and
 * say it in `CHANGELOG.md`. `release.test.ts` asserts the value, so that the
 * change shows in a test as well.
 */
export const REDACTION_RELEASED = false;

let override: boolean | null = null;

/** Whether „Schwärzen“ can be used now: `REDACTION_RELEASED`, unless a test switched it (`setRedactionReleasedForTests`). */
export const redactionReleased = (): boolean => override ?? REDACTION_RELEASED;

/**
 * For tests only (no part of the app calls it): switch the redaction on (`true`) or off (`false`) regardless of
 * `REDACTION_RELEASED`; `null` goes back to it. The tests of the redaction switch it on explicitly.
 */
export function setRedactionReleasedForTests(on: boolean | null): void {
  override = on;
}
