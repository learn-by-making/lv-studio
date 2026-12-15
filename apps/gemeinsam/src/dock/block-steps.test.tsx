// @vitest-environment jsdom
/**
 * The steps of a block's surface (KA6.5a): the definition's steps as tabs, the switch Tabs |
 * nebeneinander | übereinander, a tab that shows or hides its step (one stays), the divisions moved by
 * keys, and the arrangement kept in this browser until „Layout zurücksetzen“.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { BlockSteps, placeSteps, resetBlockSteps, STEPS_KEY, StepHalves, stepsLayout } from './block-steps.js';

const t = TEXTS.blockSteps;
const draw = () =>
  render(
    <DesignFrame value={BARE}>
      <BlockSteps
        definition="list2lv"
        steps={{
          Gruppieren: {
            lead: 'Satz eins.',
            content: <StepHalves step="Gruppieren" first={<p>links</p>} second={<p>rechts</p>} />,
          },
          Text: { lead: 'Satz zwei.', content: <p>Vorlage</p> },
        }}
      />
    </DesignFrame>,
  );
const tab = (name: string) =>
  document.querySelector(`[data-block-step-tab="${name}"]`) as HTMLElement;
const art = (a: string) => document.querySelector(`[data-block-steps-art="${a}"]`) as HTMLElement;
const shown = () =>
  [...document.querySelectorAll('[data-block-step]')].map((s) => s.getAttribute('data-block-step'));
const click = (el: HTMLElement) => act(() => void fireEvent.click(el));

beforeEach(() => {
  localStorage.clear();
  resetBlockSteps();
});
afterEach(() => cleanup());

describe('BlockSteps', () => {
  it('shows the steps of the definition as tabs; Reiter shows one at a time, named by its tab alone', () => {
    draw();
    expect(
      [...document.querySelectorAll('[data-block-step-tab]')].map((b) =>
        b.getAttribute('data-block-step-tab'),
      ),
    ).toEqual(['Gruppieren', 'Text']);
    expect(shown()).toEqual(['Gruppieren']);
    expect(tab('Gruppieren').getAttribute('aria-pressed')).toBe('true');
    // One step on screen: no head repeating the pressed tab (NF5a).
    expect(document.querySelector('[data-block-step-head]')).toBeNull();
    click(tab('Text'));
    expect(shown()).toEqual(['Text']);
    expect(tab('Gruppieren').getAttribute('aria-pressed')).toBe('false');
  });

  it('side by side shows every chosen step, marks all their tabs, and keeps at least one', () => {
    draw();
    expect(art('reiter').getAttribute('aria-label')).toBe(t.arts.reiter);
    expect(art('neben').textContent).toBe('');
    click(art('neben'));
    expect(
      document.querySelector('[data-block-steps-area]')?.getAttribute('data-block-steps-area'),
    ).toBe('neben');
    expect(shown()).toEqual(['Gruppieren', 'Text']);
    expect([tab('Gruppieren'), tab('Text')].map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'true',
    ]);
    expect(document.querySelector('[data-block-steps-divider="x"]')).toBeTruthy();
    // Two steps on screen: each has its head; what is done there is its tooltip, never a sentence (NF8b).
    expect([...document.querySelectorAll('[data-block-step-title]')].map((x) => x.textContent)).toEqual([
      'Gruppieren',
      'Text',
    ]);
    expect(document.querySelector('[data-block-step-title]')?.getAttribute('title')).toBe('Satz eins.');
    expect(document.querySelector('[data-block-step-lead]')).toBeNull();
    click(tab('Gruppieren'));
    expect(shown()).toEqual(['Text']);
    click(tab('Text'));
    expect(shown()).toEqual(['Text']);
    click(art('ueber'));
    click(tab('Gruppieren'));
    expect(document.querySelector('[data-block-steps-divider="y"]')).toBeTruthy();
  });

  it('remembers the arrangement and the divisions in this browser; „Layout zurücksetzen“ puts them back', () => {
    draw();
    click(art('neben'));
    const between = document.querySelector('[data-block-steps-divider]') as HTMLElement;
    act(() => void fireEvent.keyDown(between, { key: 'ArrowRight' }));
    const half = document.querySelector('[data-block-step-half-divider]') as HTMLElement;
    expect(half.getAttribute('aria-label')).toBe(t.halves('Gruppieren'));
    act(() => void fireEvent.keyDown(half, { key: 'ArrowLeft' }));
    expect(stepsLayout()).toEqual({ art: 'neben', split: 55, halves: { Gruppieren: 45 } });
    expect(JSON.parse(localStorage.getItem(STEPS_KEY) ?? 'null')).toEqual({
      art: 'neben',
      split: 55,
      halves: { Gruppieren: 45 },
    });
    act(() => resetBlockSteps());
    expect(stepsLayout()).toEqual({ art: 'reiter', split: 50, halves: {} });
    expect(localStorage.getItem(STEPS_KEY)).toBeNull();
    expect(shown()).toEqual(['Gruppieren']);
  });

  it('names the steps without numbers (NF5a, Befund 22)', () => {
    draw();
    expect(tab('Gruppieren').textContent).toBe('Gruppieren');
    expect(tab('Text').textContent).toBe('Text');
  });

  it('a single step has no bar of tabs and no head, in every arrangement (NF5a, Befund 20)', () => {
    placeSteps({ art: 'neben' });
    render(
      <DesignFrame value={BARE}>
        <BlockSteps
          definition="liste"
          steps={{ Spalten: { lead: 'Satz.', content: <p data-test-step="">Spalten der Liste</p> } }}
        />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-block-steps-bar]')).toBeNull();
    expect(document.querySelector('[data-block-step-tab]')).toBeNull();
    expect(document.querySelector('[data-block-step-head]')).toBeNull();
    expect(document.querySelector('[data-block-step-title]')).toBeNull();
    expect(shown()).toEqual(['Spalten']);
    expect(document.querySelector('[data-block-step="Spalten"] [data-test-step]')).toBeTruthy();
  });
});
