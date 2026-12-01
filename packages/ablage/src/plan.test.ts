import { sha256Text } from '@lv-studio/archive';
import { describe, expect, it } from 'vitest';
import { type FilingEntry, REPLACEABLE_PATHS, MANIFEST_PATH, PROTOCOL_PATH } from './layout.js';
import {
  readManifest,
  writeManifest,
  noteGone,
  noteRemoval,
  noteUse,
} from './manifest.js';
import { type FilingOptions, planFiling, type WriteOperation, backupsFrom } from './plan.js';

const OPT: FilingOptions = { projekt: 'Bürohaus Lindenhof', jetzt: '2026-10-21T10:00:00' };

const plan = (text: string, extra: Partial<FilingEntry> = {}): FilingEntry => ({
  art: 'grundlage',
  unterart: 'Plaene',
  name: 'Grundriss EG',
  endung: 'pdf',
  stand: '2026-10-14',
  eingang: '2026-10-15T09:30:00',
  quelle: 'E-Mail Objektplanung',
  text,
  ...extra,
});

const targetOf = (v: WriteOperation) => ('pfad' in v ? v.pfad : v.nach);

const created = (p: Awaited<ReturnType<typeof planFiling>>) =>
  p.vorgaenge.filter((v) => v.art === 'anlegen').map((v) => v.pfad);

