import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { planView } from '../view/content.js';
import type { PageModel } from '../view/types.js';
import { readLabels, roomsFromLabels } from '../quantities/labels.js';
import { OPENINGS, ROOMS, sonnenhofEgPdf, DOORS } from './sonnenhof-eg.js';

const PLAN_EXAMPLES = join(import.meta.dirname, '..', '..', '..', '..', 'beispiele');
const FILE = join(PLAN_EXAMPLES, 'Grundriss_Sonnenhof_EG_1-50_Werkplan.pdf');

/** The EG rows of the Raumliste: number → [NRF, Umfang]. */
function roomList(): Map<string, [number, number]> {
  const text = readFileSync(join(PLAN_EXAMPLES, 'Raumliste_Sonnenhof.csv'), 'utf8').replace(/^﻿/, '');
  const m = new Map<string, [number, number]>();
  for (const line of text.split(/\r?\n/).slice(1)) {
    const z = line.split(';');
    if (z[2] !== 'EG') continue;
    m.set(z[0] as string, [Number((z[3] as string).replace(',', '.')), Number((z[4] as string).replace(',', '.'))]);
  }
  return m;
}

let m: PageModel;
beforeAll(async () => {
  const r = await planView(sonnenhofEgPdf());
  if (!r.ok) throw new Error(r.fehler);
  m = r.ergebnis;
});

describe('Beispieldatei Grundriss_Sonnenhof_EG_1-50_Werkplan.pdf', () => {
  it('ist genau das, was der Generator schreibt', () => {
    const isNew = sonnenhofEgPdf();
    // PLAENE_FIXTURE_SCHREIBEN=1 npx vitest run packages/plaene/src/test-data
    if (process.env.PLAENE_FIXTURE_SCHREIBEN === '1') writeFileSync(FILE, isNew);
    expect(Buffer.from(readFileSync(FILE)).equals(Buffer.from(isNew))).toBe(true);
  });

  it('hat jeden EG-Raum der Raumliste mit genau seiner Fläche und seinem Umfang, dazu 0.20 nur im Plan', () => {
    const list = roomList();
    const inPlan = new Set(ROOMS.map((r) => r.nr));
    expect([...list.keys()].filter((no) => !inPlan.has(no))).toEqual([]);
    expect([...inPlan].filter((no) => !list.has(no))).toEqual(['0.20']);
    for (const r of ROOMS) {
      const target = list.get(r.nr);
      if (!target) continue;
      const b = r.x1 - r.x0;
      const t = r.y1 - r.y0;
      expect([r.nr, Math.round(b * t * 100) / 100]).toEqual([r.nr, target[0]]);
      expect([r.nr, Math.round(2 * (b + t) * 100) / 100]).toEqual([r.nr, target[1]]);
    }
  });

  it('legt keine zwei Räume übereinander, und jede Tür sitzt in einer Wand zwischen ihren zwei Räumen', () => {
    for (const a of ROOMS)
      for (const b of ROOMS) {
        if (a === b) continue;
        const about = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1e-6;
        expect(about ? `${a.nr}/${b.nr}` : '').toBe('');
      }
    expect(DOORS.length).toBe(44);
    for (const t of DOORS) expect(t.a1 - t.a0).toBeCloseTo(t.b, 6);
  });

  it('hält fest, was der heutige Leser daraus macht: verschachtelte Umrisse machen die Stempel mehrdeutig', () => {
    const l = readLabels(m);
    // Every stamp but „0.T1 Treppenhaus" is read as a room stamp (the rule wants digits after the dot) …
    const stamp = l.beschriftungen.filter((x) => x.art === 'raum').map((x) => x.werte.nummer);
    expect(stamp.length).toBe(ROOMS.length - 1);
    expect(stamp.includes('0.T1')).toBe(false);
    // … but a full sheet nests closed paths (sheet border, insulation and masonry outlines, the room):
    // a label in several areas is left unassigned and reported, never guessed. Only 0.17, whose
    // stamp stands outside with a leader, lands in one area. Choosing the innermost area or a
    // room layer is the open step of the PDF tool.
    const r = roomsFromLabels(l.beschriftungen, l.flaechen);
    expect(r.raeume.map((x) => x.nummer)).toEqual(['0.17']);
    expect(l.bericht.some((b) => /liegt in \d+ Flächen/.test(b.text))).toBe(true);
    // the office's window numbers with a space are not read by the shipped rule at all
    expect(l.beschriftungen.filter((x) => x.art === 'fenster')).toEqual([]);
    const windowEntry = OPENINGS.filter((o) => o.art === 'fenster');
    expect(m.texte.filter((t) => /^F 0\.\d\d$/.test(t.text)).length).toBe(windowEntry.length);
    expect(m.texte.filter((t) => /^T0\.\d\d( |$)/.test(t.text)).length).toBe(DOORS.length);
  });

  it('beschriftet Öffnungen wie ein CAD-Export: BRH unter der Höhe, Achsen in Kreisen, Legende und Plankopf', () => {
    expect(m.texte.some((t) => t.text === 'BRH 45')).toBe(true);
    expect(m.texte.some((t) => t.text === 'BRH 90')).toBe(true);
    for (const a of ['1', '6', 'A', 'D']) expect(m.texte.filter((t) => t.text === a).length).toBeGreaterThanOrEqual(2);
    expect(m.texte.some((t) => t.text === 'Plannummer: KSH-5-A-GR-EG-001')).toBe(true);
    expect(m.texte.some((t) => t.text === 'Legende')).toBe(true);
    expect(m.texte.some((t) => t.text === '20 STG 17,5/28')).toBe(true);
  });
});
