/**
 * There is one build, `lv-studio.html`, and everything is in it: LV-Studio is AGPL-3.0-or-later,
 * so no block and no tool is locked.
 *
 * Experimental blocks are not gated here: the AI blocks are experimental, off until a
 * planner places one in a workflow, and without a configured local model the chat only has
 * the rule stand-in.
 */

/** The name shown for the build, e.g. in the info view. */
export function buildName(): string {
  return 'LV-Studio';
}
