import type { TextBlock } from './blocks.js';

/**
 * Putting the preliminary notes together.
 *
 * Placeholders are filled from the project's master data. A placeholder with no
 * value does **not** become an empty string: the line it stands in is dropped
 * instead, because „Auftraggeber:  " on a tender reads as an omission. A
 * placeholder in the middle of a sentence that has no value makes the whole
 * line go — half a sentence is worse than no sentence.
 */

const PLACEHOLDER = /\{([A-Za-zÄÖÜäöüß]+)\}/g;

/** The placeholder names a text uses. */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] as string))];
}

/** Names the text uses that the master data cannot fill. */
export function unknownPlaceholders(text: string, values: Record<string, string>): string[] {
  return placeholdersIn(text).filter((name) => (values[name] ?? '') === '');
}

/**
 * Fill one line, or drop it.
 *
 * `null` means the line had a placeholder nobody could fill. The caller leaves
 * it out rather than printing a gap.
 */
export function renderLine(line: string, values: Record<string, string>): string | null {
  let missing = false;
  const filled = line.replace(PLACEHOLDER, (whole, name: string) => {
    const value = values[name];
    if (value === undefined || value === '') {
      missing = true;
      return whole;
    }
    return value;
  });
  return missing ? null : filled;
}

export function renderText(text: string, values: Record<string, string>): string {
  return text
    .split('\n')
    .map((line) => renderLine(line, values))
    .filter((line): line is string => line !== null)
    .join('\n');
}

export interface RenderedBlock {
  id: string;
  title: string;
  text: string;
  /** Lines dropped because a placeholder had no value. */
  dropped: string[];
}

/** The active blocks of one scope, filled in, in order. */
export function renderBlocks(
  blocks: readonly TextBlock[],
  values: Record<string, string>,
  scope = '',
): RenderedBlock[] {
  return blocks
    .filter((block) => block.active && (block.scope === '' || block.scope === scope))
    .map((block) => {
      const dropped = block.text
        .split('\n')
        .filter((line) => line.trim() !== '' && renderLine(line, values) === null);
      return {
        id: block.id,
        title: renderLine(block.title, values) ?? block.title,
        text: renderText(block.text, values),
        dropped,
      };
    })
    .filter((block) => block.text.trim() !== '');
}

/** The whole preliminary notes as plain text, for the `text` port. */
export function notesText(
  blocks: readonly TextBlock[],
  values: Record<string, string>,
  scope = '',
): string {
  return renderBlocks(blocks, values, scope)
    .map((block) => `${block.title}\n${block.text}`)
    .join('\n\n');
}
