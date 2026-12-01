import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZipStored } from '@lv-studio/datei';
import { afterAll, describe, expect, it } from 'vitest';
import { main } from './cli-commands.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const EXAMPLES = path.join(ROOT, 'beispiele');
const DOORS = path.join(
  EXAMPLES,
  'eigene-bausteine',
  'buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json',
);
const DOOR_LIST = path.join(EXAMPLES, 'Tuerliste_Sonnenhof_EG.csv');
const FOLDER = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-baustein-'));

afterAll(() => fs.rmSync(FOLDER, { recursive: true, force: true }));

async function run(...argv: string[]): Promise<{ code: number; out: string; error: string }> {
  const out: string[] = [];
  const error: string[] = [];
  const code = await main(argv, {
    out: (t) => out.push(t),
    error: (t) => error.push(t),
    cwd: FOLDER,
  });
  return { code, out: out.join('\n'), error: error.join('\n') };
}

describe('CLI lv-baustein', () => {
  it('--hilfe allgemein und je Befehl; ohne Befehl Exit 2', async () => {
    expect((await run('--hilfe')).code).toBe(0);
    for (const b of ['neu', 'pruefen', 'vorschau', 'teilen']) {
      const r = await run(b, '--hilfe');
      expect(r.code).toBe(0);
      expect(r.out).toContain(b);
    }
    expect((await run()).code).toBe(2);
    expect((await run('gibtsnicht')).code).toBe(2);
    expect((await run('teilen', DOORS, '--unbekannt', 'x')).code).toBe(2);
  });

  it('neu schreibt ein gültiges Gerüst, überschreibt nicht, lehnt lv ab', async () => {
    const r = await run(
      'neu',
      '--id',
      'buero.test-neu',
      '--name',
      'Test neu',
      '--phase',
      'mengen',
    );
    expect(r.code).toBe(0);
    const file = path.join(FOLDER, 'buero.test-neu-1.0.0.lvbaustein.json');
    expect(fs.existsSync(file)).toBe(true);
    expect((await run('pruefen', file)).code).toBe(0);
    expect((await run('neu', '--id', 'buero.test-neu', '--name', 'x')).code).toBe(1);
    const lv = await run('neu', '--id', 'buero.lv', '--name', 'x', '--aus', 'lv');
    expect(lv.code).toBe(1);
    expect(lv.out).toContain('schreibt nie das LV');
    const pr = await run(
      'neu',
      '--id',
      'buero.pruef',
      '--name',
      'P',
      '--aus',
      'findings',
      '--datei',
      'unter/p.json',
    );
    expect(pr.code).toBe(0);
    expect((await run('pruefen', 'unter/p.json')).code).toBe(0);
    expect((await run('neu', '--name', 'ohne id')).code).toBe(2);
  });

  it('pruefen nennt jeden Grund mit Ort und gibt 1', async () => {
    const broken = path.join(FOLDER, 'kaputt.json');
    const raw = JSON.parse(fs.readFileSync(DOORS, 'utf-8'));
    raw.teile[1].regeln[0].wenn[0].op = 'regex';
    raw.extra = 1;
    fs.writeFileSync(broken, JSON.stringify(raw));
    const r = await run('pruefen', broken);
    expect(r.code).toBe(1);
    expect(r.out).toContain('Teil 2, Regel 1, Bedingung 1: Vergleich „regex“ unbekannt');
    expect(r.out).toContain('unbekanntes Feld „extra“');
  });

  it('vorschau zeigt Teile, Positionen und jede verworfene Zeile', async () => {
    const r = await run('vorschau', DOORS, DOOR_LIST, '--zeilen', 'alle');
    expect(r.code).toBe(0);
    expect(r.out).toContain('52 Zeile(n) gelesen, 6 nicht übernommen → 9 Position(en)');
    expect(r.out).toContain('Bericht je Teil:');
    expect(r.out).toContain('Nicht übernommen (6):');
    expect(r.out).toContain('keine Regel trifft zu');
    const j = await run('vorschau', DOORS, DOOR_LIST, '--zeilen', '5', '--json');
    expect(JSON.parse(j.out).rowsIn).toBe(5);
    expect(
      (await run('vorschau', DOORS, path.join(EXAMPLES, 'LV_mit_Deckblatt.pdf'))).code,
    ).toBe(2);
  });

  it('teilen: privat schreibt nichts, team schreibt die Ablagedatei, oeffentlich erst nach bestandener Prüfung', async () => {
    const before = fs.readdirSync(FOLDER).length;
    const p = await run('teilen', DOORS, '--stufe', 'privat');
    expect(p.code).toBe(0);
    expect(p.out).toContain('Nichts geschrieben');
    expect(fs.readdirSync(FOLDER).length).toBe(before);

    const b = await run('teilen', DOORS, '--stufe', 'team', '--ausgabe', 'ablage');
    expect(b.code).toBe(0);
    expect(b.out).toContain(
      '<Ablage>/12_Bausteine/buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json',
    );
    const bd = JSON.parse(
      fs.readFileSync(
        path.join(FOLDER, 'ablage', 'buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json'),
        'utf-8',
      ),
    );
    expect(bd.teilen).toEqual({ sichtbarkeit: 'team' });
    // The old name still works for one release, with a hint.
    const old = await run('teilen', DOORS, '--stufe', 'buero', '--ausgabe', 'ablage');
    expect(old.code).toBe(0);
    expect(old.out).toContain('‚buero‘ heißt jetzt ‚team‘');

    const g1 = await run(
      'teilen',
      DOORS,
      '--stufe',
      'oeffentlich',
      '--beispiel',
      DOOR_LIST,
      '--ausgabe',
      'paket',
    );
    expect(g1.code).toBe(1);
    expect(g1.out).toContain('Teilen › lizenz');
    expect(fs.existsSync(path.join(FOLDER, 'paket'))).toBe(false);

    const g2 = await run(
      'teilen',
      DOORS,
      '--stufe',
      'oeffentlich',
      '--beispiel',
      DOOR_LIST,
      '--lizenz',
      'CC-BY-4.0',
      '--fiktiv',
      '--schlagworte',
      'Türen,Ausbau',
      '--ausgabe',
      'paket',
    );
    expect(g2.code).toBe(0);
    const zip = fs.readFileSync(
      path.join(FOLDER, 'paket', 'buero-muster.tueren-zu-lv-1.0.0.lvbaustein.zip'),
    );
    expect(Object.keys(readZipStored(new Uint8Array(zip))).sort()).toEqual(
      [
        'LIESMICH.md',
        'beispiel.csv',
        'buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json',
        'datei-ids.txt',
      ].sort(),
    );
    expect((await run('teilen', DOORS, '--stufe', 'weltweit')).code).toBe(2);
  });

  it('läuft wirklich mit dem dokumentierten Aufruf (node + lader.mjs)', () => {
    const r = spawnSync(
      process.execPath,
      [
        '--import',
        './packages/mcp-helper/bin/lader.mjs',
        'packages/eigene-bausteine/src/cli.ts',
        'pruefen',
        DOORS,
      ],
      { cwd: ROOT, encoding: 'utf-8' },
    );
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('In Ordnung');
    const u = spawnSync(
      process.execPath,
      [
        '--import',
        './packages/mcp-helper/bin/lader.mjs',
        'packages/eigene-bausteine/src/cli.ts',
        'teilen',
        DOORS,
      ],
      { cwd: ROOT, encoding: 'utf-8' },
    );
    expect(u.status).toBe(2);
  }, 60000);
});
