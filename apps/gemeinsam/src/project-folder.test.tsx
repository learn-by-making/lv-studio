// @vitest-environment jsdom
/**
 * The linked project folder on screen, against
 * the shared folder in memory: connecting with the Hinweis, the line after opening, the page „Ablage“
 * with every file's kind, version and state (also „unbekannt“, never written over), the marks in
 * „Versionen“ with „als neue Version laden“ and the cross „Verknüpfung vergessen“, the one save into
 * the folder or as a download, and the one rule for a Baustein's file.
 */
import 'fake-indexeddb/auto';
import { readManifest } from '@lv-studio/ablage';
import {
  checkLinked,
  connectProjectFolderWith,
  folderIdle,
  type MemoryFolder,
  memoryFolder,
  memoryHandles,
  originalBytesOf,
  projectFolder,
  restoreProjectFolder,
  sourcesOfBlock,
  useProjectFolder,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import type { SourceStand } from '@lv-studio/lv-model';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asBlockFile } from './block-file.js';
import { type Design, DesignFrame } from './controls/design.js';
import { closeHint, FloatingHint, setHintsOn } from './controls/hint.js';
import { FilingTool } from './pages/filing.js';
import { importFile, type MotorServices, setMotor } from './motor.js';
import { FolderConnect, FolderLine } from './project-folder.js';
import { StandSections } from './dock/properties-stands.js';
import { saveProject, saveSentence } from './session.js';
import { BARE } from './controls/test-design.js';
import { TEXTS } from './texts.js';

const t = TEXTS.filing.folder;
const messages: string[] = [];
const motor: MotorServices = {
  reportMessage: (m) => messages.push(m),
  recalculate: async () => {},
  projectEnsure: () => {},
  openProjectFile: async () => {},
  lvChanged: () => {},
  fileQuestions: () => {},
};
const G: Design = { ...BARE, motor, services: { ...BARE.services, reportMessage: (m) => messages.push(m) } };
const draw = (part: ReactNode) => render(<DesignFrame value={G}>{part}</DesignFrame>);
const ROOMS = ['Nr;Bezeichnung;Geschoss;Fläche m²;Umfang m;Höhe m', 'E.01;Büro;EG;20,00;18,00;2,75', 'E.02;Flur;EG;12,00;16,00;2,75', ''].join('\n');
const ROOMS_2 = `${ROOMS}E.03;Lager;EG;8,00;12,00;2,75
`;

let disk: MemoryFolder;
const s = () => useStore.getState();
const rooms = (): SourceStand[] => (s().project?.stands ?? []).filter((x) => x.source.kind === 'raumliste');
const picker = (on: boolean) => {
  if (on) Object.assign(window, { showDirectoryPicker: vi.fn(async () => disk.handle) });
  else delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
};
/** The id of the block that reads the room list (its „Versionen“). */
const roomsBlock = (): string => {
  const w = s().workflow;
  const ids: string[] = [];
  const walk = (wf: typeof w, prefix: string) => {
    for (const b of wf.blocks) {
      ids.push(`${prefix}${b.id}`);
      const inner = (b.config as { workflow?: typeof w }).workflow;
      if (inner) walk(inner, `${prefix}${b.id}/`);
    }
  };
  walk(w, '');
  const id = ids.find((rid) => sourcesOfBlock(w, rid, s().blockFiles).some((x) => x.kind === 'raumliste'));
  if (!id) throw new Error('kein Baustein liest die Raumliste');
  return id;
};

beforeEach(() => {
  setMotor(motor);
  messages.length = 0;
  projectFolder.keepHandlesIn(memoryHandles());
  projectFolder.release();
  useProjectFolder.setState({ status: 'kein', name: null, check: null, message: null });
  s().newProject();
  useStack.getState().newProject('2d', 'Haus am See', ['Bodenbelag']);
  disk = memoryFolder('Haus am See');
  picker(true);
});
afterEach(() => {
  cleanup();
  picker(false);
});

