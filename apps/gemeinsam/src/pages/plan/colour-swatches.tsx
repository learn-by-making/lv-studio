/**
 * A marking's colour chosen by swatches instead of words (the maintainer, 14 Dec 2026): „Standard“ and the page's
 * palette (`MARK_COLOURS`), each a small rectangle in that very colour. Used where a colour was a list of names: the
 * options row at the tool, a row of „Markierungen“, „Eigenschaften“. Only the presentation changes: the same names, the
 * same session calls.
 *
 * Never by colour alone: each swatch is a radio of a `radiogroup` whose accessible name and tooltip are the colour's
 * word („Tinte“, `texts.planviewer.colourWord`); the chosen one is `aria-checked` and drawn with a frame (a line, not a
 * hue). The keys of a radio group: one stop in the tab order (the chosen swatch), the arrows choose the next or the
 * previous, Home and End the first and the last; the keys stay here (a row of the list around does not move on them).
 *
 * The colour itself is the plan's: the fill carries `data-plan-colour` (the page's day tokens the evening keeps, as a
 * marking on the plan), „Standard“ none (the layout's colour of markings). A shared part: no class, no colour, no word
 * of its own (`data-plan-swatches`, `data-plan-swatch` with its name, `data-plan-swatch-fill`).
 */
import { MARK_COLOURS, type MarkColour } from '@lv-studio/plaene';
import type { KeyboardEvent } from 'react';
import type { Data } from '../../controls/design.js';
import { useDesign } from '../../controls/design-core.js';

/** „Standard“ (none of its own: the layout's colour of markings), then the palette. */
export const SWATCH_CHOICES = ['standard', ...MARK_COLOURS] as const;
type Choice = (typeof SWATCH_CHOICES)[number];

export interface ColourSwatchesProps {
  /** The group's accessible name („Farbe von Fläche 1“). */
  label: string;
  /** The colour now; `null` is „Standard“. */
  value: MarkColour | null;
  onChoose: (colour: MarkColour | null) => void;
  /** A tooltip for the whole group (what the choice does), beside each swatch's own word. */
  tip?: string;
  data?: Data;
}

export function ColourSwatches({ label, value, onChoose, tip, data }: ColourSwatchesProps) {
  const { texts } = useDesign();
  const words = texts.planviewer.colourWord;
  const now: Choice = value ?? 'standard';
  const choose = (c: Choice) => onChoose(c === 'standard' ? null : c);
  const keys = (e: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const last = SWATCH_CHOICES.length - 1;
    const to =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at === last ? 0 : at + 1) : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at === 0 ? last : at - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
    if (to !== null) {
      e.preventDefault();
      e.stopPropagation();
      choose(SWATCH_CHOICES[to] as Choice);
      (e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus();
      return;
    }
    // Enter and Space are the swatch's own (a row around would take them for itself)
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  };
  return (
    <span role="radiogroup" aria-label={label} title={tip} data-plan-swatches="" {...data}>
      {SWATCH_CHOICES.map((c, i) => {
        const chosen = c === now;
        const word = words[c] ?? c;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-label={word}
            title={word}
            tabIndex={chosen ? 0 : -1}
            data-plan-swatch={c}
            onClick={(e) => {
              e.stopPropagation();
              choose(c);
            }}
            onKeyDown={(e) => keys(e, i)}
          >
            <span data-plan-swatch-fill="" data-plan-colour={c === 'standard' ? undefined : c} aria-hidden="true" />
          </button>
        );
      })}
    </span>
  );
}
