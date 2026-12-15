// @vitest-environment jsdom
/**
 * „Aktualisieren“ within reach, on screen: wherever
 * something says „nicht aktuell“, ↻ stands right there; „alle aktualisieren“ where she stands while
 * anything in the Gewerk is not current; a Workflow node in the graph says „nicht aktuell“ in words
 * beside its sign.
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { type NavTarget, refreshAll, refreshMainLv, runMarksNow, useStack, useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Design, DesignFrame } from '../controls/design.js';
import { setNavigator } from './frame.js';
import { LvStatusLine } from './lv-status.js';
import { importFile, type MotorServices, setMotor, setRoomMapping } from '../motor.js';
import { NodeSign } from './node.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { LvStationPage, rememberStation, standAt, StationBar, WorkflowTabs } from './workflow-tabs.js';

const t = TEXTS.refresh;
const motor: MotorServices = {
  reportMessage: () => {},
  recalculate: async () => {},
  projectEnsure: () => {},
  openProjectFile: async () => {},
  lvChanged: () => {},
  fileQuestions: () => {},
};
const G: Design = { ...BARE, motor };
const draw = (part: ReactNode) => render(<DesignFrame value={G}>{part}</DesignFrame>);
const ROOMS = ['Nr;Bezeichnung;Geschoss;Fläche m²;Umfang m;Höhe m', 'E.01;Büro;EG;20,00;18,00;2,75', 'E.02;Flur;EG;12,00;16,00;2,75', ''].join(String.fromCharCode(10));
const TRACK = 'bodenbelag/lv-erstellung';
let unregister: () => void = () => undefined;

/** A new project with an LV, then the room list's mapping changed: the quantities and all behind them are not current. */
beforeEach(async () => {
  setMotor(motor);
  unregister = setNavigator((target: NavTarget) => {
    if (target.kind === 'workflow') standAt(target);
  });
  useStore.getState().newProject();
  useStack.setState({ now: () => '2026-11-19T09:00:00.000Z' });
  useStack.getState().newProject('2d', 'Neu', ['Bodenbelag']);
  await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
  await refreshAll();
  await setRoomMapping('Umfang m', '');
  expect(runMarksNow().changed.has('wf-lv-assembly/lv')).toBe(true);
});
afterEach(() => {
  unregister();
  cleanup();
});

const changed = () => runMarksNow().changed;

describe('↻ right at every mark „nicht aktuell“', () => {
  it('a tab: ↻ beside it, outside its button, named „aktualisieren“; it updates that workflow and what it needs', async () => {
    draw(<WorkflowTabs />);
    const tab = document.querySelector('[data-workflow-tab="wf-quantities"]') as HTMLElement;
    expect(tab.querySelector('[data-node-stale]')).not.toBeNull();
    const refresh = tab.nextElementSibling as HTMLButtonElement;
    expect(refresh.getAttribute('data-stale-refresh')).toBe('wf-quantities');
    expect(refresh.textContent).toBe(t.refreshSign);
    expect(refresh.getAttribute('aria-label')).toBe(t.refreshNow);
    expect(refresh.getAttribute('title')).toBe(t.refreshNow);
    expect(tab.querySelector('[data-stale-refresh]')).toBeNull();
    // A current tab has none.
    expect(document.querySelector('[data-stale-refresh="wf-planning"]')).toBeNull();
    await act(async () => {
      fireEvent.click(refresh);
    });
    await waitFor(() => expect([...changed()].some((k) => k.startsWith('wf-quantities/'))).toBe(false));
    expect(changed().has('wf-lv-assembly/lv')).toBe(true);
  });

  it('a station: ↻ beside it; it updates that station and what it needs before it, nothing behind it', async () => {
    useStack.getState().openTrack(TRACK, ['wf-lv-assembly']);
    draw(<StationBar />);
    const station = document.querySelector('[data-lv-station="lv-qualitaet"]') as HTMLElement;
    const refresh = station.nextElementSibling as HTMLButtonElement;
    expect(refresh.getAttribute('data-stale-refresh')).toBe('wf-lv-assembly/lv-qualitaet');
    expect(refresh.getAttribute('aria-label')).toBe(t.refreshNow);
    await act(async () => {
      fireEvent.click(refresh);
    });
    await waitFor(() => expect(changed().has('wf-lv-assembly/lv-qualitaet')).toBe(false));
    expect(changed().has('wf-lv-assembly/lv')).toBe(false);
    expect(changed().has('wf-output/lv-ausgeben')).toBe(true);
  });

  it('the station view and a module page: the mark with ↻ at their head', () => {
    useStack.getState().openTrack(TRACK, ['wf-lv-assembly']);
    rememberStation(`${TRACK}#wf-lv-assembly`, 'lv-qualitaet');
    const { unmount } = draw(<LvStationPage lvGrid={<p>grid</p>} table={{} as never} toLv={() => undefined} />);
    expect(document.querySelector('[data-block-head-refresh="wf-lv-assembly/lv-qualitaet"]')).not.toBeNull();
    unmount();
    useStack.getState().openTrack(TRACK, ['wf-prices']);
    rememberStation(`${TRACK}#wf-prices`, 'schaetzpreise');
    draw(<LvStationPage lvGrid={<p>grid</p>} table={{} as never} toLv={() => undefined} />);
    expect(document.querySelector('[data-block-head-refresh="wf-prices/schaetzpreise"]')).not.toBeNull();
    expect(document.body.textContent).toContain(`${t.refreshSign} ${t.stale}`);
  });
});

