// @vitest-environment jsdom
import { useStack, useStore } from '@lv-studio/app-state';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AvaEdited, AvaHeader, AvaProtocol, AvaReturn, AvaDispatch } from './ava.js';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.ava;
const renderWith = (kind: React.ReactNode) => render(<DesignFrame value={BARE}>{kind}</DesignFrame>);

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, loaded: null });
  useStore.getState().closeProject();
});
afterEach(() => cleanup());

describe('AVA-Austausch as shared parts (0046, 0048, 0055)', () => {
  it('without a project every part says what is missing, never an empty table', () => {
    renderWith(
      <>
        <AvaHeader />
        <AvaDispatch />
        <AvaReturn />
        <AvaEdited />
        <AvaProtocol />
      </>,
    );
    // A state word in place; what it means is its tooltip, no sentence beside it (NF8b).
    expect(screen.getByText(t.noLv).getAttribute('title')).toBe(t.noLvTip);
    expect(screen.getByText(t.noReturn).getAttribute('title')).toBe(t.noReturnTip);
    expect(screen.getByText(t.editedNone).getAttribute('title')).toBe(t.editedNoneTip);
    expect(screen.getByText(t.empty)).toBeTruthy();
    expect(screen.getByText(t.send).closest('[title]')?.getAttribute('title')).toBe(t.sendTip);
    expect(document.querySelector('[data-protokoll]')?.textContent).not.toMatch(/XSD/);
    expect(document.querySelector('[data-syncsumme]')).toBeNull();
    // no Prüfliste, no Anlass: sending is not offered
    expect((screen.getByRole('button', { name: t.send }) as HTMLButtonElement).disabled).toBe(true);
  });
});
