import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { planView } from '../view/content.js';
import type { PageModel } from '../view/types.js';
import { readLabels, roomsFromLabels } from '../quantities/labels.js';
import { nameSymbol, symbolGroups, symbolCandidates, countPerRoom } from '../quantities/symbols.js';
import { dimensionText, sonnenhofPdf } from './sonnenhof.js';

const FILE = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'beispiele',
  'Grundriss_Sonnenhof_EG_Verwaltung_1-50.pdf',
);

let m: PageModel;
beforeAll(async () => {
  const r = await planView(sonnenhofPdf());
  if (!r.ok) throw new Error(r.fehler);
  m = r.ergebnis;
});

describe('Beispieldatei Grundriss_Sonnenhof_EG_Verwaltung_1-50.pdf', () => {
  it('ist genau das, was der Generator schreibt', () => {
    const isNew = sonnenhofPdf();
    // PLAENE_FIXTURE_SCHREIBEN=1 npx vitest run packages/plaene/src/test-data
    if (process.env.PLAENE_FIXTURE_SCHREIBEN === '1') writeFileSync(FILE, isNew);
    expect(Buffer.from(readFileSync(FILE)).equals(Buffer.from(isNew))).toBe(true);
  });

  it('schreibt Rohbaumaße wie ein CAD-Export: Millimeter hochgestellt, unter 1 m in Zentimetern', () => {
    expect(dimensionText(1.265)).toEqual(['1,26', '5']);
    expect(dimensionText(0.885)).toEqual(['88', '5']);
    expect(dimensionText(0.63)).toEqual(['63', '']);
    expect(dimensionText(1.8)).toEqual(['1,80', '']);
    expect(dimensionText(18.475)).toEqual(['18,47', '5']);
  });

  it('hat die Maße als echte Textläufe, die Millimeter als eigener, kleinerer Lauf darüber', () => {
    const width = m.texte.filter((t) => t.text === '1,26');
    const raised = m.texte.filter((t) => t.text === '5');
    // 5 windows 1,26⁵ wide, the end pier 1,26⁵, and their heights 1,70⁵ carry a „5" too
    expect(width.length).toBe(6);
    expect(m.texte.filter((t) => t.text === '1,70').length).toBe(5);
    const first = width[0];
    const near = raised.find((h) => first && Math.abs(h.y - first.y) < first.groesse && h.x > first.x);
    expect(near && first && near.groesse < first.groesse && near.y > first.y).toBe(true);
    expect(m.texte.filter((t) => t.text === 'BRH 90').length).toBe(6);
  });

  it('die mitgelieferte Fensterregel liest „F 0.21“ mit Leerzeichen nicht — dafür braucht es ein eigenes Muster', () => {
    const l = readLabels(m);
    expect(l.beschriftungen.filter((x) => x.art === 'fenster')).toEqual([]);
    expect(m.texte.filter((t) => /^F 0\.2\d$/.test(t.text)).length).toBe(6);
    // rooms and doors are read with the shipped rules
    const r = roomsFromLabels(l.beschriftungen, l.flaechen);
    expect(r.raeume.map((x) => x.nummer).sort()).toEqual(['0.03', '0.04', '0.05', '0.06']);
    expect(l.beschriftungen.filter((x) => x.art === 'tuer').length).toBe(4);
  });

  it('zählt Bodentanks und Steckdosen je Raum, wenn je eines benannt ist (Legende eingeschlossen)', () => {
    const l = readLabels(m);
    const { raeume: rooms } = roomsFromLabels(l.beschriftungen, l.flaechen);
    const k = symbolCandidates(m);
    const groups = symbolGroups(k);
    const count = groups.map((g) => g.anzahl).sort((a, b) => a - b);
    // 6 Bodentanks + 1 in the legend, 9 Steckdosen + 1 in the legend
    expect(count).toEqual(expect.arrayContaining([7, 10]));
    const bt = groups.find((g) => g.anzahl === 7);
    const one = bt?.kandidaten[0] as string;
    const { gruppe: group } = nameSymbol(groups, one, 'Bodentank');
    const z = countPerRoom(group as NonNullable<typeof group>, k, rooms);
    // The legend's own symbol lies in no room: counted on a line of its own and reported — today
    // nothing knows that it is the legend (a gap the „Beispiel zeigen" concept closes).
    expect(z.zeilen.map((x) => [x.raumnummer, x.anzahl])).toEqual([
      ['0.04', 2],
      ['0.05', 1],
      ['0.06', 3],
      [null, 1],
    ]);
  });
});
