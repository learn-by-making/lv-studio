// @vitest-environment jsdom
import { useAiChat, useProposals, type Vorschlag } from '@lv-studio/app-state';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { CommandPalette, AiChat, ProposalList } from './ai.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.ai;

const proposal = (v: Partial<Vorschlag>): Vorschlag =>
  ({
    id: 'v1',
    befehl: 'vorschlag_kurztext',
    ziel: { art: 'kurztext', ref: '1.01.0010' },
    wert: 'Estrich, 65 mm',
    begruendung: 'kürzer',
    quelle: { pfad: 'claude-mcp', modell: '' },
    am: '2026-10-30T10:00:00.000Z',
    status: 'offen',
    ...v,
  }) as Vorschlag;

afterEach(() => {
  cleanup();
  useProposals.getState().set([]);
  useAiChat.setState({ entries: [], verlauf: [], laeuft: false, file: null, live: null });
});

const renderWith = (kind: React.ReactNode) => render(<DesignFrame value={BARE}>{kind}</DesignFrame>);

describe('the AI side as shared parts (0038, 0039, 0055)', () => {
  it('review list: open first, decided below unless „nur offene"', async () => {
    const user = userEvent.setup();
    useProposals.getState().set([proposal({}), proposal({ id: 'v2', status: 'abgelehnt', grund: 'zu kurz' })]);
    const toRow = vi.fn();
    renderWith(<ProposalList onToRow={toRow} />);
    expect(screen.getByText(t.openN(1))).toBeTruthy();
    expect(document.querySelectorAll('[data-vorschlag]')).toHaveLength(2);
    expect(screen.getByText(t.decidedN(1))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: t.toRow }));
    expect(toRow).toHaveBeenCalled();
    await user.click(screen.getByLabelText(t.onlyOpen));
    expect(document.querySelectorAll('[data-vorschlag]')).toHaveLength(1);
  });

  it('without the note the live connection is offered, with the connection file', () => {
    renderWith(<ProposalList />);
    expect(screen.getByText(t.live)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.connectionFile })).toBeTruthy();
    expect(screen.getByLabelText(t.token).getAttribute('type')).toBe('password');
  });

  it('chat: lines say who and what; a refusal is marked', () => {
    useAiChat.setState({
      entries: [
        { who: 'planer', text: 'Lösche 1.01.0010' },
        { who: 'schritt', kind: 'abgewiesen', text: 'löschen ist dem Planer vorbehalten' },
        { who: 'modell', text: 'Das darf ich nicht.', kind: 'abgewiesen', newProposals: 1 },
      ],
    });
    renderWith(<AiChat />);
    expect(document.querySelectorAll('[data-ki-wer]')).toHaveLength(3);
    expect(document.querySelectorAll('[data-ki-art="abgewiesen"]')).toHaveLength(2);
    expect(screen.getByText(t.newProposals(1))).toBeTruthy();
    expect(screen.getByLabelText(t.input)).toBeTruthy();
  });

  it('command palette: searchable, a command with inputs asks for them, Esc closes', async () => {
    const user = userEvent.setup();
    const to = vi.fn();
    renderWith(<CommandPalette onClose={to} />);
    const all = document.querySelectorAll('[data-befehl]').length;
    expect(all).toBeGreaterThan(3);
    await user.type(screen.getByLabelText(t.palette), 'menge');
    const filtered = document.querySelectorAll('[data-befehl]').length;
    expect(filtered).toBeGreaterThan(0);
    expect(filtered).toBeLessThan(all);
    const withFields = [...document.querySelectorAll('[data-befehl]')].find((b) => b.getAttribute('data-befehl') === 'menge_setzen') as HTMLElement | undefined;
    if (withFields) {
      await user.click(withFields);
      expect(document.querySelector('[data-befehlspalette-form]')).toBeTruthy();
      await user.click(screen.getByRole('button', { name: t.back }));
    }
    await user.click(screen.getByLabelText(t.palette));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(to).toHaveBeenCalled());
  });
});
