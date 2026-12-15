/**
 * The sign of „Ergebnis festhalten“ (14 Dec 2026): a pin (Stecknadel) standing upright — its head, a
 * waist, the plate and the needle — in place of the snowflake ❄ of „einfrieren“. Not a lock: the lock stands
 * for a locked phase. Drawn for LV-Studio as the frame's signs are (`apps/frame/src/icons.tsx`): a plain line in
 * a 16 × 16 box, stroke 1.4, in the ink of its place (`currentColor`), never a colour of its own; it takes the
 * size of the text around it (1em), so it stands where a text sign stood (the node's mark, the head of a block's
 * page, the toggle in „Eigenschaften“, the Fahrplan's legend). Hidden from a screen reader: the word beside it
 * or the name of the element around it says „festgehalten“.
 *
 * Like every shared part it writes no class and no colour: `data-pin-sign`.
 */

/** The pin's lines in a 16 × 16 box, for a caller that draws inside its own svg (a stop of the Fahrplan). */
export function PinShape() {
  return (
    <>
      <path d="M5.5 1.75h5M6.5 1.75V6L4 9.25h8L9.5 6V1.75" />
      <path d="M8 9.25v5" />
    </>
  );
}

export function PinSign() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="1em"
      height="1em"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-pin-sign=""
    >
      <PinShape />
    </svg>
  );
}
