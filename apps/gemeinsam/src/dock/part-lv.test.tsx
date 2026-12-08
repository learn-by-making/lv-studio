// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, trackLastRun, useStack, useStore } from '@lv-studio/app-state';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { navigationNow } from './frame.js';
import { closePageWindow, openPageWindow, PageWindows } from './page-window.js';
import { isMainLv, mainLvId } from './part-lv.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { minimizeWindow, restoreWindow, WindowFrame } from './window-frame.js';
import { LvStationPage, rememberStation, usePartLvStation } from './workflow-tabs.js';

/**
 * Part LVs show their own LV: in Lindenhof „Teil-LV Böden“ has 11 positions and
 * „Teil-LV Türen“ 6, the main LV 17. The station, the page and the Preisauffächerung of a part
 * workflow read the block's run output, never the Gewerk's LV or the last block that ran.
 */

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

describe('part LVs', () => {
  it('the station of a part LV counts its own positions; the main LV keeps the Gewerk’s', () => {
    const nav = navigationNow();
    const station = (wf: string, id: string) => nav?.workflows.find((w) => w.node === wf)?.stations.find((s) => s.id === id);
    expect(station('wf-part-floors', 'lv-3')?.count).toBe('11 Pos.');
    expect(station('wf-part-doors', 'lv-4')?.count).toBe('6 Pos.');
    expect(station('wf-positions', 'lv-2')?.count).toBe('11 Pos.');
    expect(station('wf-lv-assembly', 'lv')?.count).toBe('17 Pos.');
    // The Schätzpreise of a part workflow does not take the count of the Gewerk's step.
    expect(station('wf-part-floors', 'schaetzpreise')?.count).toBeUndefined();
  });

  it('a part LV’s page shows that LV read only, with the line that says where it is edited', () => {
    const root = useStore.getState().workflow;
    expect(mainLvId(root)).toBe('wf-lv-assembly/lv');
    expect(isMainLv(root, 'wf-part-floors/lv-3')).toBe(false);
    standAtStation('wf-part-floors', 'lv-3');
    drawStation();
    expect(document.querySelector('[data-test-grid]')).toBeNull();
    expect(screen.getByText(t.partLv('LV Bodenbelag'))).toBeTruthy();
    const oz = [...document.querySelectorAll('[data-part-lv] tbody tr td:first-child')].map((c) => c.textContent);
    expect(oz.filter((x) => /^1\.\d\d\.\d{4}$/.test(x ?? ''))).toHaveLength(11);
    expect(new Set(oz).size).toBe(oz.length);
    expect(document.querySelector('[data-part-lv] input, [data-part-lv] textarea')).toBeNull();
  });

  it('the main LV’s station keeps the layout’s editable grid', () => {
    standAtStation('wf-lv-assembly', 'lv');
    drawStation();
    expect(document.querySelector('[data-test-grid]')).toBeTruthy();
    expect(document.querySelector('[data-part-lv]')).toBeNull();
  });

  it('the Preisauffächerung of a part workflow is that block’s, made from the part LV coming in', () => {
    standAtStation('wf-part-floors', 'schaetzpreise');
    drawStation();
    expect(document.querySelector('[data-auffaecherung-zahlen]')?.textContent).toMatch(/^11 Positionen/);
    cleanup();
    standAtStation('wf-lv-assembly', 'schaetzpreise-2');
    drawStation();
    expect(document.querySelector('[data-auffaecherung-zahlen]')?.textContent).toMatch(/^17 Positionen/);
  });

  it('a part LV in a page window of its own is read only too', () => {
    act(() => openPageWindow({ key: `${track()}/wf-part-doors/lv-4`, page: 'lv', name: 'Teil-LV Türen', block: 'wf-part-doors/lv-4' }));
    render(
      <DesignFrame value={BARE}>
        <PageWindows lvGrid={<p data-test-grid="">grid</p>} table={{} as never} toLv={() => undefined} />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-part-lv="wf-part-doors/lv-4"]')).toBeTruthy();
    expect(document.querySelector('[data-test-grid]')).toBeNull();
    act(() => closePageWindow(`${track()}/wf-part-doors/lv-4`));
  });

  it('a layout’s foot and toolbar read the part LV the page shows, not the main LV', () => {
    const Probe = () => {
      const part = usePartLvStation();
      return <p data-probe="">{part ? `${part.block} ${part.name} ${part.positions.length}` : 'Haupt-LV'}</p>;
    };
    standAtStation('wf-part-floors', 'lv-3');
    render(<Probe />);
    expect(document.querySelector('[data-probe]')?.textContent).toBe('wf-part-floors/lv-3 Teil-LV Böden 11');
    cleanup();
    standAtStation('wf-lv-assembly', 'lv');
    render(<Probe />);
    expect(document.querySelector('[data-probe]')?.textContent).toBe('Haupt-LV');
    cleanup();
    // A station without the LV grid (the Schätzpreise) is no part LV either.
    standAtStation('wf-part-floors', 'schaetzpreise');
    render(<Probe />);
    expect(document.querySelector('[data-probe]')?.textContent).toBe('Haupt-LV');
  });
});

describe('a page opened from the Baukasten comes to the front', () => {
  it('the frame goes small and comes back as it was', () => {
    render(
      <DesignFrame value={BARE}>
        <WindowFrame id="probe" title="Probe" onClose={() => undefined}>
          <p>Inhalt</p>
        </WindowFrame>
      </DesignFrame>,
    );
    const frame = () => document.querySelector('[data-window="probe"]')?.getAttribute('data-window-mode');
    expect(frame()).toBe('float');
    act(() => {
      expect(minimizeWindow('probe')).toBe(true);
    });
    expect(frame()).toBe('min');
    act(() => restoreWindow('probe'));
    expect(frame()).toBe('float');
    expect(minimizeWindow('nicht-offen')).toBe(false);
  });

  it('small frames lie side by side: each its slot, the next moves up when one comes back', () => {
    render(
      <DesignFrame value={BARE}>
        <WindowFrame id="eins" title="Eins" onClose={() => undefined}>
          <p>1</p>
        </WindowFrame>
        <WindowFrame id="zwei" title="Zwei" onClose={() => undefined}>
          <p>2</p>
        </WindowFrame>
      </DesignFrame>,
    );
    const slot = (id: string) => document.querySelector(`[data-window="${id}"]`)?.getAttribute('data-window-slot') ?? null;
    expect(slot('eins')).toBeNull();
    act(() => {
      minimizeWindow('eins');
      minimizeWindow('zwei');
    });
    expect([slot('eins'), slot('zwei')]).toEqual(['0', '1']);
    expect((document.querySelector('[data-window="zwei"]') as HTMLElement).style.getPropertyValue('--window-slot')).toBe('1');
    act(() => restoreWindow('eins'));
    expect([slot('eins'), slot('zwei')]).toEqual([null, '0']);
  });
});
