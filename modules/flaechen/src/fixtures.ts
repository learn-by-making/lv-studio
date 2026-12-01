import type { ColumnMapping, Component, Fixture, Room, SourceTable } from '@lv-studio/lv-model';
import { parseDe } from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';

/**
 * Reading a fixture list: what sits in a floor, a wall or a ceiling.
 *
 * The planner's own examples — Bodeneinläufe, Revisionsklappen. They are the
 * other half of „quantities from relations": not a relation between two rooms,
 * but between a room and a thing in one of its components. A floor drain
 * creates work for the floor trade and nothing for the painter, and the
 * component is what says so.
 *
 * The kinds are not an enum. What can sit in a floor is an open list, and an
 * enum would quietly drop whatever is not in it — which is the worst outcome
 * for a list someone sent you.
 */

export const FIXTURE_FIELDS = ['id', 'kind', 'room', 'component', 'count', 'area', 'note'] as const;
export type FixtureField = (typeof FIXTURE_FIELDS)[number];

export const FIXTURE_FIELD_LABEL: Record<FixtureField, string> = {
  id: 'Nummer',
  kind: 'Art',
  room: 'Raum',
  component: 'Bauteil',
  count: 'Anzahl',
  area: 'Fläche',
  note: 'Bemerkung',
};

/**
 * Which component a written word means.
 *
 * Only what is unambiguous. „Decke" is the ceiling, „Boden" the floor — and
 * anything the list writes that matches neither is reported rather than
 * assigned to a default, because the component decides which trade pays.
 */
const COMPONENT_WORDS: { component: Component; words: string[] }[] = [
  { component: 'boden', words: ['boden', 'fußboden', 'fussboden', 'estrich', 'belag'] },
  { component: 'decke', words: ['decke', 'abhangdecke', 'unterdecke'] },
  { component: 'wand', words: ['wand', 'wände', 'waende'] },
];

export function componentOf(written: string): Component | null {
  const needle = written.trim().toLowerCase();
  if (needle === '') return null;
  for (const entry of COMPONENT_WORDS) {
    if (entry.words.some((word) => needle.includes(word))) return entry.component;
  }
  return null;
}

export interface ParsedFixtures {
  fixtures: Fixture[];
  warnings: Warning[];
}

function cellOf(
  row: readonly string[],
  header: readonly string[],
  mapping: readonly ColumnMapping[],
  field: FixtureField,
): string {
  const entry = mapping.find((m) => m.field === field);
  if (!entry) return '';
  const index = header.indexOf(entry.column);
  return index < 0 ? '' : (row[index] ?? '').trim();
}

export function parseFixtures(
  table: SourceTable,
  mapping: readonly ColumnMapping[],
): ParsedFixtures {
  const fixtures: Fixture[] = [];
  const warnings: Warning[] = [];
  const seen = new Set<string>();

  table.rows.forEach((row, index) => {
    const read = (field: FixtureField) => cellOf(row, table.header, mapping, field);

    const written = read('id');
    const base = written === '' ? `E${String(index + 1).padStart(2, '0')}` : written;
    const id = seen.has(base) ? `${base}-${index + 1}` : base;
    seen.add(id);
    seen.add(base);

    const kind = read('kind');
    const room = read('room');
    const component = componentOf(read('component'));

    if (kind === '') {
      warnings.push({
        kind: 'fixtureWithoutKind',
        text: `Einbau ${id} ohne Art`,
        hint: 'Ohne Art lässt sich kein Positionstext bilden — die Zeile wird übergangen.',
      });
      return;
    }
    if (room === '') {
      warnings.push({
        kind: 'fixtureWithoutRoom',
        text: `${kind} ${id} ohne Raum`,
        hint: 'Ohne Raum ist nicht bestimmbar, welchem Belag der Einbau zufällt — die Zeile wird übergangen.',
      });
      return;
    }
    if (component === null) {
      warnings.push({
        kind: 'fixtureWithoutComponent',
        text: `${kind} ${id} in Raum ${room}: Bauteil „${read('component')}" nicht erkannt`,
        hint: 'Boden, Wand oder Decke. Das Bauteil entscheidet, welches Gewerk den Einbau abrechnet — es wird nicht geraten.',
      });
      return;
    }

    // A count the source did not write is one, not zero: the row exists.
    const count = parseDe(read('count'));
    fixtures.push({
      id,
      kind,
      room,
      component,
      count: count == null || count <= 0 ? 1 : Math.round(count),
      area: parseDe(read('area')),
      note: read('note'),
    });
  });

  return { fixtures, warnings };
}

/** Fixtures that a room list does not account for. Reported, never dropped. */
export function reconcileFixtures(rooms: readonly Room[], fixtures: readonly Fixture[]): Warning[] {
  const known = new Set(rooms.map((room) => room.id));
  return fixtures
    .filter((fixture) => !known.has(fixture.room))
    .map((fixture) => ({
      kind: 'fixtureUnknownRoom',
      text: `${fixture.kind} ${fixture.id} verweist auf Raum ${fixture.room}, den die Raumliste nicht kennt`,
      hint: 'Entweder fehlt der Raum in der Raumliste oder die Raumnummer im Einbauverzeichnis ist falsch.',
    }));
}

/** Fixtures in one component of one room. */
export function fixturesIn(
  roomId: string,
  component: Component,
  fixtures: readonly Fixture[],
): Fixture[] {
  return fixtures.filter((fixture) => fixture.room === roomId && fixture.component === component);
}

/** How many of a kind sit in a component across the whole model. */
export function countOf(kind: string, component: Component, fixtures: readonly Fixture[]): number {
  return fixtures
    .filter((fixture) => fixture.component === component && fixture.kind === kind)
    .reduce((sum, fixture) => sum + fixture.count, 0);
}

/** The distinct kinds found in one component, in the order they appeared. */
export function kindsIn(component: Component, fixtures: readonly Fixture[]): string[] {
  const kinds: string[] = [];
  for (const fixture of fixtures) {
    if (fixture.component !== component) continue;
    if (!kinds.includes(fixture.kind)) kinds.push(fixture.kind);
  }
  return kinds;
}
