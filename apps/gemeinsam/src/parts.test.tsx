// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { ConfirmButton } from './parts.js';
import { BARE } from './test-design.js';

afterEach(() => cleanup());

describe('asking before removing (0063)', () => {
  it('without the layout’s dialog the part asks once more in the row', () => {
    let remove = 0;
    render(
      <DesignFrame value={BARE}>
        <ConfirmButton question="wirklich entfernen?" onYes={() => (remove += 1)}>
          entfernen
        </ConfirmButton>
      </DesignFrame>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'entfernen' }));
    expect(remove).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'wirklich entfernen?' }));
    expect(remove).toBe(1);
  });

  it('with it (Reiter: the browser dialog) the layout asks, and a no removes nothing', () => {
    const asked: string[] = [];
    let answer = false;
    let remove = 0;
    const WITH_DIALOG = { ...BARE, services: { ...BARE.services, confirm: (f: string) => {
      asked.push(f);
      return answer;
    } } };
    render(
      <DesignFrame value={WITH_DIALOG}>
        <ConfirmButton question="wirklich entfernen?" label="Preise.csv" onYes={() => (remove += 1)}>
          entfernen
        </ConfirmButton>
      </DesignFrame>,
    );
    const button = screen.getByRole('button', { name: 'Preise.csv: entfernen' });
    fireEvent.click(button);
    expect(asked).toEqual(['Preise.csv: wirklich entfernen?']);
    expect(remove).toBe(0);
    answer = true;
    fireEvent.click(button);
    expect(remove).toBe(1);
  });
});
