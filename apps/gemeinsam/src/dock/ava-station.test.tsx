// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, trackLastRun, useStack, useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { navigationNow } from './frame.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { LvStationPage, rememberStation, stationPage } from './workflow-tabs.js';

/**
 * The AVA-Datenaustausch is a station of the Ausgabe, so step 8 of the demo
 * checklist runs with Lindenhof in the UI: the X83 to the AVA (stopped by the positions without
 * quantity until the override), the Rundreise self test, and the offers read back.
 */

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}
const t = TEXTS.ava;
const outputStations = () => navigationNow()?.workflows.find((w) => w.node === 'wf-output')?.stations ?? [];

afterEach(() => cleanup());

describe('a new project’s Ausgabe', () => {
  it('has the station AVA-Datenaustausch, and its page is the AVA page', () => {
    useStack.getState().newProject('2d', 'Neubau', [{ name: 'Maler' }]);
    const stations = navigationNow()?.workflows.find((w) => w.label === 'Ausgabe')?.stations ?? [];
    const ava = stations.find((s) => s.definition === 'ava-austausch');
    expect(ava?.label).toBe('AVA-Datenaustausch');
    expect(stationPage(ava?.definition)).toBe('ava');
  });
});

describe('Lindenhof: the AVA dispatch from the Ausgabe (demo step 8)', () => {
  let stop: () => void = () => undefined;
  beforeAll(async () => {
    stop = trackLastRun();
    await loadExample('lindenhof', FILES);
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() });
  });
  afterAll(() => stop());

  const draw = () => {
    const track = useStack.getState().activeTrack as string;
    useStack.getState().openTrack(track, ['wf-output']);
    rememberStation(`${track}#wf-output`, 'ava-austausch');
    return render(
      <DesignFrame value={BARE}>
        <LvStationPage lvGrid={<p data-test-grid="">grid</p>} table={{} as never} toLv={() => undefined} />
      </DesignFrame>,
    );
  };

  it('the Ausgabe lists „LV ausgeben“ and the AVA-Datenaustausch', () => {
    expect(outputStations().map((s) => s.definition)).toEqual(['lv-ausgeben', 'ava-austausch']);
  });

  it('the station opens the dispatch: stopped by the five positions without quantity until the override', async () => {
    draw();
    expect(document.querySelector('[data-versand]')).toBeTruthy();
    expect(document.querySelector('[data-missing-quantity]')?.getAttribute('data-missing-quantity')).toBe('5');
    fireEvent.change(screen.getByLabelText(t.occasion), { target: { value: 'Ausschreibung Bodenbelag' } });
    fireEvent.change(screen.getByLabelText(t.version), { target: { value: '3.3' } });
    const send = () => screen.getByRole('button', { name: t.send }) as HTMLButtonElement;
    expect(send().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(t.allowMissingQuantity));
    expect(send().disabled).toBe(false);
    await act(async () => {
      fireEvent.click(send());
    });
    expect(await screen.findByText(t.dispatched(1, 'Bürohaus_Lindenhof_LV.X83'))).toBeTruthy();
    expect(useStore.getState().avaProcesses().filter((v) => v.richtung === 'aus')).toHaveLength(1);
    // The override holds for this one dispatch.
    expect((screen.getByLabelText(t.allowMissingQuantity) as HTMLInputElement).checked).toBe(false);
  });

  it('„Rundreise-Test“ shows what the own reader gets back: all 17 positions', () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: t.roundTrip }));
    expect(document.querySelector('[data-versand]')?.textContent).toMatch(/17 von 17 Position\(en\) kommen unverändert zurück/);
  });

  it('the shipped offer X84 comes back as the answer to that dispatch, with every position', async () => {
    const name = '14_Angebot_Belag-und-Boden-Sued_Bodenbelag_Lindenhof.X84';
    const r = await useStore.getState().avaFeedbackRead({ name, inhalt: FILES[`lindenhof/${name}`] as Uint8Array });
    if (!r.ok) throw new Error(r.grund);
    expect(r.vorgang.phase).toBe('X84');
    expect(r.vorgang.bezug?.sicherheit).toBe('eindeutig');
    expect(r.vorgang.rueckmeldung?.nurInDatei).toEqual([]);
    expect(r.vorgang.rueckmeldung?.nurImLv).toEqual([]);
  });
});
