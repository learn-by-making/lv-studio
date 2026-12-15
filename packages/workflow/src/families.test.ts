import { describe, expect, it } from 'vitest';
import { BLOCKS, type BlockDefinition, type BlockStatus, blockById } from './catalogue.js';
import { blockOffered } from './block-status.js';
import {
  blockCategoryOf,
  blockCode,
  type BlockRole,
  CATEGORY_GROUPS,
  classificationOf,
  compareInFamily,
  FAMILY_GROUPS,
  FAMILY_PORTS,
  FAMILIES,
  familyGroupOf,
  isWorkBlock,
  ROLE_NAME,
  ROLE_ORDER,
  roleOf,
  WORK_BLOCKS,
} from './families.js';
import { setExtraCatalogue } from './extra-blocks.js';
import { WORKFLOW_NODES } from './blocks/index.js';
import { OUTPUT_NODE_ID, INPUT_NODE_ID } from './nodes.js';


/** The Hauptbausteine of texts (NE12.5): the planner writes there, a run never overwrites it. */
const TEXT_HAUPTBAUSTEINE: readonly string[] = ['vorbemerkungen', 'projektbeschreibung'];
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
    for (const id of ['ki-winzig', 'ki-lokal', 'claude-mcp']) {
      expect(blockCategoryOf(id), id).toBe('ki');
      expect(classificationOf(id)?.family, id).toBeNull();
    }
    expect([blockCategoryOf('liste'), blockCategoryOf('ifc-ansicht'), blockCategoryOf('assign-quantities')]).toEqual(['LIS', 'BIM', 'LV']);
    expect([blockCategoryOf('eigen:x@1'), blockCategoryOf('constructor')]).toEqual([null, null]);
  });

  it('names and places of 08.12.2026: „Übernehmen“, MZU in the family LV, the AI blocks last', () => {
    expect(blockById('uebernehmen-bewerten')?.name).toBe('Übernehmen');
    const ids = BLOCKS.map((b) => b.id);
    expect(classificationOf('assign-quantities')?.family).toBe('LV');
    expect(ids.slice(-3)).toEqual(['ki-winzig', 'ki-lokal', 'claude-mcp']);
  });

  it('the one rule inside a family (NB3.2, 09.12.2026): by Art, then what can be inserted before „in Vorbereitung“ before „geplant“, then by name; the tuple keeps it', () => {
    // Every family's offered blocks stand in `BLOCKS` exactly as the rule sorts them.
    for (const f of FAMILIES) {
      const inFamily = BLOCKS.filter((b) => blockOffered(b) && b.family === f.code);
      expect(inFamily.map((b) => b.id), f.code).toEqual([...inFamily].sort(compareInFamily).map((b) => b.id));
    }
    // The families follow each other in the order of `FAMILIES`, then the Strukturbausteine, then KI.
    const places = BLOCKS.filter(blockOffered).map((b) => blockCategoryOf(b.id));
    const order = [...FAMILIES.map((f) => f.code as string), 'struktur', 'ki'];
    expect(places.map((p) => order.indexOf(p as string))).toEqual([...places.map((p) => order.indexOf(p as string))].sort((a, b) => a - b));
    // The rule itself, with made-up blocks: the Art first, the status second, the name last.
    const b = (name: string, role: BlockRole, status: BlockStatus) => ({ name, role, status });
    const sorted = [
      b('Zeta', 'ansicht', 'ready'),
      b('Beta', 'uebersetzer', 'planned'),
      b('Alpha', 'ausgabe', 'ready'),
      b('Gamma', 'uebersetzer', 'preparation'),
      b('Übersicht', 'uebersetzer', 'ready'),
      b('Delta', 'uebersetzer', 'ready'),
      b('Epsilon', 'hauptbaustein', 'ready'),
    ].sort(compareInFamily);
    expect(sorted.map((x) => x.name)).toEqual(['Delta', 'Übersicht', 'Gamma', 'Beta', 'Epsilon', 'Alpha', 'Zeta']);
    expect(ROLE_ORDER.slice(0, 4).map((r) => ROLE_NAME[r])).toEqual(['Übersetzer', 'Hauptbaustein', 'Ausgabe', 'Ansicht']);
    // Today's LV family, as „Baustein einfügen“ shows it (LVU retired, NE16.9).
    expect(BLOCKS.filter((x) => blockOffered(x) && x.family === 'LV').map((x) => x.code)).toEqual(['LPD', 'MZU', 'LVM', 'LVZ', 'LVA', 'AVA']);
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
      // The Hauptbausteine of texts (NE12.5) hold what the planner writes, without an input.
      if (b.inputs.length === 0 && e.role !== 'struktur' && e.role !== 'uebersetzer' && e.role !== 'ansicht' && !TEXT_HAUPTBAUSTEINE.includes(b.id)) failure.push(`${b.id}: ohne Eingang, aber ${e.role}`);
    }
    expect(failure).toEqual([]);
    // The LV block, and since NE12.5 (09.12.2026) the Vorbemerkungen and the Projektbeschreibung.
    expect(BLOCKS.filter((b) => b.role === 'hauptbaustein').map((b) => b.id)).toEqual(['projektbeschreibung', 'vorbemerkungen', 'lv']);
    expect(['ki-winzig', 'ki-lokal', 'claude-mcp'].map((id) => classificationOf(id)?.role)).toEqual(['uebersetzer', 'uebersetzer', 'uebersetzer']);
  });

  it('roleOf is the one answer for a block’s Art (NB5.2): a shipped block’s own, an own block’s from its ports, nothing for an unknown id', () => {
    for (const b of [...BLOCKS, ...WORKFLOW_NODES]) expect(roleOf(b.id), b.id).toBe(b.role);
    expect(roleOf('lv')).toBe('hauptbaustein');
    expect(roleOf('vorbemerkungen')).toBe('hauptbaustein');
    expect(roleOf('projektbeschreibung')).toBe('hauptbaustein');
    expect(roleOf(INPUT_NODE_ID)).toBe('struktur');
    expect(roleOf('workflow')).toBe('struktur');
    const own = (outputs: BlockDefinition['outputs']): BlockDefinition => ({ id: 'eigen:x@1', name: 'X', description: '', inputs: ['list'], outputs, status: 'ready' });
    expect(roleOf(own(['positions']))).toBe('uebersetzer');
    expect(roleOf(own([]))).toBe('ausgabe');
    expect(roleOf('eigen:unbekannt@1')).toBeNull();
    expect(roleOf(null)).toBeNull();
  });

  it('the families have three-letter codes (LV two) and a written-out name; KI is no family', () => {
    for (const f of FAMILIES) {
      expect(f.code).toMatch(/^[A-Z]{2,3}$/);
      expect(f.name.length).toBeGreaterThan(2);
    }
    expect(FAMILIES.map((f) => f.code)).not.toContain('KI');
  });
});
