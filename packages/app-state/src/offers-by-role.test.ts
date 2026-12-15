import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import type { BidComparison } from '@lv-studio/rueckimport';
import { type Bundle, plugRoleOf, withPlugRole } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { lvVergleichBehaviour } from './blocks/lv-vergleich.js';
import { preiseLesenBehaviour } from './blocks/preise-lesen.js';
import { preisspiegelBehaviour } from './blocks/preisspiegel.js';
import { readGaebLv } from './gaeb-read.js';
import type { BidComparisonPayload } from './module-results.js';
import type { PricesReadPayload } from './runners.js';

/**
 * NE14.3: „Preise lesen“ and the Preisspiegel take the tendered LV and the offers by the Rolle of their plug
 * at IN — the three fictional offers of Lindenhof (13–15, X84). A missing price stays empty, every price says
 * its offer, a position an offer does not hold is said.
 */

const LINDENHOF = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const offerFile = (n: string) => {
  const name = readdirSync(LINDENHOF).find((f) => f.startsWith(`${n}_Angebot`)) as string;
  return { name, inhalt: readFileSync(join(LINDENHOF, name), 'utf8') };
};
const [NORD, SUED, WEST] = ['13', '14', '15'].map(offerFile) as [ReturnType<typeof offerFile>, ReturnType<typeof offerFile>, ReturnType<typeof offerFile>];

/** The tendered LV: Nord's offer read as an LV, without its prices — as the planner's X83 would be. */
function tendered(): Record<string, unknown> {
  const lv = readGaebLv({ name: 'LV_Bodenbelag_erfunden.X83', inhalt: NORD.inhalt });
  return withPlugRole([{ ...lv, positions: lv.positions.map((p) => ({ ...p, unitPrice: null })) }], 'ausschreibung')[0] as Record<string, unknown>;
}

/** An offer at IN: the LV read from its file, with the plug's Rolle (or none). */
const atIn = (file: { name: string; inhalt: string }, role: 'angebot' | null = 'angebot') => {
  const lv = readGaebLv(file);
  return role ? withPlugRole([lv], role)[0] : lv;
};

/** West's offer without its last position: an offer that does not hold every position. */
function withoutLast(file: { name: string; inhalt: string }) {
  const at = file.inhalt.lastIndexOf('<Item ');
  const end = file.inhalt.indexOf('</Item>', at) + '</Item>'.length;
  return { name: file.name, inhalt: file.inhalt.slice(0, at) + file.inhalt.slice(end) };
}

const context = { fileList: () => [], state: () => ({ assignments: [], priceDatabase: { eintraege: [] } }), existing: [], existingTitles: [] } as never;

async function mirror(inputs: Bundle, config: Record<string, unknown> = {}): Promise<BidComparison> {
  const run = preisspiegelBehaviour.runner?.(context);
  if (!run) throw new Error('kein Runner');
  const out = await run({ instance: { id: 'preisspiegel', definition: 'preisspiegel', config: { referenz: false, ...config } }, inputs });
  const payload = out.prices?.[0] as BidComparisonPayload | undefined;
  if (!payload) throw new Error('kein Preisspiegel');
  return payload.spiegel;
}

