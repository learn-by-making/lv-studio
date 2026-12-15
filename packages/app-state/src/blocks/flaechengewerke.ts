import { generate, TRADES, type TradeKey } from '@lv-studio/flaechen';
import type { BuildingOpening, Fixture, Room } from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';
import { fixturesFromListe, listenAt, openingsFromListe, roomsFromListe } from '../liste-read.js';
import { defineBehaviour } from './behaviour.js';

/**
 * The Gewerke a block calculates for, from its property „Gewerk“ (config `gewerk`: the German name of
 * one Gewerk, „Bodenbeläge“, or a list of them). Absent: every Gewerk, as before. A name the module does
 * not know is refused with the names it knows, never guessed.
 */
function tradesOf(config: Readonly<Record<string, unknown>>): TradeKey[] | undefined {
  const raw = config.gewerk;
  if (raw === undefined || raw === null || raw === '') return undefined;
  const names = (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  return names.map((name) => {
    const trade = TRADES.find((t) => t.label.toLowerCase() === name.trim().toLowerCase());
    if (!trade) throw new Error(`Das Gewerk „${name}“ kennt Flächengewerke nicht (${TRADES.map((t) => t.label).join(', ')}).`);
    return trade.key;
  });
}

export const flaechengewerkeBehaviour = defineBehaviour('flaechengewerke', {
  appliesRuleValues: true,
  // The delivered Gewerke of the module, by the names `tradesOf` reads (NE16.10).
  gewerke: () => TRADES.map((t) => t.label),
  runner: (context) => ({ instance, inputs }) => {
    const trades = tradesOf(instance.config);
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
      ...(trades ? { trades } : {}),
    });
    return { positions: [warnings.length > 0 ? { ...result, warnings: [...warnings, ...result.warnings] } : result] };
  },
});