async function connectAndLoad(): Promise<SourceStand> {
  await act(async () => {
    expect(await connectProjectFolderWith(disk.handle)).toBe(true);
  });
  await act(async () => {
    await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    await folderIdle();
  });
  const stand = rooms()[0] as SourceStand;
  expect(stand.file?.path).toMatch(/^01_Grundlagen\/Raumlisten\/.*_Raumliste\.csv$/);
  return stand;
}

describe('„Projektordner verbinden“', () => {
  it('without a folder shows its sign and „…“ (no paragraph, KB5); one click connects the open project to the picked folder', async () => {
    draw(<FolderConnect />);
    expect(screen.getByRole('status', { name: t.none }).textContent).toContain('…');
    expect(screen.queryByText(t.none)).toBeNull();
    expect(document.querySelector('[data-project-folder]')?.getAttribute('data-project-folder')).toBe('kein');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.connectLabel }));
    });
    await waitFor(() => expect(useProjectFolder.getState().status).toBe('verbunden'));
    expect(screen.getByText(t.connected('Haus am See'), { exact: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: t.check })).toBeTruthy();
    expect(screen.getByRole('button', { name: t.disconnect })).toBeTruthy();
  });

  it('a browser without the folder picker looks the same; the hint comes at the button when the folder is to be chosen (NF8a)', async () => {
    picker(false);
    act(() => setHintsOn(true));
    draw(
      <>
        <FolderConnect />
        <FloatingHint words={{ label: 'Hinweis', hide: 'ausblenden', hideTip: '', hideAll: 'alle ausblenden', hideAllTip: '' }} />
      </>,
    );
    // No sentence on the surface: the same sign, „…“ and button as in any browser.
    expect(screen.queryByText(t.unsupported)).toBeNull();
    expect(screen.getByRole('status', { name: t.none })).toBeTruthy();
    const button = screen.getByRole('button', { name: t.connectLabel });
    button.getBoundingClientRect = () => ({ x: 10, y: 10, left: 10, top: 10, right: 190, bottom: 34, width: 180, height: 24, toJSON: () => ({}) });
    await act(async () => void fireEvent.click(button));
    const hint = document.querySelector('[data-hint="ablage.ordner-browser"]');
    expect(hint?.querySelector('[data-hint-text]')?.textContent).toBe(t.unsupported);
    expect(useProjectFolder.getState().status).toBe('kein');
    act(() => closeHint());
    // Hints off: the click stays silent.
    act(() => setHintsOn(false));
    await act(async () => void fireEvent.click(button));
    expect(document.querySelector('[data-hint]')).toBeNull();
    act(() => setHintsOn(true));
  });
});

