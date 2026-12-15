// @vitest-environment jsdom
import { useAiChat, useProposals, type Vorschlag } from '@lv-studio/app-state';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { CommandPalette, AiChat, type PaletteCommand, ProposalList } from './ai.js';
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

  it('command palette (NE17): finds by Gegenstand and Tätigkeit, a command that cannot run says why and runs nothing, an input is asked first, Esc closes', async () => {
    const user = userEvent.setup();
    const to = vi.fn();
    const said = vi.fn();
    const save = vi.fn();
    const stand = vi.fn();
    const undo = vi.fn();
    const commands: PaletteCommand[] = [
      { id: 'a', name: 'Projekt: speichern', why: null, run: save },
      { id: 'b', name: 'LV: rückgängig machen', key: 'Strg+Z', why: 'nichts rückgängig zu machen', run: undo },
      { id: 'c', name: 'Stand: sichern …', why: null, ask: 'Name des Stands', run: stand },
    ];
    renderWith(
      <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: said } }}>
        <CommandPalette commands={commands} onClose={to} />
      </DesignFrame>,
    );
    expect(document.querySelectorAll('[data-befehl]')).toHaveLength(3);
    // The key beside its command; the reason in a word, not only by colour.
    expect(document.querySelector('[data-befehl="b"] [data-befehl-taste]')?.textContent).toBe('Strg+Z');
    expect(document.querySelector('[data-befehl="b"]')?.getAttribute('data-befehl-kann')).toBe('nein');
    expect(document.querySelector('[data-befehl="b"] [data-befehl-grund]')?.textContent).toBe('nichts rückgängig zu machen');
    // By Gegenstand, by Tätigkeit.
    await user.type(screen.getByLabelText(t.palette), 'lv');
    expect([...document.querySelectorAll('[data-befehl]')].map((b) => b.getAttribute('data-befehl'))).toEqual(['b']);
    await user.clear(screen.getByLabelText(t.palette));
    await user.type(screen.getByLabelText(t.palette), 'sichern');
    expect([...document.querySelectorAll('[data-befehl]')].map((b) => b.getAttribute('data-befehl'))).toEqual(['c']);
    await user.clear(screen.getByLabelText(t.palette));
    // Chosen, the one that cannot run says why and runs nothing; the palette stays.
    await user.click(document.querySelector('[data-befehl="b"]') as HTMLElement);
    expect(undo).not.toHaveBeenCalled();
    expect(said).toHaveBeenCalledWith(t.cannotNow('LV: rückgängig machen', 'nichts rückgängig zu machen'));
    expect(to).not.toHaveBeenCalled();
    // An input first, then the command with it; the palette closes.
    await user.click(document.querySelector('[data-befehl="c"]') as HTMLElement);
    expect(document.querySelector('[data-befehlspalette-form]')).toBeTruthy();
    await user.type(screen.getByLabelText('Name des Stands'), 'Vor dem Versand{Enter}');
    expect(stand).toHaveBeenCalledWith('Vor dem Versand');
    expect(to).toHaveBeenCalledTimes(1);
    // Enter in the search runs the first command found that can run.
    await user.type(screen.getByLabelText(t.palette), '{Enter}');
    expect(save).toHaveBeenCalledTimes(1);
    await user.click(screen.getByLabelText(t.palette));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(to).toHaveBeenCalledTimes(3));
  });
});
