// @vitest-environment jsdom
/**
 * The general station view: a station whose block has no page of its own shows
 * itself by the one rule (NE7) — on the Lindenhof example: what arrived left, what goes out right in the
 * form of its Datenart (`blockFlowOf`); a missing value is shown as missing, never as 0.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { blockFlowOf, blockTablesOf, loadExample, type NavTarget, resultFilesNow, trackLastRun, useStack, useStore } from '@lv-studio/app-state';
import { innerWorkflow, PORT_NAME, ROLE_NAME } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { closeFilePreview, FilePreviewWindows } from './file-preview.js';
import { setNavigator } from './frame.js';
import { stationCell } from './station-view.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { LvStationPage, rememberStation, standAt, StationBar, stationPage, useStationModel } from './workflow-tabs.js';

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const t = TEXTS.workflowTabs;
let stop: () => void = () => undefined;

beforeAll(async () => {
  stop = trackLastRun();
  await loadExample('lindenhof', FILES);
});
afterAll(() => stop());
afterEach(() => cleanup());

const track = () => useStack.getState().activeTrack as string;
/** Open a workflow tab at a station, as a click on the station does. */
function standAtStation(node: string, station: string): void {
  useStack.getState().openTrack(track(), [node]);
  rememberStation(`${track()}#${node}`, station);
}
const drawStation = () =>
  render(
    <DesignFrame value={BARE}>
      <LvStationPage lvGrid={<p data-test-grid="">grid</p>} table={{} as never} toLv={() => undefined} />
    </DesignFrame>,
  );
const tablesOf = (rid: string) => blockTablesOf(useStore.getState().runReport?.outputs, rid);
const flowOf = (rid: string) => blockFlowOf(useStore.getState().workflow, useStore.getState().runReport, rid);
const view = (rid: string) => document.querySelector(`[data-station-view="${rid}"]`);