describe('the line after opening a project whose folder wants the one click', () => {
  it('„Projektordner verbinden“ reconnects the kept folder; then the line is gone', async () => {
    await connectAndLoad();
    const text = useStack.getState().saveStack();
    // A new session: the browser knows the folder but wants a click.
    disk.permission = 'prompt';
    projectFolder.release();
    useStack.getState().loadStack(text);
    await act(async () => {
      expect(await restoreProjectFolder()).toBe('erneut-verbinden');
    });
    draw(<FolderLine />);
    const line = document.querySelector('[data-folder-line="erneut-verbinden"]') as HTMLElement;
    // The state as words, why as their tooltip (NF8b).
    expect(line.textContent).toContain(t.again);
    expect(within(line).getByText(t.again).getAttribute('title')).toBe(t.againTip);
    disk.permission = 'granted';
    await act(async () => {
      fireEvent.click(within(line).getByRole('button', { name: t.connect }));
    });
    await waitFor(() => expect(useProjectFolder.getState().status).toBe('verbunden'));
    expect(document.querySelector('[data-folder-line]')).toBeNull();
  });

  it('once connected, a missing file is named with its version and „Datei erneut laden“ puts it back', async () => {
    const stand = await connectAndLoad();
    const path = stand.file?.path ?? '';
    const chosen: string[] = [];
    const design: Design = {
      ...G,
      services: {
        ...G.services,
        chooseFile: (accept, onFile) => {
          chosen.push(accept);
          onFile(new File([ROOMS], 'Raumliste.csv'));
        },
      },
    };
    render(
      <DesignFrame value={design}>
        <FolderLine />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-folder-line]')).toBeNull();
    disk.files.delete(path);
    await act(async () => {
      await checkLinked();
    });
    const line = document.querySelector('[data-folder-line="hinweis"]') as HTMLElement;
    expect(line.textContent).toContain(t.problems(1, 0));
    expect(line.textContent).toContain(t.problemFile(path, t.version(1, 'Raumliste')));
    expect(line.querySelector('[data-folder-mark="fehlt"]')).not.toBeNull();
    await act(async () => {
      fireEvent.click(within(line).getByRole('button', { name: t.reloadLabel(path) }));
    });
    await waitFor(() => expect(disk.text(path)).toBe(ROOMS));
    expect(chosen).toEqual(['.csv']);
    expect(rooms()).toHaveLength(1);
    await waitFor(() => expect(document.querySelector('[data-folder-line]')).toBeNull());
  });

  it('more than three files: three named, the rest counted', async () => {
    const stand = await connectAndLoad();
    const path = stand.file?.path ?? '';
    disk.files.delete(path);
    await act(async () => {
      await checkLinked();
    });
    // Four more missing files, linked to versions of the open Spur (made by hand in the check).
    const check = useProjectFolder.getState().check;
    if (!check) throw new Error('kein Prüfstand');
    const extra = ['a', 'b', 'c', 'd'].map((x) => `01_Grundlagen/Raumlisten/${x}.csv`);
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    act(() => {
      useStore.setState({
        project: {
          ...project,
          stands: [...project.stands, ...extra.map((p, i) => ({ ...(stand as SourceStand), id: `x${i}`, active: false, file: { path: p, sha256: 'ab', size: 1 } }))],
        },
      });
      useStack.getState().aendere((st) => {
        const m = (st.tools.filing as { manifest: { dateien: Array<{ pfad: string }> } }).manifest;
        const record = m.dateien[0] as { pfad: string };
        return { ...st, tools: { ...st.tools, filing: { manifest: { ...m, dateien: [...m.dateien, ...extra.map((p) => ({ ...record, pfad: p }))] } } } };
      });
      useProjectFolder.setState({ check: { ...check, found: { ...check.found, ...Object.fromEntries(extra.map((p) => [p.toLowerCase(), null])) } } });
    });
    draw(<FolderLine />);
    const line = document.querySelector('[data-folder-line="hinweis"]') as HTMLElement;
    expect(line.querySelectorAll('[data-folder-problem]')).toHaveLength(3);
    expect(line.textContent).toContain(t.more(2));
  });
});

