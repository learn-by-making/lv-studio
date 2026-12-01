// @vitest-environment jsdom
/**
 * The window „Eigenschaften“ on the Lindenhof example: it shows what was
 * selected last — a station (a Baustein) or the position under the table's cursor. A Baustein's
 * settings are edited there; nothing in it leads into the Baukasten.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { defaultKeyColumns, loadExample, type NavTarget, standsOf, trackLastRun, useStack, useStore } from '@lv-studio/app-state';
import { innerWorkflow, STATION_GROUP_LABEL } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { navigate, setNavigator } from './frame.js';
import { KitWindow, type KitSetup, type KitUiState } from './kit-window.js';
import { lvTable, lvTableView } from './lv-table.js';
import { PropertiesWindow, showProperties } from './properties.js';
import { select, selectionNow } from './selection.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';
import { standAt } from './workflow-tabs.js';

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const t = TEXTS.properties;
const view = lvTableView();
const table = lvTable({
  view,
  set: view.set,
  columns: [
    { k: 'oz', w: 90 },
    { k: 'short', w: 200, edit: 'shortText' as const },
  ],
  texts: { noCount: '', justificationMissing: '', quantityReason: '', priceReason: '', textReason: '', newTitle: '', copied: () => '' },
  hint: () => {},
});

let stop: () => void = () => undefined;
const jumps: NavTarget[] = [];
let unregister: () => void = () => undefined;

beforeAll(async () => {
  stop = trackLastRun();
  await loadExample('lindenhof', FILES);
  // The layouts' navigators stand at a workflow target the same way.
  unregister = setNavigator((target) => {
    jumps.push(target);
    if (target.kind === 'workflow') standAt(target);
  });
});
afterAll(() => {
  unregister();
  stop();
});
afterEach(() => {
  cleanup();
  showProperties(false);
  select(null);
});

const track = () => useStack.getState().activeTrack as string;
/** A click on a station, as the station bar's navigation does it. */
function goTo(node: string, station: string): void {
  const tr = useStack.getState().stack?.tracks.find((x) => x.id === track());
  if (!tr) throw new Error('no track');
  act(() => {
    standAt({ kind: 'workflow', phase: tr.phase, track: tr.id, trade: tr.trade ?? null, station, node });
  });
}
const draw = () => {
  showProperties(true);
  return render(
    <DesignFrame value={BARE}>
      <PropertiesWindow table={table} />
    </DesignFrame>,
  );
};
const root = () => document.querySelector('[data-properties]') as HTMLElement;
const kind = () => root()?.getAttribute('data-properties-kind');
/** Move the cursor as a click on a row does: always a new cursor. */
const cursorTo = (r: number) => act(() => view.set({ cur: { r, c: 1 } }));

