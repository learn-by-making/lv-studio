import { describe, expect, it } from 'vitest';
import { BLOCKS } from './catalogue.js';
import { BLOCK_CODES, blockCode, CLASSIFICATION, classificationOf, FAMILY_PORTS, FAMILIES, WORK_BLOCKS } from './families.js';
import { OUTPUT_NODE_ID, INPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';

describe('families of blocks by data structure (0058)', () => {
  it('every block of the catalogue has a family and a kind; no entry without a block', () => {
    const without = BLOCKS.filter((b) => !classificationOf(b.id)).map((b) => b.id);
    expect(without).toEqual([]);
    const foreign = Object.keys(CLASSIFICATION).filter((id) => !BLOCKS.some((b) => b.id === id));
    expect(foreign).toEqual([]);
  });

  it('every block has its own Kürzel of three ASCII characters (IN two), none twice', () => {
    const ids = [...BLOCKS.map((b) => b.id), INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID];
    expect(ids.filter((id) => !BLOCK_CODES[id])).toEqual([]);
    expect(Object.keys(BLOCK_CODES).filter((id) => !ids.includes(id))).toEqual([]);
    const valueList = Object.values(BLOCK_CODES);
    expect(new Set(valueList).size).toBe(valueList.length);
    expect(valueList.filter((k) => !/^[A-Z0-9]{3}$/.test(k) && k !== 'IN')).toEqual([]);
    expect([blockCode(INPUT_NODE_ID), blockCode(OUTPUT_NODE_ID)]).toEqual(['IN', 'OUT']);
    expect(blockCode('eigener-baustein-x', 'Dämmung prüfen')).toBe('DAM');
  });

    it('every Arbeitsbaustein is a block of the catalogue that takes something in, by wire or file', () => {
    for (const id of WORK_BLOCKS) {
      const b = BLOCKS.find((x) => x.id === id);
      expect(b, id).toBeTruthy();
      expect((b?.inputs.length ?? 0) + (b?.files?.inputs.length ?? 0), id).toBeGreaterThan(0);
    }
  });

  it('a family is what a block outputs: every output fits its family', () => {
    const wrong = BLOCKS.flatMap((b) => {
      const e = classificationOf(b.id);
      if (!e) return [];
      return b.outputs.filter((o) => !FAMILY_PORTS[e.family].includes(o)).map((o) => `${b.id}: ${o} passt nicht zu ${e.family}`);
    });
    expect(wrong).toEqual([]);
  });

  it('no block waits for its family any more (0058 Nr. 3): the four former `spaeter` blocks give what their family is', () => {
    const def = (id: string) => BLOCKS.find((b) => b.id === id);
    expect(classificationOf('preisspiegel')).toEqual({ family: 'PRS', role: 'umwandler' });
    expect(def('preisspiegel')?.outputs).toEqual(['prices']);
    expect(classificationOf('lv-morph')).toEqual({ family: 'LV', role: 'filter' });
    expect(def('lv-morph')?.outputs).toEqual(['lv']);
    expect(classificationOf('gaeb-tabelle')).toEqual({ family: 'LV', role: 'erzeuger' });
    expect(def('gaeb-tabelle')?.outputs).toEqual(['lv']);
    expect(classificationOf('ava-austausch')).toEqual({ family: 'LV', role: 'ausgabe' });
    expect(def('ava-austausch')?.outputs).toEqual([]);
    // Strict: an Einordnung has a family and a kind, nothing that says „later".
    for (const [id, e] of Object.entries(CLASSIFICATION)) expect(Object.keys(e).sort(), id).toEqual(['family', 'role']);
  });

  it('the kinds keep their rules: Erzeuger without input, Ansicht and Ausgabe without output, Filter same data in and out, Umwandler with input', () => {
    const failure: string[] = [];
    for (const b of BLOCKS) {
      const e = classificationOf(b.id);
      if (!e) continue;
      if (e.role === 'erzeuger' && b.inputs.length > 0) failure.push(`${b.id}: Erzeuger mit Eingang`);
      if ((e.role === 'ansicht' || e.role === 'ausgabe') && b.outputs.length > 0) failure.push(`${b.id}: ${e.role} mit Ausgang`);
      if (e.role === 'filter' && !b.outputs.some((o) => b.inputs.includes(o))) failure.push(`${b.id}: Filter ohne gleiche Datenart`);
      if (e.role === 'umwandler' && b.inputs.length === 0) failure.push(`${b.id}: Umwandler ohne Eingang`);
      if (e.role === 'ki' && (b.inputs.length > 0 || b.outputs.length > 0)) failure.push(`${b.id}: KI mit Anschlüssen`);
    }
    expect(failure).toEqual([]);
  });

  it('the families have three-letter codes (LV two) and a written-out name; KI is no family', () => {
    for (const f of FAMILIES) {
      expect(f.code).toMatch(/^[A-Z]{2,3}$/);
      expect(f.name.length).toBeGreaterThan(2);
    }
    expect(FAMILIES.map((f) => f.code)).not.toContain('KI');
  });
});
