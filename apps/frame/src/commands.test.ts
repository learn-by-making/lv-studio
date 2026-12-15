/**
 * The rule of the commands (NE17.3): every inventory entry that is a function is exactly one command, and every
 * command points to such an entry; every name is „Gegenstand: Tätigkeit“, no two share a name or a key, no name
 * holds a word the glossary lists under „Avoid“; a key shown is a chord of the tables that bind the keys.
 */
import { LV_KEYS } from '@lv-studio/gemeinsam/lv';
import { describe, expect, it } from 'vitest';
import { type CommandState, commandName, FRAME_COMMANDS, orderedCommands } from './commands.js';
import { FRAME_INVENTORY } from './inventory.js';
import { FRAME_KEYS, keyLabel } from './keys.js';
import { COMMAND_WORDS } from './strings.js';

/**
 * Words `GLOSSARY.md` lists under „Avoid“ for the interface that a command's name could take: Station,
 * Bausteinart, the old names of the outline's levels (Titel, Untertitel, Los, Bereich, Abschnitt), the old
 * names of a text (Hinweistext, Vortext, Titeltext, Vorbemerkung as a text's name), and their kin.
 */
const AVOID = [
  'Station',
  'Stationen',
  'Stationsansicht',
  'Hauptstation',
  'Bausteinart',
  'Modul',
  'Arbeitsbaustein',
  'Titel',
  'Untertitel',
  'Los',
  'Bereich',
  'Abschnitt',
  'Hinweistext',
  'Vortext',
  'Titeltext',
  'Version',
  'Snapshot',
  'Revision',
  'Elementliste',
  'Raumliste',
  'Türliste',
  'Ladebaustein',
  'Umwandler',
  'Erzeuger',
  'Typ',
  'Kategorie',
  'Mapping',
  'Autosave',
  'Zwischenspeicher',
  'ungesichert',
  'Tour',
  'Tutorial',
  'Assistent',
  'Markup',
  'Unter-LV',
  'LV-Teil',
  'Default-Workflow',
  'Standard-Workflow',
  'Beispiel-Workflow',
  'Variable',
];

const words = (name: string) => name.split(/[\s:,;()…/]+/).filter((w) => w !== '');

/** Every reason off: a state in which each command's `why` can be asked. */
const NOTHING: CommandState = {
  project: false,
  ve: false,
  workflow: false,
  lvWorkflow: false,
  lvGrid: false,
  row: false,
  rowIsText: false,
  titles: false,
  view: 'tabelle',
  canUndo: false,
  canRedo: false,
  editing: false,
  running: false,
  typing: false,
  gone: 0,
  kit: false,
  page: false,
  pdfTool: false,
  converter: false,
  stationsView: 'ablauf',
  upper: false,
  ownLogo: false,
  folderSupported: false,
  folderLinked: false,
  fullscreenPossible: false,
  beta: true,
  demo: false,
  demoLast: false,
  demoShow: false,
  examples: false,
};

describe('the commands hold the rule (NE17.3)', () => {
  it('every inventory entry that is a function is exactly one command; every command points to such an entry', () => {
    const functions = FRAME_INVENTORY.filter((e) => e.nature === 'function').map((e) => e.id);
    for (const id of functions) {
      const its = FRAME_COMMANDS.filter((c) => c.inventory === id);
      expect(its.length, `${id}: ${its.length} commands`).toBe(1);
    }
    for (const c of FRAME_COMMANDS) {
      const entry = FRAME_INVENTORY.find((e) => e.id === c.inventory);
      expect(entry, `${c.id}: no inventory entry ${c.inventory}`).toBeDefined();
      expect(entry?.nature, `${c.id}: ${c.inventory} is no function`).toBe('function');
    }
    expect(FRAME_COMMANDS).toHaveLength(functions.length);
  });

  it('a planned function is an entry the frame cannot show yet (a gap)', () => {
    for (const e of FRAME_INVENTORY.filter((x) => x.nature === 'planned'))
      expect('gap' in e.today, e.id).toBe(true);
  });

  it('every name is „Gegenstand: Tätigkeit“, each command has one and no two share one', () => {
    const ids = FRAME_COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(COMMAND_WORDS.names).sort()).toEqual([...ids].sort());
    const names = FRAME_COMMANDS.map((c) => commandName(c.id));
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name, name).toMatch(/^[A-ZÄÖÜ][^:]*: [^:]+$/);
      const [subject, action] = name.split(': ');
      expect(subject?.trim(), name).toBe(subject);
      expect(action?.trim(), name).toBe(action);
    }
  });

  it('no name holds a word the glossary lists under „Avoid“', () => {
    for (const c of FRAME_COMMANDS) {
      const name = commandName(c.id);
      for (const w of words(name)) expect(AVOID, `${name}: „${w}“`).not.toContain(w);
    }
  });

  it('a key shown is a chord of the tables that bind the keys, and no two commands share one', () => {
    const chords = [...Object.values(FRAME_KEYS), ...Object.values(LV_KEYS)];
    const keyed = FRAME_COMMANDS.filter((c) => c.key);
    for (const c of keyed) expect(chords, c.id).toContain(c.key);
    const labels = keyed.map((c) => keyLabel(c.key as NonNullable<typeof c.key>));
    expect(new Set(labels).size).toBe(labels.length);
    expect(keyLabel(FRAME_KEYS.redo)).toBe('Strg+Y / Strg+Umschalt+Z');
    expect(keyLabel(LV_KEYS.remove)).toBe('Entf');
  });

  it('with nothing open, a command says why in a word or can run; none throws', () => {
    for (const c of FRAME_COMMANDS) {
      const why = c.why(NOTHING);
      if (why !== null) expect(COMMAND_WORDS.why[why].length, c.id).toBeGreaterThan(0);
    }
    const blocked = FRAME_COMMANDS.filter((c) => c.why(NOTHING) !== null).map((c) => c.id);
    expect(blocked).toContain('projekt-speichern');
    expect(blocked).toContain('lv-rueckgaengig');
    expect(FRAME_COMMANDS.find((c) => c.id === 'projekt-neu')?.why(NOTHING)).toBeNull();
  });

  it('the order is by Gegenstand, then by Tätigkeit', () => {
    const shown = orderedCommands().map((c) => COMMAND_WORDS.names[c.id]);
    const collate = new Intl.Collator('de');
    for (let i = 1; i < shown.length; i++) {
      const [a, b] = [shown[i - 1], shown[i]] as [
        readonly [string, string],
        readonly [string, string],
      ];
      expect(
        collate.compare(a[0], b[0]) || collate.compare(a[1], b[1]),
        `${a.join(': ')} before ${b.join(': ')}`,
      ).toBeLessThan(0);
    }
  });
});
