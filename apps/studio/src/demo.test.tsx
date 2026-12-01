// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { DemoHint, isDemo } from './demo.js';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe('Hinweis in der Online-Demo', () => {
  it('erscheint nur im Demo-Build', () => {
    expect(isDemo()).toBe(false);
    render(<DemoHint />);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('sagt, wo Gespeichertes bleibt, ohne Link ins Netz', () => {
    render(<DemoHint demo />);
    const hint = screen.getByRole('complementary', { name: 'Demo zum Ausprobieren' });
    expect(hint.textContent).toContain('nur in diesem Browser');
    expect(hint.textContent).toContain('lv-studio.de');
    expect(hint.querySelector('a')).toBeNull();
  });

  it('bleibt für diesen Besuch geschlossen', async () => {
    const { unmount } = render(<DemoHint demo />);
    await userEvent.click(screen.getByRole('button', { name: 'Hinweis schließen' }));
    expect(screen.queryByRole('complementary')).toBeNull();
    unmount();
    render(<DemoHint demo />);
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});
