import { type BlockInstance, type Connection, FAMILIES, type PortKind, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { type NetMap, netLayout, netLinesOf } from './net-layout.js';
import { addTrack, createStack } from './stack.js';
import type { Track } from './types.js';

/** A Spur that is not the LV-Erstellung, with a flat graph like the draft „Netz fein“: lines into one LVZ, files out. */
function draftTrack(blocks: [string, string][], wires: [string, string, PortKind, PortKind?][]): Track {
  const now = '2026-11-28T08:00:00.000Z';
  const s = createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag'], now });
  const r = addTrack(s, { phase: 'vergabe', trade: 'bodenbelag' }, { now });
  if (!r.ok) throw new Error(r.reason);
  const track = r.stack.tracks.find((t) => t.id === 'bodenbelag/vergabe') as Track;
  const workflow: Workflow = {
    id: track.workflow.id,
    name: 'Entwurf',
    blocks: blocks.map(([id, definition]): BlockInstance => ({ id, definition, config: {} })),
    connections: wires.map(([from, to, fromPort, toPort]): Connection => ({ from, to, fromPort, toPort: toPort ?? fromPort })),
  };
  return { ...track, workflow };
}

const DRAFT = () =>
  draftTrack(
    [
      ['raumliste', 'raumliste'],
      ['tuerliste', 'tuerliste'],
      ['flaechengewerke', 'flaechengewerke'],
      ['gaeb-tabelle', 'gaeb-tabelle'],
      ['uebernehmen-bewerten', 'uebernehmen-bewerten'],
      ['vorbemerkungen', 'vorbemerkungen'],
      ['lv', 'lv'],
      ['lv-qualitaet', 'lv-qualitaet'],
      ['tabelle-gaeb', 'tabelle-gaeb'],
      ['pdf-schreiben', 'pdf-schreiben'],
    ],
    [
      ['raumliste', 'flaechengewerke', 'rooms'],
      ['tuerliste', 'flaechengewerke', 'list'],
      ['flaechengewerke', 'lv', 'positions'],
      ['gaeb-tabelle', 'uebernehmen-bewerten', 'lv'],
      ['uebernehmen-bewerten', 'lv', 'positions'],
      ['vorbemerkungen', 'lv', 'text'],
      ['lv', 'lv-qualitaet', 'lv'],
      ['lv', 'tabelle-gaeb', 'lv'],
      ['lv', 'pdf-schreiben', 'lv'],
    ],
  );

const stop = (m: NetMap, rid: string) => {
  const s = m.stops.find((x) => x.rid === rid);
  if (!s) throw new Error(`no stop ${rid}`);
  return s;
};

/** Every way runs at right angles: each step changes x or y, never both. */
function rightAngled(m: NetMap): boolean {
  return m.segments.every((g) => g.points.every((p, i) => i === 0 || p.x === g.points[i - 1]?.x || p.y === g.points[i - 1]?.y));
}

describe('the Fahrplan after „Netz fein“: a reduced node graph around the LVZ', () => {
  it('the LVZ is one long stop; each line arrives at it on its own height', () => {
    const m = netLayout(DRAFT());
    const lv = stop(m, 'lv');
    expect(lv.kind).toBe('kapsel');
    expect(lv.main).toBe(true);
    const into = m.segments.filter((g) => g.to === 'lv');
    expect(into.length).toBe(3);
    const heights = into.map((g) => g.points.at(-1)?.y);
    expect(new Set(heights).size).toBe(3);
    for (const y of heights) {
      expect(y).toBeGreaterThanOrEqual(lv.row);
      expect(y).toBeLessThanOrEqual(lv.rowEnd);
    }
    expect(rightAngled(m)).toBe(true);
  });

  it('sources left, steps between, outputs as branches right of the capsule, each on its own row', () => {
    const m = netLayout(DRAFT());
    const lv = stop(m, 'lv');
    for (const id of ['raumliste', 'tuerliste', 'gaeb-tabelle']) expect(stop(m, id).kind).toBe('eingang');
    expect(stop(m, 'raumliste').column).toBeLessThan(stop(m, 'flaechengewerke').column);
    expect(stop(m, 'flaechengewerke').column).toBeLessThan(lv.column);
    // A source stands next to what it feeds, not at the far left.
    expect(stop(m, 'vorbemerkungen').column).toBe(lv.column - 1);
    const out = ['lv-qualitaet', 'tabelle-gaeb', 'pdf-schreiben'].map((id) => stop(m, id));
    for (const o of out) {
      expect(o.column).toBe(lv.column + 1);
      expect(o.row).toBeGreaterThanOrEqual(lv.row);
      expect(o.row).toBeLessThanOrEqual(lv.rowEnd);
    }
    expect(new Set(out.map((o) => o.row)).size).toBe(3);
    expect(stop(m, 'tabelle-gaeb').kind).toBe('ausgabe');
    // Two lines into one step: the step sits on the first one's row, the second bends in.
    expect(stop(m, 'flaechengewerke').row).toBe(stop(m, 'raumliste').row);
    const bend = m.segments.find((g) => g.from === 'tuerliste');
    expect(bend?.points.length).toBe(4);
    // No two stops on one place, and none inside a capsule.
    const cells = m.stops.filter((s) => s.kind !== 'kapsel').map((s) => `${s.column}:${s.row}`);
    expect(new Set(cells).size).toBe(cells.length);
    expect(m.stops.some((s) => s.kind !== 'kapsel' && s.column === lv.column && s.row >= lv.row && s.row <= lv.rowEnd)).toBe(false);
  });

  it('lines by family: the family of the output a line comes from, its three letters on a plaque where it starts', () => {
    const m = netLayout(DRAFT());
    expect([stop(m, 'raumliste').line, stop(m, 'raumliste').plaque]).toEqual(['ELM', 'before']);
    expect([stop(m, 'tuerliste').line, stop(m, 'tuerliste').plaque]).toEqual(['ELM', 'before']);
    // An LV brought in is an LV from the start, the same family as behind the capsule.
    expect([stop(m, 'gaeb-tabelle').line, stop(m, 'gaeb-tabelle').plaque]).toEqual(['LV', 'before']);
    expect([stop(m, 'uebernehmen-bewerten').line, stop(m, 'uebernehmen-bewerten').plaque]).toEqual(['POS', 'after']);
    expect([stop(m, 'vorbemerkungen').line, stop(m, 'vorbemerkungen').plaque]).toEqual(['TXT', 'before']);
    // After a join one line runs on, in the family of what the step gives: a new plaque where it changes.
    expect([stop(m, 'flaechengewerke').line, stop(m, 'flaechengewerke').plaque]).toEqual(['POS', 'after']);
    for (const g of m.segments.filter((x) => x.from === 'lv')) expect(g.line).toBe('LV');
    expect(stop(m, 'lv').plaque).toBeNull();
    // No category of its own: every line is one of the 14 families.
    for (const g of m.segments) expect(FAMILIES.map((f) => f.code)).toContain(g.line);
  });

  it('the legend lists only the families the open Workflow uses, in the order of the families', () => {
    expect(netLinesOf(netLayout(DRAFT()))).toEqual(['ELM', 'POS', 'TXT', 'LV']);
  });

  it('files: in at a source, out at the capsule of the main LV, dashed while an output is not written', () => {
    const m = netLayout(DRAFT());
    expect(stop(m, 'raumliste').file).toBe('in');
    expect(stop(m, 'lv').file).toBe('out');
    expect(stop(m, 'tabelle-gaeb').file).toBe('unwritten');
    expect(stop(m, 'flaechengewerke').file).toBeNull();
  });

  it('signs: ! not current, ● a new Stand not gone on, ✎ by hand; a way out of either is dotted', () => {
    const m = netLayout(DRAFT(), { changed: new Set(['flaechengewerke', 'lv', 'tabelle-gaeb']), hand: new Set(['lv']) });
    expect(stop(m, 'flaechengewerke').stale).toBe(true);
    expect(stop(m, 'flaechengewerke').state).toBe('veraltet');
    expect(stop(m, 'raumliste').fresh).toBe(true);
    expect(stop(m, 'raumliste').stale).toBe(false);
    expect(stop(m, 'gaeb-tabelle').fresh).toBe(false);
    expect(stop(m, 'lv').hand).toBe(true);
    const dotted = m.segments.filter((g) => g.stale).map((g) => `${g.from}>${g.to}`);
    expect(dotted).toContain('raumliste>flaechengewerke');
    expect(dotted).toContain('flaechengewerke>lv');
    expect(dotted).not.toContain('gaeb-tabelle>uebernehmen-bewerten');
    // Without marks the remembered state counts.
    expect(netLayout(DRAFT()).stops.some((s) => s.stale || s.fresh || s.hand)).toBe(false);
  });

  it('an empty Spur is an empty map', () => {
    const m = netLayout(draftTrack([], []));
    expect(m).toEqual({ stops: [], segments: [], columns: 0, rows: 0 });
  });
});

describe('the LV-Erstellung of a new project: Workflow nodes opened up', () => {
  it('stops are keyed by node and block; nothing is lost and every stop has a place', () => {
    const now = '2026-11-28T08:00:00.000Z';
    const s = createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag'], now });
    const track = s.tracks.find((t) => t.id === 'bodenbelag/lv-erstellung') as Track;
    const m = netLayout(track);
    expect(m.stops.length).toBeGreaterThan(0);
    expect(m.stops.every((x) => x.node !== null && x.rid === `${x.node}/${x.block}`)).toBe(true);
    expect(new Set(m.stops.map((x) => x.rid)).size).toBe(m.stops.length);
    expect(rightAngled(m)).toBe(true);
    expect(m.rows).toBeGreaterThan(0);
  });
});
