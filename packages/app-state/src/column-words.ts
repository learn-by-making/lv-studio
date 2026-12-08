import type { ColumnMapping } from '@lv-studio/lv-model';

/*
 * The heading words of the door and fixture lists. A leaf of its own, so the reader of a Liste
 * (`liste-read.ts`, used by the behaviour records) takes them without a cycle through `kette.ts`.
 */

export const DOOR_WORDS: Record<string, RegExp> = {
  id: /t(ü|ue)r.?(nr|nummer)|^nr\.?$|nummer|^id$/i,
  width: /breite|width/i,
  height: /h(ö|oe)he|height/i,
  roomFrom: /^von|from/i,
  roomTo: /^nach|^to\b|zu raum/i,
  type: /^typ|t(ü|ue)rtyp|^type/i,
  kind: /^art|kind/i,
  wallThickness: /wand(st(ä|ae)rke|dicke)/i,
  frame: /zarge/i,
};

export const FIXTURE_WORDS: Record<string, RegExp> = {
  id: /nr|nummer|^id$/i,
  kind: /^art|bezeichnung|kind/i,
  room: /raum|room/i,
  component: /bauteil|component/i,
  count: /anzahl|stk|count/i,
  area: /fl(ä|ae)che|area/i,
  note: /bemerkung|hinweis|note/i,
};

/**
 * A proposal from the headings, every match marked `low`: the planner confirms.
 * Only the room list has a real detector in `@lv-studio/import`.
 */
export function columnsProposal(
  header: readonly string[],
  fields: readonly string[],
  words: Record<string, RegExp>,
): ColumnMapping[] {
  const taken = new Set<string>();
  return header.map((column) => {
    const field = fields.find((f) => !taken.has(f) && words[f]?.test(column.trim()));
    if (field) taken.add(field);
    return { column, field: field ?? '', confidence: field ? ('low' as const) : ('none' as const) };
  });
}
