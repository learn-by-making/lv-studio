// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { refreshAll, useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Design, DesignFrame } from '../controls/design.js';
import { GonePositions, LvCreateButton, LvStatusLine } from './lv-status.js';
import { importFile, type MotorServices, setMotor, setRoomMapping } from '../motor.js';
import { ExportView } from '../pages/project-pages.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.refresh;
const motor: MotorServices = {
  reportMessage: () => {},
  recalculate: async () => {},
  projectEnsure: () => {
    if (!useStore.getState().project) useStore.getState().newProject();
  },
  openProjectFile: async () => {},
  lvChanged: () => {},
  fileQuestions: () => {},
};
const G: Design = { ...BARE, motor };
const draw = (part: ReactNode) => render(<DesignFrame value={G}>{part}</DesignFrame>);
const st = () => useStore.getState();
const ROOMS = ['Nr;Bezeichnung;Geschoss;Fläche m²;Umfang m;Höhe m', 'E.01;Büro;EG;20,00;18,00;2,75', 'E.02;Flur;EG;12,00;16,00;2,75', ''].join(String.fromCharCode(10));

beforeEach(() => {
  setMotor(motor);
  st().newProject();
});
afterEach(() => cleanup());

describe('„LV erzeugen“ and „nicht aktuell“ on the LV page', () => {
  it('without input „LV erzeugen“ is disabled and says why; with a room list it makes the LV', async () => {
    draw(<LvStatusLine />);
    const button = screen.getByRole('button', { name: t.createLvTitle }) as HTMLButtonElement;
    expect(button.textContent).toBe(t.createLv);
    expect(button.disabled).toBe(true);
    expect(screen.getByText(t.createLvNoInput).getAttribute('title')).toBe(t.createLvNoInputTip);
    await act(async () => {
      await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    });
    // Loading made no LV.
    expect(st().project?.positions).toEqual([]);
    expect((screen.getByRole('button', { name: t.createLvTitle }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(t.createLvNoInput)).toBeNull();
    await act(async () => {
      screen.getByRole('button', { name: t.createLvTitle }).click();
    });
    await waitFor(() => expect(st().project?.positions.length).toBeGreaterThan(0));
    // An LV that is current: no line, no button.
    expect(screen.queryByRole('button', { name: t.createLvTitle })).toBeNull();
    expect(document.querySelector('[data-lv-status]')).toBeNull();
  });

  it('a changed input: the line names it, ↻ updates the main LV, and the line is gone', async () => {
    await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    await refreshAll();
    const lv = structuredClone(st().project?.positions);
    draw(<LvStatusLine />);
    await act(async () => {
      await setRoomMapping('Umfang m', '');
    });
    const line = document.querySelector('[data-lv-status]') as HTMLElement;
    expect(line.textContent).toContain(`${t.refreshSign} ${t.stale}`);
    expect(line.textContent).toContain(t.lvChanged('Raumliste (Raumliste.csv)'));
    // No sentence repeating the state beside its mark (NF8b).
    expect(line.textContent).not.toContain(t.lvStale);
    const refresh = screen.getByRole('button', { name: t.refreshNow });
    expect(refresh.textContent).toBe(t.refreshSign);
    expect(refresh.getAttribute('title')).toBe(t.lvRefreshTitle);
    expect(st().project?.positions).toEqual(lv);
    await act(async () => {
      refresh.click();
    });
    await waitFor(() => expect(document.querySelector('[data-lv-status]')).toBeNull());
    expect(st().project?.positions).not.toEqual(lv);
    expect(st().pendingSources).toEqual([]);
  });

  it('„LV erzeugen“ on „Quellen“ shows only while there is no LV', async () => {
    await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    const { rerender } = draw(<LvCreateButton />);
    expect(screen.getByRole('button', { name: t.createLvTitle })).toBeTruthy();
    await act(async () => {
      await refreshAll();
    });
    rerender(<DesignFrame value={G}>{<LvCreateButton />}</DesignFrame>);
    expect(screen.queryByRole('button', { name: t.createLvTitle })).toBeNull();
  });
});

describe('export of an LV that is not current asks once', () => {
  it('„abbrechen“ writes nothing, „ausgeben“ writes the file', async () => {
    await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    await refreshAll();
    await setRoomMapping('Umfang m', '');
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    draw(<ExportView only={['csv']} />);
    const exportButton = () => screen.getByRole('button', { name: TEXTS.projectPages.export.button });
    fireEvent.click(exportButton());
    const question = document.querySelector('[data-stale-export]') as HTMLElement;
    expect(question.textContent).toContain('Das LV ist nicht aktuell. Seit der letzten Aktualisierung geändert: Raumliste (Raumliste.csv). Trotzdem ausgeben?');
    fireEvent.click(screen.getByRole('button', { name: t.exportCancel }));
    expect(document.querySelector('[data-stale-export]')).toBeNull();
    expect(st().project?.outputs).toHaveLength(0);
    fireEvent.click(exportButton());
    await act(async () => {
      screen.getByRole('button', { name: t.exportAnyway }).click();
    });
    await waitFor(() => expect(st().project?.outputs).toHaveLength(1));
    click.mockRestore();
  });
});

describe('positions whose source row is gone', () => {
  it('are listed under the LV with sign and word, the manual quantity and its reason', async () => {
    await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    await refreshAll();
    const project = st().project;
    if (!project) throw new Error('kein Projekt');
    const [first, ...rest] = project.positions;
    if (!first) throw new Error('keine Position');
    const gone = { ...first, flags: { isRemoved: true }, quantityMissing: true, overrides: { quantity: { value: 99, original: 1, date: '2026-11-19T00:00:00.000Z', reason: 'Aufmaß vor Ort' } } };
    useStore.setState({ project: { ...project, positions: [gone, ...rest] } });
    draw(<GonePositions />);
    const t2 = TEXTS.lvTable.gone;
    expect(document.querySelector('[data-gone-positions]')?.textContent).toContain(`${t2.sign} ${t2.count(1)}`);
    const row = document.querySelector(`[data-gone-position="${first.key}"]`) as HTMLElement;
    expect(row.textContent).toContain(`${t2.sign} ${t2.word}`);
    expect(row.textContent).toContain(first.oz);
    expect(row.textContent).toContain('Grund: Aufmaß vor Ort');
  });
});