describe('„alle aktualisieren“ where she stands', () => {
  it('at the end of the station strip only while anything in the Gewerk is not current', async () => {
    useStack.getState().openTrack(TRACK, ['wf-planning']);
    draw(<StationBar />);
    const all = document.querySelector('[data-station-actions] [data-refresh-all-button]') as HTMLElement;
    expect(all).not.toBeNull();
    await act(async () => {
      fireEvent.click(all);
    });
    await waitFor(() => expect(changed().size).toBe(0));
    expect(document.querySelector('[data-refresh-all-button]')).toBeNull();
  });

  it('above the LV: with ↻; once the LV is current and Bausteine behind it are not, one sentence and „alle aktualisieren“', async () => {
    draw(<LvStatusLine />);
    expect(document.querySelector('[data-lv-status="stale"] [data-refresh-all-button]')).not.toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.refreshNow }));
    });
    await waitFor(() => expect(document.querySelector('[data-lv-status="behind"]')).not.toBeNull());
    const line = document.querySelector('[data-lv-status="behind"]') as HTMLElement;
    expect(line.textContent).toContain(t.behindLvStale);
    await act(async () => {
      fireEvent.click(line.querySelector('[data-refresh-all-button]') as HTMLElement);
    });
    await waitFor(() => expect(document.querySelector('[data-lv-status]')).toBeNull());
    expect(changed().size).toBe(0);
  });
});

describe('a Workflow node says „nicht aktuell“ in words', () => {
  it('the sign on the node in the graph has the word beside it', () => {
    useStore.getState().kitJump([]);
    draw(<NodeSign id="wf-quantities" onOpen={() => undefined} />);
    const sign = document.querySelector('[data-knoten-zeichen]') as HTMLElement;
    expect(sign.getAttribute('data-knoten-zeichen')).toBe('veraltet');
    expect(sign.textContent).toBe(`${TEXTS.node.sign.veraltet} ${TEXTS.node.tier.veraltet}`);
  });

  it('the word has its own rule in the kit window: one line above the sign, in the node’s colours (Q1: it was white on a light ground over ⤓)', () => {
    const css = readFileSync(fileURLToPath(new NodeURL('./kit-window.css', import.meta.url)), 'utf8');
    const rule = css.split(String.fromCharCode(10)).find((l) => l.includes('[data-knoten-wort]')) ?? '';
    expect(rule).toContain('white-space: nowrap');
    expect(rule).toContain('color: var(--kn-fg)');
    expect(rule).toContain('background: var(--kn-bg)');
    expect(rule).toContain('bottom: calc(100% + 3px)');
  });
});

describe('a workflow whose LV is current says „dahinter nicht aktuell“ (Q2)', () => {
  it('after ↻ on the LV: the LV station is current; the tab and the node say „dahinter nicht aktuell“; the tab’s ↻ updates them', async () => {
    await act(async () => {
      await refreshMainLv();
    });
    const stale = [...changed()].filter((k) => k.startsWith('wf-lv-assembly/'));
    expect(stale.length).toBeGreaterThan(0);
    expect(changed().has('wf-lv-assembly/lv')).toBe(false);
    expect(runMarksNow().behind.has('wf-lv-assembly')).toBe(true);
    draw(<WorkflowTabs />);
    const tab = document.querySelector('[data-workflow-tab="wf-lv-assembly"]') as HTMLElement;
    const mark = tab.querySelector('[data-node-stale]') as HTMLElement;
    expect(mark.getAttribute('data-node-stale')).toBe('behind');
    expect(mark.textContent).toBe(` ${t.refreshSign} ${t.staleBehind}`);
    useStore.getState().kitJump([]);
    draw(<NodeSign id="wf-lv-assembly" onOpen={() => undefined} />);
    expect(document.querySelector('[data-knoten-zeichen]')?.textContent).toBe(`${TEXTS.node.sign.veraltet} ${t.staleBehind}`);
    await act(async () => {
      fireEvent.click(tab.nextElementSibling as HTMLElement);
    });
    await waitFor(() => expect([...changed()].some((k) => k.startsWith('wf-lv-assembly/'))).toBe(false));
  });

  it('while the LV itself is not current the tab says „nicht aktuell“', () => {
    expect(runMarksNow().behind.has('wf-lv-assembly')).toBe(false);
    draw(<WorkflowTabs />);
    const mark = document.querySelector('[data-workflow-tab="wf-lv-assembly"] [data-node-stale]') as HTMLElement;
    expect(mark.getAttribute('data-node-stale')).toBe('');
    expect(mark.textContent).toBe(` ${t.refreshSign} ${t.stale}`);
  });
});
