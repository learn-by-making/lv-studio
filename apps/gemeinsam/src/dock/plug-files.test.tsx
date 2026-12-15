// @vitest-environment jsdom
/**
 * NF5a (Befund 21): the file choice of a plug of IN („keine Datei“) lists the files that came in
 * through this IN first, bold and under their word, and the other files of the Ablage below under theirs;
 * the groups are told apart by a word, not by weight alone. Fictional files only.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import type { Workflow } from '@lv-studio/workflow';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { optionGroups } from '../controls/option-groups.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { PlugSettings } from './plug-settings.js';

const t = TEXTS.node;

const file = (name: string) => ({ name, inhalt: 'Raum;Fläche\n1.01;12,5' });

const ROOT: Workflow = {
  id: 'w',
  name: 'Bodenbelag',
  blocks: [
    {
      id: 'wf-a',
      definition: 'workflow',
      label: 'Planung auswerten',
      config: {
        workflow: {
          id: 'a',
          name: 'Planung auswerten',
          blocks: [
            {
              id: 'in-a',
              definition: 'eingang',
              config: { plugs: [{ kind: 'list', source: { file: 'Raumliste_erfunden.csv' } }, {}] },
            },
          ],
          connections: [],
        },
      },
    },
    {
      id: 'wf-b',
      definition: 'workflow',
      label: 'Mengen',
      config: {
        workflow: {
          id: 'b',
          name: 'Mengen',
          blocks: [{ id: 'in-b', definition: 'eingang', config: { plugs: [] } }],
          connections: [],
        },
      },
    },
  ],
  connections: [],
};

beforeEach(() => {
  useStore.getState().newProject();
  useStack.setState({
    stack: { tracks: [{ id: 's1', phase: 'ausschreibung', trade: null }] } as never,
    activeTrack: 's1',
  });
  useStore.setState({
    workflow: ROOT,
    blockFiles: {
      'in-a': [file('Raumliste_erfunden.csv'), file('Tuerliste_erfunden.csv')],
      'in-b': [file('Bauteile_erfunden.csv')],
    } as never,
  });
  // The Baukasten's level is the Workflow of IN (set after the graph, which puts the level back).
  useStore.setState({ kitPath: ['wf-a'] });
});
afterEach(() => {
  cleanup();
  useStack.setState({ stack: null, activeTrack: null });
});

describe('the file choice of a plug of IN', () => {
  it('lists this IN’s files first and bold under their word, the rest of the Ablage below under theirs', () => {
    render(
      <DesignFrame value={BARE}>
        <PlugSettings id="in-a" />
      </DesignFrame>,
    );
    const choice = document.querySelector(
      '[data-kp-stecker-datei="0"] select',
    ) as HTMLSelectElement;
    expect(choice).toBeTruthy();
    // „keine Datei“ loose on top, then the two groups by their word.
    expect(choice.firstElementChild?.tagName).toBe('OPTION');
    expect(choice.firstElementChild?.textContent).toBe(t.plugFileNone);
    const groups = [...choice.querySelectorAll('optgroup')];
    expect(
      groups.map((g) => [g.label, [...g.querySelectorAll('option')].map((o) => o.textContent)]),
    ).toEqual([
      [t.plugFilesHere, ['Raumliste_erfunden.csv', 'Tuerliste_erfunden.csv']],
      [t.plugFilesOther, ['Bauteile_erfunden.csv']],
    ]);
    // Bold through the Design: the bare test design marks a strong option.
    expect(
      [...groups[0]!.querySelectorAll('option')].every((o) => o.hasAttribute('data-strong')),
    ).toBe(true);
    expect(groups[1]!.querySelector('option')?.hasAttribute('data-strong')).toBe(false);
  });
});

describe('optionGroups', () => {
  it('puts options of one group into one run in their order; options without a group stand loose', () => {
    const runs = optionGroups([
      { value: '', label: 'keine' },
      { value: 'a', label: 'a', group: 'eins' },
      { value: 'b', label: 'b', group: 'eins' },
      { value: 'c', label: 'c', group: 'zwei' },
    ]);
    expect(runs.map((r) => [r.group, r.options.map((o) => o.value)])).toEqual([
      [null, ['']],
      ['eins', ['a', 'b']],
      ['zwei', ['c']],
    ]);
  });
});
