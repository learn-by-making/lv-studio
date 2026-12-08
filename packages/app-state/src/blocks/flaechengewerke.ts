import { generate } from '@lv-studio/flaechen';
import type { BuildingOpening, Fixture, Room } from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';
import { fixturesFromListe, listenAt, openingsFromListe, roomsFromListe } from '../liste-read.js';
import { defineBehaviour } from './behaviour.js';

export const flaechengewerkeBehaviour = defineBehaviour('flaechengewerke', {
  appliesRuleValues: true,
  runner: (context) => ({ inputs }) => {
    // The Listen of Räume, Türen and Bauteile on the wire, each read by its own reader (way A);
    // a Liste of another kind is not for this block and is left alone.
    const warnings: Warning[] = [];
    // Every room that arrived, de-duplicated by id: two sources may well describe the same room,
    // and counting it twice would be the kind of silent doubling nobody finds again.
    const seen = new Map<string, Room>();
    for (const liste of listenAt(inputs, 'raeume')) {
      const read = roomsFromListe(liste);
      warnings.push(...read.warnings);
      for (const room of read.rooms) if (!seen.has(room.id)) seen.set(room.id, room);
    }
    const rooms = [...seen.values()];
    if (rooms.length === 0) {
      throw new Error(
        warnings[0]
          ? `Keine Räume gelesen: ${warnings[0].text}`
          : 'Keine Räume angekommen: eine Liste der Art Räume verbinden.',
      );
    }

    // Without doors or fixtures the relation positions simply do not appear — they are never
    // estimated from room data.
    const openings = new Map<string, BuildingOpening>();
    for (const liste of listenAt(inputs, 'tueren')) {
      const read = openingsFromListe(liste);
      warnings.push(...read.warnings);
      for (const item of read.openings) if (!openings.has(item.id)) openings.set(item.id, item);
    }
    const fixtures = new Map<string, Fixture>();
    for (const liste of listenAt(inputs, 'bauteile')) {
      const read = fixturesFromListe(liste);
      warnings.push(...read.warnings);
      for (const item of read.fixtures) if (!fixtures.has(item.id)) fixtures.set(item.id, item);
    }

    const result = generate({
      rooms,
      ...context.settings,
      openings: [...openings.values()],
      fixtures: [...fixtures.values()],
      relationUnits: context.settings.relationUnits,
    });
    return { positions: [warnings.length > 0 ? { ...result, warnings: [...warnings, ...result.warnings] } : result] };
  },
});
