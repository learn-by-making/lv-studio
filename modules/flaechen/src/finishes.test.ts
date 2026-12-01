import { describe, expect, it } from 'vitest';
import { DEMO_MAPPING, demoTableV1 } from './demo.js';
import { readFinish, resolveFinishes } from './finishes.js';
import { generate } from './generate.js';
import { parseRooms } from './rooms.js';
import { defaultRules } from './rules.js';
import { defaultPrices, defaultTemplates } from './templates.js';

const demoRooms = () => parseRooms(demoTableV1, DEMO_MAPPING).rooms;

describe('reading a finish word out of a description', () => {
  it('matches exactly, up to case and whitespace', () => {
    expect(readFinish('finishFloor', '  linoleum ')).toEqual({ kind: 'exact', word: 'Linoleum' });
  });

  it('reads one contained word and says which', () => {
    expect(readFinish('finishFloor', 'Linoleum 2,5 mm, Farbe nach Bemusterung')).toEqual({
      kind: 'contained',
      word: 'Linoleum',
    });
    expect(readFinish('finishSkirting', 'Holzsockelleiste')).toEqual({
      kind: 'contained',
      word: 'Holz',
    });
  });

  it('reports two candidates instead of choosing one', () => {
    expect(readFinish('finishFloor', 'Estrich mit Teppich')).toEqual({
      kind: 'ambiguous',
      candidates: ['Estrich', 'Teppich'],
    });
  });

  it('reads only the vocabulary of the field', () => {
    // „Anstrich" is a wall word; on the floor it is unknown, not a match.
    expect(readFinish('finishFloor', 'Anstrich')).toEqual({ kind: 'unknown' });
    expect(readFinish('finishFloor', '—')).toEqual({ kind: 'empty' });
  });

  it('reports an ambiguous finish with its rooms and leaves it out', () => {
    const [room] = demoRooms();
    if (!room) throw new Error('kein Demoraum');
    const rooms = [
      { ...room, id: 'A', finishFloor: 'Estrich mit Teppich' },
      { ...room, id: 'B', finishFloor: 'Parkett Eiche' },
    ];
    const resolved = resolveFinishes(rooms);
    expect(resolved.warnings.map((w) => w.text)).toEqual([
      'Belag „Estrich mit Teppich" in 1 Raum: passt zu Estrich und Teppich — nicht zugeordnet, nicht ausgeschrieben',
      'Belag „Parkett Eiche" in 1 Raum: keine Positionsvorlage — nicht ausgeschrieben',
    ]);
    const result = generate({
      rooms,
      rules: defaultRules(),
      prices: defaultPrices(),
      templates: defaultTemplates(),
    });
    expect(result.proposals.some((p) => p.key === 'flaechen:carpet')).toBe(false);
    // The planner's room list is not rewritten.
    expect(rooms[0]?.finishFloor).toBe('Estrich mit Teppich');
  });

  it('each warning says what it asks of the planner by a field: a reading is information, no template is a missing value, an ambiguous word is a task', () => {
    const [room] = demoRooms();
    if (!room) throw new Error('kein Demoraum');
    const rooms = [
      { ...room, id: 'A', finishFloor: 'Estrich mit Teppich' },
      { ...room, id: 'B', finishFloor: 'Parkett Eiche' },
      { ...room, id: 'C', finishFloor: 'Teppichboden, Nadelvlies' },
    ];
    const roles = Object.fromEntries(resolveFinishes(rooms).warnings.map((w) => [w.kind, [w.role, w.missing]]));
    expect(roles).toEqual({
      finishAmbiguous: [undefined, undefined],
      finishUnknown: ['fehlt', 'vorlage'],
      finishRecognised: ['information', undefined],
    });
    const result = generate({ rooms, rules: defaultRules(), prices: Object.fromEntries(Object.keys(defaultPrices()).map((k) => [k, null])) as unknown as ReturnType<typeof defaultPrices>, templates: defaultTemplates() });
    expect(result.warnings.find((w) => w.kind === 'price')).toMatchObject({ role: 'fehlt', missing: 'preis' });
  });

  it('changes nothing for a room list written in the vocabulary', () => {
    const resolved = resolveFinishes(demoRooms());
    expect(resolved.recognitions).toEqual([]);
    expect(resolved.warnings.filter((w) => w.kind !== 'finishUnknown')).toEqual([]);
  });
});
