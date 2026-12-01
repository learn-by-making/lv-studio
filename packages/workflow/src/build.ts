/**
 * There is one build, `lv-studio.html`, and everything is in it (decision 0065, 06.11.2026):
 * LV-Studio is AGPL-3.0-or-later. The channel mechanism of 0049 (free build and Plus build, lists of
 * locked blocks and tools) was inert since then and is removed (Nachtsitzung 06./07.11.2026).
 *
 * Experimental blocks are not gated here: the AI blocks are `maturity: 'experimental'`, off until a
 * planner places one in a workflow (0038), and without a configured local model the chat only has
 * the rule stand-in.
 */

/** The name shown for the build, e.g. in the info view. */
export function buildName(): string {
  return 'LV-Studio';
}