describe('the page „Ablage“ shows the folder', () => {
  it('names the own LVs „Eigene LV“, also in the folder Buero-LV of an older project', () => {
    expect(t.subKind('Eigene-LV')).toBe('Eigene LV');
    expect(t.subKind('Buero-LV')).toBe('Eigene LV');
  });

  it('every file with kind, version and state; an unknown file „unbekannt“, never lost when the plan is written', async () => {
    const stand = await connectAndLoad();
    disk.put('00_Projekt/projekt.lvstudio', 'von Hand hineingelegt');
    disk.put('01_Grundlagen/Sonstiges/notiz.txt', 'fremd');
    await act(async () => {
      await checkLinked();
    });
    draw(<FilingTool />);
    const table = document.querySelector('[data-folder-files]') as HTMLElement;
    const row = (path: string) => table.querySelector(`[data-oz="${path}"]`) as HTMLElement;
    const listRow = row(stand.file?.path ?? '');
    expect(listRow.textContent).toContain('Raumliste');
    expect(listRow.textContent).toContain(t.version(1, 'Raumliste'));
    expect(listRow.querySelector('[data-folder-mark]')?.textContent).toBe(`${t.markSign.vorhanden} ${t.markWord.vorhanden}`);
    for (const p of ['00_Projekt/projekt.lvstudio', '01_Grundlagen/Sonstiges/notiz.txt']) {
      expect(row(p).querySelector('[data-folder-mark]')?.textContent).toBe(`${t.markSign.unbekannt} ${t.markWord.unbekannt}`);
      expect(row(p).textContent).toContain(t.unknownKind);
    }

    // Planned with the paths that lie there: the unknown project file is copied into a backup before
    // it is replaced, so nothing that lay there is lost.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: TEXTS.filing.makePlan }));
    });
    await waitFor(() => expect(document.querySelector('[data-ablageplan]')).not.toBeNull());
    const plan = document.querySelector('[data-ablageplan]') as HTMLElement;
    expect(within(plan).getByText(/00_Projekt\/projekt\.lvstudio → 90_Sicherungen\//)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: TEXTS.filing.inProjectFolder }));
    });
    await waitFor(() => expect(messages.some((m) => /in den Ordner geschrieben/.test(m))).toBe(true));
    expect(JSON.parse(disk.text('00_Projekt/projekt.lvstudio') ?? '{}').format).toBe('lvstudio/9');
    const kept = [...disk.files.keys()].filter((p) => p.startsWith('90_Sicherungen/') && disk.text(p) === 'von Hand hineingelegt');
    expect(kept).toHaveLength(1);
    expect(disk.text('01_Grundlagen/Sonstiges/notiz.txt')).toBe('fremd');
    const m = readManifest(disk.text('00_Projekt/manifest.json') ?? '');
    expect(m.ok && m.manifest.dateien.some((d) => d.pfad === stand.file?.path)).toBe(true);
  });

  it('an export lies in <Gewerk>/1_Ausschreibung/LV/<Datum>_Export with herkunft.json, both listed as LV and „vorhanden“', async () => {
    await connectAndLoad();
    const created = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    await act(async () => {
      await s().exportWrite({ fileName: 'LV.x83', content: '<GAEB/>', mime: 'application/xml', kind: 'x83', what: 'X83' });
      await checkLinked();
    });
    expect(created).not.toHaveBeenCalled();
    const dir = s().project?.outputs[0]?.folder ?? '';
    expect(dir).toMatch(/^Los-offen_Bodenbelag\/1_Ausschreibung\/LV\/\d{4}-\d{2}-\d{2}_Export$/);
    draw(<FilingTool />);
    const table = document.querySelector('[data-folder-files]') as HTMLElement;
    for (const name of ['LV.x83', 'herkunft.json']) {
      const row = table.querySelector(`[data-oz="${dir}/${name}"]`) as HTMLElement;
      expect(row.textContent).toContain(t.kind.lv);
      expect(row.querySelector('[data-folder-mark]')?.textContent).toBe(`${t.markSign.vorhanden} ${t.markWord.vorhanden}`);
    }
  });
});

