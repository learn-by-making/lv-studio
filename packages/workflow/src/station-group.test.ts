import { describe, expect, it } from 'vitest';
import { AI_BLOCK_IDS } from './ai-blocks.js';
import { BLOCKS, type BlockDefinition, blockById, shippedBlock } from './catalogue.js';
import { setExtraCatalogue } from './extra-blocks.js';
import { WORK_BLOCKS } from './families.js';
import { WORKFLOW_NODES } from './blocks/index.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import {
  STATION_GROUP_LABEL,
  STATION_GROUP_OPEN,
  STATION_GROUPS,
  type StationGroupSubject,
  stationGroupByRule,
  stationGroupOf,
} from './station-group.js';

/** The station group of a block. */

/** The shipped blocks that override the rule, each once (OUT is in `BLOCKS` and in `WORKFLOW_NODES`). */
const overridden = [...new Map([...BLOCKS, ...WORKFLOW_NODES].map((b) => [b.id, b])).values()].filter((b) => b.stationGroup);

describe('station group of a block', () => {
  it('has four groups in a fixed order with German labels', () => {
    expect(STATION_GROUPS).toEqual(['eingang', 'uebersetzt', 'arbeit', 'ausgabe']);
    expect(STATION_GROUPS.map((g) => STATION_GROUP_LABEL[g])).toEqual(['Eingang', 'übersetzt', 'Arbeit', 'Ausgabe']);
  });

  it('every catalogue block has a group or an explicit null', () => {
    const withoutAnswer = BLOCKS.filter((b) => {
      const g = stationGroupOf(b);
      if (g === null) return b.stationGroup?.group !== null && b.id !== OUTPUT_NODE_ID && b.id !== INPUT_NODE_ID;
      return !STATION_GROUPS.includes(g);
    }).map((b) => b.id);
    expect(withoutAnswer).toEqual([]);
  });

  it('gives the same answer for the definition and for its type id', () => {
    const differ = BLOCKS.filter((b) => stationGroupOf(b) !== stationGroupOf(b.id)).map((b) => b.id);
    expect(differ).toEqual([]);
  });

  it('follows the rule: Arbeitsbaustein, then Ausgabe, then source, else übersetzt', () => {
    for (const id of WORK_BLOCKS) expect(stationGroupOf(id), id).toBe('arbeit');
    expect(stationGroupOf('lv-ausgeben')).toBe('ausgabe');
    expect(stationGroupOf('bericht-schreiben')).toBe('ausgabe');
    expect(stationGroupOf('liste')).toBe('eingang');
    expect(stationGroupOf('gaeb-tabelle')).toBe('eingang');
    // „Herstellertexte neutralisieren“ (KA2.5) holds its texts but also takes text in and works on
    // it: by the rule it is übersetzt, as Neutralisieren was, no longer an Eingang.
    expect(stationGroupOf('herstellertexte-neutralisieren')).toBe('uebersetzt');
    expect(stationGroupOf('flaechengewerke')).toBe('uebersetzt');
    expect(stationGroupOf('mengencheck')).toBe('uebersetzt');
    expect(stationGroupOf('vergabeterminplan')).toBe('uebersetzt');
  });

  it('applies the override of the definition where the rule is wrong', () => {
    expect(stationGroupOf('termine-lesen')).toBe('eingang');
    expect(stationGroupOf('baustelleneinrichtung')).toBe('uebersetzt');
    expect(stationGroupOf('vorbemerkungen')).toBe('arbeit');
    expect(stationGroupOf('ki-lokal')).toBeNull();
    // An AI block has no group only through its override: the rule alone would give it one.
    for (const id of AI_BLOCK_IDS) {
      expect(stationGroupOf(id), id).toBeNull();
      expect(stationGroupByRule({ id, inputs: [], outputs: [] }), id).not.toBeNull();
    }
  });

  it('has no dead overrides: each sits on a catalogue block, gives a reason and changes the rule', () => {
    const dead = overridden.filter((b) => {
      const o = b.stationGroup;
      if (!o || !BLOCKS.some((c) => c === b) || o.reason.trim() === '') return true;
      return stationGroupByRule(b) === o.group;
    });
    expect(dead.map((b) => b.id)).toEqual([]);
  });

  it('overrides the rule on exactly these blocks, and a bare copy from a caller keeps the override', () => {
    expect(overridden.map((b) => b.id).sort()).toEqual([
      'aufmassvorlage',
      'baustelleneinrichtung',
      'bauteilvorgaben',
      'claude-mcp',
      'eigene-regeln',
      'einarbeiten',
      'ifc-ansicht',
      'ki-lokal',
      'ki-winzig',
      'langdock',
      'mengen-aus-pdf',
      'plan-ansicht-pdf',
      'preise-lesen',
      'projektbeschreibung',
      'schaetzpreise',
      'stundenlohn',
      'termine-lesen',
      'vorbemerkungen',
    ]);
    // The override is read by id from the shipped definition, never from the object passed in.
    for (const b of overridden) {
      expect(stationGroupOf({ id: b.id, inputs: [], outputs: [] }), b.id).toBe(b.stationGroup?.group);
      expect(stationGroupOf(b.id), b.id).toBe(b.stationGroup?.group);
    }
  });

  it('an own block cannot claim an override, and an inherited name has none', () => {
    const own = { id: 'eigen:daemmung@1', name: 'Dämmung prüfen', description: 'Ein eigener Baustein', status: 'ready', inputs: ['list'], outputs: ['findings'], stationGroup: { group: null, reason: 'versucht' } } as BlockDefinition;
    setExtraCatalogue({ find: (id) => (id === own.id ? own : undefined), alle: () => [own] });
    try {
      expect(stationGroupOf(own)).toBe('uebersetzt');
      expect(stationGroupOf(own.id)).toBe('uebersetzt');
    } finally {
      setExtraCatalogue(null);
    }
    expect(shippedBlock('constructor')).toBeUndefined();
    expect(stationGroupOf('constructor')).toBeNull();
  });

  it('every open id is a catalogue block with a group or null and a question', () => {
    const wrong = Object.entries(STATION_GROUP_OPEN).filter(([id, q]) => !BLOCKS.some((b) => b.id === id) || q.trim() === '');
    expect(wrong.map(([id]) => id)).toEqual([]);
  });

  it('a placeholder stands where its successor would', () => {
    for (const b of BLOCKS.filter((x) => x.replacedBy)) {
      expect(stationGroupOf(b), b.id).toBe(stationGroupOf(b.replacedBy as string));
      expect(stationGroupOf(b), b.id).not.toBeNull();
    }
  });

  it('Eingang, Ausgang and the Workflow node are not stations, with or without a kind', () => {
    for (const id of [WORKFLOW_NODE_ID, INPUT_NODE_ID, OUTPUT_NODE_ID]) {
      expect(stationGroupOf(id), id).toBeNull();
      expect(stationGroupOf(blockById(id)), id).toBeNull();
    }
    // A Workflow node without config.kind has the same definition id.
    expect(stationGroupOf({ id: WORKFLOW_NODE_ID, inputs: ['lv'], outputs: ['lv'] })).toBeNull();
  });

  it('judges an own block by its ports when a definition is given', () => {
    const own = (inputs: StationGroupSubject['inputs'], outputs: StationGroupSubject['outputs'], files?: StationGroupSubject['files']): StationGroupSubject => ({
      id: 'eigen:test.block@1.0.0',
      inputs,
      outputs,
      files,
    });
    expect(stationGroupOf(own([], ['list']))).toBe('eingang');
    expect(stationGroupOf(own([], []))).toBe('eingang');
    expect(stationGroupOf(own(['list'], []))).toBe('ausgabe');
    expect(stationGroupOf(own(['lv'], [], { inputs: [], outputs: [{ label: 'xlsx', format: 'liste' }] }))).toBe('ausgabe');
    expect(stationGroupOf(own(['list'], ['positions']))).toBe('uebersetzt');
  });

  it('finds an own block by its type id through the registered catalogue, else null', () => {
    expect(stationGroupOf('eigen:test.block@1.0.0')).toBeNull();
    const def = { id: 'eigen:test.block@1.0.0', name: 'Test', description: '', status: 'ready' as const, inputs: ['list' as const], outputs: ['positions' as const] };
    setExtraCatalogue({ find: (id) => (id === def.id ? def : undefined), alle: () => [def] });
    try {
      expect(stationGroupOf('eigen:test.block@1.0.0')).toBe('uebersetzt');
    } finally {
      setExtraCatalogue(null);
    }
  });

  it('never throws: unknown types and malformed input give null or a port answer', () => {
    expect(stationGroupOf('gibt-es-nicht')).toBeNull();
    expect(stationGroupOf('')).toBeNull();
    expect(stationGroupOf(null)).toBeNull();
    expect(stationGroupOf(undefined)).toBeNull();
    expect(stationGroupOf({} as StationGroupSubject)).toBeNull();
    expect(stationGroupOf({ id: 'x' } as StationGroupSubject)).toBe('eingang');
    expect(() => stationGroupOf({ id: 'lvmorph', inputs: [], outputs: [], replacedBy: 'lvmorph' })).not.toThrow();
  });
});