describe('planeAblage', () => {
  it('legt eine neue Ablage mit Verzeichnisdateien an', async () => {
    const p = await planFiling(null, [plan('Inhalt A')], OPT);
    expect(p.projektordner).toBe('Buerohaus_Lindenhof');
    expect(created(p)).toContain('01_Grundlagen/Plaene/2026-10-14_Grundriss_EG.pdf');
    expect(created(p)).toContain(MANIFEST_PATH);
    expect(targetOf(p.vorgaenge.at(-1)!)).toBe(MANIFEST_PATH);
    expect(p.manifest.dateien).toHaveLength(1);
    expect(p.manifest.dateien[0]?.sha256).toBe(await sha256Text('Inhalt A'));
  });

  it('überspringt dieselbe Datei mit gleicher Prüfsumme', async () => {
    const firstOnly = await planFiling(null, [plan('Inhalt A')], OPT);
    const secondValue = await planFiling(firstOnly.manifest, [plan('Inhalt A')], OPT);
    expect(secondValue.vorgaenge).toHaveLength(1);
    expect(secondValue.vorgaenge[0]?.art).toBe('ueberspringen');
    expect(secondValue.manifest.dateien).toHaveLength(1);
  });

  it('macht aus gleichem Namen mit anderem Inhalt eine neue Fassung, nie ein Überschreiben', async () => {
    const firstOnly = await planFiling(null, [plan('Inhalt A')], OPT);
    const secondValue = await planFiling(firstOnly.manifest, [plan('Inhalt B')], OPT);
    const thirdValue = await planFiling(secondValue.manifest, [plan('Inhalt C'), plan('Inhalt B')], OPT);
    expect(created(secondValue)).toContain('01_Grundlagen/Plaene/2026-10-14_Grundriss_EG_F2.pdf');
    expect(created(thirdValue)).toContain('01_Grundlagen/Plaene/2026-10-14_Grundriss_EG_F3.pdf');
    expect(thirdValue.vorgaenge.find((v) => v.art === 'ueberspringen')?.pfad).toContain('_F2.pdf');
    expect(thirdValue.manifest.dateien.map((d) => d.ablagefassung)).toEqual([1, 2, 3]);
    for (const p of [firstOnly, secondValue, thirdValue]) {
      for (const v of p.vorgaenge) {
        if (v.art === 'ersetzen') expect(REPLACEABLE_PATHS).toContain(v.pfad);
      }
    }
  });

  it('überschreibt auch keine fremde Datei, die nicht im Verzeichnis steht', async () => {
    const p = await planFiling(null, [plan('Inhalt A')], {
      ...OPT,
      vorhandenePfade: ['01_Grundlagen\\Plaene\\2026-10-14_grundriss_eg.PDF'],
    });
    expect(created(p)).toContain('01_Grundlagen/Plaene/2026-10-14_Grundriss_EG_F2.pdf');
  });

  it('meldet Einträge ohne Inhalt, statt eine leere Datei abzulegen', async () => {
    const { text: _t, ...empty } = plan('');
    const p = await planFiling(null, [empty], OPT);
    expect(p.manifest.dateien).toHaveLength(0);
    expect(p.hinweise[0]).toContain('keinen Inhalt');
  });

  it('behält einen einmal vergebenen Gewerkordner, auch wenn später ein Los kommt', async () => {
    const lv = (text: string, lotNo?: string): FilingEntry => ({
      ...plan(text, { art: 'lv', gewerk: 'Maler', name: 'LV Maler', endung: 'x83', fassung: 'A' }),
      ...(lotNo ? { losNr: lotNo } : {}),
    });
    const firstOnly = await planFiling(null, [lv('eins')], OPT);
    const secondValue = await planFiling(firstOnly.manifest, [lv('zwei', '07')], OPT);
    expect(created(secondValue)[0]).toMatch(/^Los-offen_Maler\/1_Ausschreibung\/LV\//);
    expect(secondValue.manifest.gewerkOrdner.Maler).toBe('Los-offen_Maler');
  });

  it('ersetzt den Projektstand nur mit Sicherung und sichert den alten, wenn er fehlt', async () => {
    const state = (text: string, input: string): FilingEntry => ({
      art: 'projekt',
      name: 'Projekt',
      endung: 'lvstudio',
      eingang: input,
      quelle: 'Speichern',
      text,
    });
    const firstOnly = await planFiling(null, [state('v1', '2026-10-21T08:00:00')], OPT);
    expect(created(firstOnly)).toContain('00_Projekt/projekt.lvstudio');
    expect(created(firstOnly)).toContain('90_Sicherungen/2026-10-21_0800/projekt.lvstudio');
    const secondValue = await planFiling(firstOnly.manifest, [state('v2', '2026-10-21T09:15:00')], OPT);
    expect(secondValue.vorgaenge.find((v) => targetOf(v) === '00_Projekt/projekt.lvstudio')?.art).toBe(
      'ersetzen',
    );
    expect(secondValue.vorgaenge.some((v) => v.art === 'kopieren')).toBe(false);
    expect(backupsFrom(secondValue.manifest)).toHaveLength(2);

    // A manifest whose current state has no backup: it is copied first.
    const withoutBackup = {
      ...firstOnly.manifest,
      dateien: firstOnly.manifest.dateien.filter((d) => d.art !== 'sicherung'),
    };
    const thirdValue = await planFiling(withoutBackup, [state('v3', '2026-10-21T10:00:00')], OPT);
    const copy = thirdValue.vorgaenge.findIndex((v) => v.art === 'kopieren');
    const replace = thirdValue.vorgaenge.findIndex((v) => v.art === 'ersetzen');
    expect(copy).toBeGreaterThanOrEqual(0);
    expect(copy).toBeLessThan(replace);
  });

  it('hängt nur neue Protokollzeilen an und kürzt nie', async () => {
    const log = [
      { at: '2026-10-21T08:00:00', who: 'Planung', what: 'Projekt angelegt' },
      { at: '2026-10-21T08:05:00', who: 'Planung', what: 'Raumliste geladen', track: 'grundlagen' },
    ];
    const firstOnly = await planFiling(null, [], { ...OPT, protokoll: log });
    expect(firstOnly.vorgaenge.find((v) => targetOf(v) === PROTOCOL_PATH)?.art).toBe('anlegen');
    const moreCount = [...log, { at: '2026-10-21T09:00:00', who: 'Planung', what: 'LV erzeugt' }];
    const secondValue = await planFiling(firstOnly.manifest, [], { ...OPT, protokoll: moreCount });
    const attachment = secondValue.vorgaenge.find((v) => targetOf(v) === PROTOCOL_PATH);
    expect(attachment?.art).toBe('anhaengen');
    const text = new TextDecoder().decode(attachment && 'daten' in attachment ? attachment.daten : undefined);
    expect(text.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(text).was).toBe('LV erzeugt');
    const shorter = await planFiling(secondValue.manifest, [], { ...OPT, protokoll: log });
    expect(shorter.vorgaenge).toHaveLength(0);
    expect(shorter.hinweise[0]).toContain('nie gekürzt');
  });

  it('vermerkt, welche Spur eine bereits abgelegte Datei verwendet', async () => {
    const firstOnly = await planFiling(
      null,
      [plan('A', { verwendetVon: [{ spur: 'mengen-maler' }] })],
      OPT,
    );
    const secondValue = await planFiling(
      firstOnly.manifest,
      [plan('A', { verwendetVon: [{ spur: 'mengen-boden', lvFassung: 'A' }] })],
      OPT,
    );
    expect(secondValue.manifest.dateien[0]?.verwendetVon).toHaveLength(2);
  });
});

describe('Manifest', () => {
  it('übersteht Schreiben und Lesen unverändert', async () => {
    const p = await planFiling(null, [plan('Inhalt A'), plan('Inhalt B')], OPT);
    const m = noteUse(p.manifest, p.manifest.dateien[0]!.pfad, { spur: 's1' });
    const r = readManifest(writeManifest(m));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.manifest).toEqual(m);
  });

  it('lehnt fremde Formate und kaputtes JSON ab', () => {
    expect(readManifest('{').ok).toBe(false);
    const r = readManifest(JSON.stringify({ format: 'gbn-herkunft/1' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toContain('lvstudio-ablage/1');
  });

  it('entfernt nur Sicherungen und behält deren Zeile', async () => {
    const p = await planFiling(
      null,
      [
        plan('A'),
        {
          art: 'projekt',
          name: 'P',
          endung: 'lvstudio',
          eingang: '2026-10-21T08:00:00',
          quelle: 'Speichern',
          text: 'v1',
        },
      ],
      OPT,
    );
    const backup = backupsFrom(p.manifest)[0]!.pfad;
    const foundation = p.manifest.dateien.find((d) => d.art === 'grundlage')!.pfad;
    const r = noteRemoval(p.manifest, [backup, foundation], '2026-11-01', 'Regel');
    expect(r.abgelehnt).toHaveLength(1);
    expect(r.manifest.dateien).toHaveLength(p.manifest.dateien.length);
    expect(r.manifest.dateien.find((d) => d.pfad === backup)?.entfernt?.grund).toBe('Regel');
    expect(backupsFrom(r.manifest)).toHaveLength(0);
  });
  it('legt eine fehlende Datei mit gleichem Inhalt an ihrem Platz wieder an, wenn der Ordner gelistet wurde', async () => {
    const first = await planFiling(null, [plan('Inhalt A')], OPT);
    const path = first.manifest.dateien[0]!.pfad;
    // Without a listing: as before, the same content is skipped.
    const unlisted = await planFiling(first.manifest, [plan('Inhalt A')], OPT);
    expect(unlisted.vorgaenge[0]?.art).toBe('ueberspringen');
    // Listed, and the file is there: skipped.
    const there = await planFiling(first.manifest, [plan('Inhalt A')], { ...OPT, vorhandenePfade: [path] });
    expect(there.vorgaenge[0]?.art).toBe('ueberspringen');
    // Listed, and the file is gone: written again at the same place, no new record.
    const gone = await planFiling(first.manifest, [plan('Inhalt A')], { ...OPT, vorhandenePfade: [] });
    expect(gone.vorgaenge[0]).toMatchObject({ art: 'anlegen', pfad: path, grund: expect.stringContaining('Fehlte') });
    expect(gone.manifest.dateien).toHaveLength(1);
  });

  it('nimmt eine als entfernt vermerkte Zeile nie als „gleicher Inhalt“: die nächste Fassung', async () => {
    const first = await planFiling(null, [plan('Inhalt A')], OPT);
    const path = first.manifest.dateien[0]!.pfad;
    const r = noteGone(first.manifest, path, '2026-11-19T10:00:00', 'Im Ordner gelöscht, Verknüpfung vergessen.');
    expect(r.abgelehnt).toEqual([]);
    expect(r.manifest.dateien[0]?.entfernt?.grund).toContain('gelöscht');
    const again = await planFiling(r.manifest, [plan('Inhalt A')], { ...OPT, vorhandenePfade: [] });
    expect(created(again)).toContain('01_Grundlagen/Plaene/2026-10-14_Grundriss_EG_F2.pdf');
    expect(again.manifest.dateien).toHaveLength(2);
    expect(noteGone(r.manifest, 'gibt/es/nicht.pdf', 'x', 'y').abgelehnt).toHaveLength(1);
  });

  it('sichert eine Projektdatei, die die Ablage nicht kennt, bevor sie ersetzt wird (nichts geht verloren)', async () => {
    const entry: FilingEntry = { art: 'projekt', name: 'Projekt', endung: 'lvstudio', eingang: '2026-11-19T10:00:00', quelle: 'Speichern', text: '{"neu":1}' };
    // Not listed: as before, no copy.
    const blind = await planFiling(null, [entry], OPT);
    expect(blind.vorgaenge.some((v) => v.art === 'kopieren')).toBe(false);
    // Listed and there without a record: copied into a backup first, then the new state.
    const r = await planFiling(null, [entry], { ...OPT, vorhandenePfade: ['00_Projekt/projekt.lvstudio'] });
    const copy = r.vorgaenge.find((v) => v.art === 'kopieren');
    expect(copy).toMatchObject({ von: '00_Projekt/projekt.lvstudio', nach: expect.stringMatching(/^90_Sicherungen\//) });
    expect(r.vorgaenge.indexOf(copy as WriteOperation)).toBeLessThan(r.vorgaenge.findIndex((v) => v.art === 'anlegen' && v.pfad === '00_Projekt/projekt.lvstudio'));
    // The save's own backup does not land on the copy.
    const own = created(r).filter((p) => p.startsWith('90_Sicherungen/'));
    expect(own).toHaveLength(1);
    expect(own[0]).not.toBe((copy as { nach: string }).nach);
    expect(r.hinweise.some((h) => h.includes('unbekannt'))).toBe(true);
  });

  it('sichert Verzeichnisdateien, die die Ablage nicht geschrieben hat, bevor sie ersetzt werden', async () => {
    // A folder with someone's own LIESMICH.txt and index.html, and no manifest of the tool.
    const r = await planFiling(null, [plan('Inhalt A')], { ...OPT, vorhandenePfade: ['00_Projekt/LIESMICH.txt', '00_Projekt/index.html'] });
    const copies = r.vorgaenge.filter((v) => v.art === 'kopieren');
    expect(copies.map((v) => (v as { von: string }).von).sort()).toEqual(['00_Projekt/LIESMICH.txt', '00_Projekt/index.html']);
    for (const c of copies) {
      const { von, nach } = c as { von: string; nach: string };
      expect(nach).toMatch(/^90_Sicherungen\/2026-10-21_1000\//);
      expect(nach.split('/').pop()).toBe(von.split('/').pop());
      expect(r.vorgaenge.indexOf(c)).toBeLessThan(r.vorgaenge.findIndex((v) => 'pfad' in v && v.pfad === von));
    }
    expect(r.hinweise.filter((h) => h.includes('nicht von LV-Studio'))).toHaveLength(2);
    // A folder the tool wrote (its manifest lies there): its own directory files are replaced as before.
    const own = await planFiling(r.manifest, [plan('Inhalt B', { name: 'Grundriss OG' })], {
      ...OPT,
      vorhandenePfade: ['00_Projekt/LIESMICH.txt', '00_Projekt/index.html', MANIFEST_PATH],
    });
    expect(own.vorgaenge.some((v) => v.art === 'kopieren')).toBe(false);
    // The project holds a manifest, but this folder has none: its LIESMICH.txt is not the tool's.
    const other = await planFiling(r.manifest, [plan('Inhalt C', { name: 'Schnitt' })], { ...OPT, vorhandenePfade: ['00_Projekt/LIESMICH.txt'] });
    expect(other.vorgaenge.filter((v) => v.art === 'kopieren').map((v) => (v as { von: string }).von)).toEqual(['00_Projekt/LIESMICH.txt']);
    // Not listed: nothing is known about the folder, nothing copied (as before).
    expect((await planFiling(null, [plan('Inhalt A')], OPT)).vorgaenge.some((v) => v.art === 'kopieren')).toBe(false);
  });
});
