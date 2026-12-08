// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { useStack } from '@lv-studio/app-state';
import { addTrack } from '@lv-studio/stapel';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { ProjectCrumb, ProjectGraphView, showProjectLevel, WithProjectLevel } from './project-graph.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.projectGraph;
let said: string[] = [];

beforeEach(() => {
  said = [];
  useStack.getState().newProject('2d', 'Lindenhof', ['Maler']);
  useStack.getState().aendere((s, w) => addTrack(s, { phase: 'vergabe', trade: 'maler' }, w));
});
afterEach(() => {
  cleanup();
  showProjectLevel(false);
});

const show = (content: React.ReactNode) =>
  render(<DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>{content}</DesignFrame>);
const inflows = () => useStack.getState().stack?.inflows ?? [];

describe('the project level of the Baukasten', () => {
  it('every workflow is a node with its inputs and outputs, the open one marked', () => {
    show(<ProjectGraphView />);
    const s = useStack.getState().stack!;
    expect(document.querySelectorAll('[data-project-node]').length).toBe(s.tracks.length);
    const quantities = document.querySelector('[data-project-node="maler/lv-erstellung"]') as HTMLElement;
    expect(quantities.hasAttribute('data-aktiv')).toBe(true);
    expect(quantities.querySelector('[data-project-out="lv"]')?.hasAttribute('data-benutzt')).toBe(true);
    expect(quantities.textContent).toContain(t.noRun);
    // Hinweise wires are hidden until asked for.
    const accordingTo = inflows().filter((z) => z.from.output !== 'hinweise').length;
    expect(document.querySelectorAll('[data-project-wire]').length).toBe(accordingTo);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: t.showHints }));
    });
    expect(document.querySelectorAll('[data-project-wire]').length).toBe(inflows().length);
  });

  it('unwire an input, then wire it again: output first, then the input of the same name', () => {
    show(<ProjectGraphView />);
    const before = inflows().length;
    const lv = document.querySelector('[data-project-node="maler/lv-erstellung"]') as HTMLElement;
    act(() => {
      fireEvent.click(lv.querySelector('[data-project-unwire="raeume"]') as HTMLElement);
    });
    expect(inflows().length).toBe(before - 1);
    expect(said.at(-1)).toMatch(/^Gelöst: Räume/);
    // A wrong name is refused with the reason.
    act(() => {
      fireEvent.click(document.querySelector('[data-project-node="grundlagen"] [data-project-out="raeume"]') as HTMLElement);
    });
    act(() => {
      fireEvent.click(document.querySelector('[data-project-node="maler/lv-erstellung"] [data-project-in="kostenrahmen"]') as HTMLElement);
    });
    expect(said.at(-1)).toBe(t.wrongInput('Räume', 'Kostenrahmen'));
    act(() => {
      fireEvent.click(document.querySelector('[data-project-node="maler/lv-erstellung"] [data-project-in="raeume"]') as HTMLElement);
    });
    expect(inflows().length).toBe(before);
    expect(said.at(-1)).toMatch(/^Verbunden: Räume/);
  });

  it('the crumb opens the level in place of the graph; a double-click opens a workflow and leaves it', () => {
    show(
      <>
        <ProjectCrumb />
        <WithProjectLevel>
          <p data-test-graph="">Graph</p>
        </WithProjectLevel>
      </>,
    );
    expect(document.querySelector('[data-test-graph]')).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: t.crumbLabel }));
    });
    expect(document.querySelector('[data-project-graph]')).toBeTruthy();
    act(() => {
      fireEvent.doubleClick(document.querySelector('[data-project-node="maler/vergabe"]') as HTMLElement);
    });
    expect(useStack.getState().activeTrack).toBe('maler/vergabe');
    expect(document.querySelector('[data-test-graph]')).toBeTruthy();
  });
});