describe('the page „Ablage“: problems first, each with its action', () => {
  it('„fehlt“ stands first with „Datei erneut laden“; a linked file has „neue Version laden“; „erneut prüfen“ says what it found', async () => {
    const stand = await connectAndLoad();
    const path = stand.file?.path ?? '';
    const design: Design = {
      ...G,
      services: { ...G.services, chooseFile: (_accept, onFile) => onFile(new File([ROOMS_2], 'Raumliste neu.csv')) },
    };
    render(
      <DesignFrame value={design}>
        <FilingTool />
      </DesignFrame>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.check }));
    });
    await waitFor(() => expect(messages).toContain(t.checkResult(0, 0, 0)));
    expect(document.querySelector('[data-folder-checked]')?.textContent).toMatch(/\d{2}:\d{2}:\d{2}/);
    disk.files.delete(path);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.check }));
    });
    // The notice names the file with its mark and version, not only a count.
    await waitFor(() => expect(messages).toContain(`Projektordner geprüft: 1 Datei fehlt: ! fehlt ${path} (Version 1 (Raumliste)).`));
    const first = document.querySelector('[data-folder-files] [data-folder-path]')?.getAttribute('data-folder-path');
    expect(first).toBe(path);
    expect(document.querySelector(`[data-folder-files] [data-oz="${path}"] [data-folder-mark="fehlt"]`)?.textContent).toBe('! fehlt');
    expect(screen.getByRole('button', { name: t.reloadLabel(path) })).toBeTruthy();
    // Back with the same bytes through the row; then „neue Version laden“ with other bytes makes version 2.
    disk.put(path, ROOMS);
    await act(async () => {
      await checkLinked();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.loadNewLabel(path) }));
    });
    await waitFor(() => expect(rooms()).toHaveLength(2));
  });

  it('„erneut prüfen“ names up to three files with their mark, then counts the rest; the line under the head names changed files too', async () => {
    const stand = await connectAndLoad();
    const path = stand.file?.path ?? '';
    draw(
      <>
        <FolderLine />
        <FilingTool />
      </>,
    );
    disk.put(path, ROOMS_2);
    for (const x of ['a', 'b', 'c']) disk.put(`01_Grundlagen/Sonstiges/${x}.txt`, 'fremd');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.check }));
    });
    await waitFor(() =>
      expect(messages).toContain(
        `Projektordner geprüft: 1 geändert, 3 unbekannt: ≠ geändert ${path} (Version 1 (Raumliste)); ? unbekannt 01_Grundlagen/Sonstiges/a.txt; ? unbekannt 01_Grundlagen/Sonstiges/b.txt und 1 weitere (Seite „Ablage“).`,
      ),
    );
    // The line under the head: a changed linked file is named with its mark, as a missing one is.
    const line = document.querySelector('[data-folder-line="hinweis"]') as HTMLElement;
    expect(line.textContent).toContain('Projektordner: 1 Datei geändert:');
    expect(line.querySelector(`[data-folder-problem="${path}"] [data-folder-mark="geaendert"]`)?.textContent).toBe('≠ geändert');
    // In the table the row carries its mark as sign and word.
    const row = document.querySelector(`[data-folder-files] [data-oz="${path}"]`) as HTMLElement;
    expect(row.querySelector('[data-folder-mark="geaendert"]')?.textContent).toBe('≠ geändert');
  });
});