describe('the window „Eigenschaften“ (3b-1)', () => {
  it('selecting a station shows that Baustein: its name, group and state', () => {
    draw();
    expect(kind()).toBe('none');
    expect(root().textContent).toBe(t.nothing);
    goTo('wf-lv-assembly', 'lv-qualitaet');
    expect(kind()).toBe('block');
    const head = root().querySelector('[data-properties-head]') as HTMLElement;
    expect(head.querySelector('[data-properties-name]')?.textContent).toBe('Qualitätsprüfung (LV)');
    const group = head.getAttribute('data-group');
    if (!group) throw new Error('LV-Qualität has no group');
    expect(head.querySelector('[data-properties-group]')?.textContent).toContain(STATION_GROUP_LABEL[group as keyof typeof STATION_GROUP_LABEL]);
    const stage = head.getAttribute('data-state') as string;
    expect(head.querySelector('[data-properties-state]')?.textContent).toContain(TEXTS.node.tier[stage]);
    // On the kit's level (standAt moved the kit into the workflow): its settings are here.
    expect(root().querySelector('[data-properties-settings]')).toBeTruthy();
  });

  it('moving the table cursor shows that position, without ✕ and without „Esc schließt“', () => {
    draw();
    const p = table.rows()[2];
    if (!p) throw new Error('Lindenhof: fewer than three rows');
    cursorTo(2);
    expect(kind()).toBe('position');
    expect(root().querySelector(`[data-positionsfenster="${p.key}"]`)).toBeTruthy();
    expect(root().querySelector(`button[aria-label="${TEXTS.positionWindow.close}"]`)).toBeNull();
    expect(root().textContent).not.toContain(TEXTS.positionWindow.escCloses);
  });

  it('the last one touched wins, both ways — a click on the same row again as well', () => {
    draw();
    cursorTo(1);
    expect(kind()).toBe('position');
    goTo('wf-lv-assembly', 'lv-qualitaet');
    expect(kind()).toBe('block');
    cursorTo(1);
    expect(kind()).toBe('position');
    expect(selectionNow()).toEqual({ kind: 'position', key: table.rows()[1]?.key });
    goTo('wf-positions', 'uebernehmen-bewerten');
    expect(selectionNow()).toMatchObject({ kind: 'block', node: 'wf-positions', id: 'uebernehmen-bewerten', reportId: 'wf-positions/uebernehmen-bewerten' });
  });

  it('opening a station selects its Baustein at once — through a station, a workflow’s tab or a Fahrplan line', () => {
    draw();
    const tr = useStack.getState().stack?.tracks.find((x) => x.id === track());
    if (!tr) throw new Error('no track');
    const at = { kind: 'workflow', phase: tr.phase, track: tr.id, trade: tr.trade ?? null } as const;
    // A station named by the target.
    cursorTo(2);
    expect(kind()).toBe('position');
    act(() => navigate({ ...at, node: 'wf-planning', station: 'raumliste' }));
    expect(selectionNow()).toMatchObject({ kind: 'block', node: 'wf-planning', id: 'raumliste', reportId: 'wf-planning/raumliste' });
    expect(kind()).toBe('block');
    expect(root().querySelector('[data-properties-name]')?.textContent).toBe('Raumliste');
    // A workflow's tab (no station named): the station it shows is the one selected, on the first click.
    cursorTo(2);
    expect(kind()).toBe('position');
    act(() => navigate({ ...at, node: 'wf-lv-assembly', station: 'lv-qualitaet' }));
    cursorTo(2);
    act(() => navigate({ ...at, node: 'wf-planning', station: null }));
    expect(selectionNow()).toMatchObject({ kind: 'block', node: 'wf-planning', id: 'raumliste' });
    act(() => navigate({ ...at, node: 'wf-lv-assembly', station: null }));
    expect(selectionNow()).toMatchObject({ kind: 'block', node: 'wf-lv-assembly', id: 'lv-qualitaet' });
    // Choosing a position afterwards still switches the window to the position.
    cursorTo(2);
    expect(kind()).toBe('position');
  });

  it('the cursor selects its position also while the window is closed', () => {
    render(
      <DesignFrame value={BARE}>
        <PropertiesWindow table={table} />
      </DesignFrame>,
    );
    expect(root()).toBeNull();
    cursorTo(3);
    expect(selectionNow()).toEqual({ kind: 'position', key: table.rows()[3]?.key });
  });

  it('a Baustein with a neighbour offers it; the click navigates there and selects it', () => {
    draw();
    goTo('wf-lv-assembly', 'lv-qualitaet');
    const button = root().querySelector('[data-properties-inputs] [data-properties-neighbour]') as HTMLElement | null;
    if (!button) throw new Error('LV-Qualität gets from no station');
    const id = button.getAttribute('data-properties-neighbour') as string;
    expect(button.getAttribute('aria-label')).toBe(t.toNeighbour(button.textContent ?? ''));
    act(() => button.click());
    expect(jumps.at(-1)).toMatchObject({ kind: 'workflow', node: 'wf-lv-assembly', station: id });
    expect(jumps.at(-1)).not.toHaveProperty('kit');
    expect(selectionNow()).toMatchObject({ kind: 'block', id, reportId: `wf-lv-assembly/${id}` });
    expect(root().querySelector('[data-properties-name]')?.textContent).toBe(button.textContent);
  });

  it('a sign nobody can know is shown as missing, never as 0 or „nein“', () => {
    draw();
    // LV-Qualität gives findings, no LV: „von Hand bearbeitet“ does not apply.
    goTo('wf-lv-assembly', 'lv-qualitaet');
    const hand = root().querySelector('[data-properties-sign="handEdited"]') as HTMLElement;
    expect(hand.querySelector('[data-properties-missing]')?.getAttribute('aria-label')).toBe(t.missing);
    expect(hand.textContent).toBe(t.missingSign);
    expect(hand.textContent).not.toContain('0');
    // „zu aktualisieren“ is always known: a word, not the missing sign.
    const refresh = root().querySelector('[data-properties-sign="refresh"]') as HTMLElement;
    expect([t.yes, t.no]).toContain(refresh.textContent);
  });

  it('a block that is not on the Baukasten’s level shows its facts and the sentence, and no input', () => {
    draw();
    goTo('wf-lv-assembly', 'lv-qualitaet');
    act(() => useStore.getState().kitJump([]));
    expect(kind()).toBe('block');
    expect(root().querySelector('[data-properties-name]')?.textContent).toBe('Qualitätsprüfung (LV)');
    expect(root().querySelector('[data-properties-unreachable]')?.textContent).toContain(t.notReachable);
    expect(root().querySelector('[data-properties-settings]')).toBeNull();
    expect(root().querySelector('input, textarea, select')).toBeNull();
    // „Zur Station“ goes to the station (the kit follows), never into the Baukasten.
    act(() => (root().querySelector('[data-properties-to-station]') as HTMLElement).click());
    expect(jumps.at(-1)).not.toHaveProperty('kit');
    expect(useStore.getState().kitPath).toEqual(['wf-lv-assembly']);
    expect(root().querySelector('[data-properties-settings]')).toBeTruthy();
  });

  it('no element in the window leads into the Baukasten', () => {
    draw();
    for (const [node, station] of [
      ['wf-lv-assembly', 'lv-qualitaet'],
      ['wf-positions', 'uebernehmen-bewerten'],
      ['wf-positions', 'gaeb-tabelle'],
    ] as const) {
      goTo(node, station);
      const before = jumps.length;
      const ways = [...root().querySelectorAll('[data-properties-neighbour], [data-kp-seite-oeffnen], [data-properties-to-station]')] as HTMLElement[];
      for (const b of ways) {
        act(() => b.click());
        goTo(node, station);
      }
      expect(jumps.slice(before).some((j) => j.kind === 'workflow' && j.kit === true)).toBe(false);
      expect(root().querySelector('[data-workflow-open-kit]')).toBeNull();
      expect(root().textContent).not.toContain(TEXTS.node.into);
      expect(root().textContent).not.toContain(TEXTS.workflowTabs.openKit);
    }
  });

  it('a node chosen in the Baukasten is selected by its report id on the kit’s level', () => {
    goTo('wf-lv-assembly', 'lv');
    select({ kind: 'position', key: 'irgendeine' });
    let state: KitUiState = { bkWindow: false, selNode: null, selection: [], selEdge: null, arm: null, armIn: null, dialog: null, msg: '', refuse: false, nodePos: {} };
    const listeners = new Set<(now: KitUiState, before: KitUiState) => void>();
    const set = (patch: Partial<KitUiState> | ((u: KitUiState) => Partial<KitUiState>)) => {
      const before = state;
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
      for (const l of listeners) l(state, before);
    };
    const ui = Object.assign(<T,>(pick: (u: KitUiState) => T) => pick(state), {
      getState: () => ({ ...state, set }),
      subscribe: (l: (now: KitUiState, before: KitUiState) => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    });
    const setup = { ui, actions: { connect: async () => null, disconnect: async () => {}, remove: async () => {} }, words: { port: String, connected: String, arm: String, armIn: String }, oldPositions: {} } as unknown as KitSetup;
    render(
      <DesignFrame value={BARE}>
        <KitWindow setup={setup} title="Baukasten" closePatch={{}}>
          {null}
        </KitWindow>
      </DesignFrame>,
    );
    act(() => set({ selNode: 'lv-qualitaet' }));
    expect(selectionNow()).toEqual({ kind: 'block', track: track(), node: 'wf-lv-assembly', id: 'lv-qualitaet', reportId: 'wf-lv-assembly/lv-qualitaet' });
    act(() => set({ selNode: null }));
    expect(selectionNow()).toMatchObject({ id: 'lv-qualitaet' });
  });

  it('a Baustein that reads no input shows neither „Datei“ nor „Versionen“', () => {
    draw();
    goTo('wf-lv-assembly', 'lv-qualitaet');
    expect(kind()).toBe('block');
    expect(root().querySelector('[data-properties-file-stand]')).toBeNull();
    expect(root().querySelector('[data-properties-stands]')).toBeNull();
  });

  // Last: it changes the graph.
  it('a name typed in the window renames the Baustein in the store', () => {
    draw();
    goTo('wf-lv-assembly', 'lv-qualitaet');
    const input = root().querySelector(`[data-properties-settings] input[aria-label="${TEXTS.node.name}"]`) as HTMLInputElement;
    expect(input.value).toBe('Qualitätsprüfung (LV)');
    fireEvent.change(input, { target: { value: 'Qualität geprüft' } });
    fireEvent.blur(input);
    const node = useStore.getState().workflow.blocks.find((b) => b.id === 'wf-lv-assembly');
    const block = (node ? innerWorkflow(node) : undefined)?.blocks.find((b) => b.id === 'lv-qualitaet');
    expect(block?.label).toBe('Qualität geprüft');
  });
});

describe('„Datei“ and „Versionen“ of a Baustein that reads an input', () => {
  const w = t.stands;
  const DOORS = { kind: 'tuerliste' } as const;
  const doorStands = () => standsOf(useStore.getState().project, DOORS);
  let first = '';
  let second = '';
  let changedColumn = '';
  let firstValue = '';
  const CHECKSUM = 'b'.repeat(64);

  beforeAll(async () => {
    const [stand] = doorStands();
    if (!stand?.table) throw new Error('Lindenhof: the door list has no Stand with a table');
    first = stand.id;
    const key = defaultKeyColumns(stand)[0];
    if (!key) throw new Error('Lindenhof: the door list has no key column');
    // A second version: one cell of the first row changed, in a column that is not the key.
    changedColumn = [...stand.table.header].reverse().find((h) => h.trim() !== '' && h !== key) as string;
    const i = stand.table.header.indexOf(changedColumn);
    firstValue = stand.table.rows[0]?.[i] ?? '';
    const rows = stand.table.rows.map((r, n) => (n === 0 ? r.map((c, j) => (j === i ? 'GEÄNDERT' : c)) : r));
    const mapping = Array.isArray(stand.mapping) ? stand.mapping : undefined;
    await act(async () => {
      await useStore
        .getState()
        .adoptDoorList({ ...stand.table, rows } as typeof stand.table, 'Tuerliste_Stand 2026-11-02.csv', mapping, { kind: 'load', facts: { checksum: CHECKSUM, size: 2345 } });
    });
    second = doorStands()[0]?.id as string;
  });

  const section = (mark: string) => root().querySelector(`[data-properties-${mark}]`) as HTMLElement;
  const fact = (name: string) => section('file-stand').querySelector(`[data-stand-fact="${name}"]`) as HTMLElement;
  const row = (id: string) => section('stands').querySelector(`[data-stand="${id}"]`) as HTMLElement;
  const openDoors = () => {
    draw();
    goTo('wf-planning', 'tuerliste');
  };

  /** The text nodes of the window equal to `text`: how often it is shown as a word on its own. */
  const shownAlone = (text: string) => {
    const walker = document.createTreeWalker(root(), NodeFilter.SHOW_TEXT);
    let n = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node.textContent ?? '').replace(/^[\s·]+|[\s·]+$/g, '') === text) n += 1;
    return n;
  };
  const occurrences = (text: string) => (root().textContent ?? '').split(text).length - 1;

  it('one source, one version: the Baustein’s name once (at the top), the file’s name once (in „Datei“)', () => {
    draw();
    goTo('wf-planning', 'raumliste');
    const [only, ...more] = standsOf(useStore.getState().project, { kind: 'raumliste' });
    expect(more).toEqual([]);
    const fileName = only?.fileName as string;
    expect(fileName).toBeTruthy();
    const name = root().querySelector('[data-properties-name]')?.textContent as string;
    expect(shownAlone(name)).toBe(1);
    // One source: no source name in „Datei“ or „Versionen“.
    expect(root().querySelector('[data-stand-source-name]')).toBeNull();
    expect(occurrences(fileName)).toBe(1);
    expect(fact('fileName').textContent).toBe(fileName);
    // The checksum's label is „Datei-ID“, still the last line of „Datei“.
    expect(fact('checksum').previousElementSibling?.textContent).toBe('Datei-ID');
    expect(section('file-stand').querySelector('dl > dd:last-child')?.getAttribute('data-stand-fact')).toBe('checksum');
    expect(section('file-stand').textContent).not.toContain('Prüfsumme');
    // The sections are „Versionen“ and „Status“, the version „Version 1“.
    expect(section('stands').getAttribute('aria-label')).toBe('Versionen');
    expect(root().querySelector('[data-properties-signs]')?.getAttribute('aria-label')).toBe('Status');
    expect(section('stands').textContent).toContain('Version 1');
    expect(section('stands').textContent).not.toMatch(/Stand|Stände/);
  });

  it('a version with another file name names it in its row; the current one does not repeat its own', () => {
    openDoors();
    const [current, older] = doorStands();
    expect(current?.fileName).toBe('Tuerliste_Stand 2026-11-02.csv');
    expect(row(second).textContent).not.toContain('Tuerliste_Stand 2026-11-02.csv');
    expect(occurrences('Tuerliste_Stand 2026-11-02.csv')).toBe(1);
    expect(older?.fileName).not.toBe(current?.fileName);
    expect(row(first).textContent).toContain(older?.fileName ?? w.fileNameMissing);
  });

  it('„Datei“ shows the facts of the active Stand', () => {
    openDoors();
    expect(section('file-stand')).toBeTruthy();
    expect(doorStands().map((s) => [s.id, s.active])).toEqual([
      [second, true],
      [first, false],
    ]);
    expect(fact('fileName').textContent).toBe('Tuerliste_Stand 2026-11-02.csv');
    expect(fact('size').textContent).toBe(w.bytes(2345));
    const sum = fact('checksum').querySelector('[data-stand-checksum]') as HTMLElement;
    expect(sum.textContent).toBe(w.checksumShort(CHECKSUM));
    expect(sum.getAttribute('title')).toBe(w.checksumFull(CHECKSUM));
    // The content date proposed from the name, editable.
    expect((fact('contentDate').querySelector('input') as HTMLInputElement).value).toBe('2026-11-02');
    expect(fact('loadedAt').textContent).not.toBe(w.notRecorded);
    expect(root().querySelector('[data-stand-older-active]')).toBeNull();
  });

  it('a fact the Stand does not have reads „nicht erfasst“', () => {
    const before = useStore.getState().project;
    if (!before) throw new Error('no project');
    act(() => useStore.setState({ project: { ...before, stands: before.stands.map((s) => (s.id === second ? { ...s, checksum: undefined, size: undefined } as typeof s : s)) } }));
    try {
      openDoors();
      expect(fact('checksum').textContent).toBe(w.notRecorded);
      expect(fact('size').textContent).toBe(w.notRecorded);
      expect(fact('checksum').textContent).not.toContain('0');
    } finally {
      act(() => useStore.setState({ project: before }));
    }
  });

  it('„Versionen“ lists both newest first, marks „aktuell“, and offers no removal of the active one', () => {
    openDoors();
    const ids = [...section('stands').querySelectorAll('[data-stand]')].map((e) => e.getAttribute('data-stand'));
    expect(ids).toEqual([second, first]);
    expect(row(second).hasAttribute('data-stand-current')).toBe(true);
    expect(row(second).querySelector('[data-stand-mark]')?.textContent).toBe(w.current);
    expect(row(first).querySelector('[data-stand-mark]')).toBeNull();
    expect(row(first).hasAttribute('data-stand-current')).toBe(false);
    expect(row(first).textContent).toContain(w.stored);
    expect(row(second).querySelector('[data-stand-remove]')).toBeNull();
    expect(row(second).querySelector('[data-stand-back]')).toBeNull();
    const remove = row(first).querySelector('[data-stand-remove]') as HTMLElement;
    expect(remove.textContent).toBe(w.removeSign);
    expect(remove.getAttribute('aria-label')).toBe(w.removeLabel(Number(first.replace('stand-', ''))));
    expect(section('stands').querySelector('[data-stand-no-earlier]')).toBeNull();
  });

  it('comparing shows the counts and the changed cell before and after; without a key no „geändert“', () => {
    openDoors();
    act(() => (row(first).querySelector('[data-stand-compare]') as HTMLElement).click());
    const cmp = () => section('stands').querySelector('[data-stand-comparison]') as HTMLElement;
    expect(cmp().getAttribute('data-keyed')).toBe('ja');
    const counts = cmp().querySelector('[data-stand-counts]')?.textContent ?? '';
    expect(counts).toContain(w.count(w.countChanged, 1));
    expect(counts).toContain(w.count(w.countAdded, 0));
    expect(counts).toContain(w.count(w.countRemoved, 0));
    const cell = cmp().querySelector(`[data-stand-cell="${changedColumn.trim()}"]`) as HTMLElement;
    expect(cell.querySelector('[data-stand-before]')?.textContent).toBe(`${w.before} ${firstValue.trim() === '' ? w.empty : w.quoted(firstValue.trim())}`);
    expect(cell.querySelector('[data-stand-after]')?.textContent).toBe(`${w.after} ${w.quoted('GEÄNDERT')}`);

    const select = cmp().querySelector(`select[aria-label="${w.keyColumn}"]`) as HTMLSelectElement;
    act(() => {
      fireEvent.change(select, { target: { value: '' } });
    });
    expect(cmp().getAttribute('data-keyed')).toBe('nein');
    expect(cmp().querySelector('[data-stand-without-key]')?.textContent).toBe(w.withoutKey);
    expect(cmp().textContent).not.toContain(w.countChanged);
    expect(cmp().querySelector('[data-stand-diff="changed"]')).toBeNull();
    expect(cmp().querySelector('[data-stand-counts]')?.textContent).toContain(w.count(w.countAdded, 1));
  });

  it('a Stand without stored content shows the reason and no compare; going back is refused with the store’s reason', async () => {
    const before = useStore.getState().project;
    if (!before) throw new Error('no project');
    act(() => useStore.setState({ project: { ...before, stands: [...before.stands, { id: 'stand-90', source: DOORS, active: false, fileName: 'alt.csv' }] } }));
    try {
      openDoors();
      const old = row('stand-90');
      expect(old.textContent).toContain(w.notStored);
      expect(old.querySelector('[data-stand-compare]')).toBeNull();
      expect(old.querySelector('[data-stand-no-compare]')?.textContent).toBe(w.noCompare);
      act(() => (old.querySelector('[data-stand-back]') as HTMLElement).click());
      await act(async () => {
        (row('stand-90').querySelector('[data-confirm-ask]') as HTMLElement).click();
      });
      await waitFor(() => expect(row('stand-90').querySelector('[data-stand-refused]')?.textContent).toContain('erneut laden'));
      expect(row(second).hasAttribute('data-stand-current')).toBe(true);
    } finally {
      act(() => useStore.setState({ project: before }));
    }
  });

  it('every text key the sections ask for exists', () => {
    const source = readFileSync(fileURLToPath(new NodeURL('./properties-stands.tsx', import.meta.url)), 'utf8');
    const asked = new Set([...source.matchAll(/\bw\.(\w+)/g)].map((m) => m[1] as string));
    expect(asked.size).toBeGreaterThan(20);
    for (const key of asked) expect(w, key).toHaveProperty(key);
  });

  // Last: it changes the data.
  it('going back asks first, then the older Stand is „aktuell“ and the view says an older one is active', async () => {
    openDoors();
    act(() => (row(first).querySelector('[data-stand-back]') as HTMLElement).click());
    // Asked, not done yet.
    expect(row(second).hasAttribute('data-stand-current')).toBe(true);
    const ask = row(first).querySelector('[data-confirm-ask]') as HTMLElement;
    expect(ask.textContent).toBe(w.goBackQuestion);
    await act(async () => {
      ask.click();
    });
    await waitFor(() => expect(row(first).hasAttribute('data-stand-current')).toBe(true));
    expect(row(second).hasAttribute('data-stand-current')).toBe(false);
    expect(section('file-stand').querySelector('[data-stand-older-active]')?.textContent).toBe(w.olderActive);
    expect(useStore.getState().project?.log.some((l) => l.text.includes('wieder aktiv'))).toBe(true);
  });
});
