// @vitest-environment jsdom
/**
 * Die Info-Ansicht (0065): fester Wortlaut für Copyright, Lizenz und den Hinweis nach § 7 Abs. 2 lit. b
 * AGPL-3.0, eine Version für alle Dateien, kein Motor (der eigenständige Wandler nutzt sie).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_VERSION } from '@lv-studio/app-state';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PlainFrame } from './design-core.js';
import { BARE } from './test-design.js';
import { LV_STUDIO_VERSION, ABOUT, AboutLvStudio, GAEB_STAND, THIRD_PARTY_NOTICES } from './about.js';

afterEach(cleanup);

const root = join(__dirname, '..', '..', '..');

describe('Info-Ansicht', () => {
  it('zeigt Name, Version, Copyright, den Hinweis nach § 7, Lizenz, Gewährleistung und Quellcode', () => {
    render(
      <PlainFrame value={BARE}>
        <AboutLvStudio />
      </PlainFrame>,
    );
    expect(screen.getByText(`LV-Studio · Version ${LV_STUDIO_VERSION}`)).toBeTruthy();
    expect(screen.getByText('© 2026 die Mitwirkenden von learnbymaking.com')).toBeTruthy();
    expect(screen.getByText('Beruht auf LV-Studio von learnbymaking (learnbymaking.com)')).toBeTruthy();
    expect(screen.getByText(/AGPL-3\.0-or-later/)).toBeTruthy();
    expect(screen.getByText(/ohne jede Gewährleistung/)).toBeTruthy();
    expect(screen.getByText(/^Quellcode:/)).toBeTruthy();
  });

  it('der Stand zu GAEB steht in LV-Studio, ein Satz an einer Stelle; Wandler und PDF-Werkzeug zeigen ihn nicht', () => {
    const a = render(
      <PlainFrame value={BARE}>
        <AboutLvStudio />
      </PlainFrame>,
    );
    expect(document.querySelector('[data-ueber-gaeb]')?.textContent).toBe(GAEB_STAND);
    expect(GAEB_STAND).toMatch(/über die OZ zu/);
    expect(GAEB_STAND).not.toMatch(/AVAPLAN/i);
    a.unmount();
    render(
      <PlainFrame value={BARE}>
        <AboutLvStudio name="LV-Studio Wandler" />
      </PlainFrame>,
    );
    expect(document.querySelector('[data-ueber-gaeb]')).toBeNull();
  });

  it('der Hinweis steht wörtlich so in NOTICE (Zusätzliche Bedingungen nach § 7)', () => {
    const notice = readFileSync(join(root, 'NOTICE'), 'utf8');
    expect(notice).toContain('Zusätzliche Bedingungen nach § 7 AGPL-3.0');
    expect(notice).toContain(ABOUT.beruhtAuf);
  });

  it('eine Version: wie APP_VERSION und die package.json des Repositorys', () => {
    const bundle = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string; license: string };
    expect(LV_STUDIO_VERSION).toBe(APP_VERSION);
    expect(LV_STUDIO_VERSION).toBe(bundle.version);
    expect(bundle.license).toBe('AGPL-3.0-or-later');
  });

  it('zeigt die vollständigen Lizenztexte aller Pakete aus THIRD-PARTY-LICENSES.md, wörtlich aus THIRD-PARTY-NOTICES.txt', () => {
    render(
      <PlainFrame value={BARE}>
        <AboutLvStudio name="LV-Studio Wandler" />
      </PlainFrame>,
    );
    const pre = document.querySelector('[data-ueber-lizenzen] pre')?.textContent ?? '';
    expect(screen.getByText(ABOUT.drittanbieter)).toBeTruthy();
    const datei = readFileSync(join(root, 'THIRD-PARTY-NOTICES.txt'), 'utf8').replace(/\r\n/g, '\n');
    expect(THIRD_PARTY_NOTICES.replace(/\r\n/g, '\n')).toBe(datei);
    expect(pre.replace(/\r\n/g, '\n')).toBe(datei);
    const tabelle = readFileSync(join(root, 'THIRD-PARTY-LICENSES.md'), 'utf8');
    const pakete = [...tabelle.matchAll(/^\| (\S+) \| (\S+) \| (\S+) \| ja/gm)];
    expect(pakete.length).toBeGreaterThan(10);
    for (const [, name, version, lizenz] of pakete) expect(datei).toContain(`${name} ${version} (${lizenz})`);
    expect(datei).not.toContain('KEIN LIZENZTEXT');
    expect(datei).toContain('Apache License');
    expect(datei).toContain('SIL OPEN FONT LICENSE');
  });

  it('lädt keinen Motor', () => {
    const s = readFileSync(join(__dirname, 'about.tsx'), 'utf8');
    expect(s).not.toMatch(/from '@lv-studio\/app-state'/);
    expect(s).not.toMatch(/^import \{[^}]*\} from '\.\/gestaltung\.js'/m);
  });
});
