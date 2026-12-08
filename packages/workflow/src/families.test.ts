import { describe, expect, it } from 'vitest';
import { BLOCKS, type BlockDefinition, blockById } from './catalogue.js';
import { blockCategoryOf, blockCode, CATEGORY_GROUPS, classificationOf, FAMILY_GROUPS, FAMILY_PORTS, FAMILIES, familyGroupOf, isWorkBlock, ROLE_NAME, WORK_BLOCKS } from './families.js';
import { setExtraCatalogue } from './extra-blocks.js';
import { WORKFLOW_NODES } from './blocks/index.js';
import { OUTPUT_NODE_ID, INPUT_NODE_ID } from './nodes.js';

describe('families of blocks by data structure (0058)', () => {
  it('the ten families stand in the agreed order along the working flow, in six groups (08.12.2026)', () => {
    expect(FAMILIES.map((f) => f.code)).toEqual(['PLN', 'BIM', 'LIS', 'POS', 'TXT', 'LV', 'PRS', 'TRM', 'HIN', 'BEF']);
    expect(FAMILIES.map((f) => [f.code, f.name, f.datenart])).toEqual([
      ['PLN', 'Pläne und Dokumente', 'Dokument'],
      ['BIM', 'BIM-Modell', 'Modell'],
      ['LIS', 'Listen', 'Liste'],
      ['POS', 'Positionen', 'Positionen'],
      ['TXT', 'Texte', 'Text'],
      ['LV', 'Leistungsverzeichnis', 'LV'],
      ['PRS', 'Preise', 'Preise'],
      ['TRM', 'Termine', 'Termine'],
      ['HIN', 'Hinweise', 'Hinweise'],
      ['BEF', 'Befunde', 'Befunde'],
    ]);
    expect(FAMILY_GROUPS.map((g) => g.key)).toEqual(['PLN-BIM-LIS', 'POS', 'TXT', 'LV', 'PRS-TRM-HIN', 'BEF']);
    // Read in a row, the groups are the families in their order: no family twice, none left out.
    expect(FAMILY_GROUPS.flatMap((g) => g.families)).toEqual(FAMILIES.map((f) => f.code));
    for (const f of FAMILIES) expect(familyGroupOf(f.code).families, f.code).toContain(f.code);
  });

  it('„Baustein einfügen“: the family groups, then the Strukturbausteine, then „KI (geplant)“ at the end', () => {
    expect(CATEGORY_GROUPS.map((g) => g.key)).toEqual([...FAMILY_GROUPS.map((g) => g.key), 'struktur', 'ki']);
    expect([blockCategoryOf('eingang'), blockCategoryOf('ausgang'), blockCategoryOf('workflow')]).toEqual(['struktur', 'struktur', 'struktur']);
    for (const id of ['ki-winzig', 'ki-lokal', 'claude-mcp', 'langdock']) {
      expect(blockCategoryOf(id), id).toBe('ki');
      expect(classificationOf(id)?.family, id).toBeNull();
    }
    expect([blockCategoryOf('liste'), blockCategoryOf('ifc-ansicht'), blockCategoryOf('assign-quantities')]).toEqual(['LIS', 'BIM', 'LV']);
    expect([blockCategoryOf('eigen:x@1'), blockCategoryOf('constructor')]).toEqual([null, null]);
  });

  it('names and places of 08.12.2026: „Übernehmen“, MZU in the LV beside the LVZ, the AI blocks last', () => {
    expect(blockById('uebernehmen-bewerten')?.name).toBe('Übernehmen');
    const ids = BLOCKS.map((b) => b.id);
    expect(classificationOf('assign-quantities')?.family).toBe('LV');
    expect(ids.indexOf('assign-quantities')).toBe(ids.indexOf('lv') + 1);
    expect(ids.slice(-4)).toEqual(['ki-winzig', 'ki-lokal', 'claude-mcp', 'langdock']);
  });

  it('every block has its own Kürzel of three ASCII characters (IN two), none twice', () => {
    // OUT is in both lists (`BLOCKS` carries it for the catalogue); count each shipped block once.
    const shipped = [...new Map([...BLOCKS, ...WORKFLOW_NODES].map((b) => [b.id, b])).values()];
    for (const b of shipped) expect(blockCode(b.id, 'Dämmung prüfen'), b.id).toBe(b.code);
    const valueList = shipped.map((b) => b.code);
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
      const family = e.family;
      if (family === null) return b.outputs.map((o) => `${b.id}: ${o} ohne Familie`);
      return b.outputs.filter((o) => !FAMILY_PORTS[family].includes(o)).map((o) => `${b.id}: ${o} passt nicht zu ${family}`);
    });
    expect(wrong).toEqual([]);
  });

  it('no block waits for its family any more (0058 Nr. 3): the four former `spaeter` blocks give what their family is', () => {
    const def = (id: string) => BLOCKS.find((b) => b.id === id);
    expect(classificationOf('preisspiegel')).toEqual({ family: 'PRS', role: 'uebersetzer' });
    expect(def('preisspiegel')?.outputs).toEqual(['prices']);
    expect(classificationOf('lv-morph')).toEqual({ family: 'LV', role: 'uebersetzer' });
    expect(def('lv-morph')?.outputs).toEqual(['lv']);
    expect(classificationOf('gaeb-tabelle')).toEqual({ family: 'LV', role: 'uebersetzer' });
    expect(def('gaeb-tabelle')?.outputs).toEqual(['lv']);
    expect(classificationOf('ava-austausch')).toEqual({ family: 'LV', role: 'ausgabe' });
    expect(def('ava-austausch')?.outputs).toEqual([]);
    // Strict: an Einordnung has a family (or none: a Strukturbaustein, an AI block) and a kind, nothing that says „later".
    const codes = FAMILIES.map((f) => f.code as string);
    for (const b of [...BLOCKS, ...WORKFLOW_NODES]) {
      if (b.family !== null) expect(codes, b.id).toContain(b.family);
      else expect(blockCategoryOf(b.id), b.id).toMatch(/^(struktur|ki)$/);
      expect(Object.keys(ROLE_NAME), b.id).toContain(b.role);
    }
  });

  it('family and role live in the definition of every shipped block, never on an own block', () => {
    for (const b of [...BLOCKS, ...WORKFLOW_NODES]) {
      expect(classificationOf(b.id), b.id).toEqual({ family: b.family, role: b.role });
      expect(isWorkBlock(b.id), b.id).toBe(b.workBlock === true);
    }
    expect([...WORK_BLOCKS].sort()).toEqual(['ava-rueckimport', 'list2lv', 'lv', 'mengenfaecher', 'preisspiegel']);
    const own: BlockDefinition = { id: 'eigen:daemmung@1', name: 'Dämmung prüfen', description: 'Ein eigener Baustein', status: 'ready', inputs: ['list'], outputs: ['findings'] };
    setExtraCatalogue({ find: (id) => (id === own.id ? own : undefined), alle: () => [own] });
    try {
      expect(blockById(own.id)).toBe(own);
      expect(classificationOf(own.id)).toBeNull();
      expect(isWorkBlock(own.id)).toBe(false);
    } finally {
      setExtraCatalogue(null);
    }
    expect([classificationOf('constructor'), classificationOf('gibt-es-nicht')]).toEqual([null, null]);
    // The type has no place for them either: an own block cannot claim a family.
    // @ts-expect-error `family` is only on a shipped definition
    const claimed: BlockDefinition = { ...own, family: 'LV' };
    expect(claimed.id).toBe(own.id);
  });

  it('the five Arten keep their rules (GLOSSARY.md): Ansicht and Ausgabe pass nothing on, a Strukturbaustein has no family, the LV is the one Hauptbaustein', () => {
    expect(Object.keys(ROLE_NAME)).toEqual(['uebersetzer', 'hauptbaustein', 'ausgabe', 'ansicht', 'struktur']);
    expect(Object.values(ROLE_NAME)).toEqual(['Übersetzer', 'Hauptbaustein', 'Ausgabe', 'Ansicht', 'Strukturbaustein']);
    const failure: string[] = [];
    for (const b of [...BLOCKS, ...WORKFLOW_NODES]) {
      const e = classificationOf(b.id);
      if (!e) continue;
      if ((e.role === 'ansicht' || e.role === 'ausgabe') && b.outputs.length > 0) failure.push(`${b.id}: ${e.role} mit Ausgang`);
      if ((e.role === 'struktur') !== (b.id === 'eingang' || b.id === 'ausgang' || b.id === 'workflow')) failure.push(`${b.id}: Strukturbaustein?`);
      if (e.role === 'struktur' && e.family !== null) failure.push(`${b.id}: Strukturbaustein mit Familie`);
      // A block without inputs that is not a Strukturbaustein is an Übersetzer (or shows or writes nothing it reads: none such).
      if (b.inputs.length === 0 && e.role !== 'struktur' && e.role !== 'uebersetzer' && e.role !== 'ansicht') failure.push(`${b.id}: ohne Eingang, aber ${e.role}`);
    }
    expect(failure).toEqual([]);
    expect(BLOCKS.filter((b) => b.role === 'hauptbaustein').map((b) => b.id)).toEqual(['lv']);
    expect(['ki-winzig', 'ki-lokal', 'claude-mcp', 'langdock'].map((id) => classificationOf(id)?.role)).toEqual(['uebersetzer', 'uebersetzer', 'uebersetzer', 'uebersetzer']);
  });

  it('the families have three-letter codes (LV two) and a written-out name; KI is no family', () => {
    for (const f of FAMILIES) {
      expect(f.code).toMatch(/^[A-Z]{2,3}$/);
      expect(f.name.length).toBeGreaterThan(2);
    }
    expect(FAMILIES.map((f) => f.code)).not.toContain('KI');
  });
});