describe('the Preisspiegel by Rolle', () => {
  it('two offers: each bidder its prices, the file each came from, the tendered LV without an offer’s price', async () => {
    const s = await mirror({ lv: [tendered(), atIn(NORD), atIn(SUED)] });
    expect(s.bieter).toEqual(['Bodenbau Nord (fiktiv)', 'Belag & Boden Süd (fiktiv)']);
    expect(s.dateien).toEqual([NORD.name, SUED.name]);
    expect(s.zeilen.length).toBe(17);
    expect(s.zeilen.every((z) => z.schaetzpreis === null)).toBe(true);
    expect(s.zeilen.every((z) => z.eps.length === 2)).toBe(true);
  });

  it('three offers, one without a position: its price is empty, never 0, and the position is said', async () => {
    const s = await mirror({ lv: [tendered(), atIn(NORD), atIn(SUED), atIn(withoutLast(WEST))] });
    expect(s.bieter).toHaveLength(3);
    const last = s.zeilen.at(-1);
    expect(last?.eps[2]).toBeNull();
    expect(last?.eps.slice(0, 2).every((e) => typeof e === 'number')).toBe(true);
    expect(last?.hinweise).toContain('Estrich West (fiktiv): Position nicht im Angebot — ohne Preis, nicht als 0.');
    expect(s.bericht.some((m) => m.text.startsWith('Estrich West (fiktiv): 1 Position(en) des eigenen LV nicht im Angebot'))).toBe(true);
    expect(s.zeilen.slice(0, -1).every((z) => z.eps.every((e) => e !== null))).toBe(true);
  });

  it('the planner’s name for a file wins over the name in the X84', async () => {
    const s = await mirror({ lv: [tendered(), atIn(NORD), atIn(SUED)] }, { bieter: { [SUED.name]: 'Bieter Süd' } });
    expect(s.bieter).toEqual(['Bodenbau Nord (fiktiv)', 'Bieter Süd']);
  });

  it('a file without a Rolle is not read as an offer; it is said, with where to set the Rolle', async () => {
    const s = await mirror({ lv: [tendered(), atIn(NORD), atIn(SUED, null)] });
    expect(s.bieter).toEqual(['Bodenbau Nord (fiktiv)']);
    expect(s.bericht.map((m) => m.text)).toContain(
      `„${SUED.name}“ kam mit der Verwendung Standard an und wird nicht gelesen. Die Verwendung wird an IN gesetzt: „Eigenschaften“ von IN, bei den Steckern.`,
    );
  });

  it('no offer at all: the block says so in words and does not run', async () => {
    await expect(mirror({ lv: [tendered(), atIn(NORD, null)] })).rejects.toThrow(/Kein Angebot angekommen.*mit der Verwendung Standard/);
  });
});

describe('the LV-Vergleich by Rolle', () => {
  it('the LV whose plug has the Rolle Vergleich stands on the right, whatever order the wires have', async () => {
    const run = lvVergleichBehaviour.runner?.(context);
    if (!run) throw new Error('kein Runner');
    const out = await run({
      instance: { id: 'lv-vergleich', definition: 'lv-vergleich', config: {} },
      inputs: { lv: [withPlugRole([readGaebLv(SUED)], 'vergleich')[0], readGaebLv(NORD)] },
    });
    const v = (out.findings?.[0] as { vergleich: { left: string; right: string } } | undefined)?.vergleich;
    expect([v?.left, v?.right]).toEqual([NORD.name, SUED.name]);
  });
});

describe('„Preise lesen“ by Rolle, then the Preisspiegel', () => {
  it('reads each offer as its own prices with file and bidder, passes the tendered LV on unchanged, and the Preisspiegel takes them', async () => {
    const read = preiseLesenBehaviour.runner?.(context);
    if (!read) throw new Error('kein Runner');
    const t = tendered();
    const out = await read({ instance: { id: 'preise-lesen', definition: 'preise-lesen', config: {} }, inputs: { lv: [t, atIn(NORD), atIn(withoutLast(WEST))] } });
    const prices = out.prices as PricesReadPayload[];
    expect(prices.map((p) => [p.datei, p.preise[0]?.bieter, p.plugRole])).toEqual([
      [NORD.name, 'Bodenbau Nord (fiktiv)', 'angebot'],
      [WEST.name, 'Estrich West (fiktiv)', 'angebot'],
    ]);
    expect(prices[1]?.preise).toHaveLength(16);
    // The tendered LV goes on as it came: no offer's price in it, its Rolle with it.
    expect(out.lv).toEqual([t]);
    expect(plugRoleOf(out.lv?.[0])).toBe('ausschreibung');
    const s = await mirror({ lv: out.lv ?? [], prices: out.prices ?? [] });
    expect(s.bieter).toEqual(['Bodenbau Nord (fiktiv)', 'Estrich West (fiktiv)']);
    expect(s.zeilen.at(-1)?.eps).toEqual([expect.any(Number), null]);
  });

  it('without an offer it works as before: a plug without a Rolle brings the LV whose empty prices it fills', async () => {
    const read = preiseLesenBehaviour.runner?.({ ...(context as object), fileList: () => [] } as never);
    if (!read) throw new Error('kein Runner');
    await expect(read({ instance: { id: 'preise-lesen', definition: 'preise-lesen', config: {} }, inputs: { lv: [atIn(NORD, null)] } })).rejects.toThrow(
      /weder ein Angebot am Eingang.*mit der Verwendung Standard/,
    );
  });
});
