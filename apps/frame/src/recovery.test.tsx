// @vitest-environment jsdom
/**
 * NB2: after a reload with a backup of unsaved work, the frame offers it once on the start page —
 * the project's name, date and time, „Wiederherstellen“ and „Verwerfen“ — and „Wiederherstellen“
 * brings back the whole project: the second LV and the file of the Ablage too, marked unsaved.
 */
import 'fake-indexeddb/auto';
import { ablageOf, discardBackup, projectFrom, useRecovery, useStack, useStore, writeBackup } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { WORKFLOW_NODE_ID } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';

const T_OUT = { timeout: 30000 };
const sp = () => useStack.getState();
const s = () => useStore.getState();
const ROOMS = 'Raum-Nr;Raumname;Fläche [m²]\n0.01;Flur;12,50\n0.02;Büro;18,20\n';

/** Unsaved work in two LVs and a file in the first one's Ablage, kept as the backup; then the reload. */
async function backupOfWork(): Promise<void> {
  sp().newProject('2d', 'Gemeindehaus Lindenallee', ['Bodenbelag', 'Maler']);
  const [first, second] = (sp().stack?.tracks ?? []).filter((t) => t.phase === 'lv-erstellung');
  sp().openTrack(first!.id);
  const node = s().workflow.blocks.find((b) => b.definition === WORKFLOW_NODE_ID);
  expect(await s().nodeFileAdd([node!.id], { name: 'Raumliste_Lindenallee.csv', inhalt: ROOMS })).toBeNull();
  sp().openTrack(second!.id);
  s().addManualPosition();
  expect(await writeBackup('2026-12-09T16:45:00.000Z')).toBe(true);
  closeProject();
  useStore.setState({ dirty: false, saved: false });
}

beforeEach(async () => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START });
  await discardBackup();
});

afterEach(async () => {
  cleanup();
  closeProject();
  await discardBackup();
});

const offer = () => document.querySelector('[data-recovery]');

describe('„Wiederherstellen“ after a reload (NB2)', () => {
  it('offers the backup with name, date and time, and restores the whole project', async () => {
    await backupOfWork();
    render(<FrameLayout search="" />);
    await waitFor(() => expect(offer()?.getAttribute('data-recovery')).toBe('angebot'), T_OUT);
    const day = new Date('2026-12-09T16:45:00.000Z').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    expect(offer()?.textContent).toContain('„Gemeindehaus Lindenallee“');
    expect(offer()?.textContent).toContain(day);
    expect(offer()?.textContent).toContain('Wiederherstellen');
    expect(offer()?.textContent).toContain('Verwerfen');

    await act(async () => void fireEvent.click(offer()!.querySelector('[data-recovery-restore]') as HTMLElement));
    await waitFor(() => expect(sp().stack?.name).toBe('Gemeindehaus Lindenallee'), T_OUT);
    await waitFor(() => expect(offer()).toBeNull(), T_OUT);
    expect(s()).toMatchObject({ dirty: true, saved: false });
    const stack = sp().stack!;
    const lvs = stack.tracks.filter((t) => t.phase === 'lv-erstellung');
    expect(stack.trades.map((t) => t.name)).toEqual(['Bodenbelag', 'Maler']);
    // The second LV with its position.
    expect(projectFrom(lvs[1]!.content).positions).toHaveLength(1);
    // The file of the Ablage, in the first LV.
    act(() => void sp().openTrack(lvs[0]!.id));
    expect(ablageOf(s().workflow, s().blockFiles).map((e) => e.name)).toEqual(['Raumliste_Lindenallee.csv']);
  });

  it('„Verwerfen“ forgets the backup and is not offered again', async () => {
    await backupOfWork();
    render(<FrameLayout search="" />);
    await waitFor(() => expect(offer()).not.toBeNull(), T_OUT);
    await act(async () => void fireEvent.click(offer()!.querySelector('[data-recovery-discard]') as HTMLElement));
    await waitFor(() => expect(offer()).toBeNull(), T_OUT);
    expect(sp().stack).toBeNull();
    expect(useRecovery.getState()).toEqual({ offer: null, unreadable: false });
  });
});