describe('„Versionen“: where a version lies and its state', () => {
  it('„vorhanden“ with the path; deleted → „fehlt“ and the cross forgets the link, the version stays', async () => {
    const stand = await connectAndLoad();
    draw(<StandSections rid={roomsBlock()} />);
    const mark = () => document.querySelector(`[data-stand="${stand.id}"] [data-stand-folder]`) as HTMLElement;
    expect(mark().getAttribute('data-stand-folder')).toBe('vorhanden');
    expect(mark().textContent).toContain(`${t.markSign.vorhanden} ${t.markWord.vorhanden}`);
    expect(mark().textContent).toContain(stand.file?.path ?? '–');

    disk.files.delete(stand.file?.path ?? '');
    await act(async () => {
      await checkLinked();
    });
    expect(mark().getAttribute('data-stand-folder')).toBe('fehlt');
    expect(mark().textContent).toContain(t.markWord.fehlt);
    await act(async () => {
      fireEvent.click(within(mark()).getByRole('button', { name: t.forgetLabel }));
    });
    await waitFor(() => expect(rooms()[0]?.file).toBeUndefined());
    expect(rooms()).toHaveLength(1);
    expect(mark().getAttribute('data-stand-folder')).toBe('nicht-im-ordner');
    expect(mark().textContent).toContain(t.markWord['nicht-im-ordner']);
    expect(within(mark()).queryByRole('button', { name: t.forgetLabel })).toBeNull();
  });

  it('changed outside → „geändert“, never loaded by itself; „als neue Version laden“ appends version 2 with its own copy', async () => {
    const stand = await connectAndLoad();
    const path = stand.file?.path ?? '';
    disk.put(path, ROOMS_2);
    await act(async () => {
      await checkLinked();
    });
    expect(rooms()).toHaveLength(1);
    draw(<StandSections rid={roomsBlock()} />);
    const mark = () => document.querySelector(`[data-stand="${stand.id}"] [data-stand-folder]`) as HTMLElement;
    expect(mark().getAttribute('data-stand-folder')).toBe('geaendert');
    expect(mark().textContent).toContain(`${t.markSign.geaendert} ${t.markWord.geaendert}`);
    await act(async () => {
      fireEvent.click(within(mark()).getByRole('button', { name: t.loadAsNewLabel(path) }));
    });
    await waitFor(() => expect(rooms().find((x) => x.active && x.id !== stand.id)?.file).toBeDefined());
    expect(rooms()).toHaveLength(2);
    const newest = rooms().find((x) => x.active) as SourceStand;
    expect(newest.id).not.toBe(stand.id);
    expect(newest.file?.path).not.toBe(path);
    expect(disk.text(newest.file?.path ?? '')).toBe(ROOMS_2);
    // The changed file stays as it is; the older version keeps „geändert“.
    expect(disk.text(path)).toBe(ROOMS_2);
    await waitFor(() => expect(document.querySelector(`[data-stand="${newest.id}"] [data-stand-folder]`)?.getAttribute('data-stand-folder')).toBe('vorhanden'));
    expect(mark().getAttribute('data-stand-folder')).toBe('geaendert');
  });

  it('without a folder and without a link nothing is said about the folder', async () => {
    await act(async () => {
      await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    });
    draw(<StandSections rid={roomsBlock()} />);
    expect(document.querySelector('[data-stand-folder]')).toBeNull();
  });
});

describe('the one save (session.ts over saveProjectFile)', () => {
  it('with a folder into 00_Projekt/projekt.lvstudio, and the sentence says where', async () => {
    await connectAndLoad();
    const r = await saveProject();
    expect(r).toMatchObject({ where: 'ordner', path: '00_Projekt/projekt.lvstudio' });
    expect(JSON.parse(disk.text('00_Projekt/projekt.lvstudio') ?? '{}').format).toBe('lvstudio/9');
    expect(saveSentence(r as NonNullable<typeof r>, TEXTS.filing.save)).toMatch(/^Gespeichert im Projektordner „Haus am See“: 00_Projekt\/projekt\.lvstudio/);
  });

  it('without a folder a download, named in the sentence', async () => {
    const created = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const r = await saveProject();
    expect(r).toEqual({ where: 'download', name: 'Haus am See.lvstudio' });
    expect(created).toHaveBeenCalledTimes(1);
    expect(saveSentence(r as NonNullable<typeof r>, TEXTS.filing.save)).toBe('Haus am See.lvstudio gespeichert (Download).');
    expect(disk.files.size).toBe(0);
  });
});

describe('one rule for a Baustein file (asBlockFile)', () => {
  it('GAEB XML, IFC, IDS and text as text with the original bytes kept; tables, PDFs, CSV and GAEB 90 as bytes', async () => {
    const latin1 = new Uint8Array([0x3c, 0x47, 0xe4, 0x3e]);
    for (const name of ['Angebot.X84', 'Modell.ifc', 'Regeln.ids', 'notiz.txt', 'liste.json']) {
      const f = await asBlockFile(new File([latin1], name));
      expect(typeof f.inhalt).toBe('string');
      expect(Array.from(originalBytesOf(f) ?? [])).toEqual(Array.from(latin1));
    }
    for (const name of ['Raumliste.xlsx', 'Plan.pdf', 'Liste.csv', 'Altes.D83', 'Mail.eml']) {
      const f = await asBlockFile(new File([latin1], name), 'Bieter A');
      expect(f.inhalt).toBeInstanceOf(Uint8Array);
      expect(f.rolle).toBe('Bieter A');
    }
  });
});
