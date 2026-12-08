// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { useStore } from '@lv-studio/app-state';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { type AssignmentQuestion, AssignmentProposals } from './assignment.js';

afterEach(() => cleanup());

const QUESTION: AssignmentQuestion = {
  id: 'f1',
  source: 'Kaiser Innenausbau',
  fileOz: '01.0045',
  fileShortText: 'Wandanschluss gleitend',
  lvOz: '01.0040',
  lvShortText: 'Wandanschluss gleitend',
  positionKey: 'k1',
  how: 'text',
  reason: 'Kurztext zu 100 % gleich, Einheit m gleich',
  ep: 9.5,
};

describe('proposed pairs (0064)', () => {
  it('shows file and LV side by side with a word, not only a colour, and stores the answer', () => {
    const reported: string[] = [];
    let calculated = 0;
    const value = { ...BARE, services: { ...BARE.services, reportMessage: (t: string) => reported.push(t), recalculate: async () => {
      calculated += 1;
    } } };
    render(
      <DesignFrame value={value}>
        <AssignmentProposals questions={[QUESTION]} />
      </DesignFrame>,
    );
    expect(screen.getByText('Zuordnung prüfen (1)')).toBeTruthy();
    expect(screen.getAllByText('vorgeschlagen').length).toBe(1);
    expect(screen.getByText('01.0045')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'bestätigen' }));
    expect(useStore.getState().assignments.at(-1)).toMatchObject({ quelle: 'Kaiser Innenausbau', dateiOz: '01.0045', positionKey: 'k1', wie: 'text' });
    expect(reported).toEqual(['Zuordnung bestätigt: Datei 01.0045 → LV 01.0040']);
    expect(calculated).toBe(1);
  });

  it('draws nothing without questions', () => {
    const { container } = render(
      <DesignFrame value={BARE}>
        <AssignmentProposals questions={[]} />
      </DesignFrame>,
    );
    expect(container.innerHTML).toBe('');
  });
});