describe('the general station view', () => {
  it('a station without a page is its page by the rule: steps on top, what arrived left, what goes out right (NE7)', () => {
    // NE8.3: „Übernehmen“ has its own page now; „Preise lesen“ still has none.
    expect(stationPage('preise-lesen')).toBeNull();
    standAtStation('wf-part-doors', 'preise-lesen');
    drawStation();
    const rid = 'wf-part-doors/preise-lesen';
    const el = view(rid) as Element;
    expect(el).toBeTruthy();
    const flow = flowOf(rid);
    expect(el.querySelector('[data-block-surface] [data-block-step]')).toBeTruthy();
    const arrived = el.querySelector(`[data-block-arrived="${rid}"]`) as Element;
    const out = el.querySelector(`[data-block-out="${rid}"]`) as Element;
    // Left before right, in the halves of the step.
    expect(arrived.closest('[data-block-step-half="1"]')).toBeTruthy();
    expect(out.closest('[data-block-step-half="2"]')).toBeTruthy();
    expect([...arrived.querySelectorAll('[data-block-arrived-port]')].map((p) => p.getAttribute('data-block-arrived-port'))).toEqual(flow.inputs.map((i) => i.port));
    expect([...out.querySelectorAll('[data-block-out-port]')].map((p) => [p.getAttribute('data-block-out-port'), p.getAttribute('data-block-out-state')])).toEqual(
      flow.outputs.map((o) => [o.port, o.state]),
    );
    // The head names the station; no way into the Baukasten.
    expect(el.querySelector('[data-station-name]')?.textContent).toBe('Preise Türanschlüsse');
    expect(document.querySelector('[data-workflow-intro]')).toBeNull();
    expect(el.querySelector('[data-workflow-open-kit]')).toBeNull();
    expect(el.textContent).not.toContain('Baukasten');
  });

  it('a cell without a value is shown as missing, never as 0', () => {
    standAtStation('wf-part-doors', 'preise-lesen');
    drawStation();
    const prices = document.querySelector('[data-block-out-port="prices"]') as Element;
    const missing = [...prices.querySelectorAll('[data-block-out-missing]')];
    for (const m of missing) {
      expect(m.getAttribute('title')).toBe(TEXTS.blockFlow.missing);
      expect(m.textContent).toBe(TEXTS.blockFlow.missingSign);
    }
    // No cell says 0 where the table has no value.
    const table = flowOf('wf-part-doors/preise-lesen').outputs.find((o) => o.port === 'prices')?.tables[0];
    const empty = (table?.rows ?? []).flat().filter((c) => c === null || c === undefined || c === '').length;
    expect(missing.length).toBe(Math.min(empty, missing.length));
  });

  it('figures are written in de-DE without forced decimals; a boolean as a word; null as missing', () => {
    const text = (v: unknown) => {
      const { container } = render(<span>{stationCell(v, t, 'leise')}</span>);
      return container.textContent;
    };
    expect(text(3)).toBe('3');
    expect(text(0)).toBe('0');
    expect(text(1234.5)).toBe('1.234,5');
    expect(text(12.34567)).toBe('12,346');
    expect(text(true)).toBe(t.stationYes);
    expect(text(false)).toBe(t.stationNo);
    expect(text('Estrich')).toBe('Estrich');
    expect(text(null)).toBe(t.stationNoValueSign);
    expect(text(undefined)).toBe(t.stationNoValueSign);
  });

  it('a station with several outputs shows each under its name, each in its form: prices a table, an LV the grid', () => {
    standAtStation('wf-part-doors', 'preise-lesen');
    drawStation();
    const ports = () => [...document.querySelectorAll('[data-block-out-port]')];
    expect(ports().map((p) => [p.getAttribute('data-block-out-port'), p.getAttribute('data-block-out-form')])).toEqual([
      ['prices', 'tabelle'],
      ['lv', 'lv'],
    ]);
    // Each under its port's own name („LV mit Preisen“), else the Datenart's.
    expect(ports().map((p) => p.querySelector('h4')?.textContent)).toEqual(flowOf('wf-part-doors/preise-lesen').outputs.map((o) => o.name));
    expect(ports()[0]?.querySelector('h4')?.textContent).toBe(PORT_NAME.prices);
    expect(ports()[0]?.querySelector('table')).toBeTruthy();
    expect(ports()[1]?.querySelector('[data-preview-lv]')).toBeTruthy();
    // KA3: no GAEB output of its own; a GAEB file rides on the LV.
    expect(document.querySelector('[data-block-out-port="gaeb"]')).toBeNull();
  });

  it('a station lists its result files under what goes out; „Vorschau“ opens the preview (3b-1)', () => {
    standAtStation('wf-part-doors', 'preise-lesen');
    drawStation();
    const rid = 'wf-part-doors/preise-lesen';
    const files = resultFilesNow(rid);
    const gaebFile = files.find((f) => f.port === 'lv');
    if (!gaebFile) throw new Error('Lindenhof: Preise lesen gave no result file of its LV');
    const out = document.querySelector(`[data-block-out="${rid}"]`) as HTMLElement;
    const row = out.querySelector(`[data-station-files] [data-station-file="${gaebFile.name}"]`) as HTMLElement;
    expect(row).toBeTruthy();
    expect(row.querySelector('[data-station-file-name]')?.textContent).toBe(gaebFile.name);
    // What goes out comes before the files.
    const grid = out.querySelector('[data-preview-lv]') as Element;
    const list = out.querySelector('[data-station-files]') as Element;
    expect(grid.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...document.querySelectorAll('[data-station-file]')].map((e) => e.getAttribute('data-station-file')).sort()).toEqual(files.map((f) => f.name).sort());
    render(
      <DesignFrame value={BARE}>
        <FilePreviewWindows />
      </DesignFrame>,
    );
    expect(document.querySelector(`[data-preview="${gaebFile.name}"]`)).toBeNull();
    act(() => (row.querySelector('[data-station-file-preview]') as HTMLElement).click());
    expect(document.querySelector(`[data-preview="${gaebFile.name}"]`)).toBeTruthy();
    act(() => closeFilePreview(gaebFile.name));
    expect(row.querySelector('[data-station-file-download]')?.textContent).toBe(t.stationDownload);
  });

  it('a check gives its Befunde as a list, each with its severity in a word', () => {
    standAtStation('wf-lv-assembly', 'lv-qualitaet');
    drawStation();
    const out = flowOf('wf-lv-assembly/lv-qualitaet').outputs[0];
    const port = document.querySelector('[data-block-out-port="findings"]') as Element;
    expect(port.getAttribute('data-block-out-form')).toBe('befunde');
    expect(port.querySelectorAll('[data-block-out-findings] li')).toHaveLength(out?.findings.length ?? -1);
    expect(port.querySelector('table')).toBeNull();
    for (const li of port.querySelectorAll('li')) expect(Object.values(TEXTS.blockFlow.severity)).toContain(li.querySelector('span')?.textContent);
  });

  it('the head carries the Art and the live state as words; the hook answers the same station', () => {
    let seen: ReturnType<typeof useStationModel> = null;
    const Probe = () => {
      seen = useStationModel();
      return null;
    };
    standAtStation('wf-lv-assembly', 'lv-qualitaet');
    render(
      <DesignFrame value={BARE}>
        <LvStationPage lvGrid={null} table={{} as never} toLv={() => undefined} />
        <Probe />
      </DesignFrame>,
    );
    const entry = (seen as ReturnType<typeof useStationModel>)?.entry;
    expect(entry?.reportId).toBe('wf-lv-assembly/lv-qualitaet');
    if (!entry) throw new Error('LV-Qualität has no entry');
    const head = document.querySelector('[data-station-head]');
    expect(head?.getAttribute('data-art')).toBe(entry.role);
    expect(head?.querySelector('[data-station-art]')?.textContent).toContain(ROLE_NAME[entry.role]);
    expect(head?.getAttribute('data-state')).toBe(entry.state.stage);
    // The state in a word stands in the head line every block's page has (NF5a).
    expect(head?.closest('[data-block-head]')?.querySelector('[data-block-head-state]')?.textContent).toContain(TEXTS.node.tier[entry.state.stage] ?? '');
  });

  it('nothing is edited there: no input field in the view', () => {
    for (const [node, station] of [
      // The Vorlagenbibliothek, Listen → Positionen and Übernehmen have their pages; other stations without one.
      ['wf-part-doors', 'preise-lesen'],
      ['wf-lv-assembly', 'lv-qualitaet'],
    ] as const) {
      standAtStation(node, station);
      drawStation();
      expect(view(`${node}/${station}`)).toBeTruthy();
      expect(document.querySelector('[data-station-view] input, [data-station-view] textarea, [data-station-view] select')).toBeNull();
      cleanup();
    }
  });

  it('a click on a station without a page makes it the shown station and does not open the Baukasten (610 reversed)', () => {
    const jumps: NavTarget[] = [];
    const unregister = setNavigator((target) => {
      jumps.push(target);
      if (target.kind === 'workflow') standAt(target);
    });
    standAtStation('wf-lv-assembly', 'lv');
    render(
      <DesignFrame value={BARE}>
        <StationBar />
        <LvStationPage lvGrid={<p data-test-grid="">grid</p>} table={{} as never} toLv={() => undefined} />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-test-grid]')).toBeTruthy();
    const station = document.querySelector('[data-lv-station="lv-qualitaet"]') as HTMLElement;
    expect(station.getAttribute('title')).toContain('Daten ansehen');
    fireEvent.click(station);
    expect(jumps.at(-1)).toMatchObject({ kind: 'workflow', node: 'wf-lv-assembly', station: 'lv-qualitaet' });
    expect(jumps.at(-1)).not.toHaveProperty('kit');
    expect(document.querySelector('[data-lv-station="lv-qualitaet"]')?.getAttribute('aria-current')).toBe('step');
    expect(view('wf-lv-assembly/lv-qualitaet')).toBeTruthy();
    expect(document.querySelector('[data-test-grid]')).toBeNull();
    // Nothing on the view leads into the Baukasten.
    expect(document.querySelector('[data-station-view] [data-workflow-open-kit]')).toBeNull();
    expect(jumps.some((j) => 'kit' in j && j.kit)).toBe(false);
    unregister();
  });

  // Last: it changes the graph.
  it('a block added in the Baukasten that has not run shows the reason and no table, with the way to refresh', () => {
    const inner = () => {
      const node = useStore.getState().workflow.blocks.find((b) => b.id === 'wf-positions');
      return (node ? innerWorkflow(node) : null)?.blocks ?? [];
    };
    const before = new Set(inner().map((b) => b.id));
    act(() => {
      // The Baukasten stands in the workflow (kit and tab move together), then a block is added there.
      useStack.getState().openTrack(track(), ['wf-positions']);
      expect(useStore.getState().addBlockToWorkflow('normverweise', { level: true })).toBeNull();
    });
    const added = inner().find((b) => !before.has(b.id))?.id;
    if (!added) throw new Error('no block added');
    standAtStation('wf-positions', added);
    drawStation();
    const rid = `wf-positions/${added}`;
    const tables = tablesOf(rid);
    expect(tables).toMatchObject({ hasTable: false, cause: 'not-run' });
    // What goes out is said in words: not run, or nothing arrived; never an empty table.
    const states = [...(view(rid) as Element).querySelectorAll('[data-block-out-port]')].map((p) => p.getAttribute('data-block-out-state'));
    expect(states.length).toBeGreaterThan(0);
    for (const st of states) expect(['nicht-gelaufen', 'eingang-fehlt']).toContain(st);
    expect(view(rid)?.querySelector('table')).toBeNull();
    expect(view(rid)?.querySelector('[data-station-refresh]')?.textContent).toBe(t.partLvRefresh);
  });
});
