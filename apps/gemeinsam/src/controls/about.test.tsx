// @vitest-environment jsdom
/**
 * Die Info-Ansicht: fester Wortlaut für Copyright, Lizenz und den Hinweis nach § 7 Abs. 2 lit. b
 * AGPL-3.0, eine Version für alle Dateien, kein Motor (der eigenständige Wandler nutzt sie).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_VERSION } from '@lv-studio/app-state';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PlainFrame } from './design-core.js';
import { BARE } from './test-design.js';
import { LV_STUDIO_VERSION, ABOUT, AboutLvStudio, THIRD_PARTY_NOTICES, UEBERTEXT, WEBSITE } from './about.js';

afterEach(cleanup);

const root = join(__dirname, '..', '..', '..', '..');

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

  it('der Übertext steht zuerst, unter Name und Version, die Website direkt darunter; kein Satz zu GAEB (KB8); Wandler und PDF-Werkzeug zeigen beides nicht', () => {
    const a = render(
      <PlainFrame value={BARE}>
        <AboutLvStudio />
      </PlainFrame>,
    );
    expect(UEBERTEXT).toBe('LV-Studio ist ein Baukasten für die AVA.');
    expect(WEBSITE).toBe('lv-studio.de');
    const zeilen = [...(document.querySelector('[data-ueber]')?.children ?? [])];
    const text = document.querySelector('[data-ueber-text]') as Element;
    expect(text.textContent).toBe(UEBERTEXT);
    expect(zeilen.indexOf(text)).toBe(1);
    const website = document.querySelector('[data-ueber-website]') as Element;
    expect(website.textContent).toBe(WEBSITE);
    expect(zeilen.indexOf(website)).toBe(2);
    // Text, not a link: no external address in the single-file build.
    expect(website.querySelector('a')).toBeNull();
    expect(document.querySelector('[data-ueber-gaeb]')).toBeNull();
    expect(document.querySelector('[data-ueber]')?.textContent).not.toMatch(/GAEB/);
    // The legal lines stay word for word and in their order after it.
    const legal = [ABOUT.copyright, ABOUT.beruhtAuf, ABOUT.lizenz, ABOUT.gewaehr, ABOUT.quelle('github.com/learn-by-making/lv-studio'), ABOUT.freizeit];
    expect(zeilen.slice(3, 9).map((z) => z.textContent)).toEqual(legal);
    a.unmount();
    for (const name of ['LV-Studio PDF', 'LV-Studio Wandler']) {
      const b = render(
        <PlainFrame value={BARE}>
          <AboutLvStudio name={name} />
        </PlainFrame>,
      );
      expect(document.querySelector('[data-ueber-text]')).toBeNull();
      expect(document.querySelector('[data-ueber-website]')).toBeNull();
      b.unmount();
    }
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
